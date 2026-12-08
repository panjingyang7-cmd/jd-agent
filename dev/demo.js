// Only loaded by the local mock page. Never shipped in the extension.
const button = document.getElementById('loadDemo')
button.addEventListener('click', async () => {
  button.disabled = true
  try {
    const response = await fetch('/examples/demo-resume.md')
    if (!response.ok) throw new Error('示例简历读取失败')
    const text = await response.text()
    await window.JDPlatform.storageSet({
      settings: { baseURL: `${location.origin}/v1`, apiKey: '', model: 'mock-model', visionModel: 'mock-model', name: '张明', variants: 3, style: '亲和真诚', fastMode: true, jdAnchors: true },
      resume: { text, fileName: '虚构示例简历.md', updatedAt: Date.now() },
      lastJd: '',
    })
    // Only preview storage is reset, never chrome.storage used by the installed extension.
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('jdagent.view:') || key === 'jdagent.recentView') localStorage.removeItem(key)
    }
    sessionStorage.setItem('jd-demo-open', '1')
    location.reload()
  } catch (error) {
    document.getElementById('demoStep').textContent = error.message
    button.disabled = false
  }
})
button.dataset.ready = '1'
if (sessionStorage.getItem('jd-demo-open')) {
  sessionStorage.removeItem('jd-demo-open')
  const started = Date.now()
  const timer = setInterval(() => {
    const fab = document.getElementById('jd-agent-host')?.shadowRoot?.querySelector('.fab')
    if (fab) {
      const panel = document.getElementById('jd-agent-host').shadowRoot.querySelector('.panel')
      if (!panel?.classList.contains('open')) fab.click()
      clearInterval(timer)
    }
    else if (Date.now() - started > 5000) clearInterval(timer)
  }, 100)
}
