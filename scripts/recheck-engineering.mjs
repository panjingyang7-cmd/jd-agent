/** Offline recheck of saved model outputs after fixing checker false positives. Never calls a provider. */
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { matchingMetadata, engineeringAngles, checkEngineeringEvidence, checkMetricScope } from '../extension/src/core/matching.js'
import { checkGreeting } from '../extension/src/core/check.js'
const input = process.argv[2]
if (!input) throw new Error('Pass a saved build/evaluation/engineering-*.json file')
const report = JSON.parse(await readFile(input, 'utf8'))
const cases = JSON.parse(await readFile('examples/engineering-cases.json', 'utf8'))
for (const result of report.results) {
  const item = cases.find(item => item.id === result.id)
  if (!item) throw new Error(`Unknown fixture: ${result.id}`)
  const expected = matchingMetadata(item.jd, item.resume)
  for (const lane of ['v1.2.0', 'current']) {
    for (const variant of result[lane].variants || []) {
      const pool = expected.engineering.selected.length ? expected.engineering.selected : [null]
      variant.correctedCommonTaskIssues = pool.map(fact => checkEngineeringEvidence(variant.greeting, { ...expected, engineering: { ...expected.engineering, selected: fact ? [fact] : [] } })).sort((a, b) => a.length - b.length)[0]
      variant.correctedMetricIssues = checkMetricScope(variant.greeting, expected)
      if (lane === 'current') {
        const plan = { ...expected, engineering: { ...expected.engineering, selected: result.current.selectedEngineering } }
        const angle = engineeringAngles(plan, item.count)?.find(angle => angle.id === variant.angle)
        variant.finalOfflineIssues = checkGreeting(variant.greeting, { name: '李雷', matching: plan, angle })
      }
    }
  }
}
report.offlineRecheck = 'Original outputs and original checks are unchanged. Additional fields apply corrected graduation-year, negation and role checks offline; no new model generation occurred. Not a human quality judgment.'
await mkdir('build/evaluation', { recursive: true })
const output = input.replace(/\.json$/, '-rechecked.json')
await writeFile(output, JSON.stringify(report, null, 2) + '\n')
console.log(output)
for (const item of report.results) console.log(item.id, JSON.stringify(item.current.variants.map(variant => ({ angle: variant.angle, finalOfflineIssues: variant.finalOfflineIssues }))))
