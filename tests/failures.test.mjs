import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.window = globalThis
const { chatCompletion, listModels } = await import('../extension/src/core/llm.js')
const { generateVariants } = await import('../extension/src/core/generate.js')
const { parseResumeFile, guessName } = await import('../extension/src/core/resume.js')
const settings = { baseURL: 'http://127.0.0.1:8080/v1', model: 'mock', name: '李雷', jdAnchors: false }
const options = { ...settings, messages: [{ role: 'user', content: '测试' }] }
const response = (content) => new Response(JSON.stringify({ choices: [{ message: { content } }] }))
function mockFetch(t, impl) { t.mock.method(globalThis, 'fetch', impl) }
function abortingFetch(_url, { signal }) {
  return new Promise((_resolve, reject) => {
    const abort = () => reject(new DOMException('Aborted', 'AbortError'))
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
  })
}

test('401 identifies authentication failure and does not retry', async t => {
  let calls = 0
  mockFetch(t, async () => { calls++; return new Response('{"error":{"message":"invalid key"}}', { status: 401 }) })
  await assert.rejects(chatCompletion(options), error => error.status === 401 && /API Key/.test(error.message))
  assert.equal(calls, 1)
})

test('empty and non-JSON model responses give actionable errors', async t => {
  mockFetch(t, async () => response('   '))
  await assert.rejects(chatCompletion(options), /空内容/)
  t.mock.restoreAll()
  mockFetch(t, async () => new Response('<html>login page</html>'))
  await assert.rejects(chatCompletion(options), /不是合法 JSON/)
})

test('timeout displays configured duration and cancellation stays distinct', async t => {
  mockFetch(t, abortingFetch)
  await assert.rejects(chatCompletion({ ...options, timeoutMs: 10 }), /0\.01 秒/)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(chatCompletion({ ...options, signal: controller.signal }), /已取消生成/)
  await assert.rejects(listModels({ ...settings, signal: controller.signal }), /已取消拉取/)
})

test('unsupported thinking parameter is retried once with flag removed', async t => {
  const payloads = []
  mockFetch(t, async (_url, request) => {
    const payload = JSON.parse(request.body)
    payloads.push(payload)
    return payloads.length === 1 ? new Response('{"error":{}}', { status: 400 }) : response('成功')
  })
  assert.equal(await chatCompletion({ ...options, model: 'qwen3-test', enableThinking: false }), '成功')
  assert.equal(payloads.length, 2)
  assert.equal(payloads[0].enable_thinking, false)
  assert.equal('enable_thinking' in payloads[1], false)
})

test('generation stops after one rewrite and reports unpassed rules', async t => {
  let calls = 0
  mockFetch(t, async () => { calls++; return response('贵司方便的话聊聊？') })
  const result = await generateVariants({ jd: 'Python 后端', resumeText: '李雷，Python 开发', settings, count: 1 })
  assert.equal(calls, 2)
  assert.equal(result.variants[0].checksPassed, false)
  assert.equal(result.variants[0].attempts, 2)
  assert.ok(result.variants[0].issues.some(x => x.includes('问句')))
})

test('one failed variant keeps other drafts and identifies missing version', async t => {
  mockFetch(t, async (_url, request) => {
    const text = JSON.stringify(JSON.parse(request.body).messages)
    return text.includes('【本版侧重点：技术广度】')
      ? new Response('{"error":{"message":"unavailable"}}', { status: 503 })
      : response('我是李雷。' + '参与后端开发并整理接口文档。'.repeat(14))
  })
  const result = await generateVariants({ jd: 'Python 后端', resumeText: '李雷，Python 开发', settings, count: 3 })
  assert.equal(result.variants.length, 2)
  assert.equal(result.failures.length, 1)
  assert.equal(result.failures[0].angle, '技术广度')
  assert.match(result.failures[0].message, /503/)
})

