/**
 * BOSS 直聘页面的宿主脚本：
 * 1. 右下角注入一个可拖动的 JD 悬浮按钮；
 * 2. 点开后用 iframe 载入扩展内的操作面板（面板自身带完整的简历 / JD / 生成逻辑）；
 * 3. 负责面板与页面之间的两件事：读取当前页面的 JD、把生成的打招呼填进聊天输入框。
 */
(function () {
  'use strict'

  if (window.__JD_AGENT_CONTENT_LOADED__) return
  window.__JD_AGENT_CONTENT_LOADED__ = true
  if (window.top !== window) return

  var platform = window.JDPlatform
  var panelUrl = platform.panelUrl()
  var FAB_KEY = 'jdagent.fab.top'
  var OPEN_KEY = 'jdagent.panel.open'
  var TAB_KEY = 'jdagent.tab.key'
  var state = { open: false, iframe: null, iframeReady: false, panel: null, host: null, fabTop: null, observer: null }

  /** 每个标签页一个稳定 key，让面板能按标签页恢复上次的 JD / 生成结果。 */
  function tabKey() {
    var key = ''
    try {
      key = window.sessionStorage.getItem(TAB_KEY) || ''
    } catch (error) {
      key = ''
    }
    if (!key) {
      try {
        key = typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : String(Date.now()) + Math.random().toString(36).slice(2)
        window.sessionStorage.setItem(TAB_KEY, key)
      } catch (error) {
        key = 'default-' + String(Date.now())
      }
    }
    return key
  }

  var PANEL_URL = panelUrl + (panelUrl.indexOf('?') >= 0 ? '&' : '?') + 'tab=' + encodeURIComponent(tabKey())

  function readOpenPref() {
    try {
      return window.localStorage.getItem(OPEN_KEY) === '1'
    } catch (error) {
      return false
    }
  }

  function writeOpenPref(open) {
    try {
      window.localStorage.setItem(OPEN_KEY, open ? '1' : '0')
    } catch (error) {
      /* ignore */
    }
  }

  var CSS = [
    ':host { all: initial; }',
    '.wrap { position: fixed; right: 18px; z-index: 2147483646; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif; }',
    '.fab { width: 54px; height: 54px; border-radius: 50%; border: 0; cursor: pointer; display: flex; align-items: center; justify-content: center;',
    '  background: linear-gradient(135deg, #00c2c2 0%, #00a6a7 100%); color: #fff; box-shadow: 0 6px 20px rgba(0, 140, 140, .38), 0 2px 6px rgba(0,0,0,.12);',
    '  transition: transform .16s ease, box-shadow .16s ease; padding: 0; outline: none; position: relative; }',
    '.fab:hover { transform: translateY(-2px) scale(1.04); box-shadow: 0 10px 26px rgba(0, 140, 140, .45), 0 3px 8px rgba(0,0,0,.14); }',
    '.fab:active { transform: scale(.97); }',
    '.fab svg { width: 26px; height: 26px; display: block; }',
    '.fab .dot { position: absolute; top: 4px; right: 4px; width: 10px; height: 10px; border-radius: 50%; background: #ff6b3d; border: 2px solid #fff; display: none; }',
    '.fab.attention .dot { display: block; }',
    '.panel { position: fixed; right: 18px; width: 404px; height: min(712px, calc(100vh - 112px)); border-radius: 18px; overflow: hidden;',
    '  background: #fff; box-shadow: 0 24px 70px rgba(17, 24, 39, .26), 0 8px 24px rgba(17, 24, 39, .14);',
    '  opacity: 0; transform: translateY(14px) scale(.985); transform-origin: right bottom; pointer-events: none;',
    '  transition: opacity .18s ease, transform .18s cubic-bezier(.2,.9,.3,1.2); }',
    '.panel.open { opacity: 1; transform: translateY(0) scale(1); pointer-events: auto; }',
    '.panel iframe { width: 100%; height: 100%; border: 0; display: block; background: #fff; }',
    '@media (max-width: 560px) { .panel { right: 8px; left: 8px; width: auto; height: calc(100vh - 96px); } .wrap { right: 12px; } }',
  ].join('\n')

  function clampTop(top) {
    var max = Math.max(80, window.innerHeight - 150)
    return Math.min(Math.max(70, top), max)
  }

  function currentFabTop() {
    if (state.fabTop !== null) return state.fabTop
    var stored = NaN
    try {
      stored = Number(window.localStorage.getItem(FAB_KEY))
    } catch (error) {
      stored = NaN
    }
    if (Number.isFinite(stored) && stored > 0 && stored < window.innerHeight - 60) return stored
    return Math.round(window.innerHeight * 0.62)
  }

  function ensureDom(autoOpen) {
    if (state.host && document.documentElement.contains(state.host)) return

    var host = document.createElement('div')
    host.id = 'jd-agent-host'
    host.style.cssText = 'position:fixed;inset:0;width:0;height:0;overflow:visible;z-index:2147483646;'
    var root = host.attachShadow({ mode: 'open' })
    var style = document.createElement('style')
    style.textContent = CSS

    var wrap = document.createElement('div')
    wrap.className = 'wrap'
    wrap.style.top = currentFabTop() + 'px'

    var fab = document.createElement('button')
    fab.className = 'fab'
    fab.type = 'button'
    fab.title = 'JD 打招呼助手（Alt+Shift+J）'
    fab.setAttribute('aria-label', '打开 JD 打招呼助手')
    fab.innerHTML = '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 3.5h8l4 4v13a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 20.5v-15A1.5 1.5 0 0 1 6.5 3.5Z" stroke="white" stroke-width="1.7" stroke-linejoin="round"/><path d="M14 3.8V8h4.2" stroke="white" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.4 12.2h6.2M8.4 15.4h4.6" stroke="white" stroke-width="1.7" stroke-linecap="round"/></svg><span class="dot"></span>'

    var panel = document.createElement('div')
    panel.className = 'panel'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', 'JD 打招呼助手')

    wrap.appendChild(fab)
    root.appendChild(style)
    root.appendChild(wrap)
    root.appendChild(panel)
    document.documentElement.appendChild(host)

    state.host = host
    state.fabTop = parseFloat(wrap.style.top)
    state.panel = panel

    bindFabDrag(fab, wrap)
    fab.addEventListener('click', function (event) {
      if (fab.dataset.dragged === '1') {
        fab.dataset.dragged = '0'
        return
      }
      event.stopPropagation()
      toggle()
    })

    window.addEventListener('resize', function () {
      if (state.fabTop !== null) {
        var top = clampTop(state.fabTop)
        wrap.style.top = top + 'px'
        state.fabTop = top
      }
    })

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && state.open) close()
    })

    // 上次打开过面板的话，刷新 / 切页面后自动恢复打开状态。
    if (autoOpen && readOpenPref()) {
      window.setTimeout(function () {
        open()
      }, 0)
    }
  }

  function bindFabDrag(fab, wrap) {
    var dragging = false
    var moved = false
    var startY = 0
    var startTop = 0

    fab.addEventListener('pointerdown', function (event) {
      if (event.button !== 0) return
      dragging = true
      moved = false
      startY = event.clientY
      startTop = parseFloat(wrap.style.top) || currentFabTop()
      fab.setPointerCapture(event.pointerId)
    })

    fab.addEventListener('pointermove', function (event) {
      if (!dragging) return
      var delta = event.clientY - startY
      if (!moved && Math.abs(delta) < 4) return
      moved = true
      fab.dataset.dragged = '1'
      var top = clampTop(startTop + delta)
      wrap.style.top = top + 'px'
      state.fabTop = top
      positionPanel()
    })

    function end(event) {
      if (!dragging) return
      dragging = false
      try {
        fab.releasePointerCapture(event.pointerId)
      } catch (error) {
        /* ignore */
      }
      if (moved) {
        try {
          window.localStorage.setItem(FAB_KEY, String(Math.round(state.fabTop)))
        } catch (error) {
          /* ignore */
        }
        window.setTimeout(function () {
          fab.dataset.dragged = '0'
        }, 0)
      }
    }

    fab.addEventListener('pointerup', end)
    fab.addEventListener('pointercancel', end)
  }

  function positionPanel() {
    if (!state.panel) return
    var top = state.fabTop === null ? currentFabTop() : state.fabTop
    var height = Math.min(712, window.innerHeight - 112)
    var panelTop = Math.min(Math.max(12, top + 27 - height), window.innerHeight - height - 12)
    state.panel.style.top = Math.round(panelTop) + 'px'
    state.panel.style.bottom = 'auto'
  }

  function ensureIframe() {
    if (state.iframe) return
    var iframe = document.createElement('iframe')
    iframe.src = PANEL_URL
    iframe.title = 'JD 打招呼助手面板'
    iframe.setAttribute('allow', 'clipboard-read; clipboard-write')
    iframe.addEventListener('load', function () {
      state.iframeReady = true
    })
    state.panel.appendChild(iframe)
    state.iframe = iframe
  }

  function open() {
    ensureDom(false)
    ensureIframe()
    positionPanel()
    state.open = true
    state.panel.classList.add('open')
    writeOpenPref(true)
  }

  function close() {
    state.open = false
    if (state.panel) state.panel.classList.remove('open')
    writeOpenPref(false)
  }

  function toggle() {
    if (state.open) close()
    else open()
  }

  window.addEventListener('message', function (event) {
    if (!state.iframe || event.source !== state.iframe.contentWindow) return
    var data = event.data
    if (!data || data.source !== 'jd-agent-panel') return
    if (data.type === 'close') {
      close()
      return
    }
    if (data.type === 'extract-page') {
      var page = extractPage()
      reply({ type: 'page-data', requestId: data.requestId, ok: !!page.jd, page: page })
      return
    }
    if (data.type === 'fill-chat') {
      var result = fillChat(String(data.text || ''))
      reply({ type: 'fill-result', requestId: data.requestId, ok: result.ok, error: result.error })
    }
  })

  function reply(payload) {
    if (!state.iframe || !state.iframe.contentWindow) return
    payload.source = 'jd-agent-host'
    try {
      state.iframe.contentWindow.postMessage(payload, '*')
    } catch (error) {
      /* ignore */
    }
  }

  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener(function (message) {
        if (message && message.type === 'toggle-panel') toggle()
      })
    }
  } catch (error) {
    /* 本地预览时没有 chrome.runtime */
  }

  // BOSS 有些页面切换会重建 DOM / 整个 documentElement，Host 被移除时自动补回来。
  function watchHost() {
    if (state.observer || typeof MutationObserver === 'undefined') return
    state.observer = new MutationObserver(function () {
      if (!state.host) return
      if (document.documentElement && document.documentElement.contains(state.host)) return
      var wasOpen = state.open
      state.host = null
      state.iframe = null
      state.panel = null
      state.iframeReady = false
      ensureDom(false)
      if (wasOpen || readOpenPref()) open()
    })
    try {
      state.observer.observe(document, { childList: true })
      if (document.documentElement) state.observer.observe(document.documentElement, { childList: true })
    } catch (error) {
      /* ignore */
    }
  }

  watchHost()

  // 页面加载后延迟挂载，避免和 BOSS 自己的首屏脚本抢资源。
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      window.setTimeout(function () {
        ensureDom(true)
      }, 600)
    })
  } else {
    window.setTimeout(function () {
      ensureDom(true)
    }, 600)
  }

  // ---------- 读取当前页面的 JD ----------

  function textOf(selector) {
    var nodes = document.querySelectorAll(selector)
    for (var i = 0; i < nodes.length; i += 1) {
      var el = nodes[i]
      var text = (el.innerText || el.textContent || '').replace(/\u00a0/g, ' ').trim()
      if (text.length >= 30) return text
    }
    return ''
  }

  function firstText(selectors) {
    for (var i = 0; i < selectors.length; i += 1) {
      var el = document.querySelector(selectors[i])
      if (!el) continue
      var text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim()
      if (text) return text.slice(0, 80)
    }
    return ''
  }

  /** 选择器兜底：找出同时包含「岗位职责」和「任职要求」的最小容器。 */
  function fallbackJd() {
    var nodes = document.querySelectorAll('[class*="job"], [class*="detail"], main, section, article')
    var best = ''
    var visited = 0
    for (var i = 0; i < nodes.length; i += 1) {
      if (visited > 400) break
      visited += 1
      var el = nodes[i]
      var text = (el.innerText || '').replace(/\u00a0/g, ' ').trim()
      if (text.length < 60 || text.length > 20000) continue
      var hasDuty = /职位描述|岗位职责|工作职责|工作内容/.test(text)
      var hasNeed = /任职要求|岗位要求|任职资格|任职条件|岗位职责/.test(text)
      if (!hasDuty || !hasNeed) continue
      if (!best || text.length < best.length) best = text
    }
    return best
  }

  function extractPage() {
    var jd = textOf([
      '.job-sec-text',
      '.job-detail-section',
      '.job-detail .job-sec-text',
      '.job-detail-box',
      '.job-detail',
      '.job-intro-container',
      '[class*="job-sec"]',
      '[class*="job-detail"]',
    ])

    // 聊天页右侧的职位卡片信息较少，作为兜底。
    if (!jd) {
      jd = textOf(['.chat-job-detail', '.job-card-body', '[class*="job-card"]'])
    }
    if (jd.length < 80) {
      var fallback = fallbackJd()
      if (fallback.length > jd.length) jd = fallback
    }

    var title =
      firstText(['.job-banner .name h1', '.job-banner h1', 'h1.name', '.job-title', '.job-name']) ||
      (document.title || '').replace(/[-_｜|].*$/, '').trim()

    var company = firstText(['.job-banner .company-info a', '.job-banner .company-info', '.company-info a', '.company-name', '.sider-company .name'])

    return { jd: jd, title: title, company: company, isChat: !!findChatEditor() }
  }

  // ---------- 填入聊天输入框 ----------

  function visible(el) {
    if (!el) return false
    var rect = el.getBoundingClientRect()
    if (rect.width < 10 || rect.height < 10) return false
    var style = window.getComputedStyle(el)
    return style.visibility !== 'hidden' && style.display !== 'none' && style.pointerEvents !== 'none'
  }

  function findChatEditor() {
    var selectors = [
      '.chat-input[contenteditable="true"]',
      '.chat-input',
      '.chat-editor[contenteditable="true"]',
      '.chat-editor',
      '.message-editor',
      '.dialog-input',
      '.input-area[contenteditable="true"]',
      'div[contenteditable="true"]',
      'textarea',
    ]
    for (var i = 0; i < selectors.length; i += 1) {
      var nodes = document.querySelectorAll(selectors[i])
      for (var j = 0; j < nodes.length; j += 1) {
        var el = nodes[j]
        if (el.tagName === 'TEXTAREA' || el.isContentEditable) {
          if (visible(el)) return el
        }
      }
    }
    return null
  }

  function setNativeValue(element, value) {
    var descriptor = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')
    if (descriptor && descriptor.set) descriptor.set.call(element, value)
    else element.value = value
  }

  function fillChat(text) {
    if (!text.trim()) return { ok: false, error: '内容为空' }
    var editor = findChatEditor()
    if (!editor) return { ok: false, error: '没有找到聊天输入框，请先打开与 HR 的聊天页面' }

    try {
      editor.scrollIntoView({ block: 'center' })
      editor.focus()

      if (editor.tagName === 'TEXTAREA') {
        setNativeValue(editor, text)
        editor.dispatchEvent(new Event('input', { bubbles: true }))
        editor.dispatchEvent(new Event('change', { bubbles: true }))
        return { ok: true }
      }

      var selection = window.getSelection()
      var range = document.createRange()
      range.selectNodeContents(editor)
      range.collapse(false)
      selection.removeAllRanges()
      selection.addRange(range)
      var inserted = document.execCommand('insertText', false, text)
      if (!inserted) {
        editor.textContent = text
        editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }))
      }
      // 让 React 受控组件感知内容变化。
      editor.dispatchEvent(new Event('change', { bubbles: true }))
      return { ok: true }
    } catch (error) {
      return { ok: false, error: '填写失败：' + (error && error.message ? error.message : String(error)) }
    }
  }
})();