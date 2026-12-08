import test from 'node:test'
import assert from 'node:assert/strict'
import { extractAnchors } from '../extension/src/core/anchors.js'
globalThis.window = globalThis

test('an unrelated resume quote cannot justify a missing technology', async t => {
  const resume = '使用 FastAPI 提供接口，通过 RAG 检索资料并保留来源引用。'
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
    keywords: [
      { term: 'Milvus', supported: true, evidence: '通过 RAG 检索资料并保留来源引用' },
      { term: 'FastAPI', supported: true, evidence: '使用 FastAPI 提供接口' },
      { term: 'Kafka', supported: true, evidence: '使用 FastAPI 提供接口' },
    ],
  }) } }] })))
  const result = await extractAnchors({ settings: { baseURL: 'http://localhost/v1', model: 'mock' }, jd: 'FastAPI 和 Milvus 知识库', resume })
  assert.deepEqual(result.keywords, ['FastAPI'])
  assert.deepEqual(result.unsupported, ['Milvus'])
})

test('known synonyms with real evidence remain supported', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
    keywords: [{ term: 'Function Calling', supported: true, evidence: '通过工具调用连接工单服务' }],
  }) } }] })))
  const result = await extractAnchors({ settings: { baseURL: 'http://localhost/v1', model: 'mock' }, jd: 'Function Calling 开发', resume: '通过工具调用连接工单服务' })
  assert.deepEqual(result.keywords, ['Function Calling'])
})
