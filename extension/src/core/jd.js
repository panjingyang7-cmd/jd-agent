/** Local JD sectioning and length control. Never asks a model to rewrite source facts. */
export const MAX_JD_CHARS = 12000
const GROUPS = [
  ['duties', '岗位职责', /^(?:岗位职责|工作职责|主要职责|职位职责|职责描述|工作内容|岗位内容|你将负责|你会负责|职责|responsibilities|what you.ll do)(?:\s*[:：]\s*|\s*$)/i],
  ['requirements', '任职要求', /^(?:任职要求|岗位要求|职位要求|任职资格|岗位资格|任职条件|岗位条件|基本要求|技能要求|应聘条件|招聘要求|我们希望你(?:是)?|我们期待你|你需要具备|requirements|qualifications)(?:\s*[:：]\s*|\s*$)/i],
  ['preferred', '优先条件', /^(?:优先条件|加分项|加分条件|优先项|优先要求|优先考虑|preferred qualifications|nice to have|bonus)(?:\s*[:：]\s*|\s*$)/i],
  ['background', '业务背景', /^(?:关于[^\n:：]{0,18}|公司简介|公司介绍|企业简介|团队介绍|业务背景|发展历程|about us|about the company)(?:\s*[:：]\s*|\s*$)/i],
  ['benefits', '福利与其他', /^(?:薪资福利|福利待遇|公司福利|员工福利|工作时间|我们提供|你能获得(?:什么)?|我们为你提供|benefits|perks)(?:\s*[:：]\s*|\s*$)/i],
  ['other', '其他职位信息', /^(?:职位描述|岗位描述|岗位介绍|职位介绍|其他职位信息|其他要求|job description)(?:\s*[:：]\s*|\s*$)/i],
]
const NOISE = /^(?:收藏|已收藏|立即沟通|继续沟通|立即投递|投递简历|举报|微信扫码分享|分享|不合适|查看更多(?:职位|信息)?|相似职位|推荐职位|相关职位|求职工具|下载\s*APP|前往\s*App|与BOSS随时沟通|展开|收起|点击查看地图)$/i
const preference = /者优先|经验[^。；]{0,12}优先|背景[^。；]{0,12}优先|加分|优先考虑|preferred|nice to have/i
const HARD_HEADING = /^\s*(?:(?:必备|必需|必选)(?:技能|条件|要求)|(?:关于)?(?:岗位|任职)?硬性(?:技术)?(?:要求|条件)|minimum qualifications|(?:required|mandatory) (?:technical )?(?:skills|qualifications|requirements)|must[- ]haves?)(?:\s*[:：]\s*|\s*$)/i
const normalize = value => String(value ?? '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').trim()

