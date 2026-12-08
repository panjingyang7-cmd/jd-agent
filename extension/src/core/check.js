/** 生成结果的自检规则：把提示词里的硬约束变成可验证的代码规则。 */
import { checkEvidenceCoverage, checkEngineeringEvidence, checkMetricScope, stripVerifiedNumbers, hasUnsupportedClaim } from './matching.js'

export const FORBIDDEN_PHRASES = [
  '贵司',
  '期待您的回复',
  '期待您的答复',
  '方便的话',
  '想了解下这个岗位',
  '想请教',
  '想问下',
  '请问你们',
  '请问贵',
]

export const MIN_HANZI = 100
export const MAX_HANZI = 240

/**
 * 去掉允许出现的数字：年份、985/211、技术名里的版本号（BGE-M3、GPT-4、Qwen3.7、v2、4K）。
 * 剩下的阿拉伯数字才按“量化指标 / 联系方式”处理。
 */
function stripAllowedNumbers(text) {
  return String(text)
    .replace(/20\d{2}/g, '')
    .replace(/985|211/g, '')
    .replace(/\b[A-Za-z][A-Za-z0-9.+#_/-]*\d[A-Za-z0-9.+#_/-]*\b/g, '')
    .replace(/\b\d+[A-Za-z][A-Za-z0-9.+#_/-]*\b/g, '')
}

/** 去掉模型偶尔添加的代码块、引号、前缀标签，得到可直接发送的正文。 */
export function normalizeGreeting(raw) {
  let text = String(raw ?? '').replace(/\r\n/g, '\n').trim()
  text = text.replace(/^```[a-zA-Z]*\n?/, '').replace(/\n?```$/, '').trim()
  text = text.replace(/^(打招呼语?|打招呼正文|BOSS\s*直聘打招呼)\s*[：:]\s*/i, '').trim()
  text = text.replace(/^["“”'‘’「」]+/, '').replace(/["“”'‘’「」]+$/, '').trim()
  return text
}

/**
 * @param {string} text 生成的打招呼
 * @param {{ name?: string, anchorGroups?: string[][], anchorKeywords?: string[], forbiddenKeywords?: string[] }} [options]
 *   anchorGroups：每个 JD 锚点及其同义说法；至少用上其中 2 组
 * @returns {string[]} 未通过项，空数组表示通过
 */
export function checkGreeting(text, options = {}) {
  const issues = []
  const name = String(options.name ?? '').trim()
  const anchorKeywords = Array.isArray(options.anchorKeywords)
    ? options.anchorKeywords.filter((item) => typeof item === 'string' && item.trim().length > 0)
    : []
  const anchorGroups = Array.isArray(options.anchorGroups)
    ? options.anchorGroups
        .map((group) => (Array.isArray(group) ? group.filter((item) => typeof item === 'string' && item.trim().length > 0) : []))
        .filter((group) => group.length > 0)
    : anchorKeywords.map((word) => [word])
  const forbiddenKeywords = Array.isArray(options.forbiddenKeywords)
    ? options.forbiddenKeywords.filter((item) => typeof item === 'string' && item.trim().length > 0)
    : []
  const hanzi = (text.match(/[\u4e00-\u9fff]/g) ?? []).length

  if (hanzi < (options.matching?.engineering?.gap ? 40 : MIN_HANZI)) issues.push(`信息偏少（约 ${hanzi} 个汉字，优先补有依据的事实；匹配不足时可简短诚实说明）`)
  if (hanzi > MAX_HANZI) issues.push(`偏长（约 ${hanzi} 个汉字，建议 120–200；保留重点匹配事实，删空话）`)

  const head = text.slice(0, 40)
  if (name) {
    if (!head.includes(name)) issues.push('开头 40 字内没有出现姓名，自我介绍没有前置')
  } else if (!/我是/.test(head)) {
    issues.push('开头 40 字内没有完成自我介绍（建议以「我是……」开头）')
  }

  if (forbiddenKeywords.length > 0) {
    const lowered = text.toLowerCase()
    const hits = forbiddenKeywords.filter((word) => lowered.includes(word.toLowerCase()) && hasUnsupportedClaim(text, word))
    if (hits.length > 0) {
      issues.push(`出现了简历里没有依据的技术：${hits.join('、')}（不能声称会）`)
    }
  }

  if (anchorGroups.length > 0 && !options.matching?.engineering?.selected?.length) {
    const lowered = text.toLowerCase()
    const matched = anchorGroups.filter((group) => group.some((word) => lowered.includes(word.toLowerCase()))).length
    const required = Math.min(options.matching?.facts?.some(fact => fact.required) ? 1 : 2, anchorGroups.length)
    if (matched < required) {
      const names = anchorGroups.map((group) => group[0]).join('、')
      issues.push(`没有结合 JD 的具体关键词（至少要用上 ${required} 个：${names}，同义说法也算）`)
    }
  }

  const numericText = stripAllowedNumbers(stripVerifiedNumbers(text, options.matching, options.angle))
  if (/\d/.test(numericText)) {
    issues.push('出现未经选定原文核对的数字；仅保留有依据的指标、规模、年份和技术版本，不能改指标口径')
  }
  if (/[?？]/.test(text)) issues.push('包含问句（打招呼不向 HR 提问）')

  for (const phrase of FORBIDDEN_PHRASES) {
    if (text.includes(phrase)) issues.push(`包含模板句「${phrase}」`)
  }

  if (/[*_`#>|]/.test(text)) issues.push('包含 Markdown/格式符号')
  if (/\d{7,}/.test(numericText)) issues.push('疑似包含联系方式')
  if (/(微信|邮箱|电话|手机号)\s*[:：]/.test(text)) issues.push('疑似包含联系方式')

  return [...issues, ...checkEvidenceCoverage(text, options.matching), ...checkEngineeringEvidence(text, options.matching, options.angle), ...checkMetricScope(text, options.matching, options.angle)]
}
