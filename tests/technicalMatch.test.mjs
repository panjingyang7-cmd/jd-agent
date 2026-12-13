import assert from 'node:assert/strict'
import test from 'node:test'
import { extractEngineeringFacts } from '../extension/src/core/engineering.js'
import { assessTechnicalMatch } from '../extension/src/core/technicalMatch.js'
import { parseTechnicalRequirements } from '../extension/src/core/technicalRequirements.js'
import { evidenceQuery, evidenceSelector, keywordCandidates, matchCriterionLines } from '../extension/src/core/technicalRetrieval.js'

const provenance = resume => extractEngineeringFacts(resume, { includeProvenance: true })
const role = '项目角色：\n参与'
function project(text, roleField = role) {
  return `## 项目经历\n### 虚构预约服务\n${roleField}\n${text}`
}

function criterion(id, terms = ['Java'], depth = 'project', options = {}) {
  return { id, text: `虚构条件 ${id}`, section: 'requirements', hard: true, alternatives: [{ terms, depth }], ...options }
}

function assess(requirements, rows, options = {}) {
  return assessTechnicalMatch({ requirements, candidates: new Map(rows), resumeAvailable: true, scopeComplete: true, retrieval: 'hybrid', ...options })
}

function judge(requirement, resume) {
  return assess([requirement], [[requirement.id, provenance(resume)]]).required[0]
}

test('exact tech names and aliases distinguish Java from JavaScript and share the original project evidence', () => {
  const java = criterion('java')
  assert.equal(judge(java, project('- 使用 JavaScript 实现预约界面。')).status, 'missing')
  assert.equal(judge(java, project('- 使用 Spring Java SDK 实现接口。')).status, 'direct')
  const go = criterion('golang', ['Go', 'Golang'])
  assert.equal(judge(go, project('- I deployed an API to production and watched it go live.')).status, 'missing')
  assert.equal(judge(go, project('- I implemented an API using Go.')).status, 'direct')
  assert.equal(judge(go, project('- I implemented an API using golang.')).status, 'direct')
  const database = criterion('postgres', ['PostgreSQL', 'Postgres', '数据库甲'])
  assert.equal(judge(database, project('- 使用数据库甲实现预约查询接口。')).status, 'direct')
  const result = judge(database, project('- 参与开发预约队列，通过\nPostgres 持久化任务并支持 Worker 领取。'))
  assert.equal(result.status, 'direct')
  assert.equal(result.evidence[0].quote, '参与开发预约队列，通过\nPostgres 持久化任务并支持 Worker 领取。')
  assert.equal(result.evidence[0].roleEvidence, role)
  assert.equal(result.evidence[0].source, 'project')
  assert.equal(result.evidence[0].project, '虚构预约服务')
})

test('skill claims and project evidence cannot meet a production requirement without deployment scope', () => {
  const database = criterion('prod', ['PostgreSQL'], 'production')
  assert.equal(judge(database, '## 技能\n- 熟悉 PostgreSQL。').status, 'partial')
  assert.equal(judge(database, project('- 使用 PostgreSQL 实现接口。')).status, 'partial')
  assert.equal(judge(database, project('- 使用 PostgreSQL 在测试环境模拟生产环境部署。')).status, 'partial')
  assert.equal(judge(database, project('- 计划将 PostgreSQL 部署到生产环境。')).status, 'unverified')
  assert.equal(judge(database, project('- 参与将 PostgreSQL 部署到生产环境。')).status, 'direct')
  assert.equal(judge(database, project('- 未将 PostgreSQL 部署到生产环境。')).status, 'unmet')
  assert.equal(judge(database, project('- I deployed PostgreSQL to production.')).status, 'direct')
  for (const quote of [
    '同事在生产环境部署 PostgreSQL。',
    '后端团队已把 PostgreSQL 部署到生产环境。',
    '我司在生产环境部署 PostgreSQL。',
    '我参与 PostgreSQL 上线筹备。',
    '拟部署 PostgreSQL 到生产环境。',
    '使用 PostgreSQL 维护生产环境接口，实际只在测试环境运行。',
    '使用 PostgreSQL 开发生产环境监控界面。',
    '使用 PostgreSQL 并将 MySQL 部署到生产环境。',
    '参与编写已上线服务的 PostgreSQL 测试脚本。',
    '在生产环境部署 PostgreSQL，实际由平台组执行。',
    'I wrote a guide that described how coworkers deployed PostgreSQL to production.',
  ]) {
    const result = assess([database], [[database.id, provenance(project(`- ${quote}`))]])
    assert.notEqual(result.required[0].status, 'direct', quote)
    assert.equal(result.recommend, false, quote)
  }
  assert.equal(judge(database, project('- 在生产环境部署 PostgreSQL。', '项目角色：负责需求协调与交付验收')).status, 'unverified')
})

