/** Convert explicit JD clauses into the local scorer's AND rows and OR alternatives. */
import { MAX_JD_CHARS, splitJd } from './jd.js'
import { technicalTermPattern } from './technicalMatch.js'

const TECHNOLOGIES = [
  ['Java'], ['JavaScript', 'JS'], ['TypeScript', 'TS'], ['Python'], ['Go', 'Golang', 'Go 语言', 'Go语言'],
  ['Rust'], ['Kotlin'], ['Swift'], ['C'], ['C++'], ['C#'], ['R'], ['PHP'], ['Ruby'], ['SQL'],
  ['PostgreSQL', 'Postgres'], ['MySQL'], ['Oracle', '甲骨文数据库'], ['Redis'], ['MongoDB'], ['SQLite'],
  ['Spring Boot', 'SpringBoot'], ['Spring'], ['FastAPI'], ['Django'], ['Flask'], ['Pydantic'],
  ['Node.js', 'NodeJS'], ['React', 'React.js'], ['Vue', 'Vue.js'], ['Docker'], ['Kubernetes', 'K8s'],
  ['Linux'], ['Kafka'], ['RabbitMQ'], ['Elasticsearch'], ['Git'], ['Pandas'], ['NumPy'], ['WebSocket'],
  ['LangGraph'], ['Milvus'], ['vLLM'], ['BM25'], ['BGE-M3'], ['RAG', '检索增强生成', '检索增强'],
  ['Function Calling', '工具调用', '函数调用'],
]
const TECHNOLOGY_PATTERNS = TECHNOLOGIES.flatMap(terms => terms.map(alias => {
  const match = technicalTermPattern(alias)
  return { terms, pattern: new RegExp(match.source, `${match.flags}g`) }
}))
const HARD = /必须|务必|硬性|必备|必需|必选|强制|不可缺|缺一不可|\b(?:must|required|mandatory|essential|compulsory|necessary|non-negotiable|have to|has to|need to)\b/i
const OPTIONAL = /优先|加分|可选|\b(?:preferred|bonus|optional|nice to have|a plus)\b/i
const DUTY_ACTION = /^(?:(?:必须|务必)\s*(?:使用|维护|开发|设计|负责|实施)|must\s+(?:use|maintain|develop|build|operate)\b)/i
const OR = /或者|或|\bor\b/i
const AND = /以及|并且|且|和|及|与|、|\band\b/i
const ANY = /任(?:选|意)?(?:其中)?一(?:项|种|门)?|其一|(?:中(?:的)?|其中)(?:任意)?一(?:种|项|门)|至少(?:一|1)(?:种|项|门)|\beither\b|\b(?:any|at least) one(?: of)?\b/i
const PRODUCTION = /(?:生产|线上)\s*(?:环境|使用|操作|运行|部署|上线|经验|运维|维护|排障|服务)|上线|\bproduction\b/i
const PROJECT = /项目|实操|实际(?:使用|开发|运维|运行|维护|操作|部署)|接触过|[做用]过|(?:开发|部署|运维)经验|\b(?:hands[- ]on|project|implemented|built|deploy(?:ment|ed)?|(?:practical|development|operational)\s+experience)\b/i
const KNOWLEDGE = /熟悉|熟练|掌握|精通|了解|\b(?:familiar|knowledge|proficiency|proficient)\b/i
const UNSUPPORTED = /(?:\d+|[一二三四五六七八九十]+)\s*(?:年|个月|个项目)|\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\+?\s*(?:years?|months?)\b|版本|\bversion\b|证书|认证|\bcertif\w*\b|不少于|不低于|\bat least\s+\d+\s/i
const NONTECHNICAL = /^(?:学历\s*[:：]|本科|硕士|博士|大专|学士|沟通|团队合作|团队协作|责任心|英语|能读懂英文|大学|计算机相关专业|\b(?:bachelor|master|degree|communication skills|teamwork|english fluency)\b)/i
const REQUIREMENT = /^(?:熟练|熟悉|精通|掌握|了解|具有|具备|要求|必须|\b(?:proficient|familiar|experience|must|required)\b)/i
const CONTINUATION = /^(?:且|并且|以及|同时|\band\b)\s*/i
const EXPLICIT_REQUIREMENT = /(?:^|[。！？；，;,])\s*(?:(?:必须|硬性(?:技术)?要求|必备(?:技术)?条件)\s*(?:[:：]|有|具备|掌握|熟悉)|must\s+have\b|required (?:technical )?skills\s*:)/i
const APPLICANT_HARD_PREFIX = /^(?:(?:(?:候选人|应聘者|申请人)\s*)?(?:必须|务必)\s*(?:有|具备|掌握|熟悉|精通|熟练)|(?:(?:candidates?|applicants?)\s+)?must\s+(?:have|know|be\s+(?:proficient|familiar))\b)/i
const HARD_SUFFIX = /(?:不可缺|缺一不可|是(?:硬性|必备)要求|为(?:硬性|必备)条件|\b(?:is|are)\s+(?:required|mandatory|a\s+must)(?:\s+for\s+(?:this\s+(?:role|position)|applicants?|candidates?))?)\s*$/i
const EXPERIENCE_WAIVER = /^(?:不要求|无需)\s*(.+)$|^(.+?)(?:\s*(?:不作(?:为)?硬性要求|不作要求)|\s+(?:(?:is|are)\s+)?not\s+(?:required|mandatory))$|^no\s+(?:prior\s+)?(.+?)\s+(?:(?:is|are)\s+)?required$/i
const WAIVER_QUALIFIER = /^(?:除非|但|不过|例外|仅限|只限|如果|若|对于|针对|\b(?:unless|except|but|however|provided|if|only|for|this exception)\b)|除外|\bexcepted\b/i
const BULLET = /^\s*(?:[-*+•]\s*|\d+[.)、]\s*)/
const EXPERIENCE_PREFIX = /^(?:具备|拥有|有|熟练使用|熟练掌握|熟悉|掌握|精通)\s*/
const TECHNICAL_SCOPING = /编程|框架|技术(?:能力|技能|经验)|\b(?:programming|frameworks?|technical skills?)\b/i
const UNLISTED_STACK_EXPERIENCE = /^[a-z][\w.+#/-]*\s*(?:(?:项目|实操|生产|部署|编程)经验|\b(?:programming|production deployment)\s+experience\b)/i
const ENGLISH_CUES = /^(?:a|an|the|of|with|at|to|in|for|as|have|has|having|need|must|required|mandatory|essential|compulsory|necessary|non-negotiable|preferred|bonus|optional|nice|plus|either|any|least|one|familiar|familiarity|proficiency|proficient|knowledge|understanding|experience|professional|practical|hands-on|hands|on|using|use|and|or|working|worked|work|development|develop|developing|project|projects|production|deployment|deploy|deployed|systems|system|operating|operations|operational|skills|skill|maintenance|maintain|build|built|implement|implemented|operation|level|strong|also)$/i
const CHINESE_CUES = /必须|务必|硬性|必备|强制|不可缺|缺一不可|需要|需|熟练|熟悉|掌握|精通|了解|具有|具备|有|能够|能|使用|实际|工具|语言|框架|技术|项目|经验|实操|开发|部署|运维|上线|生产环境|生产|线上服务|线上|维护|运行|实现|具|优先|加分|可选|者|其中|任选|任意|任一|任|至少|一种|一项|一门|其一|一|可|为|中|过|选|的|及|或/g
const CAPABILITIES = [
  { when: /部署|\bdeploy(?:ment|ed)?\b/i, actions: ['部署', 'deployed', '上线', 'launched'] },
  { when: /缓存|\bcach(?:e|ing|ed)\b/i, actions: ['缓存', 'cached', 'caching'] },
  { when: /校验|\bvalidat(?:e|ion|ed)\b/i, actions: ['校验', '验证', 'validated'], qualifiers: [[/请求|\brequests?\b/i, ['请求', 'request', 'requests']]] },
  { when: /租约.*恢复|恢复.*租约|\brecover\w*\b.*\bleases?\b/i, terms: ['租约', 'lease', 'leases'], actions: ['恢复', 'recovered'],
    qualifiers: [[/失效|过期|\bexpired\b/i, ['失效', '过期', 'expired']]] },
]

function outsideParens(text) {
  let level = 0, result = ''
  for (const char of text) {
    if (char === '(') level++
    if (char === ')' && level === 0) return null
    result += level || char === ')' ? ' '.repeat(char.length) : char
    if (char === ')') level--
  }
  return level ? null : result
}

function splitOutside(text, separator) {
  const outside = outsideParens(text)
  if (outside === null) return null
  const parts = []
  let start = 0
  for (const match of outside.matchAll(new RegExp(separator.source, 'gi'))) {
    parts.push(text.slice(start, match.index).trim())
    start = match.index + match[0].length
  }
  parts.push(text.slice(start).trim())
  return parts
}

function names(text) {
  const hits = TECHNOLOGY_PATTERNS.flatMap(({ terms, pattern }) => [...text.matchAll(pattern)]
    .map(match => ({ terms, start: match.index, end: match.index + match[0].length })))
    .sort((a, b) => a.start - b.start || b.end - a.end)
  const distinct = []
  for (const hit of hits) {
    if (!distinct.length || hit.start >= distinct.at(-1).end) distinct.push(hit)
  }
  return distinct
}

function parseOption(text, depth) {
  const matches = names(text)
  const known = [...new Set(matches.map(hit => hit.terms))]
  const capability = CAPABILITIES.filter(rule => rule.when.test(text))
  if (capability.length > 1 || known.length > 1) return null
  const rule = capability[0]
  const terms = known[0] || rule?.terms
  if (!terms) return null
  let remainder = text
  for (const hit of [...matches].reverse()) remainder = `${remainder.slice(0, hit.start)} ${remainder.slice(hit.end)}`
  if (rule) {
    remainder = rule.terms ? remainder.replace(/(?:任务|租约|恢复|失效|过期)|\b(?:expired|jobs?|leases?|recover\w*)\b/gi, '')
      : remainder.replace(rule.when, '').replace(/\brequests?\b|请求/gi, '')
  }
  if (/\d/.test(remainder.replace(/(?:至少|任选)\s*1\s*(?:种|项|门)/g, ''))) return null
  if (remainder.match(/[a-z][a-z0-9-]*/gi)?.some(word => !ENGLISH_CUES.test(word))) return null
  if (/\p{Script=Han}/u.test(remainder.replace(CHINESE_CUES, ''))) return null
  return { terms, depth, ...(rule?.actions ? { actions: rule.actions } : {}),
    ...(rule?.qualifiers ? { qualifiers: rule.qualifiers.filter(([pattern]) => pattern.test(text)).map(([, aliases]) => aliases) } : {}) }
}

function isExplicitExperienceWaiver(clause) {
  const match = EXPERIENCE_WAIVER.exec(clause.replace(/\.$/, '').trim())
  const subject = (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim()
  if (!PROJECT.test(subject) || [HARD, OPTIONAL, UNSUPPORTED, AND, OR, ANY, KNOWLEDGE].some(pattern => pattern.test(subject))) return false
  const [technology, extra] = names(subject)
  if (!technology || extra) return false
  const remainder = `${subject.slice(0, technology.start)} ${subject.slice(technology.end)}`
  return /^[\p{L}\s]+$/u.test(remainder.replace(/\bhands-on\b/gi, 'hands on')) &&
    parseOption(subject, 'project') !== null
}

function hasNeighboringWaiverQualifier(previous = '', next = '') {
  const before = previous.normalize('NFKC').replace(BULLET, '')
  const after = next.normalize('NFKC').replace(BULLET, '')
  return /(?::|者[。.、,;]?)\s*$/.test(before) || WAIVER_QUALIFIER.test(before) || WAIVER_QUALIFIER.test(after)
}

function parseExpression(text, section) {
  // Parentheses may enclose one alias or an explicitly grouped choice. More complex text stays unresolved.
  const choices = splitOutside(text, OR)
  const conjunctions = splitOutside(text, AND)
  if (!choices || !conjunctions || /\//.test(text) || (choices.length > 1 && conjunctions.length > 1 && !ANY.test(text))) return null
  const groups = choices.length > 1 || ANY.test(text) ? [splitOutside(text, /或者|或|、|\bor\b/)]
    : conjunctions.map(part => {
      const unwrapped = part.replace(/\(([^()]*)\)/g, '$1')
      const grouped = splitOutside(unwrapped, OR)
      return grouped?.length > 1 ? grouped : [part]
    })
  const explicitDepth = value => PRODUCTION.test(value) ? 'production' : PROJECT.test(value) ? 'project' : KNOWLEDGE.test(value) ? 'knowledge' : ''
  const depth = explicitDepth(text) || (section === 'duties' ? 'project' : 'knowledge')
  return groups.map(group => group.map(part => parseOption(part, explicitDepth(part) || depth)))
}

function alternativeKey({ terms, depth, actions = [], qualifiers = [] }) {
  return JSON.stringify([terms[0], depth, actions, qualifiers])
}

function canonicalKey(alternatives) {
  return JSON.stringify(alternatives.map(alternativeKey).sort())
}

function hasHardRequirementInIgnoredSection(source) {
  const text = source.normalize('NFKC')
  if (EXPLICIT_REQUIREMENT.test(text)) return true
  const clauses = splitOutside(text, /[。！？；，;,!?]|\.(?=\s|$)/) ?? []
  return clauses.some(clause => {
    const describesExperience = PROJECT.test(clause) || PRODUCTION.test(clause)
    if (APPLICANT_HARD_PREFIX.test(clause) && (describesExperience || TECHNICAL_SCOPING.test(clause) || names(clause).length)) return true
    const requirement = clause.replace(HARD_SUFFIX, '').trim()
    if (requirement === clause) return false
    const experience = requirement.replace(EXPERIENCE_PREFIX, '')
    if (names(experience)[0]?.start !== 0) return UNLISTED_STACK_EXPERIENCE.test(experience)
    // Versions, time limits and mixed stacks can be hard conditions even when they cannot be scored.
    return describesExperience || UNSUPPORTED.test(requirement) || parseExpression(requirement, 'requirements')?.every(group => group.every(Boolean)) === true
  })
}

export function parseTechnicalRequirements(jd, { truncated = false, limit = MAX_JD_CHARS } = {}) {
  const raw = String(jd ?? '').trim()
  const cut = raw.length > limit
  const text = cut ? raw.slice(0, Math.max(0, raw.lastIndexOf('\n', limit - 1))) : raw
  const { sections, hardLines } = splitJd(text, { cleanNoise: true, forTechnicalMatching: true })
  const records = new Map()
  const unresolved = ['background', 'benefits'].flatMap(section => sections[section].filter(hasHardRequirementInIgnoredSection)
    .map(line => ({ text: line, section, hard: true, reason: 'hard-in-ignored-section' })))

  for (const section of ['requirements', 'preferred', 'duties', 'other']) {
    const lines = sections[section]
    for (const [index, source] of lines.entries()) {
      const normalized = source.normalize('NFKC').replace(BULLET, '')
      const hardHeading = section === 'requirements' && hardLines.has(source)
      const parts = splitOutside(normalized, /[。；;,，]/)
      if (!parts || /(?:[,、或及且]|\b(?:and|or))\s*$/i.test(normalized) || CONTINUATION.test(normalized) || parts.slice(1).some(part => /^(?:或|or\b)/i.test(part))) {
        unresolved.push({ text: source, section, hard: hardHeading || HARD.test(normalized), reason: 'unclear-grouping' })
        continue
      }
      const clauses = parts.filter(Boolean)
      // A neighboring qualifier may limit the waiver to a subset of applicants.
      if (clauses.length === 1 && isExplicitExperienceWaiver(clauses[0]) &&
          !hasNeighboringWaiverQualifier(lines[index - 1], lines[index + 1])) continue
      let previousHard = false
      for (const part of clauses) {
        const continuation = CONTINUATION.test(part)
        const clause = part.replace(CONTINUATION, '')
        if (NONTECHNICAL.test(clause) && !HARD.test(clause) && !/(?:且|或|并且|\band\b|\bor\b)/i.test(clause) && names(clause).length === 0) continue
        const preferred = OPTIONAL.test(clause)
        const explicitHard = HARD.test(clause) && (section !== 'duties' || !DUTY_ACTION.test(clause))
        const hard = explicitHard || (hardHeading && !preferred) || (continuation && previousHard && !preferred)
        const uncertainHardScope = previousHard && !preferred && !hard
        previousHard = hard
        const kind = hard ? 'requirements' : section === 'duties' ? 'duties'
          : preferred || section === 'preferred' ? 'preferred'
            : section === 'other' && REQUIREMENT.test(clause) ? 'requirements' : section
        const groups = UNSUPPORTED.test(clause) || uncertainHardScope || (hard && (preferred || section === 'preferred')) ? null : parseExpression(clause, kind)
        const unconfirmed = !groups || groups.some(group => group.some(option => !option))
        const unclearPreference = section === 'requirements' && kind === 'preferred' &&
          ((unconfirmed && !OPTIONAL.test(outsideParens(clause) || '')) || (REQUIREMENT.test(clause) && groups?.length > 1))
        if (unconfirmed || unclearPreference || kind === 'other') {
          unresolved.push({ text: source, section: unclearPreference ? 'requirements' : kind, hard, reason: 'unconfirmed-clause' })
          continue
        }
        for (const group of groups) {
          const alternatives = [...new Map(group.map(option => [alternativeKey(option), option])).values()]
          const key = `${kind}:${canonicalKey(alternatives)}`
          const prior = records.get(key)
          if (prior) {
            prior.hard ||= hard && kind === 'requirements'
            if (!prior.sources.includes(source)) prior.sources.push(source)
            continue
          }
          const depthLabel = { production: '生产环境', project: '项目实操', knowledge: '技能' }
          const queryText = clauses.length === 1 && groups.length === 1 ? source
            : alternatives.map(item => [item.terms[0], depthLabel[item.depth], item.actions?.[0], ...((item.qualifiers || []).map(group => group[0]))].filter(Boolean).join(' ')).join(' / ')
          records.set(key, { id: `technical-${records.size + 1}`, text: source, sources: [source], queryText,
            section: kind, hard: hard && kind === 'requirements', alternatives })
        }
      }
    }
  }
  return { requirements: [...records.values()], unresolved, truncated: cut || truncated,
    scopeComplete: !(cut || truncated || unresolved.some(item => item.hard || ['requirements', 'other'].includes(item.section))) }
}