export function splitJd(text, { cleanNoise = false, forTechnicalMatching = false } = {}) {
  const sections = Object.fromEntries([...GROUPS.map(([key]) => [key, []])])
  const hardLines = new Set()
  let current = 'other', removedLines = 0, headings = 0, hardScope = false
  // Bracketed headings and inline colon headings are common in BOSS descriptions.
  const expanded = normalize(text).replace(/【([^】\n]{1,30})】/g, '\n$1\n')
    .replace(/([^\n])((?:岗位职责|任职要求|任职资格|优先条件|加分项|公司简介|公司介绍|福利待遇)\s*[:：])/g, '$1\n$2')
  for (const raw of expanded.split('\n')) {
    let line = raw.trim().replace(/^#{1,6}\s+/, '')
    if (!line) continue
    const headingLine = line.replace(/^[（(]?\d+[）)、.．]\s*/, '')
    const hardHeading = forTechnicalMatching && headingLine.match(HARD_HEADING)
    const match = hardHeading ? { key: 'requirements', match: hardHeading }
      : GROUPS.map(([key, , pattern]) => ({ key, match: headingLine.match(pattern) })).find(item => item.match)
    if (match) {
      current = match.key
      headings++
      hardScope = !!hardHeading
      line = headingLine.slice(match.match[0].length).trim()
      if (!line) continue
    }
    if (cleanNoise && NOISE.test(line)) { removedLines++; continue }
    const category = !forTechnicalMatching && ['duties', 'requirements', 'other'].includes(current) && preference.test(line) ? 'preferred' : current
    if (!sections[category].includes(line)) sections[category].push(line)
    if (hardScope) hardLines.add(line)
  }
  return { sections, removedLines, headings, ...(forTechnicalMatching ? { hardLines } : {}) }
}

function units(lines) {
  return lines.flatMap(line => line.length <= 900 ? [line] : line.split(/(?<=[。；;])/).filter(Boolean))
}
function pick(lines, budget) {
  const result = [], remaining = []
  let used = 0
  for (const line of lines) {
    if (used + line.length + 1 <= budget) { result.push(line); used += line.length + 1 }
    else remaining.push(line)
  }
  return { result, remaining, used }
}
function compose(sections) {
  return GROUPS.filter(([key]) => sections[key]?.length).map(([key, label]) => `【${label}】\n${sections[key].join('\n')}`).join('\n\n')
}

export function prepareJd(text, { limit = MAX_JD_CHARS, cleanNoise = false, title = '', company = '' } = {}) {
  const raw = normalize(text)
  if (!cleanNoise && raw.length <= limit) return { text: raw, truncated: false, originalChars: raw.length, keptChars: raw.length, removedLines: 0, sections: splitJd(raw).sections, warnings: [] }
  const parsed = splitJd(raw, { cleanNoise })
  const source = Object.fromEntries(Object.entries(parsed.sections).map(([key, lines]) => [key, units(lines)]))
  const prefix = [title && `岗位名称：${title.slice(0, 120)}`, company && `公司：${company.slice(0, 120)}`].filter(Boolean).join('\n')
  const warnings = []
  // Leave enough space for titles and section labels before budgeting whole source lines.
  const budget = Math.max(0, limit - prefix.length - 180)
  const core = source.duties.length || source.requirements.length || source.preferred.length
  const order = core ? ['requirements', 'preferred', 'duties', 'other', 'background'] : ['other', 'background', 'requirements', 'preferred', 'duties']
  const weights = { requirements: .36, preferred: .22, duties: .36, other: .04, background: .02 }
  const kept = Object.fromEntries(GROUPS.map(([key]) => [key, []]))
  let partialParagraph = false
  const leftovers = {}
  for (const key of order) {
    const available = core ? Math.floor(budget * weights[key]) : key === 'other' ? budget - 800 : 800
    const selection = pick(source[key], Math.max(0, available))
    kept[key] = selection.result
    leftovers[key] = selection.remaining
  }
  let spare = budget - Object.values(kept).flat().reduce((sum, line) => sum + line.length + 1, 0)
  for (const key of order) {
    const cap = key === 'background' ? Math.max(0, 800 - kept[key].join('\n').length) : spare
    const selection = pick(leftovers[key], Math.min(spare, cap))
    // Restore source order after redistributing unused budgets.
    const selected = new Map()
    for (const line of [...kept[key], ...selection.result]) selected.set(line, (selected.get(line) || 0) + 1)
    kept[key] = source[key].filter(line => {
      if (!selected.get(line)) return false
      selected.set(line, selected.get(line) - 1)
      return true
    })
    spare -= selection.used
  }
  if (!Object.values(kept).some(lines => lines.length) && order.some(key => source[key].length)) {
    // An indivisible paragraph can exceed the whole input budget; make this explicit.
    kept.other = [order.flatMap(key => source[key]).join('\n').slice(0, budget)]
    partialParagraph = true
    warnings.push('内容缺少可分开的条目，已截取部分文字，请手动核对完整要求。')
  }
  const omittedCore = ['duties', 'requirements', 'preferred'].some(key => source[key].length > kept[key].length)
  if (omittedCore) warnings.push('岗位核心内容超过上限，部分条目未保留；请查看预览并手动删减。')
  if (!core) warnings.push('未识别到明确的职责或要求分区，请核对读取区域。')
  if (cleanNoise && source.benefits.length) parsed.removedLines += source.benefits.length
  if (source.background.join('\n').length > kept.background.join('\n').length) warnings.push('较长公司背景已缩减，优先保留岗位职责和任职要求。')
  const result = [prefix, compose(kept)].filter(Boolean).join('\n\n')
  return { text: result, originalChars: raw.length, keptChars: result.length, removedLines: parsed.removedLines,
    sections: kept, truncated: partialParagraph || omittedCore || order.some(key => source[key].length > kept[key].length), warnings,
    omittedLines: Math.max(0, order.reduce((sum, key) => sum + source[key].length - kept[key].length, 0)) }
}