test('deployment documentation does not establish a hard production deployment requirement', () => {
  const { requirements: [redis] } = parseTechnicalRequirements('任职要求：\n必须有 Redis 生产部署经验。')
  for (const quote of [
    '本人核对了在生产环境部署 Redis 的操作手册。',
    '本人核对了在生产环境部署 Redis 操作手册。',
    '本人编写了将 Redis 部署到生产环境的故障排查指南。',
    '本人在生产环境部署 Redis 的文档中补充了回滚步骤。',
    '本人在生产环境部署 Kafka 并核对在生产环境部署 Redis 的操作手册。',
  ]) {
    const facts = provenance(project(`- ${quote}`))
    const result = assess([redis], [[redis.id, facts]], { hardEvidence: facts })
    assert.equal(result.recommend, false, quote)
    assert.equal(result.hardGaps[0].status, 'partial', quote)
    assert.equal(result.hardGaps[0].evidence[0].quote, quote)
  }
  for (const quote of [
    '本人按操作手册在生产环境部署 Redis。',
    '本人在生产环境部署 Redis 后更新操作手册。',
    '本人核对 Redis 部署手册之后本人在生产环境部署 Redis。',
    '本人在生产环境部署 Redis 并核对了在生产环境部署 Redis 的操作手册。',
    '本人在生产环境部署 Redis，随后核对了在生产环境部署 Redis 的操作手册。',
    '本人在生产环境部署并更新 Redis。',
    '本人在生产环境部署 Redis 说明了容量变化。',
  ]) assert.equal(judge(redis, project(`- ${quote}`)).status, 'direct', quote)

  const kafka = criterion('kafka', ['Kafka'], 'production')
  for (const continuation of [
    '后核对了在生产环境部署 Redis 的操作手册。',
    '并且已经撰写了在生产环境部署 Redis 的操作手册。',
    '以及编制 Redis 部署手册。',
    '并完成了在生产环境部署 Redis 的操作手册。',
    '并提交了 Redis 部署手册。',
  ]) {
    const resume = project(`- 本人在生产环境部署 Kafka ${continuation}`)
    assert.equal(judge(kafka, resume).status, 'direct', continuation)
    assert.equal(judge(redis, resume).status, 'partial', continuation)
  }
  const guided = project('- 本人根据在生产环境部署 Redis 的手册将 Kafka 部署到生产环境。')
  assert.equal(judge(kafka, guided).status, 'direct')
  assert.equal(judge(redis, guided).status, 'partial')
})

test('planned Redis deployment does not count as production experience', () => {
  const { requirements: [redis] } = parseTechnicalRequirements('任职要求：\n必须有 Redis 生产部署经验。')
  for (const quote of [
    '本人准备将 Redis 部署到生产环境。',
    '本人准备把 Redis 部署到生产环境。',
    '本人准备在生产环境部署 Redis。',
    '本人已经准备好将 Redis 部署到生产环境。',
    '本人预计将 Redis 部署到生产环境。',
    '本人拟把 Redis 部署到生产环境。',
    '本人准备明天把 Redis 部署到生产环境。',
    '本人预计下周将 Redis 部署到生产环境。',
    '本人预计下个月将 Redis 部署到生产环境。',
    '本人准备仅在未来将 Redis 部署到生产环境。',
    '本人拟于下周将 Redis 部署到生产环境。',
    '本人拟使用 Redis 部署到生产环境。',
    '本人准备正式将 Redis 部署到生产环境。',
    '本人准备先将 PostgreSQL 部署到预发环境随后将 Redis 部署到生产环境。',
    '本人准备明天把 Redis 部署到生产环境随后成功扩容 Redis。',
    '本人准备先使用 PostgreSQL 实现预约接口并将 Redis 部署到生产环境。',
    '本人准备先使用 PostgreSQL 实现预约接口，随后将 Redis 部署到生产环境。',
    '本人计划先用 PostgreSQL 开发接口，随后将 Redis 部署到生产环境。',
    '本人准备使用 PostgreSQL 实现预约接口随后已在生产环境部署 Redis 的节点将继续扩容。',
    '本人准备使用 PostgreSQL 实现预约接口随后我已在生产环境部署 Redis 的节点上核对了参数。',
    '本人准备使用 PostgreSQL 实现预约接口，随后本人已在生产环境部署 Redis 的节点上验证连接。',
    '本人准备使用 PostgreSQL 实现预约接口随后本人已在生产环境部署 Redis 的主节点上验证连接。',
  ]) {
    const facts = provenance(project(`- ${quote}`))
    const result = assess([redis], [[redis.id, facts]], { hardEvidence: facts })
    assert.equal(result.score, 0, quote)
    assert.equal(result.recommend, false, quote)
    assert.equal(result.hardGaps[0].status, 'unverified', quote)
    assert.equal(result.hardGaps[0].reason, 'planned-work', quote)
    assert.equal(result.hardGaps[0].evidence[0].quote, quote)
  }
  assert.equal(judge(redis, project('- 本人已把 Redis 部署到生产环境，随后准备在新节点部署 PostgreSQL。')).status, 'direct')
  assert.equal(judge(redis, project('- 本人已将 Redis 部署到生产环境随后准备把 PostgreSQL 部署到新的节点。')).status, 'direct')
  assert.equal(judge(redis, project('- 本人已将 Redis 部署到生产环境后准备将 Redis 扩容。')).status, 'direct')
  assert.equal(judge(redis, project('- 本人已在生产环境部署 Redis 并准备把 PostgreSQL 部署到生产环境。')).status, 'direct')
  assert.equal(judge(redis, project('- 本人已将 Redis 部署到生产环境再准备将 PostgreSQL 部署到生产环境。')).status, 'direct')
  assert.equal(judge(redis, project('- 本人准备先用 PostgreSQL 实现接口，随后本人已在生产环境部署 Redis。')).status, 'direct')
  assert.equal(judge(redis, project('- 本人准备先用 PostgreSQL 实现接口，实际我已在生产环境部署 Redis。')).status, 'direct')
  assert.equal(judge(redis, project('- 本人准备先用 PostgreSQL 实现接口，实际我已在生产环境部署了 Redis 的主节点。')).status, 'direct')
  assert.equal(judge(redis, project('- 本人准备把 Redis 部署到生产环境随后本人已在生产环境部署 Redis。')).status, 'direct')
  assert.equal(judge(redis, project('- 本人准备使用 PostgreSQL 实现预约接口随后本人已在生产环境部署 Redis 并核对参数。')).status, 'direct')
  assert.equal(judge(redis, project('- 本人准备把 Redis 部署到生产环境。已在生产环境部署 Redis。')).status, 'direct')
  assert.equal(judge(redis, project('- 本人准备将 Redis 部署到生产环境。\n- 本人已在生产环境部署 Redis。')).status, 'direct')
})

