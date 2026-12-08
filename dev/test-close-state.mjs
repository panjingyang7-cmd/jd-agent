import { connect } from './cdp.mjs'

const port = 9232
const page = await connect(port, 'mock-zhipin-ext')
await new Promise((r) => setTimeout(r, 500))
// 确保面板是打开的，再点一下关闭
const before = await page.evaluate(`(() => {
  const host = document.getElementById('jd-agent-host')
  const panel = host.shadowRoot.querySelector('.panel')
  if (!panel.classList.contains('open')) host.shadowRoot.querySelector('.fab').click()
  return panel.classList.contains('open')
})()`)
await new Promise((r) => setTimeout(r, 500))
await page.evaluate(`document.getElementById('jd-agent-host').shadowRoot.querySelector('.fab').click()`)
await new Promise((r) => setTimeout(r, 400))
const closed = await page.evaluate(`document.getElementById('jd-agent-host').shadowRoot.querySelector('.panel').classList.contains('open')`)
console.log('before open:', before, 'closed now:', !closed)

await page.send('Page.reload', { ignoreCache: true })
await new Promise((r) => setTimeout(r, 2800))
const after = await page.evaluate(`(() => {
  const host = document.getElementById('jd-agent-host')
  return { host: !!host, open: host ? host.shadowRoot.querySelector('.panel').classList.contains('open') : false }
})()`)
console.log('after reload:', JSON.stringify(after))
page.close()