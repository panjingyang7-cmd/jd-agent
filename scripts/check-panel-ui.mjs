/** UI regression with fictional inputs and local fixed replies; no real model or user profile. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { connect } from '../dev/cdp.mjs'
import { finishBrowserCheck, startCheckProcess } from '../dev/browserCheck.mjs'

const withModel = process.env.JD_TEST_MATCH_MODEL === '1'
const reportPath = `build/panel-ui-${withModel ? 'hybrid-' : ''}check.json`
await rm(reportPath, { force: true })
await mkdir('build', { recursive: true })
const profile = await mkdtemp(resolve('build/panel-ui-profile-'))
let server, browser, page
const panel = `(document.getElementById('jd-agent-host')?.shadowRoot?.querySelector('iframe')?.contentDocument)`
const checks = []
const networkLog = resolve(profile, 'network.json')
let origin, completed = false
async function wait(fn, label) {
  const end = Date.now() + 20000
  while (Date.now() < end) {
    try { const value = await fn(); if (value) return value } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error('Timed out: ' + label)
}
try {
  server = await startCheckProcess(process.execPath, ['dev/serve.mjs'], { env: { ...process.env, PORT: '0' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let logs = ''
  server.stdout.on('data', chunk => { logs += chunk })
  const port = await wait(() => logs.match(/mock server: http:\/\/127\.0\.0\.1:(\d+)/)?.[1], 'server')
  origin = `http://127.0.0.1:${port}`
  browser = await startCheckProcess(process.env.JD_BROWSER_PATH || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome'), ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', `--log-net-log=${networkLog}`, '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1360,1000', 'about:blank'], { windowsHide: true, stdio: 'ignore' })
  const debugPort = await wait(async () => (await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0], 'browser')
  page = await connect(debugPort)
  await page.send('Page.navigate', { url: `${origin}/dev/mock-zhipin.html` })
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
  const feedback = `${panel}.getElementById('feedbackLink')`
  await page.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 900, deviceScaleFactor: 1, mobile: false })
  await click('btnSettings')
  const feedbackAttributes = await page.evaluate(`(() => {
    const link = ${feedback}, d = link.ownerDocument, r = link.getBoundingClientRect();
    link.focus();
    return { text: link.textContent, href: link.href, target: link.target, rel: link.rel,
      reachable: d.activeElement === link && r.width > 0 && r.right <= d.defaultView.innerWidth };
  })()`)
  assert.deepEqual(feedbackAttributes, {
    text: '反馈与建议',
    href: 'https://github.com/panjingyang7-cmd/jd-agent/issues/new/choose',
    target: '_blank',
    rel: 'noopener noreferrer',
    reachable: true,
  })
  await page.evaluate(`${feedback}.blur()`)
  await click('btnBack')
  checks.push('feedback is keyboard-focusable at 320px and opens a fixed GitHub URL without a referrer or opener')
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

  const example = `${panel}.getElementById('matchExampleDialog')`
  const matchExample = () => click('btnMatchExample')
  const savedInputs = () => page.evaluate(`${panel}.defaultView.JDPlatform.storageGet(['resume','lastJd','settings'])`)
  const beforeExample = await savedInputs()
  await click('btnMatch')
  assert.ok(!await hasClass('matchView'))
  assert.ok(await hasClass('composeView'))
  assert.ok(await hasClass('composeActions'))
  assert.equal(await page.evaluate(`${panel}.getElementById('btnMatch').getAttribute('aria-pressed')`), 'true')
  const motionStyles = () => page.evaluate(`(() => {
    const d=${panel}, w=d.defaultView, host=document.getElementById('jd-agent-host');
    const nav=w.getComputedStyle(d.getElementById('workspaceNav'),'::before');
    return {
      nav:nav.transitionDuration,
      workspace:w.getComputedStyle(d.getElementById('matchView')).animationName,
      shell:getComputedStyle(host.shadowRoot.querySelector('.panel')).transitionDuration,
    };
  })()`)
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
  const motion = await motionStyles()
  assert.notEqual(motion.nav, '0s')
  assert.equal(motion.workspace, 'workspace-enter')
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  assert.deepEqual(await motionStyles(), { nav: '0s', workspace: 'none', shell: '0s' })
  await page.send('Emulation.setEmulatedMedia', { features: [] })
  checks.push('workspace and host motion respect the browser reduced-motion setting')
  await matchExample()
  await page.waitFor(`${example}.open && ${example}.querySelector('.tech-match-score').textContent === '50 分'`)
  assert.equal(await page.evaluate(`${example}.querySelector('.tech-match-gap').textContent`), '1 项硬性要求待核对')
  assert.match(await page.evaluate(`${example}.querySelector('.tech-match-items').textContent`), /未体现.*必须有 Java 项目经验/)
  await page.evaluate(`${example}.querySelector('.tech-match-details').open = true`)
  await page.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 1, mobile: false })
  assert.ok(await page.evaluate(`(() => { const dialog=${example}; return dialog.scrollWidth <= dialog.clientWidth })()`))
  await capture('ui-match-example.png')
  const escape = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }
  await page.send('Input.dispatchKeyEvent', { ...escape, type: 'rawKeyDown' })
  await page.send('Input.dispatchKeyEvent', { ...escape, type: 'keyUp' })
  await page.waitFor(`${example}.open === false && ${panel}.activeElement.id === 'btnMatchExample'`)
  assert.equal(await page.evaluate(`${panel}.getElementById('jdInput').value`), original)
  assert.deepEqual(await savedInputs(), beforeExample)
  checks.push('local match example shows a hard gap, fits a 320px viewport, and restores focus without changing saved inputs')
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 1000, deviceScaleFactor: 1, mobile: false })

  await click('btnCompose')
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
  const copy = `${panel}.querySelector('.result [data-action="copy"]')`
  await page.evaluate(`(() => {
    const w=${panel}.defaultView;
    w.navigator.clipboard.writeText=async text=>{w.__draftCopy=text};
    ${copy}.click();
    ${copy}.click();
  })()`)
  await page.waitFor(`${copy}.classList.contains('copy-confirmed')`)
  assert.equal(await page.evaluate(`${panel}.defaultView.__draftCopy`), drafts[0])
  await page.waitFor(`${copy}.textContent === '复制' && !${copy}.classList.contains('copy-confirmed')`)
  checks.push('repeated draft copies keep the success state temporary and copy the current draft')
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
  const completedUsage = await wait(async () => (await usageReport()).operations.find(record => record.status === 'success'), 'persisted generation usage')
  assert.equal(completedUsage.byStage.writing.requestCount, 3)
  assert.equal(completedUsage.byStage.writing.reportedInputTokens, 3000)
  assert.equal(completedUsage.byStage.writing.reportedOutputTokens, 900)
  assert.deepEqual(completedUsage.requests.filter(request => request.stage === 'writing').map(request => request.variant), [1, 2, 3])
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
  assert.deepEqual(exported.operations.find(record => record.id === completedUsage.id), completedUsage)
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

  await click('btnBack')
  await click('btnCompose')
  await page.waitFor(`${panel}.querySelector('#variantGroup [data-count="1"][aria-pressed="true"]') !== null`)
  // After clearing settings the preview must also work without a configured model.
  await click('btnMatch')
  await matchExample()
  await page.waitFor(`${example}.open && ${example}.querySelector('.tech-match-score').textContent === '50 分'`)
  await page.evaluate(`${example}.querySelector('button').click()`)
  const match = selector => `${panel}.querySelector('#technicalMatchCard ${selector}')`
  const writeJd = jd => page.evaluate(`(() => {const input=${panel}.getElementById('jdInput'); input.value=${JSON.stringify(jd)}; input.dispatchEvent(new Event('input',{bubbles:true}));})()`)
  const skills = '## 技能\n技能：Python、FastAPI、Redis、PostgreSQL、Docker、Kafka、Git、SQL、Linux、Django'
  const writeResume = text => page.evaluate(`JDPlatform.storageSet({resume:{text:${JSON.stringify(text)},fileName:'虚构样本.txt',updatedAt:Date.now()}})`)
  const soft = ['Python', 'FastAPI', 'Redis', 'PostgreSQL', 'Docker', 'Kafka', 'Git', 'SQL', 'Linux']
  const requirements = count => ['任职要求：', ...soft.slice(0, count).map(name => `熟悉 ${name}。`), '必须有 Java 项目经验。', '加分项：', '熟悉 Django。'].join('\n')
  const expectScore = async value => {
    await page.waitFor(`${match('.tech-match-score')}.textContent.startsWith(${JSON.stringify(value + ' 分')})`, 35000)
    const mode = withModel ? 'BGE-M3 稀疏 + 稠密 · 本地' : 'BGE-M3 本地模型不可用 · 关键词核对'
    assert.ok(await page.evaluate(`${match('.tech-match-status')}.textContent.includes(${JSON.stringify(mode)})`))
  }
  await writeResume(skills + '\n## 项目经历\n### 示例网页\nI implemented a JavaScript interface.')
  await writeJd(requirements(9))
  await expectScore(90)
  assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术匹配度较高$/)
  assert.equal(await page.evaluate(`${match('.tech-match-gap')}.textContent`), '1 项硬性要求待核对')
  await page.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 1, mobile: false })
  assert.ok(await page.evaluate(`(() => { const d=${panel}, view=d.getElementById('viewMain'); view.scrollTop=0; const summary=${match('.tech-match-gap')}.getBoundingClientRect(); return summary.bottom<=view.getBoundingClientRect().bottom && d.documentElement.scrollWidth<=d.defaultView.innerWidth })()`))
  await page.evaluate(`${match('.tech-match-details > summary')}.focus()`)
  const space = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32 }
  await page.send('Input.dispatchKeyEvent', { ...space, type: 'rawKeyDown' })
  await page.send('Input.dispatchKeyEvent', { ...space, type: 'keyUp' })
  await page.waitFor(`${match('.tech-match-details')}.open`)
  assert.match(await page.evaluate(`${match('.tech-match-items')}.innerText`), /未体现.*必须有 Java 项目经验/)
  assert.ok(await page.evaluate(`${match('.tech-match-items')}.innerText.includes('加分项（1 项）')`))
  checks.push('90/100 with missing hard Java stays high-only, even with JavaScript, with the gap in the 320px first screen and keyboard disclosure')
  await capture(withModel ? 'ui-technical-hybrid.png' : 'ui-technical-keyword.png')

  const denial = 'I haven’t used Java on a project.'
  await writeResume(skills + '\n## 项目经历\n### 虚构预约服务\n- ' + denial)
  await page.waitFor(`${match('.tech-match-items')}.textContent.includes(${JSON.stringify(denial)})`, 35000)
  await expectScore(90)
  assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术匹配度较高$/)
  assert.match(await page.evaluate(`${match('.tech-match-coverage')}.textContent`), /明确不满足 1 项/)
  assert.equal(await page.evaluate(`${match('.tech-match-gap')}.textContent`), '1 项硬性要求待核对')
  checks.push('an explicit contracted hard Java denial stays visible with its original quote and no recommendation at 90')

  await writeJd(requirements(4))
  assert.equal(await page.evaluate(`${match('.tech-match-score')}.textContent`), '')
  await expectScore(80)
  assert.equal(await page.evaluate(`${match('.tech-match-score')}.textContent`), '80 分')
  await writeResume(skills + '\n## 项目经历\n### 虚构预约服务\n项目角色：\n参与\n- 使用\nJava 实现预约接口。')
  await expectScore(100)
  assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术证据充分$/)
  await page.evaluate(`${match('.tech-match-details')}.open=true; ${match('.tech-match-items')}.querySelector('details[open]')?.removeAttribute('open'); [...${match('.tech-match-items')}.querySelectorAll('details')].find(item=>item.querySelector('summary').textContent.includes('Java')).open=true;`)
  const quotes = await page.evaluate(`${match('.tech-match-items')}.innerText`)
  assert.match(quotes, /虚构预约服务/)
  assert.match(quotes, /使用\nJava 实现预约接口/)
  await page.evaluate(`(() => {
    const w=${panel}.defaultView;
    w.navigator.clipboard.writeText=async text=>{w.__copiedChecklist=text};
    ${match('.tech-match-copy')}.click();
  })()`)
  const checklist = await page.evaluate(`${panel}.defaultView.__copiedChecklist`)
  assert.match(checklist, /\[硬性 · 已满足\] 必须有 Java 项目经验/)
  assert.match(checklist, /加分项/)
  assert.doesNotMatch(checklist, /虚构预约服务|Java 实现预约接口/)
  await writeJd(requirements(4) + '\n' + '虚构背景正文。'.repeat(2000) + '\n必须有 Rust 项目经验。')
  assert.ok(await page.evaluate(`${match('.tech-match-copy')}.hidden`))
  checks.push('copied checklist contains criterion status without resume excerpts and is invalidated when the JD changes')
  await expectScore(100)
  assert.ok(await page.evaluate(`${match('.tech-match-status')}.textContent.includes('仅核对可确认范围')`))
  assert.doesNotMatch(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术证据充分/)
  const otherSkills = skills.replace('、PostgreSQL', '')
  const appointment = otherSkills + '\n## 项目经历\n### 虚构预约服务\n- '
  const sequenced = '本人使用 PostgreSQL 实现预约接口后将 Redis 部署到生产环境。'
  const nineSkills = [...soft.filter(name => name !== 'PostgreSQL'), 'Django']
  await writeJd(['任职要求：', ...nineSkills.map(name => `熟悉 ${name}。`), '必须有 PostgreSQL 生产部署经验。'].join('\n'))
  await writeResume(appointment + sequenced)
  await expectScore(95)
  assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术匹配度较高$/)
  assert.match(await page.evaluate(`${match('.tech-match-coverage')}.textContent`), /部分支持 1 项/)
  assert.equal(await page.evaluate(`${match('.tech-match-gap')}.textContent`), '1 项硬性要求待核对')
  assert.ok(await page.evaluate(`${match('.tech-match-items')}.textContent.includes(${JSON.stringify(sequenced)})`))
  await writeResume(appointment + '本人将 PostgreSQL 部署到生产环境。')
  await expectScore(100)
  assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术证据充分$/)
  checks.push('separate deployment of another stack leaves a hard PostgreSQL gap at 95, with the quote intact and a positive production control')

  for (const deploymentPlan of [
    '本人准备将 PostgreSQL 部署到生产环境。',
    '本人准备先使用 Redis 实现预约接口，随后将 PostgreSQL 部署到生产环境。',
    '本人预计完成回归测试后，随后将 PostgreSQL 部署到生产环境。',
    '本人将于下周把 PostgreSQL 部署到生产环境。',
    '本人将在生产环境部署 PostgreSQL。',
    '本人将把 PostgreSQL 部署到生产环境。',
    '本人将正式在生产环境部署 PostgreSQL。',
    '本人将在周五把 PostgreSQL 部署到生产环境。',
    '本人将在周五完成 PostgreSQL 部署。',
  ]) {
    await writeResume(appointment + deploymentPlan)
    await page.waitFor(`${match('.tech-match-items')}.textContent.includes(${JSON.stringify(deploymentPlan)})`, 35000)
    await expectScore(90)
    assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术匹配度较高$/)
    assert.match(await page.evaluate(`${match('.tech-match-coverage')}.textContent`), /无法核对 1 项/)
    assert.equal(await page.evaluate(`${match('.tech-match-gap')}.textContent`), '1 项硬性要求待核对')
  }
  checks.push('single, multipart, and scheduled PostgreSQL plans show original quotes and a hard gap at 90, without recommendation')

  const guide = '本人核对了在生产环境部署 PostgreSQL 的操作手册。'
  await writeResume(appointment + guide)
  await page.waitFor(`${match('.tech-match-items')}.textContent.includes(${JSON.stringify(guide)})`, 35000)
  await expectScore(95)
  assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术匹配度较高$/)
  assert.match(await page.evaluate(`${match('.tech-match-coverage')}.textContent`), /部分支持 1 项/)
  assert.equal(await page.evaluate(`${match('.tech-match-gap')}.textContent`), '1 项硬性要求待核对')
  await writeResume(appointment + '本人在生产环境部署 PostgreSQL 并核对了在生产环境部署 PostgreSQL 的操作手册。')
  await expectScore(100)
  assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术证据充分$/)
  checks.push('a deployment guide leaves a hard gap at 95 and actual deployment with guide review still supports recommendation')

  const buriedRequirement = '虚构公司。必须精通 Java。'
  await writeJd(`公司简介：${buriedRequirement}\n任职要求：必须熟悉 Python。`)
  await expectScore(100)
  assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术匹配度较高$/)
  assert.equal(await page.evaluate(`${match('.tech-match-gap')}.textContent`), '1 项硬性要求待核对')
  assert.ok(await page.evaluate(`${match('.tech-match-status')}.textContent.includes('仅核对可确认范围')`))
  assert.ok(await page.evaluate(`${match('.tech-match-items')}.textContent.includes(${JSON.stringify(buriedRequirement)})`))
  await writeJd('公司简介：虚构公司。公司产品必须支持 Java。\n任职要求：必须熟悉 Python。')
  await expectScore(100)
  assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术证据充分$/)
  checks.push('a clear hard applicant requirement inside the background suspends recommendation and preserves its exact line')

  await writeJd('必备条件：\n必须熟悉 Python。\nJava project experience is not required.')
  await expectScore(100)
  assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术证据充分$/)
  assert.doesNotMatch(await page.evaluate(`${match('.tech-match-gap')}.textContent`), /待核对/)
  await writeJd('任职要求：\n必须熟悉 Python。\nJava project experience is not required unless working on billing.')
  await expectScore(100)
  assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术匹配度较高$/)
  assert.equal(await page.evaluate(`${match('.tech-match-gap')}.textContent`), '1 项硬性要求待核对')
  checks.push('an explicit experience waiver leaves recommendation intact, while a conditional waiver keeps the hard gap')

  const redisCache = '本人使用 Redis 缓存预约查询。'
  await writeResume(['## 项目经历', '### 虚构预约项目', '- ' + redisCache].join('\n'))
  for (const clause of ['必须有 Redis 缓存实操或 Redis 生产部署经验。', '必须有 Redis 生产部署经验或 Redis 缓存实操。']) {
    await writeJd('任职要求：\n' + clause)
    await expectScore(100)
    assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术证据充分$/)
    assert.match(await page.evaluate(`${match('.tech-match-coverage')}.textContent`), /已满足 1 项/)
    assert.ok(await page.evaluate(`${match('.tech-match-items')}.textContent.includes(${JSON.stringify(redisCache)})`))
  }
  checks.push('same-stack OR alternatives count once and keep Redis caching evidence in both orders')
  const plans = ['计划', '打算', '希望'].map(verb => `- 本人${verb}将 Redis 部署到生产环境。`)
  const project = ['## 项目经历', '### 虚构预约项目', ...plans].join('\n')
  for (const clause of ['Redis 缓存实操或 Redis 生产部署经验', 'Redis 生产部署经验或 Redis 缓存实操']) {
    await writeJd(`任职要求：\n必须有 ${clause}。`)
    await writeResume(project)
    await expectScore(0)
    assert.equal(await page.evaluate(`${match('.tech-match-gap')}.textContent`), '1 项硬性要求待核对')
    assert.doesNotMatch(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术证据充分/)
    await writeResume(`${project}\n- ${redisCache}`)
    await expectScore(100)
    assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术证据充分$/)
    assert.ok(await page.evaluate(`${match('.tech-match-items')}.textContent.includes(${JSON.stringify(redisCache)})`))
  }
  checks.push('OR candidates retain actual Redis caching alongside deployment plans in either order')
  if (withModel) {
    const stacks = ['Java', 'JavaScript', 'TypeScript', 'Go', 'Rust', 'Kotlin', 'Swift', 'PHP', 'Ruby', 'SQL',
      'PostgreSQL', 'MySQL', 'Oracle', 'Redis', 'MongoDB', 'SQLite', 'Spring Boot', 'FastAPI', 'Django', 'Flask',
      'Pydantic', 'Node.js', 'React', 'Vue', 'Docker']
    const bonus = stacks.flatMap(stack => [`熟悉 ${stack} 优先。`, `有 ${stack} 项目经验优先。`])
    await writeResume('## 技能\n熟悉 Python。')
    for (const heading of ['加分项：', '任职要求：']) {
      await writeJd([heading, ...bonus, '任职要求：', '必须熟悉 Python。'].join('\n'))
      await expectScore(100)
      assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术证据充分$/, heading)
      assert.match(await page.evaluate(`${match('.tech-match-status')}.textContent`), /部分加分项超出本地模型上限/)
      assert.ok(await page.evaluate(`${match('.tech-match-items')}.textContent.includes('这项要求超出本次可核对范围')`))
    }
    const longCriterion = '熟悉 '.repeat(300) + 'PostgreSQL。'
    await writeJd(['任职要求：', '必须熟悉 Python。', '加分项：', longCriterion].join('\n'))
    await expectScore(100)
    assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术证据充分$/)
    assert.match(await page.evaluate(`${match('.tech-match-status')}.textContent`), /部分加分项超出本地模型上限/)
    await writeResume(skills)
    await writeJd(['任职要求：', ...['Python', 'FastAPI', 'Redis', 'Docker', 'Git'].map(name => `熟悉 ${name}。`), '必须' + longCriterion].join('\n'))
    await expectScore(83.3)
    assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术匹配度较高$/)
    assert.match(await page.evaluate(`${match('.tech-match-status')}.textContent`), /部分必需项超出本地模型上限/)
    assert.equal(await page.evaluate(`${match('.tech-match-gap')}.textContent`), '1 项硬性要求待核对')
    const longExcerpt = '本人使用 PostgreSQL 实现预约接口，' + '处理虚构预约记录'.repeat(160)
    await writeResume(['## 技能', '熟悉 Python。', '## 项目经历', '### 虚构预约项目', '- ' + longExcerpt].join('\n'))
    await writeJd('任职要求：\n必须熟悉 Python。')
    await expectScore(100)
    assert.match(await page.evaluate(`${match('.tech-match-score')}.textContent`), /技术匹配度较高$/)
    assert.match(await page.evaluate(`${match('.tech-match-status')}.textContent`), /部分简历片段超出本地模型上限/)
    checks.push('BGE budget prioritizes required items, marks skipped bonuses, and fails closed for unavailable required queries or resume excerpts')
  }
  await writeJd('')
  assert.match(await page.evaluate(`${match('.tech-match-status')}.textContent`), /粘贴 JD/)
  await writeJd('福利待遇：\n弹性工作。')
  await page.waitFor(`${match('.tech-match-status')}.textContent.includes('未识别到可评分的必需技术要求')`)
  await page.evaluate("JDPlatform.storageRemove('resume')")
  await page.waitFor(`${match('.tech-match-status')}.textContent.includes('载入简历')`)
  assert.equal(await page.evaluate(`${match('.tech-match-score')}.textContent`), '')
  checks.push('switching JD and stored resume invalidates the result; exact 80, direct hard evidence, original multiline quote, clipping, empty JD, ineligible JD, and missing resume')

  const role = `${panel}.getElementById('roleMatchCard')`
  await click('btnSettings')
  await page.evaluate(`(() => { const d=${panel}; d.getElementById('setBase').value=${JSON.stringify(origin + '/v1')};
    d.getElementById('setModel').value='mock-model'; })()`)
  await click('btnSaveSettings')
  await page.waitFor(`${panel}.getElementById('viewSettings').classList.contains('hidden')`)
  await writeResume('熟悉 SQL。\n协助维护数据看板。\n参加管理培训。\n阅读开源项目文档。')
  await writeJd('岗位职责：\n搭建数据看板。\n任职要求：\n熟悉 SQL。\n具有管理经验。\n加分项：\n有开源项目。')
  await page.waitFor(`!${panel}.getElementById('btnRoleMatch').disabled`)
  await page.evaluate(`(() => {
    const w=${panel}.defaultView;
    const fetch=w.fetch.bind(w);
    w.fetch=async (url, options) => {
      if (options?.method!=='POST') return fetch(url, options);
      const payload=JSON.parse(JSON.parse(options.body).messages[1].content);
      w.__roleRequests=(w.__roleRequests || 0) + 1;
      if (w.__roleRequests > 1) await new Promise(resolve=>setTimeout(resolve, 300));
      w.__roleCalls=payload.criteria;
      const rows=payload.criteria.map(item=>({id:item.id,
        status:item.kind==='duties' ? 'partial' : item.requirement.includes('管理') ? 'missing' : 'direct',
        evidence:item.kind==='duties' ? [item.evidence[0].id] : [999]}));
      return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({rows})}}]}));
    };
  })()`)
  await click('btnRoleMatch')
  await page.waitFor(`${role}.querySelector('.tech-match-score')?.textContent.includes('35/100')`)
  assert.equal(await page.evaluate(`${role}.querySelector('.match-meter-fill').style.getPropertyValue('--fill')`), '35%')
  assert.match(await page.evaluate(`${role}.textContent`), /暂不优先.*加分项.*待确认/s)
  assert.doesNotMatch(await page.evaluate(`${role}.textContent`), /虚构开源项目/)
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 1000, deviceScaleFactor: 1, mobile: false })
  await page.waitFor(`${panel}.getElementById('toast').classList.contains('hidden')`)
  await page.evaluate(`${panel}.getElementById('viewMain').scrollTop=0`)
  await capture('ui-match.png')
  await wait(async () => (await usageReport()).operations.some(item => item.kind === 'role-match' && item.status === 'success'), 'role match usage')
  await page.waitFor(`${panel}.getElementById('btnRoleMatch').textContent === '分析岗位匹配'`)
  assert.ok(await page.evaluate(`${panel}.defaultView.__roleCalls.every(item=>!item.requirement.includes('SQL'))`))
  await click('btnRoleMatch')
  await page.waitFor(`${role}.textContent.includes('已复用本页结果')`)
  assert.equal(await page.evaluate(`${panel}.defaultView.__roleRequests`), 1)
  await writeJd('岗位职责：\n维护数据看板。\n任职要求：\n熟悉 SQL。')
  await click('btnRoleMatch')
  await page.waitFor(`${panel}.defaultView.__roleRequests === 2`)
  await writeJd('岗位职责：\n维护内容系统。')
  await wait(async () => (await usageReport()).operations.some(item => item.kind === 'role-match' && item.status === 'cancelled'), 'obsolete role match cancellation')
  assert.ok(await page.evaluate(`${role}.querySelector('.role-match-result').childElementCount === 0`))
  checks.push('role match returns a weighted score and advice, reviews only selected evidence in one request, reuses the result and cancels stale analysis')
  completed = true
} catch (error) {
  if (page) await page.screenshot(resolve('build/panel-ui-failure.png')).catch(() => {})
  throw error
} finally {
  await finishBrowserCheck({
    profile, server, browser, pages: [page],
    afterBrowserExit: async () => {
      if (!completed) return
      const net = JSON.parse(await readFile(networkLog, 'utf8'))
      const panelRequests = net.events.filter(event => event.type === net.constants.logEventTypes.URL_REQUEST_START_JOB &&
        event.params?.initiator === origin && /^https?:/.test(event.params.url)).map(event => event.params)
      assert.equal(panelRequests.filter(request => new URL(request.url).origin !== origin).length, 0, 'The panel attempted an external request')
      const modelRequests = panelRequests.filter(request => new URL(request.url).pathname.startsWith('/technical-model/'))
      assert.ok(modelRequests.some(request => request.url.endsWith('/tokenizer_config.json')))
      assert.equal(modelRequests.some(request => request.url.endsWith('/model_quantized.onnx')), withModel)
      assert.ok(modelRequests.every(request => ['GET', 'HEAD'].includes(request.method) && !request.upload_id && !new URL(request.url).search))
      checks.push('panel-origin traffic was local, and technical-model requests used fixed static paths without uploads')
    },
  })
}
await writeFile(reportPath, JSON.stringify({ fictional: true, retrieval: withModel ? 'local BGE-M3 WASM' : 'keyword fallback', generation: 'local fixed replies', checks }, null, 2) + '\n')
console.log('Panel UI checks passed:', JSON.stringify(checks))