test('prerequisites and future dates keep scheduled production work pending', () => {
  const { requirements: [redis] } = parseTechnicalRequirements('任职要求：\n必须有 Redis 生产部署经验。')
  for (const quote of [
    '本人预计完成测试后将 Redis 部署到生产环境。',
    '本人准备完成预演后将 Redis 部署到生产环境。',
    '本人预计完成回归测试后，随后将 Redis 部署到生产环境。',
    '本人拟等压测通过再把 Redis 部署到生产环境。',
    '本人将于下周把 Redis 部署到生产环境。',
    '本人明天将 Redis 部署到生产环境。',
    '本人下周会把 Redis 部署到生产环境。',
    '本人会下周把 Redis 部署到生产环境。',
    '本人将于明年把 Redis 部署到生产环境。',
    '本人预计测试通过后将 Redis 部署到生产环境。',
    '本人待测试通过，随后将 Redis 部署到生产环境。',
    '本人预计完成测试前将 Redis 部署到生产环境。',
    '本人预计完成测试前本人已在生产环境部署 Redis 的节点上检查了连接。',
  ]) {
    const facts = provenance(project(`- ${quote}`))
    const result = assess([redis], [[redis.id, facts]], { hardEvidence: facts })
    assert.equal(result.score, 0, quote)
    assert.equal(result.recommend, false, quote)
    assert.equal(result.hardGaps[0].status, 'unverified', quote)
    assert.equal(result.hardGaps[0].reason, 'planned-work', quote)
    assert.equal(result.hardGaps[0].evidence[0].quote, quote)
  }
  for (const quote of [
    '本人完成回归测试后将 Redis 部署到生产环境。',
    '部署准备完成后，本人已将 Redis 部署到生产环境。',
    '本人预计完成测试后，实际我已将 Redis 部署到生产环境。',
    '本人预计完成测试前本人已将 Redis 部署到生产环境。',
    '本人已将 Redis 部署到生产环境后预计完成下一轮验证。',
    '本人已将在下周切换的 Redis 节点部署到生产环境。',
    '本人已将于下周下线的 Redis 实例部署到生产环境。',
    '本人已将会在下周迁移的 Redis 节点部署到生产环境。',
    '本人已将预计测试通过后切换的 Redis 节点部署到生产环境。',
    '本人已将预计完成测试后切换的 Redis 节点部署到生产环境。',
  ]) assert.equal(judge(redis, project(`- ${quote}`)).status, 'direct', quote)
})

test('forward-looking production wording without a date leaves a hard gap', () => {
  const { requirements: [redis] } = parseTechnicalRequirements('任职要求：\n必须有 Redis 生产部署经验。')
  for (const quote of [
    '本人将把 Redis 部署到生产环境。',
    '本人将正式把 Redis 部署到生产环境。',
    '本人将会正式把 Redis 部署到生产环境。',
    '本人将正式亲自把 Redis 部署到生产环境。',
    '本人将亲自把 Redis 部署到生产环境。',
    '本人将把手工验证过的 Redis 集群部署到生产环境。',
    '本人将把控制平面依赖的 Redis 集群部署到生产环境。',
    '本人使用 PostgreSQL 开发预约接口后将把 Redis 部署到生产环境。',
    '本人将正式在生产环境部署 Redis。',
    '本人将正式在生产环境把 Redis 部署到生产环境。',
    '本人将正式在线上环境上线的窗口把 Redis 部署到生产环境。',
    '本人使用 PostgreSQL 开发预约接口后将正式在线上环境部署 Redis。',
    '本人将会正式在生产环境部署 Redis。',
    '本人将正式在生产环境部署完成的 Redis 集群并验证切换结果。',
    '本人将在生产环境部署 Redis。',
    '本人将在生产环境部署完成的 Redis 集群并验证切换结果。',
    '本人将会把 Redis 部署到生产环境。',
    '本人使用 PostgreSQL 开发预约接口后将在生产环境部署 Redis。',
    '本人使用 PostgreSQL 开发预约接口并将会在生产环境部署 Redis。',
    '本人将在生产环境部署并验证用于预约的 Redis 并发布到生产环境。',
  ]) {
    const facts = provenance(project(`- ${quote}`))
    const result = assess([redis], [[redis.id, facts]], { hardEvidence: facts })
    assert.equal(result.recommend, false, quote)
    assert.equal(result.hardGaps[0].reason, 'planned-work', quote)
    assert.equal(result.hardGaps[0].evidence[0].quote, quote)
  }
  for (const quote of [
    '本人把 Redis 部署到生产环境。',
    '本人将把手边的 Redis 实例部署到生产环境。',
    '本人将把关环节验证过的 Redis 集群部署到生产环境。',
    '本人将把字句解析服务使用的 Redis 实例部署到生产环境。',
    '本人将把脉问诊服务使用的 Redis 实例部署到生产环境。',
    '本人把 Redis 部署到生产环境后将把 PostgreSQL 部署到生产环境。',
    '本人正式在生产环境部署 Redis。',
    '本人已将 Redis 正式部署到生产环境。',
    '本人将正式在生产环境部署过两次的 Redis 集群重新部署到生产环境。',
    '本人将正式在生产环境部署完成的 Redis 集群重新部署到生产环境。',
    '本人将正式在生产环境部署完毕的 Redis 集群重新部署到生产环境。',
    '本人将正式在生产环境部署了两次的 Redis 集群重新部署到生产环境。',
    '本人将正式在线上环境上线的 Redis 服务部署到生产环境。',
    '本人正式在生产环境部署 Redis 后将正式在生产环境部署 PostgreSQL。',
    '本人将 Redis 部署到生产环境。',
    '本人将会话缓存用的 Redis 部署到生产环境。',
    '本人将在预发验证过的 Redis 部署到生产环境。',
    '本人将在生产环境部署过两次的 Redis 集群重新部署到生产环境。',
    '本人将在生产环境部署并验证过的 Redis 集群重新部署到生产环境。',
    '本人将在线上环境发布后回滚的 Redis 服务部署到生产环境。',
    '本人已将会在下周迁移的 Redis 节点部署到生产环境。',
    '本人在生产环境部署 Redis 后将会更新部署手册。',
  ]) assert.equal(judge(redis, project(`- ${quote}`)).status, 'direct', quote)
})

