import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { splitJd, prepareJd, MAX_JD_CHARS } from '../extension/src/core/jd.js'
import { engineeringPlan } from '../extension/src/core/engineering.js'
import { generateVariants } from '../extension/src/core/generate.js'
globalThis.window = globalThis

test('local sectioning preserves responsibilities, requirements, preferences and limited background', () => {
  const raw = '收藏\n立即沟通\n【关于我们】\n公司从事示例数据服务。\n【岗位职责】\n开发 Python 接口。\n【任职要求】\n熟悉 PostgreSQL。\n发表过论文者优先。\n【福利待遇】\n提供餐补。'
  const result = prepareJd(raw, { cleanNoise: true, title: '后端开发', company: '示例公司' })
  assert.deepEqual(result.sections.duties, ['开发 Python 接口。'])
  assert.deepEqual(result.sections.requirements, ['熟悉 PostgreSQL。'])
  assert.deepEqual(result.sections.preferred, ['发表过论文者优先。'])
  assert.ok(result.text.includes('公司从事示例数据服务。'))
  assert.ok(!/收藏|立即沟通|餐补/.test(result.text))
  assert.equal(result.removedLines, 3)
})

test('inline headings and short manually pasted input retain original wording', () => {
  const raw = '岗位职责：开发接口。任职要求：熟悉 Python。加分项：发表过论文。'
  const sections = splitJd(raw).sections
  assert.deepEqual(sections.requirements, ['熟悉 Python。'])
  assert.deepEqual(sections.preferred, ['发表过论文。'])
  assert.equal(prepareJd(raw).text, raw)
})

test('long company introductions never displace requirements at the end', () => {
  const raw = '【公司简介】\n' + '公司宣传材料。'.repeat(10000) + '\n【岗位职责】\n开发示例接口。\n【任职要求】\n掌握 Python 和参数校验。\n【优先条件】\n发表过论文者优先。'
  const result = prepareJd(raw)
  assert.ok(result.text.length <= MAX_JD_CHARS)
  assert.ok(result.text.includes('掌握 Python 和参数校验。'))
  assert.ok(result.text.includes('发表过论文者优先。'))
  assert.ok(result.text.includes('开发示例接口。'))
  assert.ok(result.warnings.some(message => message.includes('公司背景')))
})

test('oversized core sections share the budget and report omitted requirements', () => {
  const raw = '岗位职责\n' + Array.from({ length: 900 }, (_, i) => `负责示例任务${i}的接口设计与开发。`).join('\n') + '\n任职要求\n熟悉 Python。\n优先条件\n有论文发表经历。'
  const result = prepareJd(raw)
  assert.ok(result.text.length <= MAX_JD_CHARS)
  assert.ok(result.text.includes('熟悉 Python。'))
  assert.ok(result.text.includes('有论文发表经历。'))
  assert.ok(result.truncated)
  assert.ok(result.warnings.some(message => message.includes('核心内容')))
})

test('only buttons or benefits do not become a job description', () => {
  const result = prepareJd('立即沟通\n收藏\n福利待遇\n五险一金。', { cleanNoise: true })
  assert.equal(result.text, '')
  const unstructured = prepareJd('无明确标题的原文'.repeat(4000))
  assert.ok(unstructured.text.length <= MAX_JD_CHARS)
  assert.ok(unstructured.truncated)
})

test('company context is not treated as a requirement and preferred blocks stay preferred', () => {
  const resume = '# 李雷\n## 项目经历\n### 工程项目\n参与使用 Docker 完成容器部署。'
  const plan = engineeringPlan('岗位职责\n开发 Python 接口。\n业务背景\n公司提供 Docker 部署服务。', resume)
  assert.equal(plan.selected.length, 0)
  assert.equal(engineeringPlan('岗位职责\n开发 Python 接口。\n业务背景\n公司介绍会谈到岗位职责与 Docker 部署服务。', resume).selected.length, 0)
  const preferred = engineeringPlan('优先条件\n有 Docker 容器部署经验。', resume)
  assert.equal(preferred.selected[0].requirementKind, 'preferred')
})

test('generation sends the bounded selected JD, keeping requirements after a long introduction', async t => {
  const jd = '公司简介\n' + '示例公司介绍。'.repeat(2000) + '\n岗位职责\n开发后端接口。\n任职要求\n掌握 Python，发表过论文者优先。'
  let sent = ''
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    sent = JSON.parse(options.body).messages[1].content
    return new Response(JSON.stringify({ choices: [{ message: { content: '我是李雷，参与接口开发。' } }] }))
  })
  await generateVariants({ jd, resumeText: '姓名：李雷\n参与后端接口开发。', count: 1, settings: { baseURL: 'http://localhost/v1', model: 'mock', jdAnchors: false } })
  assert.ok(sent.includes('掌握 Python，发表过论文者优先。'))
  assert.ok(!sent.includes('示例公司介绍。'.repeat(200)))
})

test('both independently packaged entry points ship the same JD length policy', async () => {
  assert.equal(await readFile('extension/src/core/jd.js', 'utf8'), await readFile('jd-agent/jd.js', 'utf8'))
  assert.ok(JSON.parse(await readFile('jd-agent/package.json', 'utf8')).files.includes('jd.js'))
})
