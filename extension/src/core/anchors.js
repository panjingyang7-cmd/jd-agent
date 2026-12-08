/**
 * 从 JD 里提炼写作锚点，并把每个锚点和简历做匹配：
 * - keywords：简历里有真实依据的词，正文必须用上
 * - unsupported：JD 要求但简历里没有依据的词，正文绝对不能声称会
 * 这样既能让打招呼贴合 JD，又不会替候选人编造没做过的技术。
 */

import { chatCompletion } from './llm.js'

const GENERIC = new Set([
  '大模型',
  'ai',
  '人工智能',
  '应用开发',
  '开发',
  '经验',
  '能力',
  '优先',
  '熟悉',
  '负责',
  '岗位',
  '职责',
  '任职',
  '要求',
  '团队',
  '业务',
  '技术',
  '相关',
  '具备',
  '参与',
  '完成',
  '落地',
  '以上',
  '加分',
  '工作',
])

/** 常见中英同义说法：避免因为简历用中文、JD 用英文而误判成“不会”。 */
const SYNONYMS = {
  rag: ['检索增强', '检索增强生成', '知识库检索'],
  agent: ['智能体'],
  'function calling': ['工具调用', '函数调用'],
  llm: ['大模型', '语言模型'],
  prompt: ['提示词'],
  embedding: ['向量化', '嵌入'],
  rerank: ['重排', '重排序'],
  'vector database': ['向量数据库'],
  'multi-agent': ['多智能体'],
  'fine-tuning': ['微调'],
  sft: ['微调'],
}

const SYSTEM = `你是一名招聘 JD 与简历匹配分析助手。你会拿到候选人的简历和一段 JD。

任务：从 JD 中提取写作锚点，并判断每个锚点在简历里是否有真实依据。只输出 JSON。

输出格式：
{"role":"目标岗位名","company":"公司名（JD 没写就空字符串）","scenario":"这个岗位最核心的业务场景或要解决的问题（20 字以内）","keywords":[{"term":"JD 里的具体词","aliases":["常见中文同义说法"],"supported":true,"evidence":"简历里的依据（原文或概括）"}]}

要求：
1. keywords 给 3–6 个，按对岗位的重要性排序。term 必须是 JD 原文里真实出现的具体技术名、业务对象或核心职责词（如 Milvus、运价知识库、Function Calling、评测体系）。
2. 不要放“大模型”“AI”“开发”“经验”这类放之四海而皆准的空词。
3. aliases 给 0–2 个最常见的中文同义说法（如 RAG→检索增强、Function Calling→工具调用、Agent→智能体），没有就留空数组。
4. supported=true 仅当简历里明确写了相同技术，或有明确对应的项目经历；同义表达可以算 true，但 evidence 必须从简历原文复制一句原话（不超过 60 字），不要改写或概括。只是同类替代、并不相同的技术（如 FAISS 与 Milvus、MySQL 与 PostgreSQL）必须标 false，不能算作会。
5. 简历里没有依据、只是 JD 要求的，标 supported=false，evidence 留空。不确定就标 false，宁可保守。
6. 不要编造简历里没有的技术、项目或经历。
7. 只输出 JSON，不要 Markdown、不要解释。

<resume>
`

function parseJson(text) {
  let clean = String(text ?? '').replace(/```[a-zA-Z]*\n?/g, '').replace(/```/g, '').trim()
  const start = clean.indexOf('{')
  const end = clean.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(clean.slice(start, end + 1))
  } catch (error) {
    return null
  }
}

function cleanText(value, max) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : ''
}

function normalizeTerm(value) {
  return cleanText(value, 30).replace(/^[-•\d.\s、]+/, '')
}

function isGeneric(term) {
  const lowered = term.toLowerCase()
  if (GENERIC.has(lowered)) return true
  return term.length < 2
}