test('a weekday with an explicit future action leaves a production gap', () => {
  const { requirements: [redis] } = parseTechnicalRequirements('任职要求：\n必须有 Redis 生产部署经验。')
  for (const quote of [
    '本人将在周五完成 Redis 部署。',
    '本人将于星期五完成 Redis 的生产部署。',
    '本人周五将完成 Redis 部署到生产环境的工作。',
    '本人将在周五完成 Redis 部署验收并核对告警。',
    '本人已把 PostgreSQL 部署到生产环境后将在周五完成 Redis 部署。',
    '本人将在周五把 Redis 部署到生产环境。',
    '本人将在周五，把 Redis 部署到生产环境。',
    '本人将于星期五在生产环境部署 Redis。',
    '本人将会在礼拜五部署 Redis 到生产环境。',
    '本人将在星期五晚上把 Redis 部署到生产环境。',
    '本人周五将把 Redis 部署到生产环境。',
    '本人周五将会把 Redis 部署到生产环境。',
    '本人将于周五亲自把 Redis 部署到生产环境。',
    '本人将于周五在生产环境中把 Redis 部署到生产环境。',
    '本人将在周五上线的窗口内把 Redis 部署到生产环境。',
    '本人使用 PostgreSQL 开发预约接口后将在本周五把 Redis 部署到生产环境。',
    '本人在这周五会把 Redis 部署到生产环境。',
  ]) {
    const facts = provenance(project(`- ${quote}`))
    const result = assess([redis], [[redis.id, facts]], { hardEvidence: facts })
    assert.equal(result.score, 0, quote)
    assert.equal(result.recommend, false, quote)
    assert.equal(result.hardGaps[0].reason, 'planned-work', quote)
    assert.equal(result.hardGaps[0].evidence[0].quote, quote)
  }
  for (const quote of [
    '本人周五完成 Redis 部署后，已在生产环境部署 Redis 副本。',
    '本人将在周五完成部署的 Redis 实例重新部署到生产环境。',
    '本人将在周五完成部署验收的 Redis 集群重新部署到生产环境。',
    '本人将在周五完成部署后接手的 Redis 集群重新部署到生产环境。',
    '本人将在周五完成验收的 Redis 实例部署到生产环境。',
    '本人周五将完成验收的 Redis 集群部署到生产环境。',
    '本人已把 Redis 部署到生产环境后将在周五完成 PostgreSQL 部署。',
    '本人在周五把 Redis 部署到生产环境。',
    '本人上星期五将 Redis 部署到生产环境。',
    '本人周五将 Redis 部署到生产环境。',
    '本人已将在周五上线的 Redis 服务部署到生产环境。',
    '本人将在周五上线的 Redis 服务部署到生产环境。',
    '本人将在周五上线的 Java 和 Redis 服务部署到生产环境。',
    '本人将在周五上线一段时间的 Redis 服务重新部署到生产环境。',
    '本人将在周五部署过两次的 Redis 集群重新部署到生产环境。',
    '本人将在周五部署完成的 Redis 集群重新部署到生产环境。',
    '本人将在周五部署好后接手的 Redis 集群重新部署到生产环境。',
    '本人将在周五验收中验证过的 Redis 部署到生产环境。',
    '本人已在生产环境部署 Redis 后将在周五把 PostgreSQL 部署到生产环境。',
    '本人将在周五上线，实际已把 Redis 部署到生产环境。',
    '本人将在周五，实际已把 Redis 部署到生产环境。',
  ]) assert.equal(judge(redis, project(`- ${quote}`)).status, 'direct', quote)
})

