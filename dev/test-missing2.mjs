import { connect } from './cdp.mjs'

const port = 9235
const page = await connect(port, 'mock-zhipin-ext')
const panel = await connect(port, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 400))
const model = await panel.evaluate(`new Promise((resolve) => chrome.storage.local.get('settings', (v) => resolve(v.settings?.model)))`)
console.log('current model:', model)

await panel.evaluate(`(() => {
  const input = document.getElementById('jdInput')
  input.value = input.value + '\\n（补充：需要能独立推进项目）'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  document.getElementById('btnGenerate').click()
})()`)
await new Promise((r) => setTimeout(r, 4500))
const info = await panel.evaluate(`(() => ({
  status: document.getElementById('status').innerText,
  badge: document.querySelector('.result .badge')?.textContent,
  issues: document.querySelector('.issues')?.innerText || '',
  anchors: document.querySelector('.anchor-line')?.textContent || '',
}))()`)
console.log(JSON.stringify(info, null, 2))
page.close()
panel.close()