/** Capture the real local preview in a fresh headless browser. No user profile or API keys. */
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { connect } from '../dev/cdp.mjs'
import assert from 'node:assert/strict'

const output = resolve('docs/assets/testing')
await mkdir(output, { recursive: true })
await mkdir('build', { recursive: true })
const profile = await mkdtemp(resolve('build/demo-profile-'))
const browserPath = process.env.JD_BROWSER_PATH || (process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome')
const server = spawn(process.execPath, ['dev/serve.mjs'], { env: { ...process.env, PORT: '0' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
let browser, page
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitForValue(fn, label) {
  const end = Date.now() + 20000
  while (Date.now() < end) { try { const value = await fn(); if (value) return value } catch {} await delay(100) }
  throw new Error(`Timed out: ${label}`)
}
try {
  let logs = ''
  server.stdout.on('data', chunk => { logs += chunk })
  const port = await waitForValue(() => logs.match(/mock server: http:\/\/127\.0\.0\.1:(\d+)/)?.[1], 'mock server')
  browser = spawn(browserPath, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1360,1000', 'about:blank'], { windowsHide: true, stdio: 'ignore' })
  const debugPort = await waitForValue(async () => (await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0], 'browser')
  page = await connect(debugPort)
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 1000, deviceScaleFactor: 1, mobile: false })
  await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/dev/mock-zhipin.html` })
  await page.waitFor('document.getElementById("loadDemo")?.dataset.ready === "1"')
  await page.evaluate('document.getElementById("loadDemo").click()')
  const panel = `document.getElementById('jd-agent-host')?.shadowRoot?.querySelector('iframe')?.contentDocument`
  await page.waitFor(`${panel}?.getElementById('resumeCard')?.innerText.includes('已就绪')`)
  const step = text => page.evaluate(`document.getElementById('demoStep').textContent = ${JSON.stringify(text)}`)
  const click = id => page.evaluate(`${panel}.getElementById(${JSON.stringify(id)}).click()`)
  const screenshot = async name => {
    await page.waitFor(`${panel}.getElementById('toast').classList.contains('hidden')`, 10000)
    const result = await page.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1360, height: 760, scale: 1 } })
    await writeFile(resolve(output, name), Buffer.from(result.data, 'base64'))
  }
  await step('① 已载入虚构简历 · 真实使用时上传自己的 PDF / DOCX / TXT / Markdown')
  await screenshot('demo-01-resume.png')
  // Exercise actual upload handler in addition to the convenience loader.
  const resume = await readFile('examples/demo-resume.md', 'utf8')
  await page.evaluate(`(() => { const input = ${panel}.getElementById('fileResume'); const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(resume)}], 'demo-resume.md', {type:'text/markdown'})); input.files = dt.files; input.dispatchEvent(new Event('change', {bubbles:true})); })()`)
  await page.waitFor(`${panel}.getElementById('resumeCard').innerText.includes('demo-resume.md')`)
  await click('btnSettings')
  await step('② 模型设置示意 · 这里使用本地模拟接口，没有真实 Key，也不会产生模型费用')
  await screenshot('setup-model.png')
  await click('btnBack')
  await click('btnReadPage')
  await page.waitFor(`${panel}.getElementById('jdInput').value.includes('岗位职责')`)
  await step('③ 读取模拟职位页面 · JD 进入编辑框，生成前可以自己修改')
  await screenshot('demo-02-jd.png')
  await click('btnGenerate')
  await page.waitFor(`${panel}.getElementById('status').innerText.includes('已生成')`, 20000)
  const result = await page.evaluate(`(() => ({ count: ${panel}.querySelectorAll('.result:not(.skeleton)').length, text: ${panel}.getElementById('status').innerText, first: ${panel}.querySelector('.greeting')?.textContent }))()`)
  assert.equal(result.count, 3)
  assert.ok(result.first.includes('张明'))
  assert.ok(!result.text.includes('未通过'), result.text)
  assert.ok(await page.evaluate(`[...${panel}.querySelectorAll('details.anchor-line')].some(node => node.textContent.includes('论文'))`))
  assert.ok(await page.evaluate(`[...${panel}.querySelectorAll('details.anchor-line')].some(node => node.textContent.includes('岗位工程事实'))`))
  assert.ok(await page.evaluate(`[...${panel}.querySelectorAll('.result .greeting')].every(node => /第一作者.*发表.*论文/.test(node.textContent))`))
  await step('④ 固定模拟回复 · 演示界面和检查流程，不能据此判断真实模型效果或速度')
  await screenshot('demo-03-results.png')
  await page.evaluate(`${panel}.querySelector('[data-action="fill"]').click()`)
  await page.waitFor('document.querySelector(".chat-input").innerText.includes("张明")')
  await click('btnClose')
  await step('⑤ 草稿已填入模拟聊天框 · 发送前自行核对；工具没有自动发送功能')
  await screenshot('demo-04-fill.png')
  await writeFile(resolve(output, 'capture.json'), JSON.stringify({ mode: 'mock', fictional: true, modelCalls: 'local fixed replies only', steps: 5, checks: ['resume upload', 'read JD', 'generate three versions', 'fill without sending'] }, null, 2) + '\n')
  console.log('Browser flow passed:', JSON.stringify(result))
  console.log(`Screenshots: ${output}`)
} catch (error) {
  if (page) {
    await page.screenshot(resolve('build/demo-failure.png')).catch(() => {})
    console.error(await page.evaluate('({url:location.href, ready:document.readyState, text:document.body.innerText.slice(0,1000)})').catch(() => 'Page unavailable'))
  }
  throw error
} finally {
  page?.close()
  if (browser && browser.exitCode === null) browser.kill()
  if (server.exitCode === null) server.kill()
}
