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
let panel = await connect(port, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 400))
const anchorLine = await panel.evaluate(`document.querySelector('.anchor-line')?.textContent || ''`)
console.log('anchor line:', anchorLine)

const settings = {
  baseURL: 'http://127.0.0.1:8080/v1',
  apiKey: 'mock-key',
  model: 'anchors-miss',
  visionModel: 'mock-vision',
  name: '张明',
  style: '亲和真诚',
  variants: 1,
  fastMode: true,
  jdAnchors: true,
}
await panel.evaluate(`new Promise((resolve) => chrome.storage.local.set({ settings: ${JSON.stringify(settings)} }, resolve))`)
panel.close()
await page.send('Page.reload', { ignoreCache: true })
await new Promise((r) => setTimeout(r, 2200))
await openPanel(page)
panel = await connect(port, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 600))
await panel.evaluate(`document.getElementById('btnGenerate').click()`)
await new Promise((r) => setTimeout(r, 4000))
const miss = await panel.evaluate(`(() => ({
  status: document.getElementById('status').innerText,
  badge: document.querySelector('.result .badge')?.textContent,
  issues: document.querySelector('.issues')?.innerText || '',
  anchors: document.querySelector('.anchor-line')?.textContent || '',
}))()`)
console.log('miss:', JSON.stringify(miss, null, 2))

const settingsNoAnchors = { ...settings, model: 'mock-model', jdAnchors: false, variants: 1 }
await panel.evaluate(`new Promise((resolve) => chrome.storage.local.set({ settings: ${JSON.stringify(settingsNoAnchors)} }, resolve))`)
panel.close()
await page.send('Page.reload', { ignoreCache: true })
await new Promise((r) => setTimeout(r, 2200))
await openPanel(page)
panel = await connect(port, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 600))
await panel.evaluate(`document.getElementById('btnGenerate').click()`)
await new Promise((r) => setTimeout(r, 2500))
const noAnchors = await panel.evaluate(`(() => ({
  status: document.getElementById('status').innerText,
  badge: document.querySelector('.result .badge')?.textContent,
  anchors: document.querySelector('.anchor-line')?.textContent || '',
}))()`)
console.log('no anchors:', JSON.stringify(noAnchors, null, 2))

page.close()
panel.close()