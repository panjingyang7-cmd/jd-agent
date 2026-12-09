/** Candidate ranking only. The evidence assessor owns all match points. */
import { technicalTermPattern } from './technicalMatch.js'
export const EVIDENCE_LIMIT = 3

export function dot(left, right) {
  return left.reduce((sum, value, index) => sum + value * right[index], 0)
}

export function lexicalDot(left, right) {
  let total = 0
  for (const [token, weight] of left) total += weight * (right.get(token) ?? 0)
  return total
}

export function keywords(text) {
  const normalized = text.normalize('NFKC').toLowerCase()
  const terms = normalized.match(/[a-z0-9]+(?:[.+#-][a-z0-9+#]+)*/g) ?? []
  for (const [word] of normalized.matchAll(/\p{Script=Han}{2,}/gu)) {
    for (let index = 0; index < word.length - 1; index++) terms.push(word.slice(index, index + 2))
  }
  return new Map(terms.map(term => [term, 1]))
}

export function rank(evidence, score) {
  return evidence.map(({ id, vector }) => ({ id, score: score(vector) }))
    .filter(row => row.score > 0).sort((left, right) => right.score - left.score).map(row => row.id)
}

export function fuse(...ranks) {
  const scores = new Map()
  for (const ids of ranks) ids.forEach((id, index) => scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + index + 1)))
  return [...scores].sort((left, right) => right[1] - left[1]).map(([id]) => id)
}

export function matchCriterionLines(requirements) {
  const aliases = new Set(requirements.flatMap(item => item.alternatives.flatMap(alternative => alternative.terms)))
  const patterns = [...aliases].map(technicalTermPattern)
  return text => patterns.some(pattern => pattern.test(text.normalize('NFKC')))
}

export function evidenceQuery(requirement) {
  const { id, queryText: text, alternatives } = requirement
  return { id, text, keywordText: [text, ...new Set(alternatives.flatMap(item => item.terms))].join(' ') }
}

export function keywordCandidates(queries, excerpts) {
  const evidence = excerpts.map(({ id, text }) => ({ id, vector: keywords(text) }))
  return new Map(queries.map(({ id, keywordText }) => {
    const query = keywords(keywordText)
    return [id, rank(evidence, vector => lexicalDot(query, vector)).slice(0, EVIDENCE_LIMIT)]
  }))
}
