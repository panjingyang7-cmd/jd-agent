/**
 * 本地联调服务器：
 * - /dev/* 静态文件（extension 根目录同样可访问）
 * - /v1/chat/completions 模拟 OpenAI 兼容接口，用于在浏览器里端到端验证面板
 *
 * 用法：node dev/serve.mjs  →  http://127.0.0.1:8080/dev/mock-zhipin.html
 */

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(here, '..')
const extRoot = path.resolve(process.env.JD_DEMO_EXTENSION_ROOT || path.join(projectRoot, 'extension'))
const devRoot = here
const PORT = Number(process.env.PORT ?? 8080)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
}

const JD_TEXT = `岗位职责：
1. 负责大模型应用的设计与开发，包括 Agent 工作流编排、工具调用与知识库问答。
2. 参与 RAG 检索链路优化，提升回答准确率与可追溯性。
3. 与产品、业务团队协作，把大模型能力落到真实业务场景。
任职要求：
1. 熟悉 Python、FastAPI，了解 LangGraph 或类似的编排框架。
2. 有提示词工程、Function Calling、评测经验者优先。
3. 对 Agent 安全、人工审批与审计有理解者优先。
4. 发表过论文者优先。`

const GREETINGS = {
  项目深度: `我是张明，曾以第一作者发表检索研究会议论文，主做大模型应用开发。看到这个岗位要做 Agent 编排与知识库落地，这正好是我投入最深的方向。我在实习中参与过告警研判智能体的开发，用 LangGraph 把研判流程拆成可编排的节点，通过 Function Calling 接入检索与工单工具，并给关键动作加上人工审批和审计记录，让整条链路可以追溯。这段经历让我熟悉了工具调用、结构化输出和检索增强的工程细节，也能独立完成 Python 后端与提示词迭代。希望能有机会和团队一起把这些能力用到真实业务里，把事情做好。`,
  技术广度: `我是张明，曾以第一作者发表检索研究会议论文，做大模型应用开发，也熟悉后端工程。这个岗位需要的 Agent 编排、工具调用、RAG 检索和评测我都有实际经验：用 LangGraph 组织多节点工作流，用 Function Calling 接工具并约束结构化输出，用混合检索和重排提升知识库回答质量，也给关键链路补过人工审批与审计。Python 和 FastAPI 是我日常的主力，提示词迭代和效果评测也一直跟着做。希望能有机会加入团队，把这些能力快速用到业务里。`,
  业务贴合: `我是张明，曾以第一作者发表检索研究会议论文，主做大模型应用与 Agent 工程。我理解这个岗位要把大模型能力真正落到业务里，既要跑通 Agent 编排和知识库问答，也要让结果可追溯、可审核。我在告警研判智能体项目里做过类似的事：用 LangGraph 编排研判流程，用 Function Calling 接检索和工单工具，并在关键动作前加人工审批和审计记录，保证链路可查。这些经验让我能比较快理解业务约束，也能把工程细节做扎实。期待有机会和团队一起把事情做成。`,
}

const ENGINEERING_GREETINGS = {
  retrieval: '我是张明，曾以第一作者发表检索研究会议论文，方向涉及检索增强与来源引用。我参与知识库问答助手开发，通过混合检索召回资料，再进行重排并复核错误案例，让回答保留可查的来源。在已有项目中，我结合问答接口核对检索材料和输出内容，参与提示词调整，逐步整理容易答错的场景。这些实践与岗位的知识库问答工作有关，也让我更重视结果依据和实现边界。希望有机会和团队进一步交流，把已有经验用于实际工作。',
  approval: '我是张明，曾以第一作者发表检索研究会议论文，也参与告警研判智能体开发。我参与在关键动作前加入人工审批，并保留审计记录和证据核验信息，使处理流程可以追溯。相关实践中，工具返回的依据需要核对，再由人员确认关键处置，不能仅凭模型的一句判断直接行动。这让我对审批边界与过程留痕有具体认识，也与岗位提到的人工审批和审计方向有关。希望有机会进一步交流，一起把工程细节做好。',
}
function greetingFor(prompt) {
  const match = prompt.match(/【本版侧重点：([^】]+)】/)
  const angle = match ? match[1] : '项目深度'
  if (/召回|重排/.test(angle)) return ENGINEERING_GREETINGS.retrieval
  if (/审批|权限/.test(angle)) return ENGINEERING_GREETINGS.approval
  return GREETINGS[angle] || GREETINGS['项目深度']
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function json(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'POST, GET, OPTIONS',
  })
  res.end(body)
}

