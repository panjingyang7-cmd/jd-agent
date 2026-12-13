/** Isolated browser regression for navigation recovery. Fictional data and local fixed replies only. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { connect, connectUrl } from '../dev/cdp.mjs'
import { finishBrowserCheck, startCheckProcess } from '../dev/browserCheck.mjs'
const reportPath = 'build/persistence-check.json'
await rm(reportPath, { force: true })
await mkdir('build', { recursive: true })
const profile = await mkdtemp(resolve('build/persistence-profile-'))
let server, browser, page, other
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitFor(fn, label) {
  const end = Date.now() + 20000
  while (Date.now() < end) { try { const value = await fn(); if (value) return value } catch {} await pause(100) }
  throw new Error(`Timed out: ${label}`)
}
const panel = `document.getElementById('jd-agent-host')?.shadowRoot?.querySelector('iframe')?.contentDocument`
const resultText = `${panel} && [...${panel}.querySelectorAll('.result:not(.skeleton) .greeting')].map(node => node.textContent)`
const readDrafts = target => target.evaluate(resultText)
async function ready(target, count) { await target.waitFor(`${panel}?.getElementById('resumeCard')?.innerText.includes('已就绪') && ${panel}.querySelectorAll('.result:not(.skeleton) .greeting').length === ${count}`, 20000) }
const checks = []
try {
  server = await startCheckProcess(process.execPath, ['dev/serve.mjs'], { env: { ...process.env, PORT: '0' }, windowsHide: true, stdio: ['ignore','pipe','pipe'] })
  let logs = ''
  server.stdout.on('data', chunk => { logs += chunk })
  const port = await waitFor(() => logs.match(/mock server: http:\/\/127\.0\.0\.1:(\d+)/)?.[1], 'server')
  const url = `http://127.0.0.1:${port}/dev/mock-zhipin.html`
  browser = await startCheckProcess(process.env.JD_BROWSER_PATH || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome'), ['--headless=new','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'], { windowsHide:true, stdio:'ignore' })
  const debugPort = await waitFor(async () => (await readFile(resolve(profile,'DevToolsActivePort'),'utf8')).split('\n')[0], 'browser')
  page = await connect(debugPort)
  await page.send('Page.navigate', {url})
  await page.waitFor('document.getElementById("loadDemo")?.dataset.ready === "1"')
  await page.evaluate('document.getElementById("loadDemo").click()')
  await ready(page,0)
  await page.evaluate(`${panel}.getElementById('btnReadPage').click()`)
  await page.waitFor(`${panel}.getElementById('jdInput').value.includes('岗位职责')`)
  await page.evaluate(`${panel}.getElementById('btnGenerate').click()`)
  await ready(page,3)
  const expected = await readDrafts(page)
  assert.ok(expected.every(text => text.includes('张明')))
  checks.push('generated three fictional drafts')
  await page.evaluate(`${panel}.getElementById('btnClose').click()`)
  await page.waitFor(`!document.getElementById('jd-agent-host').shadowRoot.querySelector('.panel').classList.contains('open')`)
  await page.evaluate(`document.getElementById('jd-agent-host').shadowRoot.querySelector('.fab').click()`)
  await page.waitFor(`document.getElementById('jd-agent-host').shadowRoot.querySelector('.panel').classList.contains('open')`)
  assert.deepEqual(await readDrafts(page),expected)
  checks.push('close and reopen')
  await page.evaluate("document.getElementById('jd-agent-host').remove()")
  await ready(page,3)
  assert.deepEqual(await readDrafts(page),expected)
  checks.push('host DOM removal and iframe reconstruction')
  await page.send('Page.reload',{ignoreCache:true})
  await ready(page,3)
  assert.deepEqual(await readDrafts(page),expected)
  checks.push('full page refresh')
  await page.send('Page.navigate',{url:url+'?job=another'})
  await ready(page,3)
  assert.deepEqual(await readDrafts(page),expected)
  checks.push('navigation to another page')
  const target = await page.send('Target.createTarget',{url})
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
  other = await connectUrl(targets.find(item => item.id===target.targetId).webSocketDebuggerUrl)
  await ready(other,3)
  assert.deepEqual(await readDrafts(other),expected)
  assert.ok(await other.evaluate(`${panel}.getElementById('results').innerText.includes('可能对应之前浏览的职位')`))
  checks.push('new tab restores recent drafts with provenance notice')
  await page.send('Page.bringToFront')
  await page.evaluate(`(() => { const w = ${panel}.defaultView; const original = w.fetch.bind(w); w.fetch=async (...args) => { const body=args[1]?.body ? JSON.parse(args[1].body) : {}; if(body.max_tokens===1600) await new Promise(()=>{}); return original(...args) }; ${panel}.getElementById('btnGenerate').click(); })()`)
  await page.waitFor(`${panel}.querySelectorAll('.skeleton').length > 0`)
  // Trigger input autosave while no replacement version has finished.
  await page.evaluate(`${panel}.getElementById('jdInput').dispatchEvent(new Event('input', {bubbles:true}))`)
  await pause(750)
  await page.send('Page.reload',{ignoreCache:true})
  await ready(page,3)
  assert.deepEqual(await readDrafts(page),expected)
  checks.push('regeneration before its first completion preserves previous drafts')
  // Hold two generation requests in the iframe, let only the first version finish, then navigate.
  await page.evaluate(`(() => { const w = ${panel}.defaultView; const original = w.fetch.bind(w); let calls=0; w.fetch=async (...args) => { const body=args[1]?.body ? JSON.parse(args[1].body) : {}; if(body.max_tokens===1600 && ++calls>1) await new Promise(()=>{}); return original(...args) }; ${panel}.getElementById('btnGenerate').click(); })()`)
  const partial = await waitFor(() => page.evaluate(`(() => { const keys=Object.keys(localStorage).filter(key=>key.startsWith('jdagent.view:')); return keys.map(key=>JSON.parse(localStorage.getItem(key))).find(view=>view.results?.length===1)?.results.map(item=>item.greeting) })()`),'first completed variant checkpoint')
  await page.send('Page.reload',{ignoreCache:true})
  await ready(page,1)
  assert.deepEqual(await readDrafts(page),partial)
  checks.push('navigation during generation retains the completed variant')
  await page.evaluate(`${panel}.getElementById('btnClearJd').click()`)
  await page.send('Page.reload',{ignoreCache:true})
  await ready(page,0)
  assert.deepEqual(await readDrafts(page),[])
  assert.equal(await page.evaluate(`${panel}.getElementById('jdInput').value`),'')
  checks.push('explicit clear is not resurrected after refresh')
  // Leave the panel before seeding history so its pagehide autosave has already run.
  const historyKey = await page.evaluate(`'jdagent.view:' + (new URLSearchParams(${panel}.location.search).get('tab') || 'default')`)
  const historyPage = new URL('/examples/engineering-cases.json', url).href
  await page.send('Page.navigate', { url: historyPage })
  await page.waitFor(`location.href === ${JSON.stringify(historyPage)}`)
  const history = { jd: '虚构岗位', jdAtGeneration: '虚构岗位', results: [{ angle: '综合', greeting: '我是XXX，参与虚构任务服务开发。', checksPassed: true }] }
  await page.evaluate(`localStorage.setItem(${JSON.stringify(historyKey)}, ${JSON.stringify(JSON.stringify(history))})`)
  await page.send('Page.navigate', { url })
  await ready(page,1)
  assert.deepEqual(await readDrafts(page), history.results.map(item => item.greeting))
  await page.evaluate(`${panel}.querySelectorAll('details.issues').forEach(node=>node.open=true)`)
  assert.ok(await page.evaluate(`${panel}.getElementById('results').innerText.includes('姓名占位符')`))
  checks.push('restored historical placeholder drafts are marked for review')
} catch(error) {
  if(page) await page.send('Page.bringToFront').catch(()=>{})
  if(page) await page.screenshot(resolve('build/persistence-failure.png')).catch(()=>{})
  throw error
} finally {
  await finishBrowserCheck({ profile, server, browser, pages: [page, other] })
}
await writeFile(reportPath, JSON.stringify({ fictional: true, modelCalls: 'local fixed replies only', checks }, null, 2) + '\n')
console.log('Persistence browser checks passed:', JSON.stringify(checks))