test('reports every matching, writing and rewrite request with provider usage or unknown counts', async t => {
  const requests = []
  const observe = (stage, variant) => request => {
    const entry = { stage, variant, ...request }
    requests.push(entry)
    return result => Object.assign(entry, result)
  }
  mockFetch(t, async (_url, { body }) => {
    const payload = JSON.parse(body)
    const prompt = payload.messages[1].content
    if (payload.messages[0].content.includes('招聘 JD 与简历匹配分析助手')) {
      return payload.enable_thinking === false ? new Response('{"error":{}}', { status: 400 }) : response('{"keywords":[]}')
    }
    if (prompt.includes('【本版侧重点：技术广度】')) return new Response('{"error":{}}', { status: 503 })
    const content = prompt.includes('上一版未通过检查') ? '我是李雷。' + '参与后端开发并整理接口文档。'.repeat(14) : '贵司方便的话聊聊？'
    const usage = { prompt_tokens: 200, completion_tokens: 0, prompt_tokens_details: { cached_tokens: 40 }, completion_tokens_details: { reasoning_tokens: 0 } }
    return new Response(JSON.stringify({ choices: [{ message: { content } }], usage }))
  })
  const result = await generateVariants({ jd: 'Python 后端', resumeText: '李雷，Python 开发', settings: { ...settings, model: 'qwen3-test', jdAnchors: true }, count: 2, onRequest: observe })
  assert.equal(result.variants.length, 1)
  assert.equal(result.failures.length, 1)
  assert.deepEqual(requests.map(({ stage, variant, compatibilityRetry, status, inputTokens, outputTokens }) => [stage, variant, compatibilityRetry, status, inputTokens, outputTokens]), [
    ['matching', undefined, false, 'http-error', null, null],
    ['matching', undefined, true, 'success', null, null],
    ['writing', 1, false, 'success', 200, 0],
    ['writing', 2, false, 'http-error', null, null],
    ['rewrite', 1, false, 'success', 200, 0],
  ])
  assert.equal(requests[2].cachedInputTokens, 40)
  assert.equal(requests[2].reasoningTokens, 0)
  assert.ok(requests.every(request => request.elapsedMs >= 0))
})

test('records timeout and cancellation without fabricating token counts', async t => {
  mockFetch(t, abortingFetch)
  const traces = []
  const onRequest = () => result => traces.push(result)
  await assert.rejects(chatCompletion({ ...options, timeoutMs: 10, onRequest }), /请求超时/)
  const controller = new AbortController()
  const request = chatCompletion({ ...options, signal: controller.signal, onRequest })
  controller.abort()
  await assert.rejects(request, /已取消/)
  await assert.rejects(chatCompletion({ ...options, signal: controller.signal, onRequest }), /已取消/)
  assert.deepEqual(traces.map(({ status, inputTokens, outputTokens }) => [status, inputTokens, outputTokens]), [
    ['timeout', null, null], ['cancelled', null, null],
  ])
})

test('empty inputs and pre-cancelled generation never call model', async t => {
  const mocked = t.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected request') })
  await assert.rejects(generateVariants({ jd: '', resumeText: '简历', settings }), /先粘贴 JD/)
  await assert.rejects(generateVariants({ jd: '职位', resumeText: '', settings }), /先上传或粘贴/)
  const controller = new AbortController(); controller.abort()
  await assert.rejects(generateVariants({ jd: '职位', resumeText: '简历', settings, signal: controller.signal }), /已取消/)
  assert.equal(mocked.mock.callCount(), 0)
})

test('resume parser rejects empty, oversized, legacy and damaged files', async () => {
  await assert.rejects(parseResumeFile(new File([''], 'empty.txt')), /没有.*文字/)
  await assert.rejects(parseResumeFile({ name: 'large.pdf', size: 13 * 1024 * 1024 }), /12MB/)
  await assert.rejects(parseResumeFile(new File(['old'], 'resume.doc')), /不支持旧版/)
  await assert.rejects(parseResumeFile(new File(['not a zip'], 'resume.docx')), /Word 解析失败/)
  const result = await parseResumeFile(new File(['# 李雷\r\nPython 开发'], 'resume.md'))
  assert.equal(result.text, '# 李雷\nPython 开发')
})

test('name inference prioritizes explicit fields and ignores section titles', () => {
  assert.equal(guessName('个人简历\n教育经历\n技能'), '')
  assert.equal(guessName('# 个人简历\n姓名：韩梅梅\n技能：Python'), '韩梅梅')
  assert.equal(guessName('# 李雷\nPython 开发'), '李雷')
  assert.equal(guessName('个人简历\n教育经历\n工作经历'), '')
})
