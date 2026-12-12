/** Measure local browser BGE-M3 retrieval on public fictional fixtures. */
import { loadBgeModel } from './core/bgeModel.js'
import { dot, EVIDENCE_LIMIT, evidenceQuery, evidenceSelector, fuse, keywordCandidates, lexicalDot, matchCriterionLines, rank } from './core/technicalRetrieval.js'
import { extractEngineeringFacts } from './core/engineering.js'
import { assessTechnicalMatch } from './core/technicalMatch.js'
import { parseTechnicalRequirements } from './core/technicalRequirements.js'

// Repeat each ranking in proportion to its weight. The common scale cancels
// in RRF, so every trial uses the production fusion code and the same k.
const BLEND_VOTES = {
  hybrid: [1, 1],
  'hybrid-sparse-75': [3, 1],
  'hybrid-dense-75': [1, 3],
}

function requireThat(condition, message) {
  if (!condition) throw new Error(message)
}

function matchesAnnotation(actual, expected) {
  return actual.terms[0] === expected.terms[0] && actual.depth === expected.depth &&
    expected.terms.every(term => actual.terms.includes(term)) &&
    (expected.actions ?? []).every(action => actual.actions?.includes(action)) &&
    (expected.qualifiers ?? []).every(group => actual.qualifiers?.some(actualGroup =>
      group.every(term => actualGroup.includes(term))))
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
  requireThat(fixtures.some(fixture => fixture.expectedOutcome?.highMatch && fixture.expectedOutcome.recommend) &&
    fixtures.some(fixture => fixture.expectedOutcome?.highMatch && !fixture.expectedOutcome.recommend),
    'Missing independently labeled high-score recommendation and hard-gap controls')
  const model = await loadBgeModel(new URL('./', import.meta.url))
  const loaded = performance.now()
  const tokenLengths = []

  async function encode(text) {
    const vector = await model.encode(text)
    requireThat(vector, 'Unexpected probe tokenization or missing sparse weights')
    tokenLengths.push(vector.tokens)
    return vector
  }

  async function compare() {
    const rows = []
    const assessments = []
    for (const fixture of fixtures) {
      const parsed = parseTechnicalRequirements(fixture.jd)
      const requirements = parsed.requirements.filter(item => item.section !== 'duties')
      const facts = extractEngineeringFacts(fixture.resume, { includeProvenance: true, matchTechnicalLine: matchCriterionLines(requirements) })
      const factByLabel = new Map()
      for (const [id, marker] of Object.entries(fixture.evidence)) {
        const matches = facts.filter(fact => fact.evidence.includes(marker))
        requireThat(matches.length === 1, `Expected one source quote for ${id}`)
        factByLabel.set(id, matches[0])
      }
      const labelByFactId = new Map([...factByLabel].map(([label, fact]) => [fact.id, label]))
      requireThat(labelByFactId.size === facts.length && factByLabel.size === facts.length,
        `Every extracted candidate must have a unique label in ${fixture.id}`)
      // Ranking ties use the same order as the actual evidence extractor.
      const excerpts = facts.map(fact => ({ id: labelByFactId.get(fact.id), text: fact.evidence }))
      const keywordRankings = keywordCandidates(requirements.map(evidenceQuery), excerpts)
      const selectEvidence = evidenceSelector(excerpts)
      const evidence = []
      for (const { id, text } of excerpts) evidence.push({ id, vector: await encode(text) })
      requireThat(parsed.scopeComplete && requirements.length === fixture.queries.length, `JD parser changed the assessed scope in ${fixture.id}`)
      const fixtureRows = []
      for (const [index, query] of fixture.queries.entries()) {
        const requirement = requirements[index]
        requireThat(requirement.text === query.source && requirement.section === query.section && requirement.hard === query.hard,
          `Missing or reclassified JD requirement ${index + 1} in ${fixture.id}`)
        requireThat(requirement.alternatives.length === query.alternatives.length &&
          requirement.alternatives.every((item, index) => matchesAnnotation(item, query.alternatives[index])),
          `Incorrect JD criterion ${index + 1} in ${fixture.id}`)
        const labels = [...query.gold, ...query.confusable]
        requireThat(new Set(labels).size === labels.length && labels.every(id => Object.hasOwn(fixture.evidence, id)) &&
          (query.expected === 'direct') === (query.gold.length > 0), 'Invalid evidence labels')
        const vector = await encode(requirement.queryText)
        const sparse = rank(evidence, candidate => lexicalDot(vector.sparse, candidate.sparse))
        const dense = rank(evidence, candidate => dot(vector.dense, candidate.dense))
        const keyword = keywordRankings.get(requirement.id)
        const hybrids = Object.fromEntries(Object.entries(BLEND_VOTES).map(([method, [sparseVotes, denseVotes]]) => [
          method, fuse(...Array(sparseVotes).fill(sparse), ...Array(denseVotes).fill(dense)),
        ]))
        const methods = Object.fromEntries(Object.entries({ keyword, sparse, dense, ...hybrids, 'hybrid-rrf': hybrids.hybrid }).map(([method, ranking]) => {
          const top = method === 'hybrid' ? selectEvidence(ranking, requirement.alternatives) : ranking.slice(0, EVIDENCE_LIMIT)
          return [method, { top, hits: query.gold.filter(id => top.includes(id)).length, hardDistractorHits: query.hard ? query.confusable.filter(id => top.includes(id)).length : 0 }]
        }))
        fixtureRows.push({ fixture: fixture.id, query: index + 1, goldCount: query.gold.length, methods })
      }
      rows.push(...fixtureRows)

      const assess = (retrieval, select) => assessTechnicalMatch({ requirements, retrieval, scopeComplete: parsed.scopeComplete, resumeAvailable: true, hardEvidence: facts,
        candidates: new Map(requirements.map((item, index) => [item.id, select(fixtureRows[index])])) })
      const allFacts = assess('hybrid', () => facts)
      const { highMatch, recommend } = fixture.expectedOutcome
      requireThat(allFacts.highMatch === highMatch && allFacts.recommend === recommend,
        `Evidence classifier disagrees with the full-pool recommendation annotation in ${fixture.id}`)
      const allById = new Map([...allFacts.required, ...allFacts.preferred].map(item => [item.id, item.status]))
      requireThat(requirements.every((item, index) => allById.get(item.id) === fixture.queries[index].expected),
        `Evidence classifier misses a complete-pool annotation in ${fixture.id}`)
      const queryById = new Map(requirements.map((item, index) => [item.id, index + 1]))
      for (const method of Object.keys(fixtureRows[0].methods)) {
        const retrieval = method === 'hybrid-rrf' || Object.hasOwn(BLEND_VOTES, method) ? 'hybrid' : method
        const result = assess(retrieval, row => row.methods[method].top.map(id => factByLabel.get(id)))
        const checks = [...result.required, ...result.preferred].map(item => ({
          query: queryById.get(item.id), hard: item.hard, status: item.status, reason: item.reason,
          evidence: item.evidence.map(proof => labelByFactId.get(proof.id)),
        }))
        const falseHardMatches = checks.filter(item => item.hard && item.status === 'direct' &&
          !item.evidence.some(label => fixture.queries[item.query - 1].gold.includes(label))).length
        assessments.push({ fixture: fixture.id, method, retrieval, score: result.score, highMatch: result.highMatch, recommend: result.recommend,
          expectedRecommendation: recommend, falseHardMatches, falseRecommendations: Number(result.recommend && !recommend),
          unsupportedRecommendations: Number(result.recommend && falseHardMatches > 0),
          missedRecommendations: Number(!result.recommend && recommend), checks })
      }
    }
    const comparison = Object.fromEntries(Object.keys(rows[0].methods).map(method => {
      const totals = { hitsAt3: 0, gold: 0, hardDistractorsAt3: 0, falseHardMatches: 0, falseRecommendations: 0, unsupportedRecommendations: 0, missedRecommendations: 0 }
      for (const row of rows) {
        totals.hitsAt3 += row.methods[method].hits
        totals.gold += row.goldCount
        totals.hardDistractorsAt3 += row.methods[method].hardDistractorHits
      }
      for (const assessment of assessments.filter(item => item.method === method)) {
        totals.falseHardMatches += assessment.falseHardMatches
        totals.falseRecommendations += assessment.falseRecommendations
        totals.unsupportedRecommendations += assessment.unsupportedRecommendations
        totals.missedRecommendations += assessment.missedRecommendations
      }
      return [method, totals]
    }))
    return { blendVotes: BLEND_VOTES, comparison, rows, assessments }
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