test('negated, conflicting or other-owned work cannot satisfy an exact project criterion', () => {
  const java = criterion('java')
  assert.equal(judge(java, '## 技能\n- 熟悉 Java，未在项目中使用。').status, 'unmet')
  assert.equal(judge(java, project('- 我熟悉 Java, but never used it in a project. 实现 API。')).status, 'unmet')
  assert.equal(judge(java, project('- Java 后端接口由后端团队实现。')).reason, 'other-owner')
  assert.equal(judge(java, project('- 团队使用 Java 实现后端接口。')).status, 'unverified')
  assert.equal(judge(java, project('- 使用 Java 实现后端接口。', '项目角色：未参与开发')).status, 'unverified')
  assert.equal(judge(java, project('- I implemented a service using Java.')).status, 'direct')
  const training = judge(java, '## 教育背景\n### 虚构高校\n- 本人在培训中使用 Java 编写练习。')
  assert.equal(training.status, 'unverified')
  assert.equal(training.evidence[0].source, 'other')
  assert.equal(training.evidence[0].project, '')
  assert.equal(judge(java, project('- 未在生产环境使用 Java 接口。')).status, 'unverified')
  const conflicting = judge(java, project('- 使用 Java 实现接口。\n- 尚未在项目中使用 Java。'))
  assert.equal(conflicting.reason, 'conflicting-evidence')
  assert.equal(conflicting.evidence.length, 2)
})

test('provenance is opt-in and its role text stays within the original project', () => {
  const resume = project('- 使用 Java 实现接口。\n### 虚构通知工具\n- 使用 Java 校验通知。')
  const [first, second] = provenance(resume).filter(item => item.evidence.includes('Java'))
  assert.equal(first.roleEvidence, role)
  assert.equal(second.roleEvidence, '')
  assert.ok(extractEngineeringFacts(resume).every(item => !Object.hasOwn(item, 'roleEvidence') && !Object.hasOwn(item, 'source')))
})

test('a bilingual action qualifier and its scope must be established in one candidate project', () => {
  const recovery = criterion('lease', [], 'project', { alternatives: [
    { terms: ['租约', 'lease', 'leases'], depth: 'project', actions: ['恢复', 'recovered'], qualifiers: [['失效', '过期', 'expired']] },
  ] })
  assert.equal(judge(recovery, project('- 实现租约失效后的任务恢复，\n拒绝旧 Worker 的提交。')).status, 'direct')
  const isolated = project('- 开发租约状态接口。\n### 虚构会话项目\n项目角色：负责人\n- 实现过期会话恢复。')
  assert.equal(judge(recovery, isolated).status, 'partial')
  assert.equal(judge(recovery, project('- 使用租约管理接口。\n- 恢复失效任务。')).status, 'partial')
})

const facts = provenance(project('- 使用 PostgreSQL 实现任务接口。\n- 使用 FastAPI 校验接口。'))
function scenario(total, direct, missing, overrides = {}) {
  const requirements = Array.from({ length: total }, (_, i) => criterion(`required-${i}`, i < direct ? ['FastAPI'] : ['Java'], 'project', { hard: i === total - 1 }))
  const rows = requirements.map((item, i) => [item.id, i < direct ? facts : i === total - 1 ? missing : []])
  return assess(requirements, rows, overrides)
}

test('strict unrounded threshold handles 80, below, above, and points near display rounding', () => {
  const exact = scenario(5, 4, [])
  assert.deepEqual([exact.score, exact.displayScore, exact.highMatch, exact.recommend], [80, '80', false, false])
  assert.equal(scenario(5, 3, []).highMatch, false)
  // A structured item can refer to independent abilities in the same technology.
  const items = Array.from({ length: 333 }, (_, i) => criterion(`point-${i}`, ['FastAPI'], 'project', { hard: i < 266 }))
  const rows = items.map((item, i) => [item.id, i < 266 ? facts : i === 266 ? provenance('## 技能\n熟悉 FastAPI。') : []])
  const high = assess(items, rows)
  assert.equal(high.highMatch && high.recommend, true)
  assert.ok(Number(high.displayScore) > 80)
  const lower = scenario(332, 265, provenance('## 技能\n熟悉 Java。'))
  assert.ok(Number(lower.displayScore) < 80)
})

test('high score preserves hard gaps for partial, missing, denied and unverified evidence', () => {
  const incomplete = scenario(10, 9, undefined)
  for (const [source, status] of [
    [[], 'missing'],
    [provenance('## 技能\n熟悉 Java，参与过学习。'), 'partial'],
    [provenance(project('- 尚未在项目中使用 Java。')), 'unmet'],
    [provenance(project('- Java 服务由同事实现。')), 'unverified'],
    [undefined, 'unverified'],
  ]) {
    const result = scenario(10, 9, source)
    assert.equal(result.highMatch, true)
    assert.equal(result.recommend, false)
    assert.equal(result.hardGaps[0].status, status)
  }
  assert.equal(incomplete.score, 90)
  assert.equal(incomplete.reason, 'confirmed-scope-only')
})

test('explicit alternatives count once and bonus/duty evidence stays outside coverage', () => {
  const alternatives = { alternatives: [{ terms: ['Java'], depth: 'project' }, { terms: ['FastAPI'], depth: 'project' }, { terms: ['PostgreSQL'], depth: 'project' }] }
  const items = [criterion('or', [], 'project', alternatives), criterion('and'), criterion('bonus', [], 'project', { ...alternatives, section: 'preferred' }), criterion('duty', [], 'project', { ...alternatives, section: 'duties' })]
  const result = assess(items, items.map(item => [item.id, facts]))
  assert.equal(result.score, 50)
  assert.equal(result.counts.direct, 1)
  assert.equal(result.preferred[0].status, 'direct')
  assert.equal(result.duties[0].status, 'direct')
  assert.equal(result.hardGaps[0].id, 'and')
})

