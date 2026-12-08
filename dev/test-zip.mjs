import { connect } from './cdp.mjs'

const debugPort = 9228
const findIframe = async () => {
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
  return targets.find((target) => target.type === 'iframe' && target.url.includes('/panel.html'))
}

const page = await connect(debugPort, 'mock-zhipin-ext')
await new Promise((r) => setTimeout(r, 800))
const host = await page.evaluate(`!!document.getElementById('jd-agent-host')`)
if (!host) throw new Error('content script 没有注入')
await page.evaluate(`document.getElementById('jd-agent-host').shadowRoot.querySelector('.fab').click()`)
await new Promise((r) => setTimeout(r, 1400))
let target = null
for (let i = 0; i < 30 && !target; i += 1) {
  target = await findIframe()
  if (!target) await new Promise((r) => setTimeout(r, 250))
}
let panel = await connect(debugPort, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 600))

await panel.evaluate(`new Promise((resolve) => chrome.storage.local.set({ settings: {
  baseURL: 'http://127.0.0.1:8080/v1', apiKey: 'mock-key', model: 'mock-model', visionModel: 'mock-vision',
  name: '张明', style: '亲和真诚', variants: 3
}, resume: null, lastJd: '' }, resolve))`)
await page.send('Page.reload', { ignoreCache: true })
await new Promise((r) => setTimeout(r, 1600))
await page.evaluate(`document.getElementById('jd-agent-host').shadowRoot.querySelector('.fab').click()`)
await new Promise((r) => setTimeout(r, 1400))
panel = await connect(debugPort, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 600))

const result = await panel.evaluate(`(() => {
  return (async () => {
    const text = '张明\\n华南理工大学 计算机 2026 届\\n实习：大模型应用开发，LangGraph、RAG、FastAPI。'
    const dt = new DataTransfer()
    dt.items.add(new File([text], 'resume.txt', { type: 'text/plain' }))
    const input = document.getElementById('fileResume')
    input.files = dt.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await new Promise(r => setTimeout(r, 500))
    document.getElementById('btnReadPage').click()
    await new Promise(r => setTimeout(r, 800))
    document.getElementById('btnGenerate').click()
    const started = Date.now()
    while (Date.now() - started < 20000) {
      if (document.querySelectorAll('.result:not(.skeleton)').length >= 3) break
      await new Promise(r => setTimeout(r, 250))
    }
    return {
      cards: document.querySelectorAll('.result').length,
      status: document.getElementById('status').innerText,
      first: document.querySelector('.result .greeting')?.textContent?.slice(0, 30),
      empty: !!document.getElementById('emptyState'),
    }
  })()
})()`)
console.log(JSON.stringify(result, null, 2))
page.close()
panel.close()