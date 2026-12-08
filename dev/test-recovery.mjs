import { connect } from './cdp.mjs'

const debugPort = 9227

const findIframe = async () => {
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
  return targets.find((target) => target.type === 'iframe' && target.url.includes('/panel.html'))
}

async function openPanel(page) {
  const exists = await page.evaluate(`(() => {
    const host = document.getElementById('jd-agent-host')
    if (!host) return false
    const panel = host.shadowRoot.querySelector('.panel')
    if (!panel.classList.contains('open')) host.shadowRoot.querySelector('.fab').click()
    return true
  })()`)
  if (!exists) throw new Error('content script 没有注入')
  await new Promise((r) => setTimeout(r, 1200))
}

async function panelClient() {
  let target = null
  for (let index = 0; index < 40 && !target; index += 1) {
    target = await findIframe()
    if (!target) await new Promise((r) => setTimeout(r, 250))
  }
  if (!target) throw new Error('没有面板 iframe')
  const panel = await connect(debugPort, '/panel.html', 'iframe')
  await new Promise((r) => setTimeout(r, 600))
  return panel
}

const page = await connect(debugPort, 'mock-zhipin-ext')
await new Promise((r) => setTimeout(r, 1000))
await openPanel(page)
let panel = await panelClient()

const env = await panel.evaluate(`(() => ({
  title: document.title,
  logo: document.querySelector('.logo')?.textContent,
  hasBanner: !!document.getElementById('setupBanner'),
  hasClear: !!document.getElementById('btnClearJd'),
  hasGenerate: !!document.getElementById('btnGenerate'),
  presets: document.querySelectorAll('.preset-chip').length,
  cards: document.getElementById('resumeCard').innerText.slice(0, 20),
  cssHeight: getComputedStyle(document.querySelector('.header')).height,
}))()`)
console.log('env', JSON.stringify(env, null, 2))

await panel.evaluate(`new Promise((resolve) => chrome.storage.local.set({ settings: {
  baseURL: 'http://127.0.0.1:8080/v1', apiKey: 'mock-key', model: 'mock-model', visionModel: 'mock-vision',
  name: '张明', style: '亲和真诚', variants: 3
}, resume: null, lastJd: '' }, resolve))`)
await page.send('Page.reload', { ignoreCache: true })
await new Promise((r) => setTimeout(r, 1600))
await openPanel(page)
panel = await panelClient()

const flow = await panel.evaluate(`(() => {
  return (async () => {
    const buffer = '李雷\n计算机科学与技术 2026 届\nPython、FastAPI、RAG 知识库应用开发。'
    const dt = new DataTransfer()
    dt.items.add(new File([buffer], 'resume.txt', { type: 'text/plain' }))
    const input = document.getElementById('fileResume')
    input.files = dt.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    const started = Date.now()
    while (Date.now() - started < 20000) {
      if (document.getElementById('resumeCard').innerText.includes('已就绪')) break
      await new Promise(r => setTimeout(r, 250))
    }
    const resume = document.getElementById('resumeCard').innerText.slice(0, 60)

    const blob = await (await fetch('http://127.0.0.1:8080/dev/jd-sample.png')).blob()
    const dt2 = new DataTransfer()
    dt2.items.add(new File([blob], 'jd.png', { type: 'image/png' }))
    const shotInput = document.getElementById('fileShot')
    shotInput.files = dt2.files
    shotInput.dispatchEvent(new Event('change', { bubbles: true }))
    const shotStarted = Date.now()
    while (Date.now() - shotStarted < 20000) {
      if (document.getElementById('jdInput').value.includes('任职要求')) break
      await new Promise(r => setTimeout(r, 250))
    }
    const jd = document.getElementById('jdInput').value.slice(0, 30)

    document.getElementById('btnGenerate').click()
    const genStarted = Date.now()
    while (Date.now() - genStarted < 20000) {
      if (document.querySelectorAll('.result:not(.skeleton)').length >= 3) break
      await new Promise(r => setTimeout(r, 250))
    }
    return {
      resume, jd,
      cards: document.querySelectorAll('.result').length,
      status: document.getElementById('status').innerText,
      first: document.querySelector('.result .greeting')?.textContent?.slice(0, 40),
    }
  })()
})()`)
console.log('flow', JSON.stringify(flow, null, 2))

const fill = await panel.evaluate(`(() => {
  return (async () => {
    document.querySelector('.result [data-action="fill"]').click()
    await new Promise(r => setTimeout(r, 800))
    return document.getElementById('toast').innerText
  })()
})()`)
const editor = await page.evaluate(`document.querySelector('.chat-input').innerText.slice(0, 40)`)
console.log('fill', JSON.stringify({ toast: fill, editor }))

const settingsView = await panel.evaluate(`(() => {
  document.getElementById('btnSettings').click()
  return {
    visible: !document.getElementById('viewSettings').classList.contains('hidden'),
    presets: [...document.querySelectorAll('.preset-chip')].map(b => b.textContent),
    base: document.getElementById('setBase').value,
    resumeData: document.getElementById('dataResume').textContent,
  }
})()`)
console.log('settings', JSON.stringify(settingsView, null, 2))

await page.screenshot('G:\\JD_Agent\\build\\recovered-ui.png')
page.close()
panel.close()