test('unavailable, missing or incomplete inputs fail closed, including duplicate criterion IDs', () => {
  const item = criterion('api', ['FastAPI'])
  const rows = [[item.id, facts]]
  assert.equal(assess([item], rows, { resumeAvailable: false }).reason, 'no-resume')
  assert.equal(assess([item], rows, { retrieval: 'unavailable' }).score, null)
  assert.equal(assess([], []).reason, 'no-required-criteria')
  assert.equal(assess([item, item], rows).reason, 'invalid-criteria')
  const incomplete = assess([item], rows, { scopeComplete: false, retrieval: 'keyword' })
  assert.equal(incomplete.retrieval, 'keyword')
  assert.equal(incomplete.highMatch, true)
  assert.equal(incomplete.recommend, false)
  assert.equal(assess([item], rows).recommend, true)
})

test('a ranked direct quote cannot hide adverse evidence outside the top three for a hard condition', () => {
  const java = criterion('java')
  const all = provenance('## 项目经历\n### 水杉\n- 本人使用 Java 实现项目功能。\n- 本人使用 Java 实现项目接口。\n- 本人使用 Java 实现项目后端。\n### 梧桐\n- 本人从未使用 Java。')
  const result = assess([java], [[java.id, all.slice(0, 3)]], { hardEvidence: all })
  assert.equal(result.recommend, false)
  assert.equal(result.hardGaps[0].reason, 'conflicting-evidence')
  assert.deepEqual(result.hardGaps[0].evidence.map(item => item.project), ['水杉', '梧桐'])
  const onlyDenial = assess([java], [[java.id, []]], { hardEvidence: all.slice(-1) })
  assert.equal(onlyDenial.hardGaps[0].status, 'unmet')
  assert.equal(onlyDenial.hardGaps[0].evidence[0].project, '梧桐')
  const onlyPositiveOutsideRanking = assess([java], [[java.id, []]], { hardEvidence: all.slice(0, 3) })
  assert.equal(onlyPositiveOutsideRanking.hardGaps[0].status, 'missing')
})

test('keyword fallback can retrieve native-language aliases for the same technical requirement', () => {
  const parsed = parseTechnicalRequirements('任职要求：\n必须熟悉 RAG。')
  const all = provenance('## 技能\n掌握检索增强生成。')
  const rankings = keywordCandidates(parsed.requirements.map(evidenceQuery), all.map(fact => ({ id: fact.id, text: fact.evidence })))
  assert.deepEqual(rankings.get(parsed.requirements[0].id), [all[0].id])
})

test('keyword fallback replaces plan-only results with evidence for an explicit alternative', () => {
  const plans = ['计划', '打算', '希望'].map(verb => `本人${verb}将 Redis 部署到生产环境。`)
  const cache = '本人使用 Redis 缓存预约查询。'
  for (const clause of ['Redis 缓存实操或 Redis 生产部署经验', 'Redis 生产部署经验或 Redis 缓存实操']) {
    const { requirements: [requirement] } = parseTechnicalRequirements(`任职要求：\n必须有 ${clause}。`)
    for (const quotes of [[...plans, cache], [...plans], [...plans, cache, '本人未使用 Redis 缓存预约查询。']]) {
      const facts = provenance(project(quotes.map(quote => `- ${quote}`).join('\n')))
      const rankings = keywordCandidates([evidenceQuery(requirement)], facts.map(({ id, evidence: text }) => ({ id, text })))
      const ids = rankings.get(requirement.id)
      const byId = new Map(facts.map(fact => [fact.id, fact]))
      const candidates = ids.map(id => byId.get(id))
      assert.equal(ids.length, 3)
      assert.equal(new Set(ids).size, 3)
      if (quotes.includes(cache)) assert.ok(candidates.some(fact => fact.evidence === cache), clause)
      const result = assess([requirement], [[requirement.id, candidates]], { hardEvidence: facts, retrieval: 'keyword' })
      const genuine = quotes.includes(cache) && !quotes.at(-1).includes('未使用')
      assert.equal(result.recommend, genuine, quotes.at(-1))
      assert.equal(result.required[0].status, genuine ? 'direct' : 'unverified', quotes.at(-1))
      if (genuine) assert.equal(result.required[0].evidence[0].quote, cache)
    }
  }
})

test('an unfulfilled alternative cannot push confirmed deployment evidence out of the keyword results', () => {
  const deployment = '本人将 Redis 部署到生产环境。'
  const facts = provenance(project([
    '本人计划将 Redis 部署到生产环境。',
    '本人打算将 Redis 部署到生产环境。',
    deployment,
    '本人计划部署 Kafka。',
  ].map(quote => `- ${quote}`).join('\n')))
  for (const clause of ['Redis 生产部署经验或 Kafka 生产部署经验', 'Kafka 生产部署经验或 Redis 生产部署经验']) {
    const { requirements: [requirement] } = parseTechnicalRequirements(`任职要求：\n必须有 ${clause}。`)
    const ids = keywordCandidates([evidenceQuery(requirement)], facts.map(({ id, evidence: text }) => ({ id, text }))).get(requirement.id)
    assert.deepEqual(ids, facts.slice(0, 3).map(fact => fact.id))
    const result = assess([requirement], [[requirement.id, facts.filter(fact => ids.includes(fact.id))]], { hardEvidence: facts, retrieval: 'keyword' })
    assert.equal(result.recommend, true)
    assert.equal(result.required[0].evidence[0].quote, deployment)
  }
})

