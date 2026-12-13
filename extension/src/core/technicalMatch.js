/** Evaluate structured JD criteria against ranked original resume excerpts. */
const DEPTHS = ['knowledge', 'project', 'production']
const RETRIEVAL_MODES = ['keyword', 'sparse', 'dense', 'hybrid']
const SECTIONS = ['requirements', 'preferred', 'duties']
const STATES = ['direct', 'partial', 'missing', 'unmet', 'unverified']
const ROLE = /^(?:我(?![们司方校组])|本人)?\s*(独立负责|参与|协助|主导|牵头|负责)/
const PROJECT_ROLE = /^(?:项目|后端|前端)?(?:开发|实现|维护|运维)?[。.]?$/
const SELF = /^(?:我(?![们司方校组])|本人|i\b)/i
const OTHER_OWNER = /(?:由|交给)(?:同事|他人|其他成员|\p{Script=Han}{0,8}(?:团队|组))(?![装建成织合件])|(?:同事|他人|团队|其他成员|我们|我司|我方|公司|^\p{Script=Han}{1,8}组)[^。；，]{0,48}(?:通过|使用|负责|开发|实现|部署|上线)|\b(?:team|company|coworkers?|colleagues?|we)\b/iu
const OWNER_FOLLOWUP = /^(?:实际|具体|部署工作|实施工作|上线工作|该部署)\s*(?:均|都)?(?:由|交给)/
const STUDY = /仅了解|只了解|了解基础|学习过|尚在学习|只会基础|\b(?:only (?:familiar|studied)|studied the basics|learning|aware of)\b/i
const SKILL = /^(?:(?:我(?!们)|本人)\s*)?(?:熟悉|了解|掌握|学习|技能|技术栈)|\b(?:familiar with|knowledge of|experience with|skills?)\b/i
const FUTURE_TIME = /明[天日]|后天|下(?:个)?(?:周|月|季度)|近期|稍后|未来/
const CHECKPOINT = /回归测试|联调|测试|压测|预演|演练|验收|验证|审批|检查/
const CHECKPOINT_OUTCOME = String.raw`(?:${CHECKPOINT.source})(?:通过|完成|结束)`
const PENDING_CHECKPOINT = String.raw`(?:等(?:待)?|待)\s*${CHECKPOINT_OUTCOME}`
const PLANNED_CHECKPOINT = String.raw`(?:(?:完成|通过)\s*(?:下一轮|一轮)?\s*(?:${CHECKPOINT.source})|${PENDING_CHECKPOINT}|${CHECKPOINT_OUTCOME})`
const INTENT_PREFIX = String.raw`(?:准备(?:好)?|预计|计划|打算|希望|(?<!模)拟)\s*(?:(?:于|仅?在)?(?:${FUTURE_TIME.source})\s*)?(?:先\s*)?(?:正式\s*)?`
const PLANNED_ACTION = new RegExp(`${INTENT_PREFIX}(?:将|把|在|于|使用|用(?!法|户|途)|部署|开发|实现|上线|发布)`)
const INTENT = new RegExp(String.raw`${PLANNED_ACTION.source}|计划|打算|希望|筹备|可用于|设计方案|部署方案|待上线|\b(?:planned to|planning to|intend to|would use|interested in|proposal|to be deployed)\b`, 'i')
const CLAUSE_BOUNDARY = /[。！？；;，,]|\.(?=\s|$)|但是|但|并(?:且)?(?=将|使用|采用|通过|负责|用|在|部署|实现|接入|开发)|\b(?:but|however|whereas|and(?=\s+(?:i\b|used|deployed|maintained|implemented)))\b/i
const CHINESE_CONTINUATION = /随后|然后|接着|之后|以后|后|并且?|再/
const CHINESE_PERSONAL_SUBJECT = /本人|我(?![们司方校组])/
const SCHEDULED_TIME = `(?:${FUTURE_TIME.source}|明年)`
// 将 can introduce an object modified by prior work, e.g. 将在生产环境部署过两次的 Redis 重新部署到生产环境.
const DEPLOYED_OBJECT = String.raw`(?:过|并[^。；，,]{0,24}过|(?:好|完成)?后)[^。；，,]{0,24}的[^。；，,并且和及]{1,64}(?:部署|上线|发布)(?:到|至|在|于)`
const RELATIVE_DEPLOYED_OBJECT = String.raw`的[^。；，,并且把将]{1,64}(?:部署|上线|发布)(?:到|至|在|于)\s*(?:正式)?(?:生产环境|线上(?:环境|服务))`
const IN_PRODUCTION = String.raw`在\s*(?:正式)?(?:生产环境|线上(?:环境|服务))(?:中)?\s*`
// A deployment inside the object does not set the tense of a separate main deployment.
const FORMAL_PRODUCTION_LOCATION = String.raw`正式\s*${IN_PRODUCTION}(?!(?:部署|上线|发布)(?:一段时间|完成|完毕|了[^。；，,并且]{0,24})?${RELATIVE_DEPLOYED_OBJECT})`
// In 将把 Redis 部署, 把 introduces the object of a future action. Keep words such as 把手边 and 把关 intact.
const FUTURE_WITH_DISPOSAL = String.raw`(?:会\s*)?(?:(?:正式|亲自)\s*)*把(?!守|握|持|控(?!制)|关|手(?!工)|柄|玩|戏|字句|脉)`
const UNDATED_DEPLOYMENT_PLAN = String.raw`将\s*(?:${FUTURE_WITH_DISPOSAL}|会\s*(?:把|将|部署|上线|发布)|(?:会\s*)?(?:${FORMAL_PRODUCTION_LOCATION}|${IN_PRODUCTION})(?:把|将|(?:部署|上线|发布)(?!过的|${DEPLOYED_OBJECT})))`
// A weekday alone can describe when completed work happened. Require an explicit future action.
const WEEKDAY = String.raw`(?:本|这|下)?(?:周|星期|礼拜)\s*[一二三四五六日天1-7](?!\d)(?:\s*(?:早上|上午|中午|下午|傍晚|晚上|夜间|早|晚))?`
const COMPLETE_DEPLOYMENT = String.raw`完成(?!了|过)\s*[^。；，,的后并且将把]{0,48}?(?:的\s*)?(?:生产(?:环境)?\s*)?(?:部署|上线|发布)(?!\s*的|[^。；，,的并且把将]{0,24}${RELATIVE_DEPLOYED_OBJECT})`
const WEEKDAY_ACTION = String.raw`(?:(?:正式|亲自)\s*)*(?:${IN_PRODUCTION})?(?:把(?!守|握|持|控|关)|将|${COMPLETE_DEPLOYMENT}|(?:部署|上线|发布)(?!过的|完成的|${DEPLOYED_OBJECT}|(?:一段时间)?${RELATIVE_DEPLOYED_OBJECT}))`
const WEEKDAY_PLAN = String.raw`(?:(?:将(?:会)?|会)\s*(?:在|于)\s*${WEEKDAY}|(?:在|于)?\s*${WEEKDAY}\s*(?:(?:将\s*)?会|将\s*(?=把|${COMPLETE_DEPLOYMENT})))\s*(?:${WEEKDAY_ACTION}|$)`
const PLAN_START = String.raw`(?:${UNDATED_DEPLOYMENT_PLAN}|${WEEKDAY_PLAN}|(?:将|会)\s*(?:(?:于|在)\s*)?${SCHEDULED_TIME}|${SCHEDULED_TIME}\s*(?:将|会)|${PENDING_CHECKPOINT}|${INTENT_PREFIX}${PLANNED_CHECKPOINT})`
// Future dates and checkpoints can describe the deployed object instead of the deployment.
const PLANNED_CLAUSE = new RegExp(String.raw`^(?:(?:${CHINESE_CONTINUATION.source})\s*)?(?:(?:${CHINESE_PERSONAL_SUBJECT.source})\s*)?${PLAN_START}`)
const COMPLETED_PERSONAL_ACTION = String.raw`(?:(?:实际(?:上)?|事实上)\s*(?:(?:${CHINESE_PERSONAL_SUBJECT.source})\s*)?|(?:${CHINESE_PERSONAL_SUBJECT.source})\s*)已(?:经)?\s*(?:将|把|在|部署|上线|发布)`
const PLAN_BOUNDARY = String.raw`(?:${CHINESE_CONTINUATION.source})(?=\s*(?:(?:(?:${CHINESE_PERSONAL_SUBJECT.source})\s*)?(?:${PLANNED_ACTION.source}|${PLAN_START})|${COMPLETED_PERSONAL_ACTION}))|(?:之前|前)(?=\s*${COMPLETED_PERSONAL_ACTION})`
const EVIDENCE_BOUNDARY = new RegExp(`(${CLAUSE_BOUNDARY.source}|${PLAN_BOUNDARY})`, 'i')
const PLAN_CONTINUATION = new RegExp(`^(?:[，,]|${CHINESE_CONTINUATION.source}|之前|前)$`)
const COMPLETED_CLAUSE = new RegExp(String.raw`^(?:(?:${CHINESE_CONTINUATION.source})\s*)?${COMPLETED_PERSONAL_ACTION}`)
// A deployment can modify a noun. Keep an inherited plan unless the new action is clear.
const DEPLOYMENT_MODIFIER = /(?:部署|上线|发布)(?!了)[^并且和及]{0,64}的/
const ACTION = /(?:使用|接入|实现|校验|部署|开发|配置|上线|接收|输出|构建|缓存|恢复|处理|持久化|排障)|\b(?:used|built|implemented|deployed|developed|integrated|configured|launched|operated|validated|maintained)\b/i
const DEPLOYMENT = /部署|上线|\b(?:deploy(?:ed|ing|ment)?|launch(?:ed|ing)?|releas(?:e|ed|ing))\b/i
const PRODUCTION = /生产(?:环境|部署)|线上(?:环境|服务)|上线|\b(?:production|live systems?)\b/i
const PRODUCTION_ACTION = /(?:部署|上线|发布)(?:到|至|在|于)\s*(?:正式)?(?:生产环境|线上(?:环境|服务))|在(?:正式)?(?:生产环境|线上(?:环境|服务))(?:中)?\s*(?:已|实际)?(?:部署|上线|运行|运维|维护|排障)|(?:已|成功)(?:正式)?上线(?=了|并|后|$)|^(?:i\s+(?:(?:have|successfully|personally)\s+)*)?(?:deployed|released|launched|operated|ran|maintained)\b[^.;,]{0,90}\b(?:to|in|on)\s+(?:the\s+)?(?:production|live systems?)\b/i
const ACTION_SEQUENCE = /随后|然后|接着|之[前后]|以[前后]|[前后再](?=\s*(?:本人|我(?![们司方校组]))?\s*(?:(?:才|再|就|成功|最终|实际|正式)\s*)*(?:将|把|在|由|使用|利用|通过|用|部署|上线|发布|开发|实现|配置|维护|验证|为|进行|执行|\p{Script=Han}{1,4}(?:某|工|老师)(?=在|将|把|部署)))|\b(?:before|after|while|(?:and\s+)?then)\b/iu
const DOCUMENT_MODIFIER = /操作|部署|上线|发布|运维|实施|故障排查|回滚|流程/
const DOCUMENT = String.raw`(?:SOP\b|(?:${DOCUMENT_MODIFIER.source})?(?:手册|指南|文档)|(?:${DOCUMENT_MODIFIER.source})说明)`
const DOCUMENTATION = new RegExp(String.raw`(?:部署|上线|发布)[^并且和及]{0,64}?(?:的|(?<=[a-z0-9]|生产环境|线上环境))\s*${DOCUMENT}`, 'i')
const DOCUMENT_REFERENCE = new RegExp(String.raw`(?:根据|按照|参照|依据)[^并且和及]{0,32}?${DOCUMENTATION.source}(?=\s*(?:将|把|在|部署|上线|发布))`, 'i')
const DOCUMENT_ACTION = /核对|编写|撰写|编制|更新|审阅|整理|复核|阅读|校对|查阅|完善|修改|补充|完成|提交/
const PRODUCTION_SEQUENCE = new RegExp(String.raw`${ACTION_SEQUENCE.source}|(?:以及|并且?|且|和|后|再)(?=\s*(?:${CHINESE_PERSONAL_SUBJECT.source})?\s*(?:(?:已(?:经)?|再|又)\s*){0,2}(?:${DOCUMENT_ACTION.source})[^并且和及]{0,80}${DOCUMENT})`, ACTION_SEQUENCE.flags)
const IMPLIED_ACTOR_ACTION = /^(?:(?:才|再|就|成功|最终|实际|正式|已)\s*)*(?:将|把|在|使用|利用|通过|用|部署|上线|发布|\b(?:deployed|released|launched|operated|ran|maintained)\b)/i
const SCOPE_CORRECTION = /^(?:实际|事实上|仅在|只在|\b(?:actually|in fact|only)\b)/i
const SCOPE_LIMITER = /实际|仅在|只在|\b(?:only|actually|in fact)\b/i
const DEPLOYMENT_REFERENCE = /它|(?:该|本次)(?:部署|上线|服务|实例)|\b(?:it|(?:the|this|that) (?:deployment|rollout|release|service|system|instance))\b/i
const RUNTIME_SCOPE = /运行|运维|发布|\b(?:ran|run(?:s|ning)?|operat(?:e[ds]?|ing|ion)|rollout|(?:was|is) (?:(?:actually|only) )*(?:in|on))\b/i
const SANDBOX = /测试环境|预发环境|开发环境|模拟|演练|仿真|\b(?:staging|sandbox|simulation|mock|test environment)\b/i
const OTHER_ENVIRONMENT = /(?:在|到|至|于)(?:测试|预发|开发)环境|非生产环境|生产环境以外|\b(?:(?:to|in|on) (?:the )?(?:staging|sandbox|test environment|development environment)|outside (?:of )?(?:the )?production(?: environment)?)\b/gi
const TRAINING = /课堂|培训|练习|实验课|\b(?:training exercise|tutorial|classroom|practice exercise)\b/i
const CHINESE_NEGATION = /(?:尚未|从未|未(?:曾|能)?|从?没(?:有|能)?)(?:曾|实际|直接)?/
const ENGLISH_NEGATION = /\b(?:never|(?:did|have|had)(?: not|n['’]t))\b/i
const AMBIGUOUS_ENGLISH_NEGATION = new RegExp(String.raw`${ENGLISH_NEGATION.source} (?:just|only|merely)\b`, 'i')
const CHINESE_DENIAL = new RegExp(String.raw`${CHINESE_NEGATION.source}(?:在|将|把|使用|用(?!法|处|户|意|途|量)|通过|采用|利用|参与|部署|接触|做过|开发|实现|上线|负责|具备)|尚未|从未|未(?:曾|直接|实际)|没有[^。；，]{0,18}(?:经验|用过|使用|接触|部署|实践|参与)|不(?:具备|熟悉|掌握|曾|会)(?!仅)|无(?:项目|实操|生产|相关)[^。；，]{0,12}经验`)
const ENGLISH_DENIAL = /\b(?:no (?:project|production|hands-on|experience)|not familiar with)\b|\bno\b[^.;,]{0,40}\b(?:(?:project|production|hands-on|practical)\s+)?experience\b/i
const CHINESE_IMPLICIT_DENIAL = new RegExp(String.raw`^(?:我|本人)?${CHINESE_NEGATION.source}(?:在项目中|在(?:正式)?生产环境(?:中)?)?(?:使用|用|部署|实践|做|上线)(?:过|到生产环境|在生产环境中)?$`)
const ENGLISH_IMPLICIT_DENIAL = new RegExp(String.raw`^(?:i )?${ENGLISH_NEGATION.source} (?:yet )?(?:used? it|deploy(?:ed)? it|work(?:ed)? with it)(?: (?:(?:to|in|on) (?:the )?(?:production(?: environment)?|live systems?)|(?:in|on) (?:a|the|any) project))?(?: yet)?$`, 'i')
const hasDenial = clause => CHINESE_DENIAL.test(clause) || ENGLISH_NEGATION.test(clause) || ENGLISH_DENIAL.test(clause)
const hasImplicitDenial = clause => CHINESE_IMPLICIT_DENIAL.test(clause) || ENGLISH_IMPLICIT_DENIAL.test(clause)

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
function normalize(text) {
  return text.normalize('NFKC')
    .replace(/(?<=[a-z0-9])[ \t]*\r?\n[ \t]*(?=[a-z0-9])/gi, ' ')
    .replace(/[ \t]*\r?\n[ \t]*/g, '')
    .replace(/\s+/g, ' ').trim()
}

export function technicalTermPattern(value) {
  const text = normalize(value)
  const left = /^[a-z0-9_.+#-]/i.test(text) ? '(?<![A-Za-z0-9_+#-])(?<![A-Za-z0-9]\\.)' : ''
  const right = /[a-z0-9_.+#-]$/i.test(text) ? '(?![A-Za-z0-9_+#-]|\\.[A-Za-z0-9])' : ''
  // Short language names can be ordinary English words or single letters.
  const short = { go: 'Go', r: 'R', c: 'C' }[text.toLowerCase()]
  if (typeof short === 'string') return new RegExp(`${left}${short}${right}`)
  return new RegExp(`${left}${escape(text)}${right}`, 'i')
}

const isTermList = values => Array.isArray(values) && values.length > 0 && values.every(value => typeof value === 'string' && value.trim())
function compile(alternative) {
  const { terms, depth, actions, qualifiers = [] } = alternative ?? {}
  if (!DEPTHS.includes(depth) || !isTermList(terms) || (actions !== undefined && !isTermList(actions)) ||
      !Array.isArray(qualifiers) || !qualifiers.every(isTermList)) return null
  return { depth, terms: terms.map(technicalTermPattern), actions: actions?.map(technicalTermPattern), qualifiers: qualifiers.map(group => group.map(technicalTermPattern)) }
}

function evidenceRecord(fact, role, excerpt) {
  return { id: fact.id, quote: fact.evidence, excerpt, project: fact.source === 'project' ? fact.project : '', source: fact.source, role,
    roleEvidence: fact.roleEvidence || '', strength: fact.strength }
}

function matchesActionScope(text, actions, qualifiers) {
  return (!actions || actions.some(action => action.test(text))) &&
    qualifiers.every(group => group.some(term => term.test(text)))
}

function limitsProductionScope(step, terms) {
  if (!SANDBOX.test(step)) return false
  if (SCOPE_CORRECTION.test(step)) return true
  return SCOPE_LIMITER.test(step) && (DEPLOYMENT.test(step) || RUNTIME_SCOPE.test(step)) &&
    (DEPLOYMENT_REFERENCE.test(step) || terms.some(term => term.test(step)))
}

function productionExcerpt(quote, clause, terms, actions, qualifiers) {
  const steps = clause.split(PRODUCTION_SEQUENCE).map(part => part.trim())
  // Preserve explicit corrections outside this action, including punctuation-separated notes.
  if (SANDBOX.test(normalize(quote).replace(clause, '')) ||
      steps.some(step => limitsProductionScope(step, terms))) return undefined

  return steps.find((step, index) => {
    // Later actions may name another person. Carry the role only across an explicit
    // first-person phrase or a continuation that starts with the action itself.
    const ownAction = index === 0 || SELF.test(step) || ROLE.test(step) || IMPLIED_ACTOR_ACTION.test(step)
    // A guide can give context for a distinct action without supplying its technology or scope.
    const action = step.replace(DOCUMENT_REFERENCE, '')
    return ownAction && !SANDBOX.test(step) && !DOCUMENTATION.test(action) && PRODUCTION_ACTION.test(action) &&
      terms.some(term => term.test(action)) && matchesActionScope(action, actions, qualifiers)
  })
}

function judgeExcerpt(fact, { depth, terms, actions, qualifiers }, clause, following, planned) {
  if (!terms.some(term => term.test(clause))) return null
  const declaredRole = normalize(fact.roleEvidence || '').replace(/^[^:]*:\s*/, '')
  const declaredRoleMatch = ROLE.exec(declaredRole)
  const inlineRole = ROLE.exec(clause)?.[1]
  const contextualRole = declaredRoleMatch && PROJECT_ROLE.test(declaredRole.slice(declaredRoleMatch[0].length).trim()) ? declaredRoleMatch[1] : ''
  const otherOwner = OTHER_OWNER.test(clause) || (OWNER_FOLLOWUP.test(following || '') && OTHER_OWNER.test(following))
  const role = otherOwner ? '未明确' : inlineRole || (SELF.test(clause) ? '本人' : contextualRole || '未明确')
  const result = (status, reason, excerpt = clause) => ({ status, reason, evidence: evidenceRecord(fact, role, excerpt) })
  if (otherOwner) return result('unverified', 'other-owner')
  if (AMBIGUOUS_ENGLISH_NEGATION.test(clause)) return result('unverified', 'denial-only')
  const clauseDenied = hasDenial(clause)
  const implicitDenial = following && hasImplicitDenial(following)
  const denial = clauseDenied ? clause : implicitDenial ? following : ''
  const broaderDenial = denial.replace(OTHER_ENVIRONMENT, '')
  const limitedToAnotherEnvironment = broaderDenial !== denial && !PRODUCTION.test(broaderDenial)
  const deniesProject = depth === 'project' && !PRODUCTION.test(denial) &&
    (!DEPLOYMENT.test(denial) || actions?.some(action => action.test(denial)))
  if (denial && !limitedToAnotherEnvironment && (depth === 'production' || deniesProject || /不熟悉|不掌握|不会|not familiar with/i.test(denial))) {
    return result('unmet', 'explicit-denial')
  }
  if (clauseDenied) return result('unverified', 'denial-only')
  if (planned) return result('unverified', 'planned-work')

  const projectAction = fact.source === 'project' && !!fact.project && !SKILL.test(clause) && !STUDY.test(clause) && !TRAINING.test(clause) && ACTION.test(clause)
  const personalProject = projectAction && role !== '未明确'
  const skill = SKILL.test(clause) || STUDY.test(clause) || (fact.source === 'skills' && fact.strength === 'listed')
  const withinActionScope = matchesActionScope(clause, actions, qualifiers)
  if (depth === 'knowledge' && (personalProject || (skill && !STUDY.test(clause))) && withinActionScope) {
    return result('direct', 'knowledge-supported')
  }
  if (personalProject && withinActionScope) {
    if (depth === 'project') return result('direct', 'project-supported')
    if (depth === 'production' && !denial) {
      const deployment = productionExcerpt(fact.evidence, clause, terms, actions, qualifiers)
      if (deployment) return result('direct', 'production-supported', deployment)
    }
  }
  if (skill || personalProject) return result('partial', 'depth-or-action-gap')
  return result('unverified', projectAction ? 'unclear-personal-role' : 'mention-only')
}

function evidenceClauses(text) {
  const parts = normalize(text).split(EVIDENCE_BOUNDARY)
  const clauses = []
  let planned = false
  // A comma or conjunction can join two planned steps, even when the first names a different stack.
  for (let index = 0; index < parts.length; index += 2) {
    const clause = parts[index].trim()
    planned = planned && PLAN_CONTINUATION.test(parts[index - 1])
    if (!clause) continue
    const completed = COMPLETED_CLAUSE.test(clause) && !DEPLOYMENT_MODIFIER.test(clause)
    planned = PLANNED_ACTION.test(clause) || PLANNED_CLAUSE.test(clause) || (planned && !completed)
    clauses.push({ clause, planned: planned || INTENT.test(clause) })
  }
  return clauses
}

export function isPlanOnlyTechnicalExcerpt(text) {
  const clauses = evidenceClauses(text)
  return clauses.length > 0 && clauses.every(({ clause, planned }) => planned && !hasDenial(clause) && !hasImplicitDenial(clause))
}

function judgeEvidence(alternative, facts) {
  return facts.flatMap(fact => {
    const clauses = evidenceClauses(fact.evidence)
    return clauses.map(({ clause, planned }, index) => judgeExcerpt(fact, alternative, clause, clauses[index + 1]?.clause, planned)).filter(Boolean)
  })
}

function judgeAlternative(alternative, facts, hardEvidence) {
  const results = judgeEvidence(alternative, facts)
  const direct = results.find(result => result.status === 'direct')
  // Scan exact hard-condition quotes outside the ranking for adverse evidence.
  // A positive hit outside top K can establish a conflict with a denial, but earns no credit.
  const hardChecks = judgeEvidence(alternative, hardEvidence)
  const unmet = results.find(result => result.status === 'unmet') ?? hardChecks.find(result => result.status === 'unmet')
  const contradiction = unmet && (direct ?? hardChecks.find(result => result.status === 'direct'))
  if (contradiction) return { status: 'unverified', reason: 'conflicting-evidence', evidence: [contradiction.evidence, unmet.evidence] }
  const best = direct || unmet || results.find(result => result.status === 'partial') || results[0]
  return best ? { ...best, evidence: [best.evidence] } : { status: 'missing', reason: 'no-matching-excerpt', evidence: [] }
}

function judgeRequirement(requirement, facts, hardEvidence) {
  const alternatives = Array.isArray(requirement.alternatives) ? requirement.alternatives.map(compile) : []
  if (alternatives.length === 0 || alternatives.some(alternative => !alternative)) {
    return { status: 'unverified', reason: 'ambiguous-criterion', evidence: [] }
  }
  if (!Array.isArray(facts)) return { status: 'unverified', reason: 'retrieval-incomplete', evidence: [] }
  const results = alternatives.map(alternative => judgeAlternative(alternative, facts, requirement.section === 'requirements' && requirement.hard === true ? hardEvidence : []))
  return results.find(result => result.status === 'direct')
    || results.find(result => result.status === 'partial')
    || results.find(result => result.status === 'unverified')
    || results.find(result => result.status === 'missing')
    || results[0]
}

function displayScore(score) {
  let digits = 1
  while (score !== 80 && Number(score.toFixed(digits)) === 80) digits++
  return String(Number(score.toFixed(digits)))
}

/** Input alternatives use OR. The JD parser supplies separate rows for AND and unique criterion IDs. */
export function assessTechnicalMatch({ requirements = [], candidates = new Map(), resumeAvailable = false, scopeComplete = false, retrieval = 'unavailable', hardEvidence = [] } = {}) {
  const empty = { retrieval, score: null, displayScore: null, highMatch: false, recommend: false, required: [], preferred: [], duties: [], hardGaps: [],
    counts: Object.fromEntries(STATES.map(status => [status, 0])) }
  if (!resumeAvailable) return { ...empty, reason: 'no-resume' }
  if (!RETRIEVAL_MODES.includes(retrieval)) return { ...empty, reason: 'retrieval-unavailable' }
  const parsed = requirements.filter(item => typeof item?.id === 'string' && item.id && SECTIONS.includes(item.section))
  if (parsed.length !== requirements.length || new Set(parsed.map(item => item.id)).size !== parsed.length) {
    return { ...empty, reason: 'invalid-criteria' }
  }

  const evaluated = parsed.map(item => ({ id: item.id, text: item.text, section: item.section, hard: item.section === 'requirements' && item.hard === true,
    ...judgeRequirement(item, candidates.get(item.id), hardEvidence) }))
  const required = evaluated.filter(item => item.section === 'requirements')
  const preferred = evaluated.filter(item => item.section === 'preferred')
  const duties = evaluated.filter(item => item.section === 'duties')
  if (!required.length) return { ...empty, reason: 'no-required-criteria', preferred, duties }
  const hardGaps = required.filter(item => item.hard && item.status !== 'direct')
  const counts = { ...empty.counts }
  for (const item of required) counts[item.status]++
  const points = counts.direct * 2 + counts.partial
  const max = required.length * 2
  const score = points * 100 / max
  const highMatch = points * 5 > max * 4
  const complete = scopeComplete === true && !required.some(item => ['retrieval-incomplete', 'ambiguous-criterion'].includes(item.reason))
  return { retrieval, score, displayScore: displayScore(score), highMatch, recommend: highMatch && complete && hardGaps.length === 0,
    reason: complete ? 'scored' : 'confirmed-scope-only', required, preferred, duties, hardGaps, counts }
}
