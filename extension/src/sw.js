/** 工具栏图标与快捷键只做一件事：通知当前标签页切换悬浮面板。 */
function toggle(tab) {
  if (!tab || typeof tab.id !== 'number' || tab.id < 0) return
  try {
    chrome.tabs.sendMessage(tab.id, { type: 'toggle-panel' }, function () {
      // 页面没有 content script（不是 BOSS 直聘）时静默失败。
      void chrome.runtime.lastError
    })
  } catch (error) {
    /* ignore */
  }
}

chrome.action.onClicked.addListener(toggle)

chrome.commands.onCommand.addListener(function (command) {
  if (command !== 'toggle-panel') return
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    toggle(tabs && tabs[0])
  })
})