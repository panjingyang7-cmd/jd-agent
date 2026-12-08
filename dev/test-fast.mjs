import { connect } from './cdp.mjs'

const debugPort = 9230
const findIframe = async () => {
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
  return targets.find((target) => target.type === 'iframe' && target.url.includes('/panel.html'))
}

const page = await connect(debugPort, 'mock-zhipin-ext')
await new Promise((r) => setTimeout(r, 1000))
await page.evaluate(`document.getElementById('jd-agent-host').shadowRoot.querySelector('.fab').click()`)
await new Promise((r) => setTimeout(r, 1400))
let target = null
for (let i = 0; i < 30 && !target; i += 1) {
  target = await findIframe()
  if (!target) await new Promise((r) => setTimeout(r, 250))
}
const panel = await connect(debugPort, '/panel.html', 'iframe')
await new Promise((r) => setTimeout(r, 700))

const ui = await panel.evaluate(`(() => {
  document.getElementById('btnSettings').click()
  return {
    fast: document.getElementById('setFast')?.checked,
    label: document.querySelector('.check-row span')?.textContent,
  }
})()`)
console.log('ui', JSON.stringify(ui))

await panel.evaluate(`(() => {
  document.getElementById('setBase').value = 'http://127.0.0.1:8080/v1'
  document.getElementById('setKey').value = 'mock-key'
  document.getElementById('setModel').value = 'qwen3.7-plus'
  document.getElementById('setVision').value = 'qwen-vl-max-latest'
  document.getElementById('setName').value = '张明'
  document.getElementById('setFast').checked = true
  document.getElementById('btnSaveSettings').click()
})()`)
await new Promise((r) => setTimeout(r, 1000))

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
await panel.waitFor(`document.querySelectorAll('.result:not(.skeleton)').length >= 3`, 20000)
const gen = await panel.evaluate(`(() => ({
  cards: document.querySelectorAll('.result').length,
  status: document.getElementById('status').innerText,
}))()`)
console.log('generate fast', JSON.stringify(gen))

// 老模型不认 enable_thinking，应自动去掉后重试成功
await panel.evaluate(`(() => {
  document.getElementById('btnSettings').click()
  document.getElementById('setModel').value = 'oldqwen-flash'
  document.getElementById('btnTest').click()
})()`)
await new Promise((r) => setTimeout(r, 1500))
const retry = await panel.evaluate(`document.getElementById('toast').innerText`)
console.log('retry without flag ->', retry)

// 关闭快速模式：不应再发 enable_thinking
await panel.evaluate(`(() => {
  document.getElementById('setModel').value = 'qwen3.7-plus'
  document.getElementById('setFast').checked = false
  document.getElementById('btnSaveSettings').click()
})()`)
await new Promise((r) => setTimeout(r, 900))
await panel.evaluate(`(() => {
  const input = document.getElementById('jdInput')
  input.value = '岗位职责：负责大模型应用开发。\\n任职要求：熟悉 Python。'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  document.getElementById('btnGenerate').click()
})()`)
await new Promise((r) => setTimeout(r, 2500))
console.log('generation after disable sent')

page.close()
panel.close()