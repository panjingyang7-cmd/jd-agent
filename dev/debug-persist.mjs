import { connect } from './cdp.mjs'

const port = 9231
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const iframe = targets.find((t) => t.type === 'iframe' && t.url.includes('/panel.html'))
const panel = await connect(port, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 300))
const info = await panel.evaluate(`(() => ({
  resume: document.getElementById('resumeCard').innerText.slice(0, 60),
  jd: document.getElementById('jdInput').value.slice(0, 30),
  status: document.getElementById('status').innerText,
  toast: document.getElementById('toast').innerText,
  cards: document.querySelectorAll('.result').length,
  skeletons: document.querySelectorAll('.result.skeleton').length,
  banner: !document.getElementById('setupBanner').classList.contains('hidden'),
  model: document.getElementById('setModel').value,
  base: document.getElementById('setBase').value,
}))()`)
console.log(JSON.stringify(info, null, 2))
panel.close()