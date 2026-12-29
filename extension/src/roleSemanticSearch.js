const MAX_SEMANTIC_EXCERPTS = 64

export function createRoleSemanticSearch() {
  const asset = new URL('../technical-model/tokenizer_config.json', import.meta.url)
  let available, worker, idle, nextId = 0

  function stop() {
    clearTimeout(idle)
    worker?.terminate()
    worker = null
  }

  window.addEventListener('pagehide', stop)
  return async (prepared, signal) => {
    const queries = prepared.rows.filter(row => row.group !== 'gate' && row.status === 'unverified')
      .map(row => ({ id: row.id, text: row.query, alternatives: [] }))
    if (!queries.length || !prepared.resumeIndex.evidence.length || signal.aborted) return null
    available ??= fetch(asset, { method: 'HEAD', redirect: 'error' }).then(response => response.ok, () => false)
    if (!await available || signal.aborted) return null

    const evidence = prepared.resumeIndex.evidence
    const count = Math.min(MAX_SEMANTIC_EXCERPTS, evidence.length)
    // Sample across the resume instead of dropping its tail. Keyword retrieval still uses the entire index.
    const excerpts = Array.from({ length: count }, (_, index) => {
      const { id, text } = evidence[Math.round(index * (evidence.length - 1) / Math.max(1, count - 1))]
      return { id, text }
    })
    return new Promise(resolve => {
      const id = ++nextId
      clearTimeout(idle)
      let timeout
      function finish(result) {
        clearTimeout(timeout)
        signal.removeEventListener('abort', cancel)
        if (result) idle = setTimeout(stop, 20000)
        else stop()
        resolve(result)
      }
      const cancel = () => finish(null)
      try {
        worker ??= new Worker(new URL('./core/technicalMatchWorker.js', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }) => { if (id === data.id) finish(data.rankings || null) }
        worker.onerror = cancel
        signal.addEventListener('abort', cancel, { once: true })
        timeout = setTimeout(cancel, 25000)
        worker.postMessage({ id, queries, excerpts })
      } catch { finish(null) }
    })
  }
}
