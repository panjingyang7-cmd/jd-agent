import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { engineeringPlan, extractEngineeringFacts, engineeringAngles, writingResume, checkEngineeringEvidence, stripVerifiedNumbers, checkMetricScope } from '../extension/src/core/engineering.js'
import { matchingMetadata, prepareResumeContext } from '../extension/src/core/matching.js'
import { generateVariants } from '../extension/src/core/generate.js'
import { checkGreeting } from '../extension/src/core/check.js'
import { extractAnchors } from '../extension/src/core/anchors.js'
globalThis.window = globalThis
const cases = JSON.parse(await readFile('examples/engineering-cases.json', 'utf8'))
const resume = cases[0].resume
const planFor = id => { const item = cases.find(c => c.id === id); return matchingMetadata(item.jd, item.resume) }

test('one resume produces different task evidence for backend, retrieval, tools and interaction jobs', () => {
  assert.deepEqual(planFor('backend-recovery').engineering.selected.map(fact => fact.task), ['queue', 'recovery', 'consistency'])
  assert.deepEqual(planFor('retrieval-quality').engineering.selected.map(fact => fact.task), ['retrieval', 'rerank'])
  assert.equal(planFor('tool-permissions').engineering.selected[0].task, 'access')
  assert.equal(planFor('realtime-service').engineering.selected[0].task, 'interaction')
  assert.equal(planFor('evaluation-scope').engineering.selected[0].task, 'evaluation')
})

test('facts retain project ownership, participation and source quotes', () => {
  const facts = extractEngineeringFacts(resume)
  const recovery = facts.find(fact => fact.evidence.includes('租约过期'))
  const retrieval = facts.find(fact => fact.evidence.includes('回填父块'))
  assert.equal(recovery.project, '示例任务处理服务')
  assert.equal(retrieval.project, '示例知识库服务')
  assert.equal(recovery.role, '参与')
  assert.ok(resume.includes(recovery.evidence))
  assert.ok(facts.find(fact => fact.evidence.includes('仅了解 vLLM')).strength === 'awareness')
})

const wrappedQueueJd = '岗位职责：实现后台任务队列并支持 Worker 领取。'
const wrappedQueueQuote = '实现后台任务队列，通过\nPostgreSQL 持久化任务并支持 Worker 并发领取。'
const wrappedQueueResume = `## 项目经历
### 示例预约服务
项目角色：
协助开发
- ${wrappedQueueQuote}
### 示例通知工具
项目角色：主导
- 使用 Redis 保存会话。`

test('wrapped project work keeps the action, mechanism, role and project in the writing context', async t => {
  const plan = matchingMetadata(wrappedQueueJd, wrappedQueueResume)
  const [fact] = plan.engineering.selected
  assert.deepEqual(fact && { project: fact.project, role: fact.role, evidence: fact.evidence, task: fact.task }, {
    project: '示例预约服务', role: '参与', evidence: wrappedQueueQuote, task: 'queue',
  })
  assert.ok(fact.actions.includes('持久化'))
  assert.ok(checkEngineeringEvidence('我主导后台任务队列，通过 PostgreSQL 持久化任务并支持 Worker 领取。', plan).some(issue => issue.includes('角色升级')))
  t.mock.method(globalThis, 'fetch', async (_url, request) => {
    const [system] = JSON.parse(request.body).messages
    assert.ok(system.content.includes(`项目：示例预约服务；角色：参与\n${wrappedQueueQuote}`))
    assert.ok(!system.content.includes('示例通知工具'))
    return new Response(JSON.stringify({ choices: [{ message: { content: '我参与后台任务队列实现，通过 PostgreSQL 持久化任务并支持 Worker 领取。' } }] }))
  })
  await generateVariants({ jd: wrappedQueueJd, resumeText: wrappedQueueResume, count: 1, settings: { baseURL: 'http://localhost/v1', model: 'mock', jdAnchors: false } })
})

