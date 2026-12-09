/** UI regression with fictional inputs and local fixed replies; no real model or user profile. */
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { connect } from '../dev/cdp.mjs'

await mkdir('build', { recursive: true })
const profile = await mkdtemp(resolve('build/panel-ui-profile-'))
const server = spawn(process.execPath, ['dev/serve.mjs'], { env: { ...process.env, PORT: '0' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
let browser, page
const panel = `(document.getElementById('jd-agent-host')?.shadowRoot?.querySelector('iframe')?.contentDocument)`
const checks = []
async function wait(fn, label) {
  const end = Date.now() + 20000
  while (Date.now() < end) {
    try { const value = await fn(); if (value) return value } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error('Timed out: ' + label)
}
try {
  let logs = ''
  server.stdout.on('data', chunk => { logs += chunk })
  const port = await wait(() => logs.match(/mock server: http:\/\/127\.0\.0\.1:(\d+)/)?.[1], 'server')
  browser = spawn(process.env.JD_BROWSER_PATH || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome'), ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1360,1000', 'about:blank'], { windowsHide: true, stdio: 'ignore' })
  const debugPort = await wait(async () => (await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0], 'browser')
  page = await connect(debugPort)
  await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/dev/mock-zhipin.html` })
  await page.waitFor('document.getElementById("loadDemo")?.dataset.ready === "1"')
  await page.evaluate('document.getElementById("loadDemo").click()')
  await page.waitFor(`${panel}?.getElementById('resumeCard')?.innerText.includes('已就绪')`)
  const click = id => page.evaluate(`${panel}.getElementById(${JSON.stringify(id)}).click()`)
  const hasClass = (id, name = 'hidden') => page.evaluate(`${panel}.getElementById(${JSON.stringify(id)}).classList.contains(${JSON.stringify(name)})`)
  const usageModule = `import(new URL('./src/core/usageStore.js', ${panel}.URL).href)`
  const usageReport = () => page.evaluate(`${usageModule}.then(module => module.loadUsageReport())`)
  const capture = async name => {
    await new Promise(resolve => setTimeout(resolve, 350))
    const clip = await page.evaluate(`(() => {const r=document.getElementById('jd-agent-host').shadowRoot.querySelector('.panel').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,scale:1}})()`)
    const result = await page.send('Page.captureScreenshot', { format: 'png', clip })
    await writeFile(resolve('build', name), Buffer.from(result.data, 'base64'))
  }
  await click('btnReadPage')
  await page.waitFor(`${panel}.getElementById('jdInput').value.includes('岗位职责')`)
  assert.ok(!await hasClass('composeView'))
  assert.ok(await hasClass('draftsView'))
  assert.ok(!await page.evaluate(`${panel}.getElementById('pageReadDetails').open`))
  const original = await page.evaluate(`${panel}.getElementById('jdInput').value`)
  checks.push('compose opens with one editable JD and collapsed section review')

  for (const width of [320, 404, 1360]) {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
    const layout = await page.evaluate(`(() => { const d=${panel}, w=d.defaultView; const b=d.getElementById('btnGenerate').getBoundingClientRect(); const v=d.getElementById('viewMain'); return {width:w.innerWidth, overflow:d.documentElement.scrollWidth>w.innerWidth, actionVisible:b.top>=0 && b.bottom<=w.innerHeight, actionBelowScroll:b.top>=v.getBoundingClientRect().bottom, tabs:[...d.querySelectorAll('.workspace-nav button')].every(n=>n.getBoundingClientRect().height>=44), fabHidden:getComputedStyle(document.getElementById('jd-agent-host').shadowRoot.querySelector('.fab')).visibility==='hidden'} })()`)
    assert.equal(layout.overflow, false, JSON.stringify(layout))
    assert.ok(layout.actionVisible && layout.actionBelowScroll && layout.tabs && layout.fabHidden, JSON.stringify(layout))
  }
  checks.push('320px, 404px and desktop viewports retain navigation, a visible primary action and no horizontal overflow or covering launcher')
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 1000, deviceScaleFactor: 1, mobile: false })
  await page.waitFor(`${panel}.getElementById('toast').classList.contains('hidden')`)
  await page.evaluate(`${panel}.getElementById('viewMain').scrollTop=0`)
  await capture('ui-compose.png')

  await page.evaluate(`${panel}.getElementById('pageReadDetails').open=true`)
  await page.waitFor(`${panel}.getElementById('jdEditor').classList.contains('hidden')`)
  assert.ok(await hasClass('jdFoot'))
  const sectionLayout = await page.evaluate(`(() => { const d=${panel}; return [...d.querySelectorAll('.read-section,.read-section ul')].every(n=>!['auto','scroll'].includes(d.defaultView.getComputedStyle(n).overflowY)) })()`)
  assert.ok(sectionLayout)
  assert.ok(await page.evaluate(`${panel}.getElementById('pageReadSections').innerText.includes('任职要求')`))
  await capture('ui-review.png')
  await page.evaluate(`${panel}.getElementById('pageReadDetails').open=false`)
  await page.waitFor(`!${panel}.getElementById('jdEditor').classList.contains('hidden')`)
  assert.equal(await page.evaluate(`${panel}.getElementById('jdInput').value`), original)
  checks.push('review replaces the duplicate editor; sections flow on the main page without individual scrollbars and edits remain intact')

  await click('btnGenerate')
  await page.waitFor(`${panel}.querySelectorAll('.result:not(.skeleton)').length===3`)
  await page.waitFor(`${panel}.getElementById('draftCount').textContent==='3'`)
  assert.ok(!await hasClass('draftsView'))
  assert.ok(await hasClass('composeActions'))
  assert.equal(await page.evaluate(`${panel}.getElementById('draftCount').textContent`), '3')
  const numbers = await page.evaluate(`[...${panel}.querySelectorAll('.result-number')].map(n=>n.textContent)`)
  assert.deepEqual(numbers, ['版本 01', '版本 02', '版本 03'])
  assert.ok(await page.evaluate(`${panel}.getElementById('results').firstElementChild.classList.contains('result')`))
  assert.ok(await page.evaluate(`${panel}.getElementById('results').lastElementChild.classList.contains('evidence-drawer')`))
  assert.ok(!await page.evaluate(`${panel}.querySelector('.evidence-drawer').open`))
  const drafts = await page.evaluate(`[...${panel}.querySelectorAll('.greeting')].map(n=>n.textContent)`)
  checks.push('generation opens numbered drafts first; technical focus is secondary and source evidence stays collapsed after drafts')
  await page.waitFor(`${panel}.getElementById('toast').classList.contains('hidden')`)
  await capture('ui-drafts.png')
  await click('btnCompose')
  assert.equal(await page.evaluate(`${panel}.getElementById('jdInput').value`), original)
  assert.ok(!await hasClass('composeActions'))
  await click('btnDrafts')
  assert.deepEqual(await page.evaluate(`[...${panel}.querySelectorAll('.greeting')].map(n=>n.textContent)`), drafts)
  assert.equal(await page.evaluate(`${panel}.getElementById('btnDrafts').getAttribute('aria-pressed')`), 'true')
  await click('btnSettings')
  assert.ok(await hasClass('workspaceNav'))
  assert.ok(await hasClass('composeActions'))
  await click('btnBack')
  assert.ok(!await hasClass('draftsView'))
  checks.push('workspace and settings navigation preserves JD, drafts and selected navigation state')
  await page.send('Page.reload', { ignoreCache: true })
  await page.waitFor(`${panel}?.querySelectorAll('.result:not(.skeleton)').length===3`)
  assert.ok(!await hasClass('draftsView'))
  assert.deepEqual(await page.evaluate(`[...${panel}.querySelectorAll('.greeting')].map(n=>n.textContent)`), drafts)
  checks.push('refresh restores drafts directly into the drafts workspace')
  const completed = await wait(async () => (await usageReport()).operations.find(record => record.status === 'success'), 'persisted generation usage')
  assert.equal(completed.byStage.writing.requestCount, 3)
  assert.equal(completed.byStage.writing.reportedInputTokens, 3000)
  assert.equal(completed.byStage.writing.reportedOutputTokens, 900)
  assert.deepEqual(completed.requests.filter(request => request.stage === 'writing').map(request => request.variant), [1, 2, 3])
  await click('btnCompose')
  await page.evaluate(`(() => {const w=${panel}.defaultView, original=w.fetch.bind(w); w.fetch=async (...args)=>{await new Promise(resolve=>setTimeout(resolve,600)); return original(...args)} })()`)
  await click('btnGenerate')
  await page.waitFor(`!${panel}.getElementById('btnCancelGeneration').classList.contains('hidden')`)
  assert.ok(!await hasClass('draftsView'))
  await click('btnCancelGeneration')
  await page.waitFor(`${panel}.getElementById('btnCancelGeneration').classList.contains('hidden') && ${panel}.getElementById('status').textContent.includes('已取消')`)
  assert.deepEqual(await page.evaluate(`[...${panel}.querySelectorAll('.greeting')].map(n=>n.textContent)`), drafts)
  checks.push('a visible cancel action stops regeneration while keeping previous drafts')
  const cancelled = await wait(async () => (await usageReport()).operations.find(record => record.status === 'cancelled'), 'persisted cancelled usage')
  assert.ok(cancelled.requests.some(request => request.status === 'cancelled' && request.inputTokens === null))

  await page.evaluate(`(async () => {
    const d=${panel}, w=d.defaultView, canvas=d.createElement('canvas');
    const file=new w.File([await new Promise(resolve=>canvas.toBlob(resolve))], 'fictional.png', { type:'image/png' });
    const input=d.getElementById('fileShot'), transfer=new w.DataTransfer();
    transfer.items.add(file); input.files=transfer.files; input.dispatchEvent(new w.Event('change'));
  })()`)
  const screenshot = await wait(async () => (await usageReport()).operations.find(record => record.kind === 'screenshot' && record.status === 'success'), 'screenshot model usage')
  assert.equal(screenshot.byStage.screenshot.reportedInputTokens, 1000)

  await click('btnSettings')
  await page.evaluate(`(() => {const w=${panel}.defaultView;
    const makeUrl=w.URL.createObjectURL.bind(w.URL);
    w.URL.createObjectURL=blob=>{blob.text().then(text=>{w.__usageExport=JSON.parse(text)});return makeUrl(blob)};
    w.HTMLAnchorElement.prototype.click=function(){w.__usageDownload=this.download};
  })()`)
  await click('btnExportUsage')
  const exported = await wait(() => page.evaluate(`${panel}.defaultView.__usageExport`), 'usage export')
  assert.equal(await page.evaluate(`${panel}.defaultView.__usageDownload`), 'jd-agent-usage.json')
  assert.equal(exported.operations.length, 3)
  assert.deepEqual(exported.operations.find(record => record.id === completed.id), completed)
  assert.ok(!JSON.stringify(exported).includes(original))
  assert.ok(drafts.every(draft => !JSON.stringify(exported).includes(draft)))

  const late = `window.__lateUsage`
  await page.evaluate(`${usageModule}.then(module => {${late}=module.startUsage('generation');return ${late}.finish('pending')})`)
  await page.evaluate(`${panel}.defaultView.confirm=()=>true`)
  await click('btnClearAll')
  await wait(async () => (await usageReport()).operations.length === 0, 'clear-all wipes usage history')
  await page.evaluate(`${late}.finish('success')`)
  assert.deepEqual((await usageReport()).operations, [])
  checks.push('local metering survives reload, records cancelled and vision requests, exports only metadata and stays cleared after late writes')
  await writeFile('build/panel-ui-check.json', JSON.stringify({ fictional: true, modelCalls: 'local fixed replies only', checks }, null, 2) + '\n')
  console.log('Panel UI checks passed:', JSON.stringify(checks))
} catch (error) {
  if (page) await page.screenshot(resolve('build/panel-ui-failure.png')).catch(() => {})
  throw error
} finally {
  page?.close()
  if (browser && browser.exitCode === null) browser.kill()
  if (server.exitCode === null) server.kill()
}
