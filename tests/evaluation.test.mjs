import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
const execute = promisify(execFile)

test('evaluation preparation is offline and never prints configured keys', async () => {
  const { stdout } = await execute(process.execPath, ['scripts/evaluate.mjs'], {
    env: { ...process.env, JD_EVAL_BASE_URL: 'https://must-not-be-contacted.invalid', JD_EVAL_API_KEY: 'test-only-secret' }, timeout: 10000,
  })
  const result = JSON.parse(stdout)
  assert.equal(result.status, 'not_run')
  assert.equal(result.cases.length, 10)
  assert.ok(!stdout.includes('test-only-secret'))
})

test('explicit live runner records both paths using only an isolated local stub', async () => {
  let requests = 0
  const payloads = []
  const server = createServer(async (req, res) => {
    requests++
    let body = ''
    for await (const chunk of req) body += chunk
    const payload = JSON.parse(body)
    payloads.push(payload)
    const content = JSON.stringify(payload.messages).includes('招聘 JD 与简历匹配分析助手')
      ? JSON.stringify({ keywords: [{ term: 'FastAPI', supported: true, evidence: '用 Python 和 FastAPI 提供接口' }] })
      : '我是李雷。' + '参与后端开发并整理接口文档。'.repeat(14)
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const { stdout } = await execute(process.execPath, ['scripts/evaluate.mjs', '--live', '--case', 'backend-api'], {
      env: { ...process.env, JD_EVAL_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, JD_EVAL_MODEL: 'qwen3-script-test', JD_EVAL_API_KEY: 'test-only-secret' }, timeout: 20000,
    })
    const file = stdout.match(/Saved (build\/evaluation\/\S+\.json)/)?.[1]
    assert.ok(file)
    const raw = await readFile(file, 'utf8')
    assert.ok(!raw.includes('test-only-secret'))
    const report = JSON.parse(raw)
    assert.equal(report.status, 'requires_human_review')
    assert.equal(report.results.length, 1)
    assert.ok(report.results[0].single_call.text)
    assert.ok(report.results[0].project_pipeline.text)
    assert.equal(report.results[0].single_call.requests, 1)
    assert.ok(report.results[0].project_pipeline.requests >= 2)
    assert.ok(requests >= 3)
    assert.ok(payloads.every(payload => payload.enable_thinking === false), 'Both comparison paths must use the same thinking flag')
  } finally { await new Promise(resolve => server.close(resolve)) }
})
