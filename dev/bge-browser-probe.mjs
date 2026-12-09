/** Measure local browser BGE-M3 retrieval on public fictional fixtures. */
import { loadBgeModel } from './core/bgeModel.js'
import { dot, EVIDENCE_LIMIT, evidenceQuery, fuse, keywords, lexicalDot, matchCriterionLines, rank } from './core/technicalRetrieval.js'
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

async function runProbe() {
  const start = performance.now()
  const blockedExternal = []
  document.addEventListener('securitypolicyviolation', event => {
    if (/^https?:/i.test(event.blockedURI) && new URL(event.blockedURI).origin !== location.origin) blockedExternal.push(event.blockedURI)
  })
  const fixtureResponse = await localAsset('technical-matching-probe.json')
  const fixtures = await fixtureResponse.json()
  const model = await loadBgeModel(new URL('./', import.meta.url))
  const loaded = performance.now()
  const tokenLengths = []

  async function encode(text) {
    const vector = await model.encode(text)
    requireThat(vector, 'Unexpected probe tokenization or missing sparse weights')
    tokenLengths.push(vector.tokens)
    return { ...vector, keywords: keywords(text) }
  }

  async function compare() {
    const rows = []
    const assessments = []
    for (const fixture of fixtures) {
      const parsed = parseTechnicalRequirements(fixture.jd)
      const requirements = parsed.requirements.filter(item => item.section !== 'duties')
      const facts = extractEngineeringFacts(fixture.resume, { includeProvenance: true, matchTechnicalLine: matchCriterionLines(requirements) })
      const factByLabel = new Map()
      const evidence = []
      for (const [id, marker] of Object.entries(fixture.evidence)) {
        const matches = facts.filter(fact => fact.evidence.includes(marker))
        requireThat(matches.length === 1, `Expected one source quote for ${id}`)
        factByLabel.set(id, matches[0])
        evidence.push({ id, vector: await encode(matches[0].evidence) })
      }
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
        const keywordQuery = keywords(evidenceQuery(requirement).keywordText)
        const keyword = rank(evidence, candidate => lexicalDot(keywordQuery, candidate.keywords))
        const methods = Object.fromEntries(Object.entries({ keyword, sparse, dense, hybrid: fuse(sparse, dense) }).map(([method, ranking]) => {
          const top = ranking.slice(0, EVIDENCE_LIMIT)
          return [method, { top, hits: query.gold.filter(id => top.includes(id)).length, hardDistractorHits: query.hard ? query.confusable.filter(id => top.includes(id)).length : 0 }]
        }))
        fixtureRows.push({ fixture: fixture.id, query: index + 1, goldCount: query.gold.length, methods })
      }
      rows.push(...fixtureRows)

      const assess = (retrieval, select) => assessTechnicalMatch({ requirements, retrieval, scopeComplete: parsed.scopeComplete, resumeAvailable: true, hardEvidence: [...factByLabel.values()],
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
    return { inputSize, timingsMs: { readAndTokenizeSetup: Math.round(loaded - start - model.sessionLoadMs), loadSession: Math.round(model.sessionLoadMs), firstComparison: Math.round(first - loaded), repeatComparison: Math.round(second - first) }, externalResources, blockedExternal: blockedExternal.length, ...result }
  } finally {
    await model.release()
  }
}

globalThis.bgeProbe = runProbe().then(result => ({ result }), error => ({ error: String(error) }))
