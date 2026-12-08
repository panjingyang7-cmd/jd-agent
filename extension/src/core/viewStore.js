/** Panel drafts live in extension-local storage so navigation/restarts cannot discard them.
 * Read legacy session records once for existing installations; never persist API settings here.
 */
const TAB_PREFIX = 'view:'
const RECENT_KEY = 'recentView'
const tabId = new URLSearchParams(window.location.search).get('tab') || 'default'
const currentKey = TAB_PREFIX + tabId
let pending = Promise.resolve()

function area(name) {
  try { return globalThis.chrome?.storage?.[name] || null } catch { return null }
}
function browserLocal() {
  return {
    async get(keys) {
      const list = keys === null ? Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.key(index)).filter(key => key?.startsWith('jdagent.')).map(key => key.slice(8)) : Array.isArray(keys) ? keys : [keys]
      const result = {}
      for (const key of list) {
        const raw = window.localStorage.getItem(`jdagent.${key}`)
        if (raw !== null) { try { result[key] = JSON.parse(raw) } catch { /* ignore damaged record */ } }
      }
      return result
    },
    async set(values) { for (const [key, value] of Object.entries(values)) window.localStorage.setItem(`jdagent.${key}`, JSON.stringify(value)) },
    async remove(keys) { for (const key of Array.isArray(keys) ? keys : [keys]) window.localStorage.removeItem(`jdagent.${key}`) },
  }
}
const durable = area('local') || browserLocal()
function enqueue(operation) {
  const result = pending.then(operation)
  pending = result.catch(() => {})
  return result
}
function selectView(records) {
  const current = records[currentKey], recent = records[RECENT_KEY]
  if (current?.results?.length) return { view: current, scope: 'tab' }
  if (recent?.results?.length) return { view: { ...recent, ...(typeof current?.jd === 'string' ? { jd: current.jd } : {}), ...(current?.page ? { page: current.page } : {}) }, scope: 'global' }
  return current ? { view: current, scope: 'tab' } : null
}

export async function loadSavedView() {
  await pending
  const records = await durable.get([currentKey, RECENT_KEY])
  // An existing durable record also prevents resurrecting cleared legacy drafts.
  if (records[currentKey] || records[RECENT_KEY]) return selectView(records)
  const legacy = area('session')
  if (!legacy) return null
  try {
    const old = await legacy.get([currentKey, RECENT_KEY])
    const restored = selectView(old)
    if (restored) await durable.set(old)
    return restored
  } catch { return null }
}

/** updateRecent only for newly completed drafts, never for an old tab's input autosave. */
export function saveView(view, { updateRecent = false } = {}) {
  const snapshot = JSON.parse(JSON.stringify(view))
  return enqueue(async () => {
    try {
      await durable.set({ [currentKey]: snapshot, ...(updateRecent && snapshot.results?.length ? { [RECENT_KEY]: snapshot } : {}) })
      return true
    } catch { return false }
  })
}

export function clearSavedView({ all = false } = {}) {
  return enqueue(async () => {
    const clear = async (storage) => {
      const keys = all ? Object.keys(await storage.get(null)).filter(key => key.startsWith(TAB_PREFIX) || key === RECENT_KEY) : [currentKey, RECENT_KEY]
      await storage.remove(keys)
    }
    // Remove session copies as well, or an upgrade could restore a deleted draft.
    const legacy = area('session')
    if (legacy) { try { await clear(legacy) } catch { /* unavailable in some embedded contexts */ } }
    await clear(durable)
  })
}
