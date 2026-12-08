/** Same fictional resume, different jobs: compare released v1.2.0 with current task evidence selection. */
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { generateVariants } from '../extension/src/core/generate.js'
import { matchingMetadata, checkEngineeringEvidence, checkMetricScope } from '../extension/src/core/matching.js'

globalThis.window = globalThis
const cases = JSON.parse(await readFile('examples/engineering-cases.json', 'utf8'))
if (!process.argv.includes('--live')) {
  console.log(JSON.stringify({ status: 'not_run', cases: cases.map(item => ({ id: item.id, variants: item.count, review: item.review })) }, null, 2))
  process.exit(0)
}
const config = JSON.parse((await readFile('build/evaluation.local.json', 'utf8')).replace(/^\uFEFF/, ''))
const settings = { baseURL: config.baseURL, apiKey: config.apiKey, model: config.model, name: '李雷', jdAnchors: true, fastMode: true }
await mkdir('build/engineering-v1.2.0', { recursive: true })
for (const file of ['generate.js', 'anchors.js', 'prompt.js', 'check.js', 'llm.js', 'matching.js']) {
  await writeFile(`build/engineering-v1.2.0/${file}`, execFileSync('git', ['show', `v1.2.0:extension/src/core/${file}`], { encoding: 'utf8' }))
}
const previous = await import(pathToFileURL(resolve('build/engineering-v1.2.0/generate.js')).href)
const originalFetch = globalThis.fetch
let requests = 0
globalThis.fetch = (...args) => { requests++; return originalFetch(...args) }
const results = []
try {
  for (const item of cases) {
    const output = { id: item.id, review: item.review }
    const expected = matchingMetadata(item.jd, item.resume)
    for (const [name, generate] of [['v1.2.0', previous.generateVariants], ['current', generateVariants]]) {
      console.log(`Running ${item.id}: ${name}`)
      requests = 0
      let plan = null
      const start = performance.now()
      try {
        const result = await generate({ jd: item.jd, resumeText: item.resume, count: item.count, style: '亲和真诚', settings,
          onEvent: event => { if (event.type === 'anchors-done') plan = event.anchors } })
        output[name] = { latencyMs: Math.round(performance.now() - start), requests, selectedEngineering: plan?.engineering?.selected || [],
          variants: result.variants.map(variant => {
            // Either path may choose any relevant task. Use the same evidence pool for both paths.
            const alternatives = expected.engineering.selected.length ? expected.engineering.selected : [null]
            const checks = alternatives.map(fact => checkEngineeringEvidence(variant.greeting, { ...expected, engineering: { ...expected.engineering, selected: fact ? [fact] : [] } }))
            const taskEvidenceIssues = checks.sort((a, b) => a.length - b.length)[0]
            return { ...variant, taskEvidenceIssues, metricIssues: checkMetricScope(variant.greeting, expected) }
          }) }
      } catch (error) { output[name] = { error: String(error.message).split(config.apiKey || '\u0000').join('[redacted]').slice(0, 300), latencyMs: Math.round(performance.now() - start), requests } }
    }
    results.push(output)
  }
} finally { globalThis.fetch = originalFetch }
await mkdir('build/evaluation', { recursive: true })
const file = `build/evaluation/engineering-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
await writeFile(file, JSON.stringify({ timestamp: new Date().toISOString(), model: config.model, protocol: 'Same fictional resume across six JDs. Compare v1.2.0 and current; same model, style, requested variant count, fast mode and one rewrite limit. Current changes facts, writer context, angles and verified-number policy. The common check accepts any concrete task from the same evidence pool for either path. These are conservative lexical checks, not factual accuracy.', results }, null, 2) + '\n')
console.log(`Saved ${file}`)
