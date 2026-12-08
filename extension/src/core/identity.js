/** Candidate identity is supplied by the user/resume, never inferred from the JD. */
const HEADINGS = new Set(['个人简历', '求职简历', '我的简历', '基本信息', '个人信息', '教育经历', '教育背景', '工作经历', '工作经验', '实习经历', '项目经历', '项目经验', '专业技能', '技能', '简历', '求职意向', '自我评价', '联系方式', '研究成果', '荣誉奖项'])
const PLACEHOLDER = /^(?:x{2,}|某某|姓名|你的姓名|候选人姓名|your\s+name)$/i

export function cleanCandidateName(value) {
  const name = String(value ?? '').trim().replace(/^[【\[]|[】\]]$/g, '')
  if (name.length < 2 || name.length > 60 || PLACEHOLDER.test(name) || HEADINGS.has(name)) return ''
  return /^[\p{L}\p{M} .·'’-]+$/u.test(name) ? name : ''
}

export function extractCandidateName(resume) {
  const text = String(resume ?? '')
  const field = text.match(/(?:姓名|名字|\bName)\s*(?:\*\*)?\s*[:：]\s*(?:\*\*)?([\u4e00-\u9fff]{2,4})(?=\s|[，,。|｜;；*]|$)/im)
  if (field) return cleanCandidateName(field[1])
  const english = text.match(/^\s*(?:[-*]\s*)?Name\s*[:：]\s*([A-Za-z][A-Za-z .'-]{1,59})$/im)
  if (english) return cleanCandidateName(english[1])
  for (const raw of text.split('\n').map(line => line.trim()).filter(Boolean).slice(0, 8)) {
    const line = raw.replace(/^#{1,6}\s+/, '').replace(/^\*\*|\*\*$/g, '').split(/[|｜]/)[0].trim()
    const compact = line.replace(/\s/g, '')
    if (/^[\u4e00-\u9fff]{2,4}$/.test(compact) && !/^(?:参与|熟悉|负责|了解|实现|使用|掌握|开发|项目|技能)|(?:经历|背景|技能|方向|开发|工程|能力|成果|大学|学院|简历|信息)$/.test(compact)) {
      const name = cleanCandidateName(compact)
      if (name) return name
    }
  }
  return ''
}

export function resolveCandidateName(configured, resume) {
  return cleanCandidateName(configured) || extractCandidateName(resume)
}

export function identityInstructions(name) {
  const actual = cleanCandidateName(name)
  return actual
    ? `【候选人姓名：用户设置或简历提供】\n姓名：${actual}\n开头自我介绍原样使用这个姓名，不匿名化、不写 XXX、某某、[姓名] 等占位符。JD 中的人名不能替换候选人姓名。`
    : '【候选人姓名未提供】\n不要猜姓名，不写 XXX、某某、[姓名] 等占位符。可以直接从本人经历开头，无需编造姓名来自我介绍。'
}

export function checkCandidateIdentity(text, name) {
  const issues = []
  const head = String(text).slice(0, 80)
  const placeholder = /(?:我(?:是|叫)|本人(?:是|叫)?|姓名\s*[:：])\s*[【\[]?\s*(?:x(?:\s*x)+|某某|你的姓名|候选人姓名|姓名|your\s+name)\s*[】\]]?(?=[\s，,。；;、！!]|同学|$)/i
  if (placeholder.test(head) || /^[【\[]\s*(?:姓名|你的姓名|name)\s*[】\]]/i.test(head) || /^x{2,}(?=[\s，,。])/i.test(head)) issues.push('自我介绍出现姓名占位符；有真实姓名就原样填写，没有姓名就省略姓名')
  const actual = cleanCandidateName(name)
  if (actual && !head.slice(0, 40).includes(actual)) issues.push(`开头 40 字内没有出现候选人姓名「${actual}」，请按已提供的姓名自我介绍`)
  return issues
}