test('wrapped engineering evidence stops at new items, projects and sections', () => {
  const start = '## 项目经历\n### 示例预约服务\n- 参与实现后台任务队列，通过'
  const mechanism = 'PostgreSQL 持久化任务并支持 Worker 并发领取。'
  for (const boundary of ['\n- ', '\n• ', '\n1) ', '\n\n', '\n### 示例通知工具\n', '\n项目名称：示例通知工具\n', '\n专业技能\n']) {
    const facts = extractEngineeringFacts(`${start}${boundary}${mechanism}`)
    assert.ok(!facts.some(fact => fact.evidence.includes('后台任务队列') && fact.evidence.includes('Worker')), JSON.stringify(boundary))
  }
  const skills = extractEngineeringFacts(`${start}\n专业技能\n${mechanism}`)
  assert.ok(skills.some(fact => fact.evidence === mechanism && !fact.project && fact.strength === 'listed'))
})

test('a wrapped role field can contain a project action as well as the role', () => {
  const evidence = `参与${wrappedQueueQuote}`
  const input = `## 项目经历\n### 示例预约服务\n项目角色：\n${evidence}\n### 示例通知工具\n项目角色：主导\n- 使用 Redis 保存会话。`
  const plan = matchingMetadata(wrappedQueueJd, input)
  const [fact] = plan.engineering.selected
  assert.deepEqual(fact && { project: fact.project, role: fact.role, evidence: fact.evidence }, {
    project: '示例预约服务', role: '参与', evidence,
  })
  assert.ok(fact.actions.includes('持久化'))
  assert.ok(!fact.evidence.includes('Redis'))
})

test('wrapped role fields do not ground work explicitly denied or attributed to others', () => {
  const project = '## 项目经历\n### 示例预约服务\n项目角色：\n'
  const mechanism = '\nPostgreSQL 持久化任务并支持 Worker 并发领取。'
  for (const role of [
    '参与需求整理，未参与实现后台任务队列，通过',
    '负责需求整理，未负责实现后台任务队列，通过',
    '负责需求整理，后台任务队列由同事通过',
    '负责需求整理，后台任务队列由后端团队通过',
    '负责需求整理，后台任务队列交由平台组通过',
  ]) {
    const evidence = role + mechanism
    const proposal = { requirement: '实现后台任务队列', evidence, action: '领取', mechanism: 'PostgreSQL 持久化任务' }
    assert.deepEqual(engineeringPlan(wrappedQueueJd, project + evidence, [proposal]).selected, [], role)
  }
})

test('wrapped project quotes stay verifiable in model proposals and long resume excerpts', () => {
  const semanticJd = '岗位职责：设计预约执行链路。'
  const row = { requirement: '设计预约执行链路', evidence: wrappedQueueQuote.replace('\n', ''), mechanism: 'PostgreSQL 持久化任务', action: '实现' }
  const proposed = engineeringPlan(semanticJd, wrappedQueueResume, [row]).selected
  assert.ok(proposed.some(fact => fact.matchSource === 'model_quote' && fact.evidence === wrappedQueueQuote))
  const mixed = engineeringPlan(semanticJd, wrappedQueueResume, [{ ...row, mechanism: 'Redis 保存会话' }]).selected
  assert.deepEqual(mixed, [])

  const filler = '\n' + '其他背景。'.repeat(2300)
  const long = '## 教育背景' + filler + '\n' + wrappedQueueResume + filler
  const context = prepareResumeContext(wrappedQueueJd, long)
  const [fact] = engineeringPlan(wrappedQueueJd, context).selected
  assert.ok(fact.project.endsWith('示例预约服务'))
  assert.equal(fact.role, '参与')
  assert.equal(fact.evidence, wrappedQueueQuote)
})

test('writing context removes unselected broad stack labels while preserving selected mechanisms', () => {
  const plan = planFor('backend-recovery')
  const context = writingResume(resume, plan, engineeringAngles(plan, 3)[0])
  assert.ok(context.includes('SKIP LOCKED'))
  assert.ok(context.includes('参与'))
  assert.ok(!context.includes('LangGraph'))
  assert.ok(!context.includes('RAG'))
  assert.ok(!context.includes('示例知识库服务'))
})

