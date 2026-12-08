/** Compare the released v1.1.0 pipeline with current code on fictional detail-matching fixtures. */
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { generateVariants } from '../extension/src/core/generate.js'
import { matchingMetadata, checkEvidenceCoverage } from '../extension/src/core/matching.js'

globalThis.window = globalThis
const cases = JSON.parse(await readFile('examples/matching-cases.json', 'utf8'))
if (!process.argv.includes('--live')) {
  console.log(JSON.stringify({ status: 'not_run', cases: cases.map(item => ({ id: item.id, variants: item.count, review: item.review })) }, null, 2))
  process.exit(0)
}
const config = JSON.parse((await readFile('build/evaluation.local.json', 'utf8')).replace(/^\uFEFF/, ''))
const settings = { baseURL: config.baseURL, apiKey: config.apiKey, model: config.model, name: '李雷', jdAnchors: true, fastMode: true }
await mkdir('build/matching-v1.1.0', { recursive: true })
for (const file of ['generate.js', 'anchors.js', 'prompt.js', 'check.js', 'llm.js']) {
  const content = execFileSync('git', ['show', `v1.1.0:extension/src/core/${file}`], { encoding: 'utf8' })
  await writeFile(`build/matching-v1.1.0/${file}`, content)
}
const previous = await import(pathToFileURL(resolve('build/matching-v1.1.0/generate.js')).href)
const results = []
const originalFetch = globalThis.fetch
let requests = 0
globalThis.fetch = (...args) => { requests++; return originalFetch(...args) }
try {
  for (const item of cases) {
    const output = { id: item.id, review: item.review }
    for (const [name, generate] of [['v1.1.0', previous.generateVariants], ['current', generateVariants]]) {
      console.log(`Running ${item.id}: ${name}`)
      let plan = null
      requests = 0
      const start = performance.now()
      try {
        const result = await generate({ jd: item.jd, resumeText: item.resume, count: item.count, style: '亲和真诚', settings,
          onEvent: event => { if (event.type === 'anchors-done') plan = event.anchors } })
        const expected = matchingMetadata(item.jd, item.resume)
        output[name] = { latencyMs: Math.round(performance.now() - start), requests,
          selectedFacts: plan?.facts ?? [], variants: result.variants.map(variant => ({ ...variant, detailIssues: checkEvidenceCoverage(variant.greeting, expected) })) }
      } catch (error) {
        output[name] = { error: String(error.message).split(config.apiKey || '\u0000').join('[redacted]').slice(0, 300), latencyMs: Math.round(performance.now() - start), requests }
      }
    }
    results.push(output)
  }
} finally { globalThis.fetch = originalFetch }
await mkdir('build/evaluation', { recursive: true })
const output = `build/evaluation/matching-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
await writeFile(output, JSON.stringify({ timestamp: new Date().toISOString(), model: config.model, protocol: 'Same model, fictional inputs, style, count and fast-mode setting. Previous release v1.1.0 against current evidence-planning changes. Each path may rewrite once. One run only; detailIssues are conservative rules and not human factual accuracy.', results }, null, 2) + '\n')
console.log(`Saved ${output}`)
