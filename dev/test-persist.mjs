import { connect } from './cdp.mjs'

const debugPort = 9232
const findIframe = async () => {
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
  return targets.find((target) => target.type === 'iframe' && target.url.includes('/panel.html'))
}

const page = await connect(debugPort, 'mock-zhipin-ext')
await new Promise((r) => setTimeout(r, 1200))
await page.evaluate(`document.getElementById('jd-agent-host').shadowRoot.querySelector('.fab').click()`)
await new Promise((r) => setTimeout(r, 1400))
let target = null
for (let i = 0; i < 30 && !target; i += 1) {
  target = await findIframe()
  if (!target) await new Promise((r) => setTimeout(r, 250))
}
let panel = await connect(debugPort, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 600))

const settings = {
  baseURL: 'http://127.0.0.1:8080/v1',
  apiKey: 'mock-key',
  model: 'mock-model',
  visionModel: 'mock-vision',
  name: '张明',
  style: '亲和真诚',
  variants: 2,
  fastMode: true,
}
await panel.evaluate(`new Promise((resolve) => chrome.storage.local.set({ settings: ${JSON.stringify(settings)}, resume: null, lastJd: '' }, resolve))`)
await page.send('Page.reload', { ignoreCache: true })
await new Promise((r) => setTimeout(r, 3000))

// 刷新后：面板应自动打开
const afterReload = await page.evaluate(`(() => {
  const host = document.getElementById('jd-agent-host')
  return {
    host: !!host,
    open: host ? host.shadowRoot.querySelector('.panel').classList.contains('open') : false,
  }
})()`)
console.log('auto open after reload:', JSON.stringify(afterReload))

target = null
for (let i = 0; i < 30 && !target; i += 1) {
  target = await findIframe()
  if (!target) await new Promise((r) => setTimeout(r, 250))
}
panel = await connect(debugPort, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 600))

// 上传简历 + 生成
await panel.evaluate(`(() => {
  const text = '张明\\n华南理工大学 计算机 2026 届\\n实习：大模型应用开发，LangGraph、RAG、FastAPI。'
  const dt = new DataTransfer()
  dt.items.add(new File([text], 'resume.txt', { type: 'text/plain' }))
  const input = document.getElementById('fileResume')
  input.files = dt.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
})()`)
await new Promise((r) => setTimeout(r, 700))
await panel.evaluate(`(() => {
  const input = document.getElementById('jdInput')
  input.value = '岗位职责：负责大模型应用开发，熟悉 Python、LangGraph、RAG。\\n任职要求：有 Agent 项目经验。'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  document.getElementById('btnGenerate').click()
})()`)
await panel.waitFor(`document.querySelectorAll('.result:not(.skeleton)').length >= 2`, 20000)
const generated = await panel.evaluate(`(() => ({
  cards: document.querySelectorAll('.result').length,
  first: document.querySelector('.result .greeting')?.textContent.slice(0, 30),
  jd: document.getElementById('jdInput').value.slice(0, 20),
}))()`)
console.log('generated', JSON.stringify(generated))

// 整页刷新
await page.send('Page.reload', { ignoreCache: true })
await new Promise((r) => setTimeout(r, 3000))
const restored = await page.evaluate(`(() => {
  const host = document.getElementById('jd-agent-host')
  return { host: !!host, open: host ? host.shadowRoot.querySelector('.panel').classList.contains('open') : false }
})()`)
target = null
for (let i = 0; i < 30 && !target; i += 1) {
  target = await findIframe()
  if (!target) await new Promise((r) => setTimeout(r, 250))
}
panel = await connect(debugPort, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 700))
const view = await panel.evaluate(`(() => ({
  cards: document.querySelectorAll('.result').length,
  first: document.querySelector('.result .greeting')?.textContent.slice(0, 30),
  jd: document.getElementById('jdInput').value.slice(0, 20),
  status: document.getElementById('status').innerText,
  banner: document.querySelector('.restore-banner')?.textContent || '',
}))()`)
console.log('restored after reload:', JSON.stringify({ ...restored, ...view }, null, 2))

// 模拟 BOSS 重建 DOM，把 host 删掉
await page.evaluate(`document.getElementById('jd-agent-host').remove()`)
await new Promise((r) => setTimeout(r, 2000))
const rebuilt = await page.evaluate(`(() => {
  const host = document.getElementById('jd-agent-host')
  return { host: !!host, open: host ? host.shadowRoot.querySelector('.panel').classList.contains('open') : false }
})()`)
console.log('rebuilt after host removal:', JSON.stringify(rebuilt))

target = null
for (let i = 0; i < 30 && !target; i += 1) {
  target = await findIframe()
  if (!target) await new Promise((r) => setTimeout(r, 250))
}
panel = await connect(debugPort, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 700))
const rebuiltView = await panel.evaluate(`(() => ({
  cards: document.querySelectorAll('.result').length,
  jd: document.getElementById('jdInput').value.slice(0, 20),
}))()`)
console.log('rebuilt view:', JSON.stringify(rebuiltView))

page.close()
panel.close()