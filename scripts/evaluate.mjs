/** Explicit opt-in live comparison on fictional public fixtures. Results stay in ignored build/. */
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { chatCompletion } from '../extension/src/core/llm.js'
import { generateVariants } from '../extension/src/core/generate.js'
import { buildSystemPrompt, buildUserPrompt } from '../extension/src/core/prompt.js'
import { checkGreeting } from '../extension/src/core/check.js'

globalThis.window = globalThis
const args = process.argv.slice(2)
const all = JSON.parse(await readFile(new URL('../examples/evaluation-cases.json', import.meta.url), 'utf8'))
const caseIndex = args.indexOf('--case')
const selected = caseIndex < 0 ? all : all.filter(item => item.id === args[caseIndex + 1])
if (!selected.length) throw new Error('Unknown case; see examples/evaluation-cases.json')
if (!args.includes('--live')) {
  console.log(JSON.stringify({ status: 'not_run', cases: selected.map(item => ({ id: item.id, relation: item.relation, review: item.review })), next: 'Set JD_EVAL_BASE_URL, JD_EVAL_MODEL and JD_EVAL_API_KEY, then explicitly pass --live. This makes paid API calls. No quality results exist yet.' }, null, 2))
  process.exit(0)
}
let localConfig = {}
try { localConfig = JSON.parse(await readFile('build/evaluation.local.json', 'utf8')) }
catch (error) { if (error.code !== 'ENOENT') throw new Error('本地评测配置不是合法 JSON，请检查 build/evaluation.local.json') }
const model = process.env.JD_EVAL_MODEL || localConfig.model
const baseURL = process.env.JD_EVAL_BASE_URL || localConfig.baseURL
const apiKey = process.env.JD_EVAL_API_KEY || localConfig.apiKey || ''
if (!model || !baseURL) throw new Error('Set JD_EVAL_BASE_URL and JD_EVAL_MODEL. Set JD_EVAL_API_KEY for a remote provider.')
const settings = { baseURL, apiKey, model, fastMode: true, jdAnchors: true }
const originalFetch = globalThis.fetch
let calls = 0
globalThis.fetch = (...args) => { calls++; return originalFetch(...args) }
const results = []
try {
  for (const item of selected) {
    const lanes = {}
    for (const lane of ['single_call', 'project_pipeline']) {
      console.log(`Running ${item.id}: ${lane}`)
      calls = 0
      const start = performance.now()
      try {
        let text, pipelineChecks
        if (lane === 'single_call') {
          text = await chatCompletion({ ...settings, enableThinking: false, temperature: 0.7, maxTokens: 1600, timeoutMs: 150000,
            messages: [{ role: 'system', content: buildSystemPrompt(item.resume) },
              { role: 'user', content: buildUserPrompt({ jd: item.jd, style: '亲和真诚' }) }] })
        } else {
          const result = await generateVariants({ jd: item.jd, resumeText: item.resume, settings, style: '亲和真诚', count: 1 })
          text = result.variants[0].greeting
          pipelineChecks = result.variants[0].issues ?? []
        }
        lanes[lane] = { text, latencyMs: Math.round(performance.now() - start), requests: calls,
          ruleIssues: checkGreeting(text), pipelineIssues: pipelineChecks,
          // A keyword may occur in a negated sentence. These are review flags, never automatic hallucination verdicts.
          reviewFlags: item.unsupported.filter(term => text.toLowerCase().includes(term.toLowerCase())),
          humanReview: { factualAccuracy: null, relevance: null, editsNeeded: null, notes: '' } }
      } catch (error) {
        // Provider errors can echo input. Save a bounded error, never config, headers or keys.
        const message = String(error.message).split(apiKey || '\u0000').join('[redacted]').slice(0, 300)
        lanes[lane] = { error: message, latencyMs: Math.round(performance.now() - start), requests: calls }
      }
    }
    results.push({ id: item.id, relation: item.relation, review: item.review, ...lanes })
    console.log(`Finished ${item.id}`)
  }
} finally { globalThis.fetch = originalFetch }
await mkdir('build/evaluation', { recursive: true })
const output = `build/evaluation/${new Date().toISOString().replace(/[:.]/g, '-')}.json`
await writeFile(output, JSON.stringify({ timestamp: new Date().toISOString(), model, status: 'requires_human_review', protocol: 'Same model, writing constraints, style, temperature, fast-mode flag and one draft. Unsupported thinking flags may be retried without the flag. Compare one request against anchors + generation + optional rewrite. No general quality claim from a single run.', results }, null, 2) + '\n')
console.log(`Saved ${output}; human review is required before publishing conclusions.`)
