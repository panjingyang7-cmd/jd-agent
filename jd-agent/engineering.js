/** Pure task-oriented evidence selection. Mirrored into jd-agent/ for standalone packaging. */
import { extractCandidateName } from './identity.js'
const TASKS = [
  { id: 'queue', label: '后台任务与队列', terms: /任务队列|后台任务|异步任务|任务调度|任务入队|task queue/i, details: [['入队', '队列', '后台任务', '异步任务', 'task queue'], ['持久化', 'Worker', 'SKIP LOCKED', '领取', '调度']], actions: ['入队', '领取', '调度', '持久化', '处理'] },
  { id: 'recovery', label: '任务恢复与重试', terms: /租约|超时恢复|任务恢复|故障恢复|失败重试|重试机制|容错|retry|lease/i, details: [['租约', '超时', '重试', '故障', 'retry', 'lease'], ['恢复', '重新领取', '失效', '过期', '重试', '拒绝']], actions: ['恢复', '领取', '拒绝', '重试', '处理'] },
  { id: 'consistency', label: '并发与一致性', terms: /并发|一致性|幂等|重复执行|事务|行锁|唯一约束|去重|concurren/i, details: [['行锁', '唯一约束', '事务', 'SKIP LOCKED', '去重', '幂等'], ['重复执行', '重复提交', '并发', '领取', '去重', '一致性']], actions: ['保证', '防止', '避免', '控制', '领取', '去重', '校验', '限制', '处理', '支持'] },
  { id: 'tool_validation', label: '工具参数与输出校验', terms: /工具调用|参数校验|结构化输出|function calling|schema|pydantic/i, details: [['Pydantic', 'schema', '参数校验', '校验参数', '校验工具参数'], ['校验', '验证', '约束', '结构化']], actions: ['校验', '验证', '约束'] },
  { id: 'access', label: '权限与证据范围', terms: /权限|授权|业务组|资产范围|越权|访问控制|RBAC/i, details: [['业务组', '资产范围', '授权范围', '权限', 'RBAC'], ['限制', '校验', '复核', '隔离', '约束', '绑定']], actions: ['限制', '校验', '复核', '隔离', '约束', '绑定'] },
  { id: 'approval', label: '审批与审计', terms: /审批|审计|人工复核|处置授权|执行记录|可追溯/i, details: [['审批', '审计', '人工复核'], ['记录', '复核', '执行前', '校验', '追溯', '并发', '行锁', '唯一约束']], actions: ['记录', '复核', '校验', '实现', '加入', '接入', '控制', '保留'] },
  { id: 'retrieval', label: '召回与语境补全', terms: /混合召回|混合检索|召回|检索优化|知识库|RAG|retriev/i, details: [['混合召回', '混合检索', '父块', 'BM25', '稠密', '稀疏', 'BGE-M3'], ['召回', '检索', '回填', '补全', '融合']], actions: ['召回', '检索', '回填', '补全', '融合', '构建'] },
  { id: 'rerank', label: '重排与排序优化', terms: /重排|精排|重排序|rerank/i, details: [['Reranker', '重排', '精排', '重排序'], ['排序', '精排', '重排', '重排序', 'rerank']], actions: ['重排', '精排', '排序', '接入', '使用'] },
  { id: 'evaluation', label: '效果评测与错误分析', terms: /评测|评估|忠实性|相关性|测试集|RagAS|Bad Case|错误案例/i, details: [['RagAS', '测试集', '人工标注', '忠实性', '相关性', 'Bad Case', '错误案例'], ['评测', '评估', '分析', '核对', '定位', '标注', '验证']], actions: ['评测', '评估', '分析', '核对', '定位', '验证'] },
  { id: 'interaction', label: '会话、缓存与实时交互', terms: /WebSocket|实时交互|流式|会话|缓存|FAQ|交互服务/i, details: [['WebSocket', 'Redis', 'MySQL', '缓存', '会话'], ['保存', '缓存', '输出', '推送', '追问', '历史查询']], actions: ['保存', '缓存', '输出', '推送', '接入', '提供'] },
  { id: 'data', label: '数据治理与入库', terms: /数据治理|数据清洗|文档解析|分块|入库|ETL|数据处理/i, details: [['清洗', '解析', '分块', '入库', '去重', 'Pandas'], ['清洗', '解析', '分块', '入库', '去重', '处理']], actions: ['清洗', '解析', '分块', '入库', '去重', '处理'] },
  { id: 'deployment', label: '部署与运行', terms: /部署|容器|Docker|Linux|vLLM|运维/i, details: [['Docker', '容器', 'Linux', 'vLLM'], ['部署', '容器化', '运行', '配置', '上线']], actions: ['部署', '容器化', '运行', '配置', '上线'] },
  { id: 'api', label: '接口与服务实现', terms: /后端|接口|FastAPI|API\b|数据服务|服务端/i, details: [['FastAPI', '接口', 'API', 'Webhook'], ['接收', '校验', '请求', '会话', '输出', '导入', '入队', '接入']], actions: ['接收', '校验', '提供', '输出', '导入', '接入', '构建', '实现'] },
]
const TECHNOLOGIES = ['LangGraph', 'RAG', 'Function Calling', 'Pydantic', 'PostgreSQL', 'SKIP LOCKED', 'FastAPI', 'Python', 'Redis', 'MySQL', 'WebSocket', 'Milvus', 'BGE-M3', 'BGE Reranker', 'BM25', 'BERT', 'RagAS', 'Docker Compose', 'Docker', 'Linux', 'vLLM', 'Pandas', 'NumPy']
const has = (text, term) => String(text).toLowerCase().includes(term.toLowerCase())
const actionPattern = /参与|接入|实现|使用|通过|基于|构建|校验|设置|记录|检索|部署|接收|领取|恢复|分块|标注|评估|测试|整理|负责|保存|缓存|输出|回填|重排|精排|开发/
const englishAction = /\b(?:used|built|implemented|deployed|developed|integrated|configured|launched|operated|validated|maintained)\b/i
const roleOf = (text, fallback = '') => /参与|协助/.test(text) ? '参与' : /主导|牵头/.test(text) ? '主导' : /独立负责/.test(text) ? '独立负责' : /负责/.test(text) ? '负责' : fallback || '未明确'
const itemPrefix = /^(?:[-*+]\s+|[•●▪·]\s*|\d+[.、)）]\s*)/
const plainSection = /^(?:项目经历|项目经验|实习经历|工作经历|工作经验|专业技能|个人技能|技术能力|技能|教育背景|教育经历|自我评价|projects?|skills|education|(?:work )?experience)$/i
const roleLabel = /^(?:项目角色|职责|角色)\s*[:：]/
const roleStart = /^(?:参与|协助|主导|牵头|独立负责|负责)/
const roleOnly = /^(?:开发|实现|设计|测试|维护)?[。.!！]?$/
const deniedOrOtherWork = /(?:未|没有|不)(?:曾|直接|实际)?(?:参与|协助|负责|主导|牵头|独立负责|实现|开发)|(?:由|交给)(?:同事|他人|其他成员|\p{Script=Han}{0,8}(?:团队|组))|(?:同事|他人|其他成员)(?:负责|主导|实现|开发)/u
const fieldLabel = /^[\p{L}\d][\p{L}\d ]{0,18}[:：]/u
const danglingPhrase = /[，,、（(]$|(?:通过|使用|基于|采用|利用|参与|协助|负责|主导|牵头|以及|并|将)$/

function unwrapEvidence(value) {
  return value.replace(/(?<=[A-Za-z0-9])[ \t]*\r?\n[ \t]*(?=[A-Za-z0-9])/g, ' ')
    .replace(/[ \t]*\r?\n[ \t]*/g, '')
}

// The parser may emit one line per PDF row. Join only when the previous text
// needs a continuation or a Markdown item has an indented continuation.
function* engineeringUnits(resume) {
  const lines = String(resume).split(/\r?\n/)
  let roleValueLine = -1
  for (let index = 0; index < lines.length; index++) {
    const first = lines[index].trim()
    if (!first) continue
    const item = itemPrefix.test(first)
    const text = first.replace(itemPrefix, '')
    const start = index
    const structural = text.startsWith('#') || plainSection.test(text) || fieldLabel.test(text)
    let evidence = text
    const roleValue = roleLabel.test(text) && /[:：]$/.test(text) ? lines[index + 1]?.trim() || '' : ''
    if (roleStart.test(roleValue)) {
      evidence += `\n${lines[index + 1]}`
      if (roleOnly.test(roleValue.replace(roleStart, '').trim())) index++
      else roleValueLine = index + 1
    } else if (!structural) {
      let previous = text
      while (index + 1 < lines.length) {
        const raw = lines[index + 1]
        const next = raw.trim()
        if (!next || itemPrefix.test(next) || next.startsWith('#') || plainSection.test(next) || fieldLabel.test(next) || /^【.+】$/.test(next)) break
        if (!danglingPhrase.test(previous) && !(item && /^[ \t]+\S/.test(raw) && !/[。！？.!?；;]$/.test(previous))) break
        evidence += `\n${raw}`
        previous = next
        index++
      }
    }
    const joined = unwrapEvidence(evidence)
    // A role description can mention teammates' work or what the candidate did not do.
    if (start === roleValueLine && deniedOrOtherWork.test(joined)) continue
    yield { index: start, text: joined, evidence }
  }
}

export function extractRequirements(jd) {
  let kind = 'core'
  return String(jd).split(/[\n。；;]+/).flatMap(value => {
    const text = value.trim()
    const heading = text.replace(/^[#\s\d一二三四五六七八九十、.．()（）-]+/, '')
    if (/^【?(?:岗位职责|工作职责|工作内容|主要职责|职责描述|responsibilities)(?:[：:】]|\s*$)/i.test(heading)) kind = 'duty'
    else if (/^【?(?:任职要求|任职资格|岗位要求|requirements|qualifications)(?:[：:】]|\s*$)/i.test(heading)) kind = 'core'
    else if (/^【?(?:优先条件|加分项|优先项)(?:[：:】]|\s*$)/.test(heading)) kind = 'preferred'
    else if (/^【?(?:业务背景|公司简介|公司介绍|福利与其他|关于我们)(?:[：:】]|\s*$)/.test(heading)) kind = 'context'
    else if (/^【?其他职位信息(?:[：:】]|\s*$)/.test(heading)) kind = 'core'
    if (!text) return []
    if (kind === 'context' || /^(?:岗位名称|公司)[:：]/.test(text)) return []
    const preference = /优先|加分|prefer|bonus/i.test(text)
    return [{ text, kind: preference ? 'preferred' : kind, tasks: TASKS.filter(task => task.terms.test(text)).map(task => task.id) }]
  })
}

/** A stack list is not proof of a project action. Keep roles and project boundaries with every quote. */
export function extractEngineeringFacts(resume, { includeProvenance = false, matchTechnicalLine } = {}) {
  let section = 'unknown', project = '', role = '', roleEvidence = ''
  const facts = []
  for (const { index, text, evidence } of engineeringUnits(resume)) {
    const heading = text.match(/^(#{1,6})\s+(.+)$/)
    if (heading || plainSection.test(text)) {
      const title = heading?.[2] ?? text
      if (!heading || heading[1].length <= 2) {
        section = /技能|能力|skill/i.test(title) ? 'skills' : /项目|实习|工作|project|experience/i.test(title) ? 'project' : 'other'
        project = ''; role = ''; roleEvidence = ''
      } else { project = title; role = ''; roleEvidence = '' }
      continue
    }
    if (roleLabel.test(text)) { role = roleOf(text); roleEvidence = evidence; continue }
    if (/^(?:项目|项目名称)\s*[:：]/.test(text)) { project = text.replace(/^.*?[:：]/, ''); section = 'project'; role = ''; roleEvidence = ''; continue }
    const technologies = TECHNOLOGIES.filter(term => has(text, term))
    const tasks = TASKS.filter(task => task.terms.test(text))
    const listed = /^(?:技术栈|技能|技术能力)\s*[:：]|^(?:熟悉|掌握|了解|学习过)/.test(text)
    const hasAction = actionPattern.test(text) || (includeProvenance && englishAction.test(text))
    if (!technologies.length && !tasks.length && !hasAction && !(includeProvenance && (section === 'skills' || listed || matchTechnicalLine?.(text)))) continue
    const awareness = /仅了解|了解|学习过|尚未实践|未实践|未使用|没有.*经验/.test(text)
    const actual = !listed && !awareness && section !== 'skills' && hasAction
    const strength = actual ? 'project' : awareness ? 'awareness' : 'listed'
    const evidenceTasks = tasks.map(task => ({ id: task.id, label: task.label,
      groups: task.details.map(group => group.filter(term => has(text, term))),
      actions: task.actions.filter(term => has(text, term)) }))
      .filter(task => task.groups.every(group => group.length) && task.actions.length)
    const source = section === 'skills' || section === 'project' ? section : 'other'
    facts.push({ id: `line-${index + 1}`, project: project || (section === 'project' ? '相关经历' : ''), role: roleOf(text, role), strength,
      evidence, technologies, tasks: evidenceTasks, ...(includeProvenance ? { source, roleEvidence } : {}) })
  }
  return facts
}

export function engineeringPlan(jd, resume, proposals = []) {
  const requirements = extractRequirements(jd)
  const inventory = extractEngineeringFacts(resume)
  const weighted = inventory.flatMap(fact => {
    const links = requirements.flatMap(requirement => fact.tasks.filter(task => requirement.tasks.includes(task.id)).map(task => ({ requirement: requirement.text, kind: requirement.kind, task })))
    if (!links.length) return []
    const best = links.sort((a, b) => ((b.kind === 'duty' ? 5 : b.kind === 'core' ? 4 : 2) - (a.kind === 'duty' ? 5 : a.kind === 'core' ? 4 : 2)) || b.task.groups.flat().length - a.task.groups.flat().length)[0]
    const detailed = best.task.groups.flat().filter(term => !['RAG', 'LangGraph', 'FastAPI', 'Python'].includes(term)).length
    const score = (best.kind === 'duty' ? 20 : best.kind === 'core' ? 16 : 8) + (fact.strength === 'project' ? 10 : fact.strength === 'listed' ? 1 : -8) + Math.min(8, detailed * 2)
    return [{ ...fact, requirement: best.requirement, requirementKind: best.kind, task: best.task.id, label: best.task.label,
      groups: best.task.groups, actions: best.task.actions, score }]
  })
  for (const [index, row] of (Array.isArray(proposals) ? proposals : []).entries()) {
    const requirement = typeof row?.requirement === 'string' ? row.requirement.trim() : ''
    const evidence = typeof row?.evidence === 'string' ? unwrapEvidence(row.evidence.trim()) : ''
    const mechanism = typeof row?.mechanism === 'string' ? unwrapEvidence(row.mechanism.trim()) : ''
    const action = typeof row?.action === 'string' ? unwrapEvidence(row.action.trim()) : ''
    const fact = inventory.find(item => item.strength === 'project' && evidence.length >= 8 && unwrapEvidence(item.evidence).includes(evidence))
    if (!requirement || !String(jd).includes(requirement) || !fact) continue
    const factText = unwrapEvidence(fact.evidence)
    if (mechanism.length < 4 || !factText.includes(mechanism) || /^[A-Za-z][A-Za-z0-9.+#_-]*$/.test(mechanism) || TECHNOLOGIES.some(term => term.toLowerCase() === mechanism.toLowerCase())) continue
    if (action.length < 2 || !actionPattern.test(action) || !factText.includes(action)) continue
    const req = requirements.find(item => item.text.includes(requirement))
    weighted.push({ ...fact, requirement, requirementKind: req?.kind || 'core', task: `semantic-${index}`, label: requirement.slice(0, 22),
      groups: [[mechanism], [action]], actions: [action], score: (req?.kind === 'duty' ? 20 : req?.kind === 'preferred' ? 8 : 16) + 14, matchSource: 'model_quote' })
  }
  weighted.sort((a, b) => b.score - a.score || b.evidence.length - a.evidence.length)
  const selected = []
  for (const fact of weighted.filter(item => item.strength === 'project')) {
    if (selected.some(item => item.task === fact.task || item.evidence.includes(fact.evidence) || fact.evidence.includes(item.evidence))) continue
    selected.push(fact)
    if (selected.length === 3) break
  }
  const projectTechnologies = new Set(inventory.filter(fact => fact.strength === 'project').flatMap(fact => fact.technologies))
  return { requirements, selected, gap: requirements.some(item => item.tasks.length) && !selected.length,
    missingTechnologies: TECHNOLOGIES.filter(term => has(jd, term) && !inventory.some(fact => has(fact.evidence, term))),
    related: inventory.filter(fact => fact.strength === 'project' && fact.technologies.some(term => has(jd, term))).slice(0, 1),
    declared: inventory.filter(fact => fact.strength !== 'project' && fact.technologies.some(term => has(jd, term))).slice(0, 4),
    declaredOnly: [...new Set(inventory.filter(fact => fact.strength !== 'project').flatMap(fact => fact.technologies))].filter(term => has(jd, term) && !projectTechnologies.has(term)), inventoryCount: inventory.length }
}

export function engineeringAngles(plan, count) {
  const selected = plan?.engineering?.selected || []
  if (!selected.length) return null
  return Array.from({ length: count }, (_, index) => selected[index % selected.length]).map((fact, index) => ({ id: index < selected.length ? fact.label : `${fact.label}·简洁表达`, evidenceId: fact.id,
    instruction: `本版围绕「${fact.label}」，必须写出下方对应原文中的具体动作和实现机制，保留「${fact.role}」角色；不要用泛泛框架名替代。` }))
}

export function variantEvidence(plan, angle) {
  const selected = plan?.engineering?.selected || []
  const primary = selected.find(fact => fact.id === angle?.evidenceId) || selected[0]
  return primary ? [primary, ...selected.filter(fact => fact.id !== primary.id)].slice(0, 2) : []
}

export function engineeringInstructions(plan, angle) {
  const selected = variantEvidence(plan, angle)
  if (!selected.length) return plan?.engineering?.gap ? ['【匹配缺口：尚未提炼出与核心任务对应的具体工程机制】',
    ...(plan.engineering.declared || []).map(fact => `${fact.strength === 'awareness' ? '仅了解' : '技能列表声明'}：${fact.evidence}`),
    ...(plan.engineering.related || []).map(fact => `相关项目概述，仅按原文陈述，不补实现细节：${fact.evidence}`),
    '可以简短诚实说明现有证据和缺口，不补目标技术的生产部署或高并发经验；有相关项目概述或论文事实仍可保留，不要把“没提炼出机制”说成“没有任何项目”。不必凑到常规长度。'].join('\n') : ''
  return ['【按岗位任务选定的工程事实：不要重新从整份简历挑框架名】', ...selected.map((fact, index) => [
    `${index === 0 ? '本版必须具体表达' : '可选补充'}：${fact.requirement} → ${fact.label}`,
    `项目：${fact.project || '原文未注明'}；角色：${fact.role}；证据强度：项目动作。`,
    `原文：${fact.evidence}`,
    `应保留的机制细节：${fact.groups.map(group => group.join('/')).join(' + ')}；动作：${fact.actions.join('/')}`,
  ].join('\n')),
  '只用选定事实写一到两句具体经历，再连接岗位需要；没有依据的结果不要补。仅“熟悉某框架、快速上手”不算表达项目动作。不同项目不可拼成同一段经历，不把参与升级为负责/主导。',
  '没有被选中的 LangGraph、RAG 或其他技术，不必为了显得专业而写入。技术名重复不是目标。'].join('\n')
}

export function writingResume(resume, plan, angle) {
  const selected = variantEvidence(plan, angle)
  if (!selected.length && !plan?.engineering?.gap) return resume
  let education = false
  const name = extractCandidateName(resume)
  const identity = [...(name ? [`姓名：${name}`] : []), ...String(resume).split('\n').filter((line, index) => {
    if (/^##\s/.test(line)) education = /教育|education/i.test(line)
    return education || /^#\s|^(?:姓名|学校|专业|学历|届别|求职方向)\s*[:：]/.test(line) || (index < 3 && /^[\u4e00-\u9fff]{2,4}[，,|｜]/.test(line.trim()))
  }).slice(0, 12).map(line => line.slice(0, 200))]
  if (!selected.length) return [...identity, '【相关技能声明，不据此补项目细节】', ...(plan.engineering.declared || []).map(fact => fact.evidence),
    '【可保留的项目概述】', ...(plan.engineering.related || []).map(fact => `项目：${fact.project || '相关经历'}；角色：${fact.role}\n${fact.evidence}`),
    '【已核对的其他优先事实】', ...(plan.facts || []).map(fact => fact.evidence)].join('\n')
  return [...identity, '【本次只可使用的项目事实】', ...selected.map(fact => `项目：${fact.project || '未注明'}；角色：${fact.role}\n${fact.evidence}`),
    '【已核对的其他优先事实】', ...(plan?.facts || []).map(fact => fact.evidence)].join('\n')
}

export function checkEngineeringEvidence(text, plan, angle) {
  const primary = variantEvidence(plan, angle)[0]
  const sentences = String(text).split(/[。！？；\n]/).filter(Boolean)
  const strengthIssues = (plan?.engineering?.declaredOnly || []).filter(term => String(text).split(/[。！？；，,\n]/).some(clause => {
    if (!has(clause, term) || !hasUnsupportedClaim(clause, term)) return false
    const prefix = clause.toLowerCase().slice(0, clause.toLowerCase().indexOf(term.toLowerCase())).slice(-35)
    return /(?:使用|基于|通过|利用|采用|接入|部署|构建|实现|用)(?:[^。！？；，,]{0,22})$/.test(prefix) && !/熟悉|了解|学习/.test(prefix)
  }))
    .map(term => `证据强度升级：${term} 只有技能列表或了解记录，不能补成实际项目使用经历`)
  if ((plan?.engineering?.gap || plan?.engineering?.missingTechnologies?.length || plan?.unsupported?.length) && /完全匹配|全部覆盖|完全胜任|迅速补齐|快速补齐|上手即战力/.test(text)) strengthIssues.push('存在匹配缺口，不能声称完全匹配、全部覆盖或承诺迅速补齐')
  if (!primary) {
    if (plan?.engineering?.gap && ['生产级', '生产环境', '生产部署', '高并发经验', '独立部署'].some(term => hasUnsupportedClaim(text, term))) strengthIssues.push('匹配缺口被夸大：没有所选岗位的项目证据，不能补写生产部署或生产级经验')
    return strengthIssues
  }
  const linked = sentences.filter(sentence => primary.groups.every(group => group.some(term => has(sentence, term))) && primary.actions.some(action => has(sentence, action)))
  const issues = [...strengthIssues]
  if (!linked.length) issues.push(`没有写出岗位所需的具体工程动作：${primary.label}；请依据「${primary.evidence}」写动作与机制，单列技术名不算`)
  if (!['主导', '负责', '独立负责'].includes(primary.role) && linked.some(sentence => /主导|牵头|独立负责|独立(?:完成|实现|开发|设计)|专职|负责(?!人)/.test(sentence))) issues.push(`工程角色升级：这条证据的角色是「${primary.role}」，不能补为负责、主导或独立完成`)
  if (variantEvidence(plan, angle).every(fact => !['主导', '负责', '独立负责'].includes(fact.role)) && /主导|牵头|独立负责|独立(?:完成|实现|开发|设计)|专职|负责(?!人)/.test(text)) issues.push('所选项目都没有负责或主导证据，补充经历也不能升级职责')
  return issues
}

/** A negative/awareness statement is not a claim of practical experience. Conservative clause-level check. */
export function hasUnsupportedClaim(text, term) {
  return String(text).split(/[。！？；\n]/).some(sentence => {
    const clauses = sentence.split(/[，,]/)
    return clauses.some((original, index) => {
      if (!has(original, term)) return false
      const clause = /^(?:关于|对于|针对)/.test(original.trim()) ? original + (clauses[index + 1] || '') : original
      return !/尚未|未曾|未直接|未实际|未(?:使用|部署|接触|做过|在)|没有|不具备|暂无|仅了解|只了解|仅学习|不熟悉/.test(clause)
        && !/感兴趣|有兴趣|希望学习|计划学习|岗位(?:需|要求|强调|提到|侧重)|JD(?:要求|提到|强调)/i.test(clause)
        && !(/了解|学习过|接触过/.test(clause) && !/项目中|已部署|部署了|生产/.test(clause))
    })
  })
}

const METRICS = [ ['相关性', ['答案相关性', '相关性', 'answer relevancy']], ['忠实性', ['知识忠实性', '忠实性', 'faithfulness']], ['准确率', ['整体准确率', '准确率', 'accuracy']] ]
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const sameValue = (left, right) => left.endsWith('%') === right.endsWith('%') && Number(left.replace('%', '')) === Number(right.replace('%', ''))
export function numericEvidence(plan, angle) {
  const evidence = variantEvidence(plan, angle).map(fact => fact.evidence).join('\n')
  const claims = []
  for (const [kind, labels] of METRICS) {
    for (const label of labels) {
      for (const match of evidence.matchAll(new RegExp(`${escape(label)}(?:达|为|是|约|[:：\\s]){0,5}(\\d+(?:\\.\\d+)?%?)`, 'gi'))) claims.push({ kind, labels, value: match[1] })
    }
  }
  const counts = [...evidence.matchAll(/\b(\d[\d,]*)\s*(条|项|篇|个|轮|次|分钟|秒)/g)].map(match => ({ value: match[1].replace(/,/g, ''), unit: match[2] })).filter(count => count.value.length <= 6)
  return { claims, counts }
}

export function stripVerifiedNumbers(text, plan, angle) {
  const { claims, counts } = numericEvidence(plan, angle)
  let output = String(text)
  for (const year of plan?.identityYears || []) output = output.replace(new RegExp(`(^|[^\\d])${year.slice(-2)}\\s*届`, 'g'), '$1')
  for (const claim of claims) for (const label of claim.labels) output = output.replace(new RegExp(`${escape(label)}(?:达|为|是|约|[:：\\s]){0,5}(\\d+(?:\\.\\d+)?%?)`, 'gi'), (match, value) => sameValue(value, claim.value) ? '' : match)
  for (const count of counts) output = output.replace(new RegExp(`${count.value.split('').join(',?')}\\s*${count.unit}`, 'g'), '')
  return output
}

export function checkMetricScope(text, plan, angle) {
  const allowed = numericEvidence(plan, angle).claims
  const issues = []
  for (const [kind, labels] of METRICS) for (const label of labels) {
    for (const match of String(text).matchAll(new RegExp(`${escape(label)}(?:达|为|是|约|[:：\\s]){0,5}(\\d+(?:\\.\\d+)?%?)`, 'gi'))) {
      if (!allowed.some(claim => claim.kind === kind && sameValue(claim.value, match[1]))) issues.push(`评测指标口径或数值没有对应证据：${label}${match[1]}；不能把相关性改成准确率或把小数改成百分比`)
    }
  }
  return [...new Set(issues)]
}