test('an excerpt absent from the model ranking cannot fill a recovered OR slot', () => {
  const { requirements: [requirement] } = parseTechnicalRequirements('任职要求：\n必须有 Redis 部署经验或 Redis 缓存实操。')
  const excerpts = [
    { id: 'plan', text: '本人计划将 Redis 部署到生产环境。' },
    { id: 'intend', text: '本人打算将 Redis 部署到生产环境。' },
    { id: 'hope', text: '本人希望将 Redis 部署到生产环境。' },
    { id: 'nearby', text: '本人使用 JavaScript 缓存预约查询。' },
    { id: 'cache', text: '本人使用 Redis 缓存预约查询。' },
  ]
  const select = evidenceSelector(excerpts)
  const ranked = ['plan', 'intend', 'hope', 'nearby']
  assert.deepEqual(select(ranked, requirement.alternatives), ranked.slice(0, 3))
  assert.deepEqual(select([...ranked, 'cache'], requirement.alternatives), ['plan', 'intend', 'cache'])
})

test('keyword fallback keeps explicit and implied production conflicts for an OR requirement without a hard marker', () => {
  const { requirements: [requirement] } = parseTechnicalRequirements('任职要求：\nRedis 生产部署经验或 Kafka 生产部署经验。')
  assert.equal(requirement.hard, false)
  for (const denial of ['本人从未将 Redis 部署到生产环境。', '本人计划将 Redis 部署到生产环境，没做。']) {
    const facts = provenance(project([
      '本人已将 Redis 部署到生产环境。',
      '本人更新 Redis 生产环境部署文档。',
      denial,
      '本人将 Kafka 部署到预发环境。',
    ].map(quote => `- ${quote}`).join('\n')))
    const ids = keywordCandidates([evidenceQuery(requirement)], facts.map(({ id, evidence: text }) => ({ id, text }))).get(requirement.id)
    const result = assess([requirement], [[requirement.id, facts.filter(fact => ids.includes(fact.id))]], { retrieval: 'keyword' })
    assert.equal(result.required[0].reason, 'conflicting-evidence', denial)
    assert.equal(result.recommend, false)
  }
})

test('hard technology denials without an engineering verb can be extracted in either language', () => {
  const java = criterion('java')
  for (const quote of ['本人没有 Java 项目经验。', 'I have no Java project experience.', 'I have no Java experience.']) {
    const all = extractEngineeringFacts(project(`- ${quote}`), { includeProvenance: true, matchTechnicalLine: matchCriterionLines([java]) })
    assert.equal(assess([java], [[java.id, all]]).hardGaps[0].status, 'unmet', quote)
  }
})

test('an ambiguous soft evidence row is worth zero and does not mask satisfied hard requirements', () => {
  const criteria = Array.from({ length: 10 }, (_, index) => criterion(`row-${index}`,
    [index === 9 ? 'Java' : 'FastAPI'], 'project', { hard: index === 0 }))
  const teamOnly = provenance(project('- 团队使用 Java 实现接口。'))
  const rows = criteria.map((item, index) => [item.id, index === 9 ? teamOnly : facts])
  const result = assess(criteria, rows)
  assert.equal(result.score, 90)
  assert.equal(result.counts.unverified, 1)
  assert.equal(result.recommend, true)
})

test('colloquial and contracted denials keep a high score from recommending a hard requirement', () => {
  const matchTechnicalLine = matchCriterionLines([criterion('java')])
  for (const quote of [
    '本人没使用过 Java。',
    '本人没用 Java 实现接口。',
    '本人未实际通过 Java 实现接口。',
    '本人从没有用过 Java。',
    'I haven’t used Java on a project.',
    'I hadn’t used Java on a project.',
    "I hadn't used Java on a project.",
    '我熟悉 Java，但没用过。',
  ]) {
    const excerpts = extractEngineeringFacts(project(`- ${quote}`), { includeProvenance: true, matchTechnicalLine })
    const result = scenario(10, 9, excerpts)
    assert.equal(result.score, 90, quote)
    assert.equal(result.highMatch, true, quote)
    assert.equal(result.recommend, false, quote)
    assert.equal(result.hardGaps[0].status, 'unmet', quote)
    assert.equal(result.hardGaps[0].evidence[0].quote, quote)
  }
})

