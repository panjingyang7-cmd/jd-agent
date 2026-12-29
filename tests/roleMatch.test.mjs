import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeRoleMatch, prepareRoleMatch, recommendRole, roleCriteria, scoreRoleRows, verifyRoleRows } from '../extension/src/core/roleMatch.js'
import { createRoleResumeIndex, rankRoleEvidence } from '../extension/src/core/roleEvidence.js'

const resume = '## 项目经历\n### 预约系统\n- 本人使用 Python 实现预约接口。\n## 技能\n熟悉 SQL。'
const analyze = (jd, text = resume) => analyzeRoleMatch({ prepared: prepareRoleMatch({ jd, resume: text }) })

test('wording and duplicated requirements do not boost the same capability', () => {
  const output = roleCriteria('岗位职责：\n1. 负责开发预约接口。\n2、开发预约接口。\n任职要求：\n掌握 SQL。\n熟悉 SQL。\n加分项：\n有开源项目。')
  assert.deepEqual(output.criteria.map(row => row.group), ['duties', 'requirements', 'preferred'])
  assert.ok(output.criteria.filter(row => row.group !== 'preferred').every(row => row.sources.length === 2))
})

test('OR, AND, explicit denial, and conflict stay distinct without a model', async () => {
  const base = '任职要求：\n熟悉 SQL。\n'
  const absent = await analyze(base + '必须有 Go 项目经验。')
  assert.equal(absent.rows.find(row => row.group === 'gate').status, 'missing')
  assert.equal(absent.metrics.score, 100)
  assert.equal(absent.recommendation.code, 'confirm')
  assert.equal(absent.modelUsed, false)
  const any = await analyze(base + '必须有 Go 或 Python 项目经验。')
  assert.equal(any.rows.find(row => row.group === 'gate').status, 'direct')
  assert.equal(any.recommendation.code, 'confirm')
  const withDuty = [...any.rows, { group: 'duties', status: 'direct' }]
  assert.equal(recommendRole(withDuty, scoreRoleRows(withDuty), false).code, 'priority')
  const both = await analyze(base + '必须熟悉 Go 和 Python。')
  assert.equal(both.rows.find(row => row.group === 'gate').status, 'partial')
  assert.equal(both.recommendation.code, 'confirm')
  const denied = '任职要求：\n必须有 Go 项目经验。'
  const explicit = await analyze(denied, resume + '\n- 本人没有 Go 项目经验。')
  assert.equal(explicit.rows[0].status, 'unmet')
  assert.equal(explicit.recommendation.code, 'lower')
  const contradictory = await analyze(denied, resume + '\n## 项目经历\n### Go 实例\n- 本人使用 Go 实现预约接口。\n- 本人没有 Go 项目经验。')
  assert.equal(contradictory.rows[0].status, 'unverified')
  assert.equal(contradictory.recommendation.code, 'confirm')
})

test('only explicit requirements are gates, and unverified credentials remain open', async () => {
  const jd = '任职要求：\n必须具备本科及以上学历。\n有 Go 经验优先。\n不要求 Java 项目经历。'
  const result = await analyze(jd, resume + '\n最高学历：硕士。')
  assert.deepEqual(result.rows.filter(row => row.group === 'gate').map(row => row.status), ['direct'])
  assert.equal(result.rows.find(row => row.group === 'preferred').text, '有 Go 经验优先。')
  const mixed = await analyze('任职要求：\n必须有 Go 项目经验，不要求 Java 项目经验。')
  assert.equal(mixed.rows[0].group, 'gate')
  assert.equal(mixed.rows[0].status, 'unverified')
  const ambiguous = await analyze(jd, resume + '\n硕士项目涉及预约系统。')
  assert.equal(ambiguous.rows.find(row => row.group === 'gate').status, 'unverified')
})

test('hybrid candidates can retrieve paraphrases but cannot become evidence by ranking alone', () => {
  const index = createRoleResumeIndex('## 项目经历\n### 订单平台\n本人建立失败任务补偿机制。\n### 另一个项目\n本人搭建数据看板。')
  const question = { id: 1, query: '负责异步任务重试', text: '负责异步任务重试', group: 'duties', status: 'unverified' }
  assert.equal(rankRoleEvidence([question], index, null).get(1)[0].id, 1)
  const combined = rankRoleEvidence([question], index, new Map([[1, [2, 1]]])).get(1)
  assert.equal(combined.length, 2)
  const rows = verifyRoleRows('{"rows":[]}', [{ row: question, excerpts: combined }])
  assert.equal(rows.get(1).status, 'unverified')
})

test('review rejects fabricated, duplicated, team and planned evidence and downgrades participation', () => {
  const index = createRoleResumeIndex('## 项目经历\n### 预约系统\n本人参与维护数据看板。\n团队负责搭建数据看板。\n本人计划搭建数据看板。\n### 预约系统\n本人搭建数据看板。')
  const row = { id: 1, group: 'duties', text: '主导搭建数据看板', status: 'unverified' }
  const review = [{ row, excerpts: index.evidence }]
  const assess = evidence => verifyRoleRows(JSON.stringify({ rows: [{ id: 1, status: 'direct', evidence }] }), review).get(1)
  assert.equal(assess([1]).status, 'partial')
  for (const ids of [[2], [3], [99], [1, 4]]) assert.equal(assess(ids).status, 'unverified')
  assert.equal(verifyRoleRows('{"rows":[{"id":1,"status":"direct","evidence":[1]},{"id":1,"status":"missing"}]}', review).get(1).status, 'unverified')
  assert.equal(verifyRoleRows('bad JSON', review), null)
})

