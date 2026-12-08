import { connect } from './cdp.mjs'

const debugPort = 9229
const findIframe = async () => {
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
  return targets.find((target) => target.type === 'iframe' && target.url.includes('/panel.html'))
}

const page = await connect(debugPort, 'mock-zhipin-ext')
await new Promise((r) => setTimeout(r, 1000))
const host = await page.evaluate(`!!document.getElementById('jd-agent-host')`)
if (!host) throw new Error('content script 没注入')
await page.evaluate(`document.getElementById('jd-agent-host').shadowRoot.querySelector('.fab').click()`)
await new Promise((r) => setTimeout(r, 1400))
let target = null
for (let i = 0; i < 30 && !target; i += 1) {
  target = await findIframe()
  if (!target) await new Promise((r) => setTimeout(r, 250))
}
const panel = await connect(debugPort, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 700))

const open = await panel.evaluate(`(() => {
  document.getElementById('btnSettings').click()
  return {
    hasListButton: !!document.getElementById('btnListModels'),
    hasVisionTest: !!document.getElementById('btnTestVision'),
    hasDatalist: !!document.getElementById('modelOptions'),
    datalistOnVision: document.getElementById('setVision').getAttribute('list'),
  }
})()`)
console.log('ui', JSON.stringify(open, null, 2))

await panel.evaluate(`(() => {
  document.getElementById('setBase').value = 'http://127.0.0.1:8080/v1'
  document.getElementById('setKey').value = 'mock-key'
  document.getElementById('setModel').value = 'mock-model'
  document.getElementById('setVision').value = 'mock-vision'
  document.getElementById('setName').value = '张明'
})()`)

await panel.evaluate(`document.getElementById('btnListModels').click()`)
await new Promise((r) => setTimeout(r, 1200))
const list = await panel.evaluate(`(() => ({
  toast: document.getElementById('toast').innerText,
  options: [...document.querySelectorAll('#modelOptions option')].map(o => o.value),
  button: document.getElementById('btnListModels').textContent,
}))()`)
console.log('listModels', JSON.stringify(list, null, 2))

await panel.evaluate(`document.getElementById('btnTestVision').click()`)
await new Promise((r) => setTimeout(r, 1500))
const visionOk = await panel.evaluate(`document.getElementById('toast').innerText`)
console.log('testVision ok ->', visionOk)

await panel.evaluate(`document.getElementById('setVision').value = 'notfound-404'`)
await panel.evaluate(`document.getElementById('btnTestVision').click()`)
await new Promise((r) => setTimeout(r, 1500))
const vision404 = await panel.evaluate(`document.getElementById('toast').innerText`)
console.log('testVision 404 ->', vision404)

await panel.evaluate(`document.getElementById('setVision').value = 'mock-vision'`)
await panel.evaluate(`document.getElementById('btnSaveSettings').click()`)
await new Promise((r) => setTimeout(r, 900))

const shot = await panel.evaluate(`(() => {
  return (async () => {
    const blob = await (await fetch('http://127.0.0.1:8080/dev/jd-sample.png')).blob()
    const dt = new DataTransfer()
    dt.items.add(new File([blob], 'jd.png', { type: 'image/png' }))
    const input = document.getElementById('fileShot')
    input.files = dt.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    const started = Date.now()
    while (Date.now() - started < 20000) {
      if (document.getElementById('jdInput').value.includes('任职要求')) break
      await new Promise(r => setTimeout(r, 250))
    }
    return { jd: document.getElementById('jdInput').value.slice(0, 30), toast: document.getElementById('toast').innerText }
  })()
})()`)
console.log('screenshot', JSON.stringify(shot, null, 2))

page.close()
panel.close()