function cleanAliases(value, term) {
  const out = []
  const rows = Array.isArray(value) ? value : []
  for (const item of rows) {
    const alias = normalizeTerm(item)
    if (!alias || alias.length < 2 || alias.length > 14) continue
    if (isGeneric(alias)) continue
    if (alias.toLowerCase() === term.toLowerCase()) continue
    if (out.some((existing) => existing.toLowerCase() === alias.toLowerCase())) continue
    out.push(alias)
    if (out.length >= 2) break
  }
  return out
}

function stripPunctuation(value) {
  return String(value ?? '').toLowerCase().replace(/[「」“”"'’‘、，。；：\s（）()【】\[\]]/g, '')
}

/** evidence 里至少要有一段 6 个字符的原话能在简历里找到，防止模型编造“简历有依据”。 */
function evidenceMatchesResume(evidence, resumeLower) {
  const cleaned = stripPunctuation(evidence)
  const resume = stripPunctuation(resumeLower)
  if (cleaned.length < 4 || resume.length === 0) return false
  if (resume.includes(cleaned)) return true
  const size = Math.min(6, cleaned.length)
  for (let index = 0; index + size <= cleaned.length; index += 1) {
    if (resume.includes(cleaned.slice(index, index + size))) return true
  }
  return false
}

function hasResumeSupport(term, resumeLower) {
  const key = term.toLowerCase()
  if (resumeLower.includes(key)) return true
  const synonyms = SYNONYMS[key] || []
  return synonyms.some((word) => resumeLower.includes(word))
}

/**
 * @param {object} options { settings, jd, resume, signal }
 * @returns {Promise<{role:string, company:string, scenario:string, keywords:string[], unsupported:string[]}|null>}
 */
export async function extractAnchors({ settings, jd, resume, signal }) {
  const raw = await chatCompletion({
    baseURL: settings.baseURL,
    apiKey: settings.apiKey,
    model: settings.model,
    enableThinking: settings.fastMode === false ? undefined : false,
    messages: [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: `${String(resume ?? '').slice(0, 8000)}\n</resume>\n\n<jd>\n${String(jd ?? '').slice(0, 12000)}\n</jd>\n\n只输出 JSON。`,
      },
    ],
    maxTokens: 700,
    temperature: 0,
    timeoutMs: 60000,
    signal,
  })

  const data = parseJson(raw)
  if (!data) return null

  const jdLower = String(jd ?? '').toLowerCase()
  const resumeLower = String(resume ?? '').toLowerCase()
  const rows = Array.isArray(data.keywords) ? data.keywords : []

  const supported = []
  const unsupported = []
  const aliases = {}
  const seen = new Set()

  for (const row of rows) {
    const isObject = row && typeof row === 'object'
    const term = normalizeTerm(isObject ? row.term : row)
    if (!term || term.length > 18 || isGeneric(term) || seen.has(term.toLowerCase())) continue
    // 只保留 JD 原文里真实出现的词，避免模型自己编词。
    if (!jdLower.includes(term.toLowerCase())) continue
    seen.add(term.toLowerCase())

    const supportedFlag = isObject && row.supported === true
    const evidence = isObject ? cleanText(row.evidence, 160) : ''
    const termInResume = hasResumeSupport(term, resumeLower)
    // 引用到简历中的一句话，不代表掌握了另一项技术；同时核对具体词/已知同义词与原文证据。
    const claimed = supportedFlag && termInResume && evidenceMatchesResume(evidence, resumeLower)
    if (claimed) {
      supported.push(term)
      const terms = cleanAliases(isObject ? row.aliases : undefined, term)
      if (terms.length > 0) aliases[term] = terms
    } else if (!isObject && termInResume) {
      supported.push(term)
    } else {
      unsupported.push(term)
    }
  }

  if (supported.length === 0 && unsupported.length === 0) return null
  return {
    role: cleanText(data.role, 40),
    company: cleanText(data.company, 40),
    scenario: cleanText(data.scenario, 40),
    keywords: supported.slice(0, 4),
    aliases,
    unsupported: unsupported.slice(0, 4),
  }
}
