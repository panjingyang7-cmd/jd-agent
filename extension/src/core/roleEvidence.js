import { extractEngineeringFacts } from './engineering.js'
import { assessTechnicalMatch, isPlanOnlyTechnicalExcerpt, technicalTermPattern } from './technicalMatch.js'
import { evidenceQuery, keywords, keywordCandidates, lexicalDot, rank, fuse, matchCriterionLines } from './technicalRetrieval.js'

const MAX_EXCERPTS = 240
const MAX_RESUME_CHARS = 60000
const ALIASES = [
  /重试|任务补偿|故障恢复|失败恢复|retry|recovery/i,
  /数据看板|仪表板|可视化报表|dashboard/i,
  /接口|\bapi\b|端点|endpoint/i,
  /异步任务|后台任务|消息队列|任务队列|background jobs?|async tasks?/i,
  /团队管理|管理团队|带队|人员管理|people management/i,
]
const OTHER = /(?:由|交给)(?:团队|组员|同事|他人|其他成员)|(?:团队|同事|其他成员|我们|公司|小组)[^，。；]{0,18}(?:负责|主导|开发|实现|部署|维护)|\b(?:we|team|colleagues?)\b(?! lead| leadership)/i
const NOT_DONE = /未(?:曾|使用|做过|负责|实践|上线|部署|开发)|没有[^。；]{0,16}(?:经验|实践)|尚未|不会|仅了解|只了解|学习过|\b(?:never|haven't|have not|didn't|did not|plan to)\b/i
const PERSONAL = /本人|我(?!们|司)|参与|协助|主导|独立|牵头|负责|\b(?:i|led|implemented|owned|built|maintained|contributed|assisted)\b/i
const ASSIST = /参与|协助|配合|\b(?:assisted|contributed|supported)\b/i
const LEAD = /主导|牵头|独立负责|\b(?:led|owned|leadership)\b/i
const ACTION = /实现|维护|搭建|开发|设计|部署|管理|带领|交付|优化|完成|编写|跟进|监测|负责|参与|协助|实施|运营|核对|培训|分析|处理|\b(?:led|implemented|owned|built|maintained|managed|delivered|deployed|contributed|assisted)\b/i
const EXPERIENCE = /项目经验|管理经验|工作经验|独立负责|主导|实操|实际部署|生产环境|线上环境|\b(?:project experience|work experience|production|hands-on)\b/i
const TRAINING = /(?:参加|参与|接受|完成|学习)了?[^。；]{0,15}(?:培训|课程|教程)|\b(?:training|tutorial|coursework)\b/i
const PROD = /生产环境|线上环境|\bproduction\b/i
const SANDBOX = /沙箱|预发|测试环境|演练|\b(?:staging|sandbox|test environment)\b/i
const dutyText = text => text.normalize('NFKC').replace(/^[\s*•\d.、-]+/, '')
  .replace(/^(?:本人|我(?!们司))\s*/, '').replace(/^(?:已|曾)?(?:负责|承担)?\s*/, '')
  .replace(/[\s。.!！；;]+$/g, '').replace(/\s+/g, ' ')
const COMMON = new Set(['需要', '负责', '具备', '熟悉', '经验', '能够', '工作', '项目', '相关', '进行', '岗位', '以上', 'must', 'have', 'with', 'experience', 'and', 'the'])

function terms(text) {
  const vector = keywords(text)
  for (const word of COMMON) vector.delete(word)
  ALIASES.forEach((pattern, index) => {
    if (pattern.test(text)) vector.set(`alias:${index}`, 3)
  })
  return vector
}

export function createRoleResumeIndex(resume) {
  const clipped = resume.length > MAX_RESUME_CHARS
  const text = clipped ? resume.slice(0, resume.lastIndexOf('\n', MAX_RESUME_CHARS) + 1 || MAX_RESUME_CHARS) : resume
  const evidence = []
  let project = '', role = '', section = '', projectId = 0, nextProjectId = 0
  let overflow = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (/^(?:[-*•]\s*)?(?:手机|电话|邮箱|微信|联系方式|e-?mail|phone)\s*[:：]/i.test(line)) continue
    const heading = /^(#{1,6})\s+(.+)$/.exec(line)
    if ((heading && heading[1].length <= 2) || /^(?:教育背景|教育经历|工作经历|项目经历|专业技能|技能)[:：]?$/.test(line)) {
      section = heading?.[2] || line
      project = ''
      projectId = 0
      role = ''
      continue
    }
    if (heading || /^(?:项目名称|项目)[:：]/.test(line)) {
      project = heading?.[2] || line.replace(/^.*?[:：]\s*/, '')
      projectId = ++nextProjectId
      role = ''
      continue
    }
    if (/^(?:项目角色|本人角色|担任角色|角色)[:：]/.test(line)) role = line
    for (const piece of line.match(/[^。！？；;]+[。！？；;]?/g) || [line]) {
      const quote = piece.trim()
      if (evidence.length === MAX_EXCERPTS || quote.length > 460) {
        overflow = true
        continue
      }
      evidence.push({ id: evidence.length + 1, text: quote, project, projectId, role, section, vector: terms(quote) })
    }
  }
  const frequencies = new Map()
  for (const record of evidence) {
    for (const token of record.vector.keys()) frequencies.set(token, (frequencies.get(token) ?? 0) + 1)
  }
  return { text, evidence, frequencies, partial: clipped || overflow }
}

