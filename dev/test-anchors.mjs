import { connect } from './cdp.mjs'

const port = 9234
const findIframe = async () => {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  return targets.find((target) => target.type === 'iframe' && target.url.includes('/panel.html'))
}
const openPanel = async (page) => {
  await page.evaluate(`(() => {
    const host = document.getElementById('jd-agent-host')
    if (!host) return false
    if (!host.shadowRoot.querySelector('.panel').classList.contains('open')) host.shadowRoot.querySelector('.fab').click()
    return true
  })()`)
  await new Promise((r) => setTimeout(r, 1200))
}

const page = await connect(port, 'mock-zhipin-ext')
await new Promise((r) => setTimeout(r, 1000))
await openPanel(page)
let panel = await connect(port, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 500))

const settings = {
  baseURL: 'http://127.0.0.1:8080/v1',
  apiKey: 'mock-key',
  model: 'mock-model',
  visionModel: 'mock-vision',
  name: '张明',
  style: '亲和真诚',
  variants: 2,
  fastMode: true,
  jdAnchors: true,
}
await panel.evaluate(`new Promise((resolve) => chrome.storage.local.set({ settings: ${JSON.stringify(settings)}, resume: null, lastJd: '' }, resolve))`)
await page.send('Page.reload', { ignoreCache: true })
await new Promise((r) => setTimeout(r, 2200))
await openPanel(page)
panel = await connect(port, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 600))

await panel.evaluate(`(() => {
  const text = '张明\\n华南理工大学 计算机 2026 届\\n实习：大模型应用开发，LangGraph、RAG、FastAPI、知识库。'
  const dt = new DataTransfer()
  dt.items.add(new File([text], 'resume.txt', { type: 'text/plain' }))
  const input = document.getElementById('fileResume')
  input.files = dt.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
})()`)
await new Promise((r) => setTimeout(r, 600))

const jd = `岗位职责：
1. 负责物流调度场景的 Agent 产品设计，用 LangGraph 编排询价、比价、下单流程；
2. 基于 RAG 建设运价知识库，优化召回与重排；
3. 与业务方一起定义评测指标。
任职要求：
1. 熟悉 Python、FastAPI、Milvus；
2. 有 Function Calling 和多智能体协作经验；
3. 熟悉 Prompt 工程与评测。`
await panel.evaluate(`(() => {
  const input = document.getElementById('jdInput')
  input.value = ${JSON.stringify(jd)}
  input.dispatchEvent(new Event('input', { bubbles: true }))
  document.getElementById('btnGenerate').click()
})()`)

const seen = []
for (let i = 0; i < 100; i += 1) {
  const status = await panel.evaluate(`document.getElementById('status').innerText`)
  if (status && seen[seen.length - 1] !== status) seen.push(status)
  const done = await panel.evaluate(`document.querySelectorAll('.result:not(.skeleton)').length >= 2`)
  if (done && status.includes('已生成')) break
  await new Promise((r) => setTimeout(r, 150))
}
const result = await panel.evaluate(`(() => ({
  status: document.getElementById('status').innerText,
  cards: [...document.querySelectorAll('.result')].map(card => ({
    badge: card.querySelector('.badge')?.textContent,
    text: card.querySelector('.greeting')?.textContent.slice(0, 90),
  })),
  anchorsText: document.getElementById('settingsAnchors')?.checked,
}))()`)
console.log('statuses:', JSON.stringify(seen.slice(0, 8), null, 2))
console.log('result:', JSON.stringify(result, null, 2))

page.close()
panel.close()
