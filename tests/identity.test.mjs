import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { extractCandidateName, resolveCandidateName, checkCandidateIdentity } from '../extension/src/core/identity.js'
import { writingResume } from '../extension/src/core/engineering.js'
import { matchingMetadata, prepareResumeContext } from '../extension/src/core/matching.js'
import { generateVariants } from '../extension/src/core/generate.js'
import { buildSystemPrompt } from '../extension/src/core/prompt.js'
import { checkGreeting } from '../extension/src/core/check.js'
import { checkGreeting as checkDsh } from '../jd-agent/index.js'
globalThis.window = globalThis
const jd = '岗位职责：任务队列、Worker 并发领取与持久化。'
const resume = '韩梅梅\n示例大学 计算机 2026届\n## 项目经历\n### 任务服务\n项目角色：参与\n基于 PostgreSQL 持久化后台任务，通过 SKIP LOCKED 支持 Worker 并发领取。'
const response = content => new Response(JSON.stringify({ choices: [{ message: { content } }] }))
const draft = name => `我是${name}，看到岗位需要任务队列和并发领取，我参与任务服务时基于 PostgreSQL 持久化后台任务，通过 SKIP LOCKED 支持 Worker 并发领取。对于这段实践，我可以结合已有实现说明任务如何入队和领取，并保留本人参与的职责边界。这与岗位提出的后台任务处理有关，希望有机会进一步交流，加入团队一起把工程细节做好。`

test('standalone and spaced PDF names survive engineering context selection', () => {
  for (const name of ['韩梅梅', '韩 梅 梅', '# 韩梅梅 | 后端开发', '**韩梅梅**']) {
    const input = resume.replace('韩梅梅', name)
    const plan = matchingMetadata(jd, input)
    assert.ok(plan.engineering.selected.length)
    const context = writingResume(input, plan)
    assert.ok(context.includes('姓名：韩梅梅'), context)
  }
  assert.equal(extractCandidateName('个人简历\n示例大学\n项目经历\n参与检索'), '')
  assert.equal(extractCandidateName('姓名：李雷。参与项目。'), '李雷')
})

test('user-configured name is authoritative, and placeholders fall back to resume identity', () => {
  assert.equal(resolveCandidateName('李雷', resume), '李雷')
  assert.equal(resolveCandidateName('XXX', resume), '韩梅梅')
  assert.equal(resolveCandidateName('', 'Name: Alice Smith'), 'Alice Smith')
  assert.ok(buildSystemPrompt('只有项目事实。', '李雷').includes('姓名：李雷'))
  assert.ok(buildSystemPrompt('只有项目事实。').includes('不要猜姓名'))
})

test('both entry points flag self-introduction placeholders even without a configured name', () => {
  for (const name of ['XXX', 'xx', '某某', '[姓名]', '【姓名】']) {
    for (const check of [checkGreeting, checkDsh]) assert.ok(check(draft(name)).some(issue => issue.includes('占位符')), name)
  }
  assert.deepEqual(checkCandidateIdentity('我是韩梅梅，使用 XGBoost 处理数据。', '韩梅梅'), [])
  assert.ok(checkCandidateIdentity('我是李雷，参与接口开发。', '韩梅梅').some(issue => issue.includes('韩梅梅')))
})

test('generation passes the configured identity into every narrowed context and retries a placeholder', async t => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const payload = JSON.parse(options.body)
    requests.push(payload)
    assert.ok(payload.messages[0].content.includes('姓名：李雷'))
    return response(draft(requests.length === 1 ? 'XXX' : '李雷'))
  })
  const result = await generateVariants({ jd, resumeText: resume, count: 1, settings: { baseURL: 'http://localhost/v1', model: 'mock', name: '李雷', jdAnchors: false } })
  assert.equal(requests.length, 2)
  assert.ok(requests[1].messages[1].content.includes('候选人姓名「李雷」'))
  assert.equal(result.variants[0].checksPassed, true, JSON.stringify(result.variants[0].issues))
  assert.ok(result.variants[0].greeting.startsWith('我是李雷'))
})

test('blank name settings resolve from the original resume before trimming, and persistent placeholders cannot pass', async t => {
  const long = '个人简历\n' + '其他说明。'.repeat(2800) + '\n姓名：韩梅梅\n' + resume.replace('韩梅梅\n', '') + '\n' + '其他背景。'.repeat(2800)
  assert.ok(prepareResumeContext(jd, long).length <= 12000)
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const payload = JSON.parse(options.body)
    assert.ok(payload.messages[0].content.includes('姓名：韩梅梅'))
    calls++
    return response(draft('XXX'))
  })
  const result = await generateVariants({ jd, resumeText: long, count: 1, settings: { baseURL: 'http://localhost/v1', model: 'mock', name: '', jdAnchors: false } })
  assert.equal(calls, 2)
  assert.equal(result.variants[0].checksPassed, false)
  assert.ok(result.variants[0].issues.some(issue => issue.includes('占位符')))
})

test('independent packages include identical identity and engineering helpers', async () => {
  for (const file of ['identity.js', 'engineering.js']) assert.equal(await readFile('extension/src/core/' + file, 'utf8'), await readFile('jd-agent/' + file, 'utf8'))
  const pkg = JSON.parse(await readFile('jd-agent/package.json', 'utf8'))
  assert.ok(pkg.files.includes('identity.js'))
})