async function handleChat(req, res) {
  const body = await readBody(req)
  let payload
  try {
    payload = JSON.parse(body.toString('utf8'))
  } catch (error) {
    json(res, 400, { error: { message: 'invalid json' } })
    return
  }

  const model = String(payload.model || 'mock-model')
  console.log(`[mock] model=${model} enable_thinking=${payload.enable_thinking}`)
  const messages = Array.isArray(payload.messages) ? payload.messages : []
  const flat = JSON.stringify(messages)

  if (payload.enable_thinking === false && /old/i.test(model)) {
    json(res, 400, { error: { message: 'InvalidParameter: enable_thinking is not supported by this model' } })
    return
  }

  if (/fail|unauthorized/i.test(model)) {
    json(res, 401, { error: { message: 'mock: invalid api key' } })
    return
  }

  if (/notfound|404/i.test(model)) {
    json(res, 404, { error: { message: `mock: model not found: ${model}` } })
    return
  }

  const hasImage = /"image_url"/.test(flat)
  if (!flat.includes('招聘 JD 与简历匹配分析助手')) {
    console.log(`[mock] anchors-in-prompt=${flat.includes('【本 JD 的关键锚点】')} forbidden-in-prompt=${flat.includes('绝对不能声称会')}`)
  }
  let content
  if (flat.includes('招聘 JD 与简历匹配分析助手')) {
    const missing = /anchors-miss/.test(model)
    content = JSON.stringify({
      role: 'AI 应用开发工程师',
      company: '星河智能',
      scenario: '把 Agent 编排与知识库问答落到业务',
      keywords: missing
        ? [
            { term: '运价知识库', aliases: ['运价库'], supported: true, evidence: '简历里有知识库项目' },
            { term: 'Milvus', aliases: [], supported: false, evidence: '' },
            { term: '询价比价', aliases: [], supported: false, evidence: '' },
          ]
        : [
            { term: 'LangGraph', aliases: [], supported: true, evidence: '参与告警研判智能体开发，用 LangGraph 编排研判流程' },
            { term: 'Function Calling', aliases: ['工具调用'], supported: true, evidence: '通过 Function Calling 接入检索与工单工具' },
            { term: '知识库', aliases: ['知识库问答'], supported: true, evidence: '参与 RAG 知识库开发、混合检索、重排和错误案例评测' },
            { term: 'Milvus', aliases: [], supported: false, evidence: '' },
          ],
    })
  } else if (hasImage) {
    content = JD_TEXT
  } else {
    const userText = messages
      .filter((message) => message.role === 'user')
      .map((message) => (typeof message.content === 'string' ? message.content : JSON.stringify(message.content)))
      .join('\n')
    if (/连接测试|只回复两个字/.test(flat)) content = '成功'
    else {
      content = greetingFor(userText)
      if (/fabricate/.test(model)) content += ' 也用过 Milvus 做向量检索。'
      if (/digits/.test(model)) content += ' 我做过 BGE-M3 混合检索和 Qwen3.7 的提示词迭代。'
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 700))

  json(res, 200, {
    id: `chatcmpl-mock-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 1000, completion_tokens: 300, total_tokens: 1300 },
  })
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  if (url.pathname === '/v1/chat/completions') {
    if (req.method === 'OPTIONS') {
      json(res, 204, {})
      return
    }
    await handleChat(req, res)
    return
  }
  if (url.pathname === '/v1/models') {
    json(res, 200, { data: [{ id: 'mock-model' }] })
    return
  }

  let pathname = decodeURIComponent(url.pathname)
  if (pathname === '/') pathname = '/dev/mock-zhipin.html'
  const prefix = pathname.startsWith('/examples/') ? '/examples/' : pathname.startsWith('/dev/') ? '/dev/' : '/'
  const base = prefix === '/examples/' ? path.join(projectRoot, 'examples') : prefix === '/dev/' ? devRoot : extRoot
  const relative = pathname.slice(prefix.length)
  const filePath = path.resolve(base, relative)
  if (path.relative(base, filePath).startsWith('..') || path.isAbsolute(path.relative(base, filePath))) {
    res.writeHead(403)
    res.end('forbidden')
    return
  }

  fs.stat(filePath, (error, stat) => {
    if (error || !stat.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('not found: ' + pathname)
      return
    }
    const headers = {
      'content-type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'content-length': stat.size,
      'cache-control': 'no-store',
    }
    if (pathname === '/src/core/technicalMatchWorker.js') {
      headers['content-security-policy'] = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'"
    }
    res.writeHead(200, headers)
    const stream = fs.createReadStream(filePath)
    stream.on('error', error => res.destroy(error))
    res.on('close', () => stream.destroy())
    stream.pipe(res)
  })
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock server: http://127.0.0.1:${server.address().port}/dev/mock-zhipin.html`)
  console.log(`mock api:    http://127.0.0.1:${server.address().port}/v1`)
})
