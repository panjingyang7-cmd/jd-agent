/** Local request metadata only. Each operation has its own record across tabs. */
const STORE = 'operations'
const LIMIT = 100
let connection

function openDatabase() {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open('jd-agent-usage', 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    }).catch(error => { connection = undefined; throw error })
  }
  return connection
}

async function transaction(mode, run) {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const request = run(tx.objectStore(STORE))
    tx.oncomplete = () => resolve(request?.result)
    tx.onabort = () => reject(tx.error)
  })
}

function insert(record) {
  return transaction('readwrite', store => {
    store.add(record)
    const keys = store.getAllKeys()
    keys.onsuccess = () => {
      for (const key of keys.result.slice(0, Math.max(0, keys.result.length - LIMIT))) store.delete(key)
    }
  })
}

function update(record) {
  return transaction('readwrite', store => {
    const existing = store.getKey(record.id)
    // A late response must not recreate cleared or expired history.
    existing.onsuccess = () => { if (existing.result !== undefined) store.put(record) }
  })
}

const modelId = value => typeof value === 'string' && /^[\w.:@/+%-]{1,160}$/.test(value) ? value : null

export function startUsage(kind) {
  const start = performance.now()
  const timestamp = Date.now()
  const record = { id: `${timestamp}-${crypto.randomUUID()}`, startedAt: new Date(timestamp).toISOString(), kind, status: 'pending', elapsedMs: null, requests: [] }
  const inserted = insert(structuredClone(record)).then(() => true, () => false)
  let pending = inserted

  function save() {
    const snapshot = structuredClone(record)
    pending = pending.then(async () => await inserted && update(snapshot).then(() => true, () => false))
    return pending
  }

  return {
    request: (stage, variant = null) => ({ model, compatibilityRetry }) => {
      const entry = { stage, variant, model: modelId(model), compatibilityRetry, status: 'pending', elapsedMs: null,
        httpStatus: null, inputTokens: null, outputTokens: null, cachedInputTokens: null, uncachedInputTokens: null, reasoningTokens: null }
      record.requests.push(entry)
      save()
      return result => { Object.assign(entry, result); save() }
    },
    finish(status, variants) {
      record.status = status
      record.elapsedMs = Math.round(performance.now() - start)
      if (variants) record.variants = variants
      return save()
    },
  }
}

function totals(requests) {
  let requestElapsedMs = 0, reportedInputTokens = 0, reportedOutputTokens = 0, unknownInputRequests = 0, unknownOutputRequests = 0
  for (const request of requests) {
    requestElapsedMs += request.elapsedMs ?? 0
    if (request.inputTokens === null) unknownInputRequests++
    else reportedInputTokens += request.inputTokens
    if (request.outputTokens === null) unknownOutputRequests++
    else reportedOutputTokens += request.outputTokens
  }
  return { requestCount: requests.length, requestElapsedMs, reportedInputTokens, reportedOutputTokens, unknownInputRequests, unknownOutputRequests }
}

export async function loadUsageReport() {
  const records = await transaction('readonly', store => store.getAll())
  return { schemaVersion: 1, operations: records.reverse().map(record => {
    const groups = new Map()
    for (const request of record.requests) {
      if (!groups.has(request.stage)) groups.set(request.stage, [])
      groups.get(request.stage).push(request)
    }
    const byStage = Object.fromEntries([...groups].map(([stage, requests]) => [stage, totals(requests)]))
    return { ...record, totals: totals(record.requests), byStage }
  }) }
}

export function clearUsageHistory() {
  return transaction('readwrite', store => store.clear())
}
