/** Measure local browser BGE-M3 retrieval on public fictional fixtures. */
import * as ort from './ort.wasm.min.mjs'
import { Tokenizer } from './tokenizers.min.mjs'
import { extractEngineeringFacts } from './core/engineering.js'
import { assessTechnicalMatch } from './core/technicalMatch.js'
import { parseTechnicalRequirements } from './core/technicalRequirements.js'

function requireThat(condition, message) {
  if (!condition) throw new Error(message)
}

async function localAsset(name) {
  const url = new URL(name, import.meta.url)
  requireThat(url.origin === location.origin, 'Expected a same-origin probe asset')
  const response = await fetch(url, { redirect: 'error' })
  requireThat(response.ok, `Failed to read packaged asset ${name}`)
  return response
}

function dot(left, right) {
  return left.reduce((sum, value, index) => sum + value * right[index], 0)
}

function lexicalDot(left, right) {
  let total = 0
  for (const [token, weight] of left) total += weight * (right.get(token) ?? 0)
  return total
}

function keywords(text) {
  const normalized = text.normalize('NFKC').toLowerCase()
  const terms = normalized.match(/[a-z0-9]+(?:[.+#-][a-z0-9+#]+)*/g) ?? []
  for (const [word] of normalized.matchAll(/\p{Script=Han}{2,}/gu)) {
    for (let index = 0; index < word.length - 1; index++) terms.push(word.slice(index, index + 2))
  }
  return new Map(terms.map(term => [term, 1]))
}

function rank(evidence, score) {
  return evidence.map(({ id, vector }) => ({ id, score: score(vector) }))
    .filter(row => row.score > 0).sort((left, right) => right.score - left.score).map(row => row.id)
}

function fuse(...ranks) {
  const scores = new Map()
  for (const ids of ranks) ids.forEach((id, index) => scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + index + 1)))
  return [...scores].sort((left, right) => right[1] - left[1]).map(([id]) => id)
}

async function runProbe() {
  const start = performance.now()
  const blockedExternal = []
  document.addEventListener('securitypolicyviolation', event => {
    if (/^https?:/i.test(event.blockedURI) && new URL(event.blockedURI).origin !== location.origin) blockedExternal.push(event.blockedURI)
  })
  ort.env.wasm.numThreads = 1
  const [tokenizerSource, tokenizerConfig, fixtureResponse, modelResponse] = await Promise.all(
    ['tokenizer.json', 'tokenizer_config.json', 'technical-matching-probe.json', 'model_quantized.onnx'].map(localAsset),
  )
  const [tokenizerJson, config, fixtures, model] = await Promise.all([
    tokenizerSource.json(), tokenizerConfig.json(), fixtureResponse.json(), modelResponse.arrayBuffer(),
  ])
  const tokenizer = new Tokenizer(tokenizerJson, config)
  const specialTokens = new Set(['cls_token', 'eos_token', 'pad_token', 'unk_token'].map(key => tokenizer.token_to_id(config[key])))
  requireThat(specialTokens.size === 4 && !specialTokens.has(undefined), 'Missing model special tokens')
  const ready = performance.now()
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] })
  const loaded = performance.now()
  requireThat(['dense_vecs', 'sparse_vecs'].every(name => session.outputNames.includes(name)), 'Model does not export both BGE-M3 heads')
  const tokenLengths = []

  async function encode(text) {
    const { ids, attention_mask: mask } = tokenizer.encode(text, { add_special_tokens: true })
    requireThat(ids.length > 2 && ids.length <= 256 && ids[0] === 0 && ids.at(-1) === 2, 'Unexpected BGE-M3 probe tokenization')
    tokenLengths.push(ids.length)
    const tensor = values => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1, ids.length])
    const outputs = await session.run({ input_ids: tensor(ids), attention_mask: tensor(mask) }, ['dense_vecs', 'sparse_vecs'])
    const dense = outputs.dense_vecs.data
    const sparse = outputs.sparse_vecs.data
    const norm = dot(dense, dense)
    requireThat(dense.length === 1024 && Math.abs(norm - 1) < 0.01 && sparse.length === ids.length, 'Invalid BGE-M3 vector shape or dense norm')
    const weights = new Map()
    ids.forEach((id, index) => {
      const weight = sparse[index]
      requireThat(Number.isFinite(weight) && weight >= 0, 'Invalid BGE-M3 lexical weight')
      if (!specialTokens.has(id) && weight > (weights.get(id) ?? 0)) weights.set(id, weight)
    })
    requireThat(weights.size > 0, 'No native sparse weights')
    return { dense, sparse: weights, keywords: keywords(text) }
  }

  async function compare() {
    const rows = []
    const assessments = []
    for (const fixture of fixtures) {
      const facts = extractEngineeringFacts(fixture.resume, { includeProvenance: true })
      const factByLabel = new Map()
      const evidence = []
      for (const [id, marker] of Object.entries(fixture.evidence)) {
        const matches = facts.filter(fact => fact.evidence.includes(marker))
        requireThat(matches.length === 1, `Expected one source quote for ${id}`)
        factByLabel.set(id, matches[0])
        evidence.push({ id, vector: await encode(matches[0].evidence) })
      }
      const parsed = parseTechnicalRequirements(fixture.jd)
      const requirements = parsed.requirements.filter(item => item.section !== 'duties')
      requireThat(parsed.scopeComplete && requirements.length === fixture.queries.length, `JD parser changed the assessed scope in ${fixture.id}`)
      const fixtureRows = []
      for (const [index, query] of fixture.queries.entries()) {
        const requirement = requirements[index]
        requireThat(requirement.text === query.source && requirement.section === query.section && requirement.hard === query.hard,
          `Missing or reclassified JD requirement ${index + 1} in ${fixture.id}`)
        requireThat(JSON.stringify(requirement.alternatives.map(item => [item.terms[0], item.depth])) ===
          JSON.stringify(query.alternatives.map(item => [item.terms[0], item.depth])), `Incorrect JD criterion ${index + 1} in ${fixture.id}`)
        const labels = [...query.gold, ...query.confusable]
        requireThat(new Set(labels).size === labels.length && labels.every(id => Object.hasOwn(fixture.evidence, id)), 'Invalid evidence labels')
        const vector = await encode(requirement.queryText)
        const sparse = rank(evidence, candidate => lexicalDot(vector.sparse, candidate.sparse))
        const dense = rank(evidence, candidate => dot(vector.dense, candidate.dense))
        const keyword = rank(evidence, candidate => lexicalDot(vector.keywords, candidate.keywords))
        const methods = Object.fromEntries(Object.entries({ keyword, sparse, dense, hybrid: fuse(sparse, dense) }).map(([method, ranking]) => {
          const top = ranking.slice(0, 3)
          return [method, { top, hits: query.gold.filter(id => top.includes(id)).length, hardDistractorHits: query.hard ? query.confusable.filter(id => top.includes(id)).length : 0 }]
        }))
        fixtureRows.push({ fixture: fixture.id, query: index + 1, goldCount: query.gold.length, methods })
      }
      rows.push(...fixtureRows)

      const assess = (retrieval, select) => assessTechnicalMatch({ requirements, retrieval, scopeComplete: parsed.scopeComplete, resumeAvailable: true,
        candidates: new Map(requirements.map((item, index) => [item.id, select(fixtureRows[index])])) })
      const allFacts = assess('hybrid', () => [...factByLabel.values()])
      const allById = new Map([...allFacts.required, ...allFacts.preferred].map(item => [item.id, item.status]))
      requireThat(requirements.every((item, index) => allById.get(item.id) === fixture.queries[index].expected),
        `Evidence classifier misses a complete-pool annotation in ${fixture.id}`)
      const queryById = new Map(requirements.map((item, index) => [item.id, index + 1]))
      for (const retrieval of Object.keys(fixtureRows[0].methods)) {
        const result = assess(retrieval, row => row.methods[retrieval].top.map(id => factByLabel.get(id)))
        const checks = [...result.required, ...result.preferred].map(item => ({ query: queryById.get(item.id), status: item.status, reason: item.reason }))
        const falseHardMatches = result.required.filter(item => item.hard && item.status === 'direct' && allById.get(item.id) !== 'direct').length
        assessments.push({ fixture: fixture.id, retrieval, score: result.score, recommend: result.recommend,
          falseHardMatches, falseRecommendations: Number(result.recommend && !allFacts.recommend), checks })
      }
    }
    return { rows, assessments }
  }

  try {
    const result = await compare()
    const first = performance.now()
    const inputSize = { texts: tokenLengths.length, minTokens: Math.min(...tokenLengths), maxTokens: Math.max(...tokenLengths) }
    const repeat = await compare()
    const second = performance.now()
    requireThat(JSON.stringify(result) === JSON.stringify(repeat), 'Repeated retrieval changed the results')
    const externalResources = performance.getEntriesByType('resource').filter(entry => new URL(entry.name).origin !== location.origin).length
    requireThat(!externalResources && !blockedExternal.length, 'Observed an external resource or attempted request in the probe page')
    return { inputSize, timingsMs: { readAndTokenizeSetup: Math.round(ready - start), loadSession: Math.round(loaded - ready), firstComparison: Math.round(first - loaded), repeatComparison: Math.round(second - first) }, externalResources, blockedExternal: blockedExternal.length, ...result }
  } finally {
    await session.release()
  }
}

globalThis.bgeProbe = runProbe().then(result => ({ result }), error => ({ error: String(error) }))