test('training and test deployments cannot prove management or production experience', () => {
  const { evidence } = createRoleResumeIndex('本人参与团队管理培训。\n本人在测试环境部署 PostgreSQL。')
  const requirements = [
    { id: 1, group: 'requirements', text: '具备团队管理经验。', status: 'unverified' },
    { id: 2, group: 'duties', text: '在生产环境部署 PostgreSQL。', status: 'unverified' },
  ]
  const answers = requirements.map(row => ({ id: row.id, status: 'direct', evidence: [row.id] }))
  const rows = verifyRoleRows(JSON.stringify({ rows: answers }), requirements.map(row => ({ row, excerpts: evidence })))
  assert.equal(rows.get(1).status, 'unverified')
  assert.equal(rows.get(2).status, 'partial')
})

test('only weighted capabilities count and partial input blocks a strong recommendation', () => {
  const rows = [
    { group: 'duties', status: 'transferable' }, { group: 'requirements', status: 'direct' },
    { group: 'preferred', status: 'unmet' }, { group: 'gate', status: 'direct' },
  ]
  const metrics = scoreRoleRows(rows)
  assert.equal(metrics.score, 70)
  assert.equal(recommendRole(rows, metrics, false).code, 'apply')
  assert.equal(scoreRoleRows(rows, { scopeLimited: true }).score, null)
  const strong = rows.map(row => row.group === 'duties' ? { ...row, status: 'direct' } : row)
  assert.equal(recommendRole(strong, scoreRoleRows(strong), false).code, 'priority')
  assert.equal(recommendRole(strong, scoreRoleRows(strong, { unclassified: true }), false).code, 'confirm')
})

test('priority preserves gates and scope when long inputs omit core conditions', () => {
  const jd = ['岗位职责：', ...Array.from({ length: 30 }, (_, index) => `维护系统 ${index}。`),
    '任职要求：', '必须有 Go 项目经验。', '加分项：', '有开源项目。', '福利待遇：', '年假。'].join('\n')
  const position = roleCriteria(jd)
  assert.equal(position.criteria.length, 24)
  assert.equal(position.criteria[0].group, 'gate')
  assert.equal(position.omitted, 8)
  assert.equal(position.omittedCore, true)
  assert.ok(position.criteria.some(item => item.group === 'preferred'))
  assert.ok(!position.criteria.some(item => item.text === '年假。'))
})

test('locally decided matches use zero calls; ambiguous evidence uses one bounded request', async t => {
  t.mock.method(globalThis, 'fetch', async (_endpoint, options) => {
    const payload = JSON.parse(options.body)
    assert.equal(payload.max_tokens, 850)
    assert.ok(payload.messages[1].content.length <= 6200)
    assert.doesNotMatch(payload.messages[1].content, /不可发送的个人备注|完整简历/)
    const { criteria } = JSON.parse(payload.messages[1].content)
    assert.ok(criteria.every(item => item.kind !== 'gate' && item.evidence.length <= 3))
    const rows = criteria.map(item => ({ id: item.id, status: 'transferable', evidence: [item.evidence[0].id] }))
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ rows }) } }] }))
  })
  globalThis.window = globalThis
  t.after(() => { delete globalThis.window })
  const settings = { baseURL: 'http://127.0.0.1/v1', model: 'test' }
  const local = prepareRoleMatch({ jd: '岗位职责：使用 Python 实现预约接口。\n任职要求：熟悉 SQL。', resume })
  const free = await analyzeRoleMatch({ prepared: local, settings })
  assert.equal(free.modelUsed, false)
  assert.equal(free.recommendation.code, 'priority')
  const prepared = prepareRoleMatch({ jd: '岗位职责：建立失败任务补偿机制。\n任职要求：熟悉 SQL。',
    resume: resume + '\n本人实现后台任务重试。\n不可发送的个人备注。' })
  const result = await analyzeRoleMatch({ prepared, settings })
  assert.equal(globalThis.fetch.mock.callCount(), 1)
  assert.equal(result.rows.find(row => row.group === 'duties').status, 'transferable')
  assert.equal(result.recommendation.code, 'apply')
})

test('optional review sends only previously unseen candidates and keeps it to one extra call', async t => {
  const batches = []
  t.mock.method(globalThis, 'fetch', async (_endpoint, options) => {
    const { criteria } = JSON.parse(JSON.parse(options.body).messages[1].content)
    batches.push(criteria[0].evidence.map(row => row.id))
    const status = batches.length === 1 ? 'missing' : 'transferable'
    const rows = criteria.map(item => ({ id: item.id, status, evidence: [item.evidence[0].id] }))
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ rows }) } }] }))
  })
  globalThis.window = globalThis
  t.after(() => { delete globalThis.window })
  const settings = { baseURL: 'http://127.0.0.1/v1', model: 'test' }
  const related = ['预约', '支付', '库存', '报警', '物流'].map(name => `本人实现${name}任务的重试机制。`)
  const prepared = prepareRoleMatch({ jd: '岗位职责：建立失败任务补偿机制。', resume: related.join('\n') })
  const first = await analyzeRoleMatch({ prepared, settings })
  assert.equal(first.canReview, true)
  assert.equal(batches.length, 1)
  const second = await analyzeRoleMatch({ prepared, previous: first, settings })
  assert.equal(second.canReview, false)
  assert.equal(second.rows[0].status, 'transferable')
  assert.equal(batches.length, 2)
  assert.ok(batches[1].every(id => !batches[0].includes(id)))
})
