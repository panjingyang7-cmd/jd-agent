/** Run BGE-M3 in isolated Chromium using only locally supplied, pinned assets. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { basename, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { connect } from '../dev/cdp.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const [modelDir, modules] = process.argv.slice(2).map(path => resolve(path))
if (!modelDir || !modules) throw new Error('Usage: node scripts/probe-bge-browser.mjs MODEL_DIR NODE_MODULES_DIR')
const build = join(root, 'build')
const reportPath = join(build, 'bge-browser-probe.json')
await mkdir(build, { recursive: true })
await rm(reportPath, { force: true })

const modelFiles = {
  'model_quantized.onnx': '16de7ea1146ca427e14938ec3e9abfdcaff0e6ac76434cd693ac35d761250bcb',
  'tokenizer.json': '249df0778f236f6ece390de0de746838ef25b9d6954b68c2ee71249e0a9d8fd4',
  'tokenizer_config.json': 'b87c8703482b0300d3da30e201519aa641f6a450f5eb5bf1e624afbf70c74d80',
}
const runtimeVersions = { 'onnxruntime-web': '1.22.0', '@huggingface/tokenizers': '0.2.0' }
const runtimeFiles = [
  'onnxruntime-web/dist/ort.wasm.min.mjs',
  'onnxruntime-web/dist/ort-wasm-simd-threaded.mjs',
  'onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
  '@huggingface/tokenizers/dist/tokenizers.min.mjs',
]
const assets = new Map()
async function addAsset(url, path, contentType) {
  const bytes = (await stat(path)).size
  assets.set(url, { path, bytes, contentType })
  return bytes
}
let modelBytes = 0, runtimeBytes = 0
for (const [name, expected] of Object.entries(modelFiles)) {
  const path = join(modelDir, name)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  assert.equal(hash.digest('hex'), expected, `Unexpected BGE-M3 asset ${name}`)
  modelBytes += await addAsset(`/${name}`, path, name.endsWith('.json') ? 'application/json' : 'application/octet-stream')
}
for (const [pkg, version] of Object.entries(runtimeVersions)) {
  assert.equal(JSON.parse(await readFile(join(modules, pkg, 'package.json'), 'utf8')).version, version, `Unexpected runtime package ${pkg}`)
}
for (const path of runtimeFiles) {
  runtimeBytes += await addAsset(`/${basename(path)}`, join(modules, path), path.endsWith('.wasm') ? 'application/wasm' : 'text/javascript')
}
await addAsset('/probe.mjs', join(root, 'dev/bge-browser-probe.mjs'), 'text/javascript')
await addAsset('/technical-matching-probe.json', join(root, 'examples/technical-matching-probe.json'), 'application/json')
for (const name of ['engineering.js', 'identity.js', 'jd.js', 'technicalMatch.js', 'technicalRequirements.js']) {
  await addAsset(`/core/${name}`, join(root, 'extension/src/core', name), 'text/javascript')
}

const basePolicy = "default-src 'none'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"
const server = createServer((request, response) => {
  if (request.method !== 'GET') { response.writeHead(405).end(); return }
  if (request.url === '/policy.html' || request.url === '/index.html') {
    const control = request.url === '/policy.html'
    response.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': `${basePolicy}; script-src 'self'${control ? '' : " 'wasm-unsafe-eval'"}` })
    return response.end(control ? '<meta charset="utf-8"><script src="policy.js"></script>' : '<meta charset="utf-8"><script type="module" src="probe.mjs"></script>')
  }
  if (request.url === '/policy.js') {
    response.writeHead(200, { 'content-type': 'text/javascript' })
    return response.end('WebAssembly.compile(new Uint8Array([0,97,115,109,1,0,0,0])).then(() => { window.testPolicy = "allowed" }, error => { window.testPolicy = String(error) })')
  }
  const asset = assets.get(request.url)
  if (!asset) { response.writeHead(404).end(); return }
  response.writeHead(200, { 'content-type': asset.contentType, 'content-length': asset.bytes })
  const stream = createReadStream(asset.path)
  stream.on('error', error => response.destroy(error))
  response.on('close', () => stream.destroy())
  stream.pipe(response)
})

const profile = await mkdtemp(join(build, 'bge-chromium-profile-'))
let browser, browserExit, cdp, stderr = ''
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${server.address().port}`
  browser = spawn(process.env.JD_BROWSER_PATH || 'chromium', [
    '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
  browserExit = once(browser, 'exit').catch(() => [])
  browser.stderr.on('data', data => { stderr = (stderr + data).slice(-2500) })
  const deadline = Date.now() + 12000
  while (!cdp && Date.now() < deadline) {
    if (browser.exitCode !== null || browser.signalCode !== null) break
    try { cdp = await connect((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]) }
    catch { await delay(120) }
  }
  if (!cdp) throw new Error(`Isolated Chromium startup failed: ${stderr.trim()}`)
  const exited = browserExit.then(([code, signal]) => { throw new Error(`Chromium exited during the probe (${code ?? signal ?? 'startup error'})`) })
  const browserCall = operation => Promise.race([operation, exited])
  const waitFor = async (expression, timeoutMs) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const value = await browserCall(cdp.evaluate(expression))
      if (value) return value
      await delay(120)
    }
    throw new Error(`Timed out waiting for ${expression}`)
  }
  await browserCall(cdp.send('Page.navigate', { url: `${origin}/policy.html` }))
  const policyWithoutWasm = await waitFor('globalThis.testPolicy', 10000)
  assert.match(policyWithoutWasm, /Content Security Policy|wasm-unsafe-eval|disallowed by embedder/i, 'The control policy should reject WASM compilation')
  await browserCall(cdp.send('Page.navigate', { url: `${origin}/index.html` }))
  await waitFor('!!globalThis.bgeProbe', 15000)
  await browserCall(cdp.evaluate('globalThis.bgeProbe.then(result => { globalThis.bgeResult = result }); true'))
  const outcome = await waitFor('globalThis.bgeResult', 120000)
  if (outcome.error) throw new Error(outcome.error)
  const { product: chromium } = await cdp.send('Browser.getVersion')
  const report = { model: 'gpahal/bge-m3-onnx-int8@2b34e84df040034d4b9eabb62383a87c18955822', runtimeVersions,
    scope: 'loopback static browser probe, not an installed extension', provider: 'WASM (single thread)',
    chromium, policyWithoutWasm, modelBytes, runtimeBytes, ...outcome.result }
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report, null, 2))
} finally {
  cdp?.close()
  if (browser && browser.exitCode === null && browser.signalCode === null) browser.kill()
  await browserExit
  const serverClosed = new Promise(resolve => server.close(resolve))
  server.closeAllConnections()
  await serverClosed
  await rm(profile, { recursive: true, force: true })
}
