import { connect } from './cdp.mjs'

const port = 9237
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
const connectPanel = async () => {
  let target = null
  for (let i = 0; i < 30 && !target; i += 1) {
    target = await findIframe()
    if (!target) await new Promise((r) => setTimeout(r, 250))
  }
  const panel = await connect(port, '/panel.html', 'iframe')
  await new Promise((r) => setTimeout(r, 500))
  return panel
}

const page = await connect(port, 'mock-zhipin-ext')
await new Promise((r) => setTimeout(r, 1000))
await openPanel(page)
let panel = await connectPanel()

const baseSettings = {
  baseURL: 'http://127.0.0.1:8080/v1',
  apiKey: 'mock-key',
  model: 'mock-model',
  visionModel: 'mock-vision',
  name: '张明',
  style: '亲和真诚',
  variants: 1,
  fastMode: true,
  jdAnchors: true,
}
await panel.evaluate(`new Promise((resolve) => chrome.storage.local.set({ settings: ${JSON.stringify(baseSettings)}, resume: { text: '张明\\n华南理工大学 计算机 2026 届\\n实习：大模型应用开发，LangGraph、Function Calling、知识库、FastAPI。', fileName: 'resume.txt', updatedAt: Date.now() }, lastJd: '' }, resolve))`)

const jd = `岗位职责：
1. 负责物流调度场景的 Agent 产品设计，用 LangGraph 编排询价、比价、下单流程；
2. 基于 RAG 建设运价知识库，用 Milvus 做向量检索与重排；
3. 与业务方一起定义评测指标。
任职要求：
1. 熟悉 Python、FastAPI、Milvus；
2. 有 Function Calling 和询价比价经验。`

async function runMode(model, label) {
  await panel.evaluate(`new Promise((resolve) => chrome.storage.local.set({ settings: { ...${JSON.stringify(baseSettings)}, model: ${JSON.stringify(model)} } }, resolve))`)
  panel.close()
  await page.send('Page.reload', { ignoreCache: true })
  await new Promise((r) => setTimeout(r, 2200))
  await openPanel(page)
  panel = await connectPanel()
  await panel.evaluate(`(() => {
    const input = document.getElementById('jdInput')
    input.value = ${JSON.stringify(jd)}
    input.dispatchEvent(new Event('input', { bubbles: true }))
    document.getElementById('btnGenerate').click()
  })()`)
  await new Promise((r) => setTimeout(r, 4500))
  const info = await panel.evaluate(`(() => ({
    status: document.getElementById('status').innerText,
    badge: document.querySelector('.result .badge')?.textContent,
    issues: document.querySelector('.issues')?.innerText || '',
    anchors: document.querySelector('.anchor-line')?.textContent || '',
    text: document.querySelector('.result .greeting')?.textContent.slice(0, 80) || '',
  }))()`)
  console.log(label, JSON.stringify(info, null, 2))
}

await runMode('mock-model', 'SUPPORTED')
await runMode('fabricate', 'FABRICATED')
await runMode('digits', 'TECH_DIGITS')
await runMode('anchors-miss', 'MISSING')

page.close()
panel.close()
