import test from 'node:test'
import assert from 'node:assert/strict'

function storage(seed = {}, { reject = false, delay = 0 } = {}) {
  const data = structuredClone(seed)
  return { data,
    async get(keys) {
      if (reject) throw new Error('Storage access denied')
      const list = keys === null ? Object.keys(data) : Array.isArray(keys) ? keys : [keys]
      return structuredClone(Object.fromEntries(list.filter(key => key in data).map(key => [key, data[key]])))
    },
    async set(values) {
      if (reject) throw new Error('Quota exceeded')
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      Object.assign(data, structuredClone(values))
    },
    async remove(keys) { for (const key of keys) delete data[key] },
  }
}
let index = 0
async function panel(local, session, tab = 'one', browserLocal) {
  globalThis.window = { location: { search: `?tab=${tab}` }, localStorage: browserLocal }
  globalThis.chrome = { storage: { local, session } }
  return import(`../extension/src/core/viewStore.js?panel=${index++}`)
}
const draft = (greeting = '已完成的草稿') => ({ jd: '当前岗位', jdAtGeneration: '当前岗位', results: [{ angle: '任务恢复', greeting, checksPassed: true }], anchors: { keywords: [], engineering: { selected: [] } }, savedAt: 123 })

test('completed drafts survive panel recreation and browser-session loss without session API access', async () => {
  const local = storage(), denied = storage({}, { reject: true })
  const first = await panel(local, denied)
  assert.equal(await first.saveView(draft(), { updateRecent: true }), true)
  const recreated = await panel(local, denied)
  assert.deepEqual(await recreated.loadSavedView(), { view: draft(), scope: 'tab' })
  const newTab = await panel(local, storage(), 'two')
  assert.deepEqual(await newTab.loadSavedView(), { view: draft(), scope: 'global' })
})

test('legacy session drafts migrate and remain available after the session is gone', async () => {
  const local = storage(), legacy = storage({ 'view:one': draft(), recentView: draft() })
  const first = await panel(local, legacy)
  assert.equal((await first.loadSavedView()).view.results.length, 1)
  const restarted = await panel(local, storage())
  assert.deepEqual((await restarted.loadSavedView()).view, draft())
})

test('an old tab autosave cannot replace a newer global result, and an empty tab can recover it', async () => {
  const local = storage({ recentView: draft('最新结果') })
  const oldTab = await panel(local, null)
  await oldTab.saveView({ ...draft('旧结果'), jd: '改过的JD' })
  assert.equal(local.data.recentView.results[0].greeting, '最新结果')
  const emptyTab = await panel(local, null, 'empty')
  await emptyTab.saveView({ jd: '还没生成的JD', results: [] })
  const restored = await emptyTab.loadSavedView()
  assert.equal(restored.scope, 'global')
  assert.equal(restored.view.jd, '还没生成的JD')
  assert.equal(restored.view.jdAtGeneration, '当前岗位')
  assert.equal(restored.view.results[0].greeting, '最新结果')
})

test('snapshots are copied immediately and writes cannot overtake an explicit clear', async () => {
  const local = storage({}, { delay: 15 }), store = await panel(local, null)
  const value = draft()
  const writing = store.saveView(value, { updateRecent: true })
  value.results[0].greeting = '后来被改了'
  await writing
  assert.equal(local.data['view:one'].results[0].greeting, '已完成的草稿')
  const another = store.saveView(draft('待写入'), { updateRecent: true })
  const clearing = store.clearSavedView()
  await Promise.all([another, clearing])
  assert.deepEqual(local.data, {})
})

test('clear-all removes all tab and legacy drafts while leaving unrelated settings alone', async () => {
  const seed = { 'view:one': draft(), 'view:two': draft(), recentView: draft(), settings: { apiKey: 'test-only' } }
  const local = storage(seed), legacy = storage(seed), store = await panel(local, legacy)
  await store.clearSavedView({ all: true })
  assert.deepEqual(local.data, { settings: { apiKey: 'test-only' } })
  assert.deepEqual(legacy.data, { settings: { apiKey: 'test-only' } })
  assert.equal(await store.loadSavedView(), null)
})

test('storage quota failure is reported instead of pretending the draft was saved', async () => {
  const store = await panel(storage({}, { reject: true }), null)
  assert.equal(await store.saveView(draft(), { updateRecent: true }), false)
})

test('local preview uses durable localStorage and clears drafts across tab keys', async () => {
  const values = new Map(), browserLocal = {
    get length() { return values.size }, key(index) { return [...values.keys()][index] },
    getItem(key) { return values.get(key) ?? null }, setItem(key, value) { values.set(key, value) }, removeItem(key) { values.delete(key) },
  }
  const first = await panel(null, null, 'one', browserLocal)
  await first.saveView(draft(), { updateRecent: true })
  const other = await panel(null, null, 'two', browserLocal)
  assert.equal((await other.loadSavedView()).scope, 'global')
  await other.clearSavedView({ all: true })
  assert.equal(values.size, 0)
})
