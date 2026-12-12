import { loadBgeModel } from './bgeModel.js'
import { dot, evidenceSelector, fuse, lexicalDot, rank } from './technicalRetrieval.js'

const directory = new URL('../../technical-model/', import.meta.url)
const yieldToMessages = () => new Promise(resolve => setTimeout(resolve, 0))
let model, active, pending

self.onmessage = ({ data }) => {
  if (data.cancel) {
    if (pending?.id === data.id) pending = null
    if (active?.id === data.id) active.cancelled = true
    return
  }
  if (active) {
    active.cancelled = true
    pending = data
    return
  }
  run(data)
}

async function run(job) {
  active = job
  const { id, queries, excerpts } = job
  try {
    model ??= await loadBgeModel(directory)
    const evidence = []
    const rankings = new Map()
    let evidenceComplete = true
    for (const item of excerpts) {
      if (job.cancelled) return
      const vector = await model.encode(item.text)
      if (vector) evidence.push({ id: item.id, vector })
      else evidenceComplete = false
      await yieldToMessages()
    }
    const select = evidenceSelector(excerpts)
    for (const query of queries) {
      if (job.cancelled) return
      const vector = await model.encode(query.text)
      if (vector) {
        const sparse = rank(evidence, candidate => lexicalDot(vector.sparse, candidate.sparse))
        const dense = rank(evidence, candidate => dot(vector.dense, candidate.dense))
        rankings.set(query.id, select(fuse(sparse, dense), query.alternatives))
      }
      await yieldToMessages()
    }
    if (!job.cancelled) self.postMessage({ id, rankings, evidenceComplete })
  } catch {
    if (!job.cancelled) self.postMessage({ id, unavailable: true })
  } finally {
    active = null
    const next = pending
    pending = null
    if (next) run(next)
  }
}
