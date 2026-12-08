/**
 * 平台适配层：扩展环境用 chrome.*，本地预览（file/http）退回 localStorage 与相对路径。
 * 由 content script 和 panel 共同加载，挂在 window.JDPlatform 上。
 */
(function () {
  'use strict'

  var chromeApi = typeof chrome !== 'undefined' ? chrome : undefined
  var isExtension = !!(chromeApi && chromeApi.runtime && chromeApi.runtime.id)

  function localKey(key) {
    return 'jdagent:' + key
  }

  function readLocal(key) {
    try {
      var raw = window.localStorage.getItem(localKey(key))
      return raw === null ? undefined : JSON.parse(raw)
    } catch (error) {
      return undefined
    }
  }

  function writeLocal(key, value) {
    try {
      window.localStorage.setItem(localKey(key), JSON.stringify(value))
    } catch (error) {
      /* 隐私模式下可能写不进去，忽略 */
    }
  }

  function storageGet(keys) {
    if (isExtension && chromeApi.storage && chromeApi.storage.local) {
      return new Promise(function (resolve) {
        try {
          chromeApi.storage.local.get(keys, function (result) {
            resolve(result || {})
          })
        } catch (error) {
          resolve({})
        }
      })
    }
    var list = Array.isArray(keys) ? keys : [keys]
    var out = {}
    list.forEach(function (key) {
      var value = readLocal(key)
      if (value !== undefined) out[key] = value
    })
    return Promise.resolve(out)
  }

  function storageSet(values) {
    if (isExtension && chromeApi.storage && chromeApi.storage.local) {
      return new Promise(function (resolve) {
        try {
          chromeApi.storage.local.set(values, function () {
            resolve()
          })
        } catch (error) {
          resolve()
        }
      })
    }
    Object.keys(values).forEach(function (key) {
      writeLocal(key, values[key])
    })
    return Promise.resolve()
  }

  function storageRemove(keys) {
    if (isExtension && chromeApi.storage && chromeApi.storage.local) {
      return new Promise(function (resolve) {
        try {
          chromeApi.storage.local.remove(keys, function () {
            resolve()
          })
        } catch (error) {
          resolve()
        }
      })
    }
    var list = Array.isArray(keys) ? keys : [keys]
    list.forEach(function (key) {
      try {
        window.localStorage.removeItem(localKey(key))
      } catch (error) {
        /* ignore */
      }
    })
    return Promise.resolve()
  }

  /** 扩展内资源地址；本地预览时按当前脚本位置推导扩展根目录。 */
  function assetUrl(path) {
    if (isExtension && chromeApi.runtime && chromeApi.runtime.getURL) {
      return chromeApi.runtime.getURL(path)
    }
    var base = window.__JD_EXT_BASE__
    if (!base) {
      var script = document.currentScript
      if (script && script.src) base = script.src.replace(/\/src\/[^/]+$/, '/')
      else base = new URL('.', window.location.href).href
      window.__JD_EXT_BASE__ = base
    }
    if (!/^[a-z]+:/i.test(base)) base = new URL(base, window.location.origin).href
    return new URL(path, base).href
  }

  /** 面板页地址：content script 用它填充 iframe。 */
  function panelUrl() {
    if (isExtension && chromeApi.runtime && chromeApi.runtime.getURL) {
      return chromeApi.runtime.getURL('panel.html')
    }
    return assetUrl('panel.html')
  }

  window.JDPlatform = {
    isExtension: isExtension,
    storageGet: storageGet,
    storageSet: storageSet,
    storageRemove: storageRemove,
    assetUrl: assetUrl,
    panelUrl: panelUrl,
  }
})();