test('the same denial forms preserve the difference between project work and production deployment', () => {
  const production = criterion('prod', ['PostgreSQL'], 'production')
  const handsOn = criterion('project', ['PostgreSQL'])
  for (const quote of [
    '本人没在生产环境部署过 PostgreSQL。',
    '本人未能在生产环境部署 PostgreSQL。',
    '本人没把 PostgreSQL 部署到生产环境。',
    '本人未能把 PostgreSQL 部署到生产环境。',
    '熟悉 PostgreSQL，但没在生产环境部署过。',
    'I am familiar with PostgreSQL, but haven’t yet deployed it to production.',
  ]) {
    const result = judge(production, project(`- ${quote}`))
    assert.equal(result.status, 'unmet', quote)
    assert.equal(result.evidence[0].quote, quote)
  }
  const evidence = project('- 本人使用 PostgreSQL 实现接口，但没在生产环境部署过。')
  assert.equal(judge(handsOn, evidence).status, 'direct')
  assert.equal(judge(production, evidence).status, 'unmet')
  assert.equal(judge(production, project('- 本人在生产环境部署 PostgreSQL。')).status, 'direct')
  assert.equal(judge(production, project('- I have deployed PostgreSQL to production.')).status, 'direct')
  for (const followup of ['the test team haven’t deployed it', 'I haven’t deployed it elsewhere', 'I haven’t deployed it outside production']) {
    assert.equal(judge(production, project(`- I deployed PostgreSQL to production; ${followup}.`)).status, 'direct', followup)
  }
  for (const quote of [
    '本人没在测试环境部署过 PostgreSQL。',
    'I haven’t deployed PostgreSQL to staging.',
    'I haven’t deployed PostgreSQL outside production.',
  ]) {
    const scopedDenial = project(`- 本人在生产环境部署 PostgreSQL。\n- ${quote}`)
    assert.equal(judge(production, scopedDenial).status, 'direct', quote)
    assert.equal(judge(handsOn, scopedDenial).status, 'direct', quote)
    assert.equal(judge(production, project(`- ${quote}`)).status, 'unverified', quote)
  }
  assert.equal(judge(handsOn, project('- I haven’t deployed PostgreSQL.')).status, 'unverified')
  assert.equal(judge(handsOn, project('- I haven’t deployed PostgreSQL. I used PostgreSQL for an invoice API.')).status, 'direct')
  const deployment = criterion('deploy', ['PostgreSQL'], 'project', { alternatives: [{ terms: ['PostgreSQL'], depth: 'project', actions: ['部署', 'deployed'] }] })
  assert.equal(judge(deployment, project('- I haven’t deployed PostgreSQL.')).status, 'unmet')
  for (const clause of ['I didn’t just deploy PostgreSQL', 'I hadn’t just deployed PostgreSQL']) {
    assert.equal(judge(handsOn, project(`- ${clause}.`)).status, 'unverified', clause)
    assert.equal(judge(handsOn, project(`- ${clause}. I used PostgreSQL for an invoice API.`)).status, 'direct', clause)
  }
})

test('technical experience cannot borrow production deployment from another sequenced action', () => {
  const postgres = criterion('postgres-prod', ['PostgreSQL', 'Postgres'], 'production')
  const redis = criterion('redis-prod', ['Redis'], 'production')
  for (const quote of [
    '本人使用 PostgreSQL 实现预约接口后将 Redis 部署到生产环境。',
    '本人使用 Postgres 实现预约接口以后把 Redis 部署到生产环境。',
    '本人将 Redis 部署到生产环境前使用 PostgreSQL 实现预约接口。',
    '本人使用 PostgreSQL 实现预约接口随后把 Redis 部署到生产环境。',
    '本人先用 PostgreSQL 实现接口再将 Redis 部署到生产环境。',
    '本人使用 PostgreSQL 实现预约接口随后成功将 Redis 部署到生产环境。',
    '本人使用 PostgreSQL 实现预约接口后最终将 Redis 部署到生产环境。',
    'I deployed Redis to production after I implemented the booking API using PostgreSQL.',
    'I deployed Redis to production before using PostgreSQL to build the booking API.',
    'I deployed Redis to production while using PostgreSQL to build a separate prototype.',
  ]) {
    const all = provenance(project(`- ${quote}`))
    const scored = assess([postgres], [[postgres.id, all]], { hardEvidence: all })
    assert.equal(scored.required[0].status, 'partial', quote)
    assert.equal(scored.recommend, false, quote)
    assert.equal(scored.hardGaps[0].evidence[0].quote, quote)
    assert.equal(judge(redis, project(`- ${quote}`)).status, 'direct', quote)
  }
  assert.equal(judge(postgres, project('- I deployed PostgreSQL to production after building an API with Redis.')).status, 'direct')
  assert.equal(judge(postgres, project('- I deployed PostgreSQL to production after the rehearsal.')).status, 'direct')
  const separateTest = judge(postgres, project('- I deployed PostgreSQL to production after I used Redis in a test environment.'))
  assert.equal(separateTest.status, 'direct')
  assert.equal(separateTest.evidence[0].excerpt, 'I deployed PostgreSQL to production')
  for (const quote of [
    '本人在生产环境部署 PostgreSQL，实际只在测试环境演练。',
    '本人在生产环境部署 PostgreSQL 后实际只在测试环境演练。',
    '本人使用 Redis 开发接口后李某在生产环境部署 PostgreSQL。',
    '本人使用 Redis 开发接口随后李某在生产环境部署 PostgreSQL。',
    'I used Redis to build an API before Alex deployed PostgreSQL to production.',
    'I deployed PostgreSQL to production while it only ran in staging.',
    'I deployed PostgreSQL to production while I actually only ran it in staging.',
    'I deployed PostgreSQL to production while the deployment was actually only in staging.',
    '本人在生产环境部署 PostgreSQL 随后它仅在测试环境运行。',
  ]) {
    assert.notEqual(judge(postgres, project(`- ${quote}`)).status, 'direct', quote)
  }
  for (const quote of [
    'I deployed PostgreSQL to production while I only used Redis in staging.',
    'I deployed PostgreSQL to production while I tested it only in staging.',
  ]) {
    assert.equal(judge(postgres, project(`- ${quote}`)).status, 'direct', quote)
  }
  const qualified = criterion('qualified', ['Redis'], 'production', {
    alternatives: [{ terms: ['Redis'], depth: 'production', actions: ['部署'], qualifiers: [['预约接口']] }],
  })
  assert.equal(judge(qualified, project('- 本人使用 PostgreSQL 实现预约接口后将 Redis 部署到生产环境。')).status, 'partial')
  assert.equal(judge(qualified, project('- 本人将预约接口所用 Redis 部署到生产环境。')).status, 'direct')
  const docker = criterion('docker', ['Docker'], 'production')
  assert.equal(judge(docker, project('- 本人使用 Docker 将预约服务部署到生产环境。')).status, 'direct')
})