export function rankRoleEvidence(criteria, index, semantic) {
  const byId = new Map(index.evidence.map(evidence => [evidence.id, evidence]))
  return new Map(criteria.map(item => {
    const query = terms(item.query)
    for (const [token, value] of query) {
      const frequency = index.frequencies.get(token) ?? 0
      query.set(token, value * Math.log(1 + (index.evidence.length + 0.5) / (frequency + 0.5)))
    }
    const lexical = rank(index.evidence, vector => lexicalDot(query, vector)).slice(0, 7)
    const ranked = semantic?.has(item.id) ? fuse(lexical, semantic.get(item.id)) : lexical
    return [item.id, ranked.map(id => byId.get(id)).filter(Boolean)]
  }))
}

export function technicalRoleRows(requirements, resume) {
  if (!requirements.length) return new Map()
  const facts = extractEngineeringFacts(resume, { includeProvenance: true, matchTechnicalLine: matchCriterionLines(requirements) })
  const excerpts = facts.map(item => ({ id: item.id, text: item.evidence }))
  const ids = keywordCandidates(requirements.map(evidenceQuery), excerpts)
  const byId = new Map(facts.map(item => [item.id, item]))
  const candidates = new Map([...ids].map(([id, matches]) => [id, matches.map(key => byId.get(key))]))
  const hardEvidence = facts.filter(fact => fact.evidence)
  const { required, preferred } = assessTechnicalMatch({ requirements, candidates, hardEvidence,
    resumeAvailable: true, scopeComplete: true, retrieval: 'keyword' })
  return new Map([...required, ...preferred].map(row => [row.id, row]))
}

export function roleReviewEvidence(item, evidence, requested) {
  const text = evidence.text
  if (OTHER.test(text) || NOT_DONE.test(text) || isPlanOnlyTechnicalExcerpt(text)) return 'unverified'
  if (item.group !== 'duties' && !EXPERIENCE.test(item.text)) return requested
  const personal = PERSONAL.test(text) || PERSONAL.test(evidence.role)
  if (!personal || !ACTION.test(text) || TRAINING.test(text)) return 'unverified'
  const led = LEAD.test(text) || LEAD.test(evidence.role)
  if (LEAD.test(item.text) && !led || requested === 'direct' && ASSIST.test(text) && !led) return 'partial'
  return requested
}

export function capReviewStatus(item, evidence, status) {
  if (status !== 'direct') return status
  const quotes = evidence.map(row => row.text.normalize('NFKC'))
  if (PROD.test(item.text) && !quotes.some(text => PROD.test(text) && !SANDBOX.test(text))) return 'partial'
  const known = item.tech || []
  const complete = known.every(criterion => criterion.alternatives.some(alternative =>
    alternative.terms.some(term => quotes.some(quote => technicalTermPattern(term).test(quote)))))
  return complete ? status : 'partial'
}

export function exactRoleDuty(item, index) {
  const target = dutyText(item.query)
  if (target.length < 5) return null
  const evidence = index.evidence.find(row => dutyText(row.text) === target
    && roleReviewEvidence(item, row, 'direct') === 'direct'
    && capReviewStatus(item, [row], 'direct') === 'direct')
  if (!evidence || index.evidence.some(row => NOT_DONE.test(row.text) && dutyText(row.text).includes(target))) return null
  return { status: 'direct', evidence: [evidence] }
}

export function degreeGate(item, index) {
  const levels = ['大专', '本科', '硕士', '博士']
  const text = item.text.replace(/^[\s\d.、()（）-]*(?:应聘者|候选人|申请人)?[须需必须要求具备为有\s]*/, '')
    .replace(/^学历[:：]\s*/, '').replace(/[。.]$/, '')
  const target = /^(大专|本科|硕士|博士)(?:学历|学位)?(及以上|以上)?(?:学历|学位)?$/.exec(text)
  if (!target) return null
  const found = index.evidence.flatMap(record => {
    const match = /(?:^|[\s，,])(?:最高)?(?:学历|学位)\s*[:：]\s*(大专|本科|硕士|博士)(?:[\s，,。；;]|$)/.exec(record.text)
    return match && !/在读|预计|肄业|未毕业/.test(record.text) ? [{ record, value: levels.indexOf(match[1]) }] : []
  })
  if (!found.length || new Set(found.map(item => item.value)).size !== 1) return null
  const expected = levels.indexOf(target[1])
  const [{ record, value }] = found
  if (value === expected || (target[2] && value > expected)) return { status: 'direct', evidence: [record] }
  if (value < expected && /最高(?:学历|学位)/.test(record.text)) return { status: 'unmet', evidence: [record] }
  return null
}