test('dynamic angles follow actual tasks and framework lists do not satisfy action coverage', () => {
  const plan = planFor('backend-recovery')
  const angles = engineeringAngles(plan, 3)
  assert.equal(new Set(angles.map(angle => angle.id)).size, 3)
  assert.ok(!angles.some(angle => angle.id === '技术广度'))
  assert.ok(checkEngineeringEvidence('我是李雷，熟悉 LangGraph、RAG 和 PostgreSQL。', plan, angles[0]).length)
  assert.deepEqual(checkEngineeringEvidence('我是李雷，参与后台任务处理，通过 PostgreSQL 持久化后台任务并支持 Worker 并发领取。', plan, angles[0]), [])
})

test('skills or awareness cannot become project experience and roles cannot be upgraded', () => {
  const gap = planFor('awareness-gap')
  assert.deepEqual(gap.engineering.selected, [])
  assert.ok(checkEngineeringEvidence('我在项目中部署了 vLLM 推理服务。', gap).some(issue => issue.includes('证据强度升级')))
  assert.deepEqual(checkEngineeringEvidence('我仅了解 vLLM，尚未用于项目。', gap), [])
  const plan = planFor('backend-recovery')
  assert.ok(checkEngineeringEvidence('我主导后台任务队列，通过 PostgreSQL 持久化后台任务并支持 Worker 并发领取。', plan).some(issue => issue.includes('角色升级')))
})

test('validated model proposals can cover tasks outside local vocabulary but cannot invent quotes or roles', () => {
  const text = '## 项目经历\n### 示例日志服务\n项目角色：参与实现。\n参与实现 Kafka 分区顺序消费，保存消费位置并恢复中断处理。'
  const jd = '岗位职责：实现 Kafka 分区顺序消费。'
  const row = { requirement: '实现 Kafka 分区顺序消费', evidence: '参与实现 Kafka 分区顺序消费，保存消费位置并恢复中断处理。', action: '实现', mechanism: '分区顺序消费', role: '主导' }
  const selected = engineeringPlan(jd, text, [row]).selected
  assert.equal(selected.length, 1)
  assert.equal(selected[0].role, '参与')
  assert.equal(engineeringPlan(jd, text, [{ ...row, evidence: '参与实现 Kafka 分区顺序消费，提升吞吐率。' }]).selected.length, 0)
  assert.equal(engineeringPlan(jd, text, [{ ...row, mechanism: 'Kafka' }]).selected.length, 0)
})

test('verified metrics retain units and names; correlation never becomes accuracy or percentage', () => {
  const plan = planFor('evaluation-scope')
  const good = '使用 240 条人工标注测试集做评测，答案相关性为 0.87、知识忠实性为 0.90。'
  assert.ok(!/\d/.test(stripVerifiedNumbers(good, plan)))
  assert.deepEqual(checkMetricScope(good, plan), [])
  assert.deepEqual(checkMetricScope('知识忠实性为0.9。', plan), [])
  assert.ok(checkMetricScope('准确率为87%。', plan).length)
  assert.ok(checkMetricScope('答案相关性为0.97。', plan).length)
  assert.ok(/0\.87/.test(stripVerifiedNumbers('准确率为0.87。', plan)))
  assert.ok(checkGreeting('我是李雷，准确率为87%。', { matching: plan }).some(issue => issue.includes('口径')))
  assert.ok(/0\.87/.test(stripVerifiedNumbers('答案相关性为0.87。', planFor('backend-recovery'))))
})

test('honest gap statements and familiar-only skills are not confused with project use', () => {
  const gap = planFor('awareness-gap')
  assert.deepEqual(checkEngineeringEvidence('虽未直接部署过 vLLM，目前只是了解相关接口。', gap), [])
  assert.ok(!checkGreeting('我是李雷，尚未直接部署过 vLLM，只了解相关工具，希望有机会学习。', { matching: gap, forbiddenKeywords: ['vLLM'] }).some(issue => issue.includes('没有依据的技术')))
  assert.deepEqual(checkEngineeringEvidence('看到岗位需部署vLLM并管理容器运行，我目前仅了解该框架，尚未在项目中落地生产部署。', gap), [])
  assert.ok(checkEngineeringEvidence('虽然仅了解 vLLM，但我能迅速补齐技术短板。', gap).some(issue => issue.includes('匹配缺口')))
  const backend = planFor('backend-recovery')
  assert.ok(!checkEngineeringEvidence('我熟悉 Python，在项目中通过 PostgreSQL 持久化后台任务并支持 Worker 并发领取。', backend).some(issue => issue.includes('Python')))
})

