import { connect } from './cdp.mjs'

const port = 9232
const before = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const oldIframes = new Set(before.filter((t) => t.type === 'iframe').map((t) => t.id))
const oldPages = new Set(before.filter((t) => t.type === 'page').map((t) => t.id))

const created = await (
  await fetch(`http://127.0.0.1:${port}/json/new?http://127.0.0.1:8080/dev/mock-zhipin-ext.html`, { method: 'PUT' })
).json()
console.log('new tab', created.id)
await new Promise((r) => setTimeout(r, 3500))

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const pageTarget = targets.find((t) => t.type === 'page' && t.id === created.id) || targets.find((t) => t.type === 'page' && !oldPages.has(t.id))
const iframeTarget = targets.find((t) => t.type === 'iframe' && !oldIframes.has(t.id))
console.log('page target', !!pageTarget, 'iframe target', !!iframeTarget)

const page = await connect(port, 'mock-zhipin-ext', 'page')
const state = await page.evaluate(`(() => {
  const host = document.getElementById('jd-agent-host')
  return { host: !!host, open: host ? host.shadowRoot.querySelector('.panel').classList.contains('open') : false }
})()`)
console.log('new tab host', JSON.stringify(state))

if (iframeTarget) {
  const panel = await connect(port, iframeTarget.url, 'iframe')
  await new Promise((r) => setTimeout(r, 600))
  const view = await panel.evaluate(`(() => ({
    cards: document.querySelectorAll('.result').length,
    first: document.querySelector('.result .greeting')?.textContent.slice(0, 24),
    status: document.getElementById('status').innerText,
    banner: document.querySelector('.restore-banner')?.textContent || '',
    jd: document.getElementById('jdInput').value.slice(0, 18),
  }))()`)
  console.log('new tab view', JSON.stringify(view, null, 2))
  panel.close()
}

page.close()