/**
 * 面板状态存档：切页面 / 刷新后恢复「正在看的 JD + 上次生成结果」。
 *
 * 优先用 chrome.storage.session（同一浏览器会话内、扩展页面可读，关浏览器自动清空），
 * 每个标签页一个 key；同时存一份 recentView，新标签页里也能看到上次生成记录。
 * 本地预览（http）退回 localStorage。
 */

const platform = window.JDPlatform
const TAB_PREFIX = 'view:'
const RECENT_KEY = 'recentView'

const tabKey = (() => {
  try {
    const value = new URLSearchParams(window.location.search).get('tab')
    return value && value.length > 0 ? value : 'default'
  } catch (error) {
    return 'default'
  }
})()

function sessionArea() {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) return chrome.storage.session
  } catch (error) {
    /* ignore */
  }
  return null
}

function localKey(key) {
  return `jdagent.${key}`
}

function readLocal(key) {
  try {
    const raw = window.localStorage.getItem(localKey(key))
    return raw ? JSON.parse(raw) : null
  } catch (error) {
    return null
  }
}

function writeLocal(key, value) {
  try {
    window.localStorage.setItem(localKey(key), JSON.stringify(value))
  } catch (error) {
    /* ignore */
  }
}

/** @returns {Promise<{view: object, scope: 'tab'|'global'}|null>} */
export async function loadSavedView() {
  const area = sessionArea()
  if (area) {
    try {
      const current = await area.get(TAB_PREFIX + tabKey)
      if (current && current[TAB_PREFIX + tabKey]) return { view: current[TAB_PREFIX + tabKey], scope: 'tab' }
      const recent = await area.get(RECENT_KEY)
      if (recent && recent[RECENT_KEY]) return { view: recent[RECENT_KEY], scope: 'global' }
      return null
    } catch (error) {
      return null
    }
  }

  const current = readLocal(TAB_PREFIX + tabKey)
  if (current) return { view: current, scope: 'tab' }
  const recent = readLocal(RECENT_KEY)
  if (recent) return { view: recent, scope: 'global' }
  return null
}

export async function saveView(view) {
  const area = sessionArea()
  if (area) {
    try {
      await area.set({ [TAB_PREFIX + tabKey]: view, [RECENT_KEY]: view })
    } catch (error) {
      /* 存储满了就放弃这一份，不影响生成 */
    }
    return
  }
  writeLocal(TAB_PREFIX + tabKey, view)
  writeLocal(RECENT_KEY, view)
}

export async function clearSavedView() {
  const area = sessionArea()
  if (area) {
    try {
      await area.remove([TAB_PREFIX + tabKey, RECENT_KEY])
    } catch (error) {
      /* ignore */
    }
    return
  }
  try {
    window.localStorage.removeItem(localKey(TAB_PREFIX + tabKey))
    window.localStorage.removeItem(localKey(RECENT_KEY))
  } catch (error) {
    /* ignore */
  }
}