test('secondary facts also retain participation and graduation shorthand is verified', () => {
  const plan = planFor('realtime-service')
  assert.ok(checkEngineeringEvidence('我参与 FastAPI 接入 MySQL 保存会话、Redis 缓存与 WebSocket 输出，同时负责接收请求并校验参数。', plan).some(issue => issue.includes('补充经历')))
  assert.ok(!/26/.test(stripVerifiedNumbers('我是26届李雷。', plan)))
  assert.equal(stripVerifiedNumbers('我是2026届李雷。', plan), '我是2026届李雷。')
  assert.ok(/25/.test(stripVerifiedNumbers('我是25届李雷。', plan)))
})

test('long resumes preserve task excerpts with their project and role', () => {
  const long = '# 李雷\n## 教育背景\n示例大学。\n' + '其他背景。'.repeat(2000) + '\n' + resume + '\n' + '其他信息。'.repeat(2000)
  const context = prepareResumeContext(cases[0].jd, long)
  assert.ok(context.length <= 12000)
  const selected = engineeringPlan(cases[0].jd, context).selected
  assert.ok(selected.some(fact => fact.evidence.includes('租约过期')))
  assert.ok(selected.every(fact => fact.role === '参与'))
})

test('all dynamic variants rewrite generic framework wording into their own concrete mechanism', async t => {
  let calls = 0
  const filler = '这些实践让我能够围绕具体任务说明实现方式，核对输入与输出的边界，并保留可验证的实现依据。'.repeat(2) + '希望有机会和团队进一步沟通，一起把工作做好。'
  t.mock.method(globalThis, 'fetch', async (_url, request) => {
    calls++
    const prompt = JSON.parse(request.body).messages[1].content
    let text = '我是李雷，熟悉 LangGraph、RAG 和 Python，能够快速上手。' + filler
    if (prompt.includes('上一版未通过检查')) {
      const evidence = prompt.includes('【本版侧重点：后台任务与队列】') ? '参与通过 PostgreSQL 持久化后台任务，支持 Worker 并发领取。'
        : prompt.includes('【本版侧重点：任务恢复与重试】') ? '参与租约过期后的任务恢复与重新领取，拒绝失效 Worker 提交结果。'
          : '参与通过行锁、唯一约束与事务防止同一审批重复执行。'
      text = '我是李雷。' + evidence + filler
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }))
  })
  const result = await generateVariants({ jd: cases[0].jd, resumeText: resume, count: 3, settings: { baseURL: 'http://localhost/v1', model: 'mock', name: '李雷', jdAnchors: false } })
  assert.equal(calls, 6)
  assert.equal(new Set(result.variants.map(variant => variant.angle)).size, 3)
  assert.ok(result.variants.every(variant => variant.checksPassed), JSON.stringify(result.variants.map(variant => variant.issues)))
})

test('both independently packaged folders include identical engineering rules', async () => {
  assert.equal(await readFile('extension/src/core/engineering.js', 'utf8'), await readFile('jd-agent/engineering.js', 'utf8'))
  const pkg = JSON.parse(await readFile('jd-agent/package.json', 'utf8'))
  assert.ok(pkg.files.includes('engineering.js'))
})

test('model-inferred target business is discarded unless present in the JD', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ role: '后端工程师', company: '示例公司', scenario: '校园招聘', keywords: [] }) } }] })))
  const plan = await extractAnchors({ settings: { baseURL: 'http://localhost/v1', model: 'mock' }, jd: '后端工程师：处理后台任务和租约恢复。', resume })
  assert.equal(plan.role, '后端工程师')
  assert.equal(plan.company, '')
  assert.equal(plan.scenario, '')
})
