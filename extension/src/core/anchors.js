/**
 * 从 JD 里提炼写作锚点，并把每个锚点和简历做匹配：
 * - keywords：简历里有真实依据的词，正文必须用上
 * - unsupported：JD 要求但简历里没有依据的词，正文绝对不能声称会
 * 这样既能让打招呼贴合 JD，又不会替候选人编造没做过的技术。
 */

import { chatCompletion } from './llm.js'
import { MATCHING_SYSTEM, matchingMetadata } from './matching.js'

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

const SYSTEM = MATCHING_SYSTEM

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
export async function extractAnchors({ settings, jd, resume, signal, onRequest }) {
  const raw = await chatCompletion({
    baseURL: settings.baseURL,
    apiKey: settings.apiKey,
    model: settings.model,
    enableThinking: settings.fastMode === false ? undefined : false,
    messages: [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: `<resume>\n${String(resume ?? '')}\n</resume>\n\n<jd>\n${String(jd ?? '').slice(0, 12000)}\n</jd>\n\n只输出 JSON。`,
      },
    ],
    maxTokens: 1800,
    temperature: 0,
    timeoutMs: 60000,
    signal,
    onRequest,
  })

  const data = parseJson(raw)
  const metadata = matchingMetadata(jd, resume, data?.matches, data?.engineeringMatches)
  if (!data) return { ...metadata, keywords: [], aliases: {}, unsupported: [] }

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
    // Non-technical differentiators use the evidence plan, not a literal technology blacklist.
    if (/论文|作者|发表|获奖|竞赛|奖项|证书|开源贡献/.test(term)) continue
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

  return {
    ...metadata,
    // Do not turn a resume project (e.g. campus Q&A) into the target company's business.
    role: jdLower.includes(cleanText(data.role, 40).toLowerCase()) ? cleanText(data.role, 40) : '',
    company: jdLower.includes(cleanText(data.company, 40).toLowerCase()) ? cleanText(data.company, 40) : '',
    scenario: jdLower.includes(cleanText(data.scenario, 40).toLowerCase()) ? cleanText(data.scenario, 40) : '',
    keywords: supported.slice(0, 4),
    aliases,
    unsupported: unsupported.slice(0, 4),
  }
}
