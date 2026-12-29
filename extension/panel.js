/** 面板逻辑：简历、JD（文字 / 截图 / 页面读取）、生成、自检展示、复制与填入。 */

import {
  DEFAULT_SETTINGS,
  PRESETS,
  clearAll,
  clearResume,
  loadLastJd,
  loadResume,
  loadSettings,
  onResumeChange,
  saveLastJd,
  saveResume,
  saveSettings,
} from './src/core/store.js'
import { fileKind, guessName, parseResumeFile } from './src/core/resume.js'
import { generateVariants } from './src/core/generate.js'
import { listModels, originPattern, testConnection, testVision, transcribeImage } from './src/core/llm.js'
import { ANGLES, TRANSCRIBE_PROMPT } from './src/core/prompt.js'
import { clearSavedView, loadSavedView, saveView } from './src/core/viewStore.js'
import { clearUsageHistory, loadUsageReport, startUsage } from './src/core/usageStore.js'
import { resolveCandidateName, checkCandidateIdentity } from './src/core/identity.js'
import { mountTechnicalMatch } from './src/technicalMatchPanel.js'
import { mountRoleMatch } from './src/roleMatchPanel.js'

const $ = (id) => document.getElementById(id)
const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
const hanziCount = (text) => (String(text || '').match(/[\u4e00-\u9fff]/g) || []).length

const state = {
  settings: null,
  resume: null,
  jd: '',
  page: { title: '', company: '', isChat: false },
  style: '亲和真诚',
  variants: DEFAULT_SETTINGS.variants,
  results: [],
  busy: false,
  abort: null,
  resumeEditing: false,
  shotDataUrl: '',
  lastSavedJd: '',
  jdAtGeneration: '',
  anchors: null,
  restoredScope: '',
  restoredAt: 0,
  generation: null,
  readCandidates: [],
  readPending: false,
  readError: '',
  reading: false,
  jdRevision: 0,
  jobRouteId: null,
  workspace: 'compose',
}

let toastTimer = 0
let saveJdTimer = 0
let refreshTechnicalMatch = () => {}

init()

async function init() {
  state.settings = await loadSettings()
  state.resume = await loadResume()
  state.jd = await loadLastJd()

  // 切页面 / 刷新后恢复上次的 JD 和生成记录。
  try {
    const restored = await loadSavedView()
    if (restored && restored.view) {
      const view = restored.view
      if (typeof view.jd === 'string') state.jd = view.jd
      if (view.page && typeof view.page === 'object') state.page = { ...state.page, ...view.page }
      if (Array.isArray(view.results)) {
        const name = resolveCandidateName(state.settings.name, state.resume?.text)
        state.results = view.results.map(variant => {
          const identityIssues = checkCandidateIdentity(variant.greeting, name)
          return identityIssues.length ? { ...variant, checksPassed: false, issues: [...new Set([...(variant.issues || []), ...identityIssues])] } : variant
        })
      }
      if (view.anchors && Array.isArray(view.anchors.keywords)) state.anchors = view.anchors
      state.jdAtGeneration = typeof view.jdAtGeneration === 'string' ? view.jdAtGeneration : ''
      state.restoredScope = restored.scope
      state.restoredAt = Number(view.savedAt) || 0
    }
  } catch (error) {
    /* 恢复失败不影响正常使用 */
  }

  const matchCard = $('technicalMatchCard')
  const exampleDialog = $('matchExampleDialog')
  const exampleCard = matchCard.cloneNode(true)
  exampleCard.removeAttribute('id')
  exampleCard.removeAttribute('aria-labelledby')
  exampleCard.querySelector('#technicalMatchTitle').removeAttribute('id')
  exampleCard.querySelector('#btnMatchExample').remove()
  exampleCard.querySelector('.tech-match-copy').remove()
  $('btnMatchExample').addEventListener('click', () => {
    if (!exampleCard.isConnected) {
      exampleDialog.append(exampleCard)
      mountTechnicalMatch({
        card: exampleCard,
        keywordOnly: true,
        getInput: () => ({
          jd: '任职要求：\n熟悉 Python。\n必须有 Java 项目经验。\n加分项：\n熟悉 Docker。',
          resume: '## 技能\n技能：Python、Docker\n## 项目经历\n### 社区活动预约服务\n- 本人使用 Python 和 FastAPI 实现预约接口。',
        }),
      })
    }
    exampleDialog.showModal()
  })
  exampleDialog.addEventListener('close', () => $('btnMatchExample').focus())
  const getMatchInput = () => ({
    jd: state.page.technicalJd ?? state.jd,
    resume: state.resume?.text || '',
    pending: pageRouteNotice() || ((state.readPending || state.reading || !!state.readError) ? '请选择或核对当前职位' : ''),
    truncated: !!state.page.readMeta && (typeof state.page.technicalJd !== 'string' || state.page.technicalJdTruncated === true),
  })
  const refreshTechnical = mountTechnicalMatch({
    card: matchCard,
    onCopy: async (text) => {
      const ok = await copyText(text)
      toast(ok ? '已复制核对清单' : '复制失败，请重试', ok ? '' : 'error')
    },
    getInput: getMatchInput,
  })
  const refreshRole = mountRoleMatch({
    card: $('roleMatchCard'),
    getInput: getMatchInput,
    getSettings: () => isModelConfigured() ? state.settings : null,
    requestPermission: requestOriginPermission,
  })
  refreshTechnicalMatch = () => {
    refreshTechnical()
    refreshRole()
  }
  onResumeChange(async () => {
    const resume = await loadResume()
    if (resume?.text === state.resume?.text && resume?.fileName === state.resume?.fileName) return
    state.resume = resume
    if (state.resumeEditing) refreshTechnicalMatch()
    else renderResume()
    renderResumeInfo()
  })

  state.lastSavedJd = state.jd
  state.style = state.settings.style || '亲和真诚'
  state.variants = Number(state.settings.variants) || DEFAULT_SETTINGS.variants

  renderResume()
  renderJd()
  renderSegments()
  renderSettings()
  updateSetupBanner()
  bind()
  renderReadPreview()
  if (state.page.readMeta) requestHost('job-route').then(result => updateJobRoute(result.jobRouteId)).catch(() => {})

  if (state.results.length > 0) {
    renderResults()
    showWorkspace('drafts')
    const ago = formatAgo(state.restoredAt)
    setStatus(`已恢复上次生成的 ${state.results.length} 个版本${ago ? ` · ${ago}` : ''}`)
    window.setTimeout(() => {
      $('viewMain').scrollTop = 0
    }, 180)
  }
}

function formatAgo(timestamp) {
  const time = Number(timestamp)
  if (!time) return ''
  const diff = Date.now() - time
  if (diff < 60 * 1000) return '刚刚'
  if (diff < 60 * 60 * 1000) return `${Math.round(diff / (60 * 1000))} 分钟前`
  if (diff < 24 * 60 * 60 * 1000) return `${Math.round(diff / (60 * 60 * 1000))} 小时前`
  return `${Math.round(diff / (24 * 60 * 60 * 1000))} 天前`
}

/* ---------------- 基础 UI ---------------- */

function toast(message, kind = '') {
  const el = $('toast')
  el.textContent = message
  el.className = `toast show ${kind}`.trim()
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    el.className = 'toast hidden'
  }, 3600)
}

function setStatus(text, kind = '') {
  const el = $('status')
  if (!text) {
    el.className = 'status hidden'
    el.textContent = ''
    return
  }
  el.className = `status ${kind}`.trim()
  el.innerHTML = ''
  const span = document.createElement('span')
  span.textContent = text
  el.appendChild(span)
}

function setBusy(busy) {
  state.busy = busy
  updateDraftCount()
  $('btnCancelGeneration').classList.toggle('hidden', !busy)
  $('btnClearJd').disabled = busy
  $('btnClearAll').disabled = busy
  $('btnReadPage').disabled = busy
  $('btnUsePageSource').disabled = busy
  const button = $('btnGenerate')
  button.disabled = !busy && (state.readPending || state.reading)
  button.classList.toggle('busy', busy)
  $('btnGenerateText').textContent = busy ? '取消生成' : '生成打招呼'
}

function showWorkspace(view) {
  state.workspace = view
  $('composeView').classList.toggle('hidden', view !== 'compose')
  $('draftsView').classList.toggle('hidden', view !== 'drafts')
  $('composeActions').classList.toggle('hidden', view !== 'compose' || !$('viewSettings').classList.contains('hidden'))
  $('btnCompose').setAttribute('aria-pressed', String(view === 'compose'))
  $('btnDrafts').setAttribute('aria-pressed', String(view === 'drafts'))
  $('viewMain').scrollTop = 0
}

function updateDraftCount() {
  $('draftCount').textContent = state.busy ? '…' : String(state.results.length)
}

function isModelConfigured() {
  const { baseURL, model, apiKey } = state.settings
  return !!(baseURL && model && (apiKey || isLocalBase(baseURL)))
}

function updateSetupBanner() {
  $('setupBanner').classList.toggle('hidden', isModelConfigured())
}

/** 本机接口（Ollama / LM Studio 等）通常不需要 Key。 */
function isLocalBase(baseURL) {
  try {
    const url = new URL(baseURL)
    return ['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '::1'].includes(url.hostname)
  } catch (error) {
    return false
  }
}

function currentSettingsFromForm() {
  return {
    baseURL: $('setBase').value.trim(),
    apiKey: $('setKey').value.trim(),
    model: $('setModel').value.trim(),
    visionModel: $('setVision').value.trim(),
    name: $('setName').value.trim(),
    style: state.style,
    variants: state.variants,
    fastMode: $('setFast') ? $('setFast').checked : true,
    jdAnchors: $('setAnchors') ? $('setAnchors').checked : true,
  }
}

/* ---------------- 简历 ---------------- */

function renderResume() {
  refreshTechnicalMatch()
  const card = $('resumeCard')
  if (state.resumeEditing) {
    const text = state.resume ? state.resume.text : ''
    card.innerHTML = `
      <div class="card-head"><h2 class="card-title"><span class="step-number">01</span>我的简历</h2><span class="muted">编辑后保存</span></div>
      <textarea class="resume-textarea" id="resumeInput" placeholder="把简历内容粘贴到这里……">${esc(text)}</textarea>
      <div class="resume-edit-actions">
        <button class="mini" type="button" data-action="pick-resume">更换文件</button>
        <button class="mini" type="button" data-action="cancel-resume">取消</button>
        <button class="mini primary-mini" type="button" data-action="save-resume">保存简历</button>
      </div>`
    return
  }

  if (!state.resume) {
    card.innerHTML = `
      <div class="card-head"><h2 class="card-title"><span class="step-number">01</span>我的简历</h2><span class="warn-tag">必填</span></div>
      <div class="dropzone" id="resumeDrop">
        <div class="dz-icon">↑</div>
        <div class="dz-title">上传你的简历</div>
        <div class="dz-sub">PDF / Word / TXT，最大 12MB</div>
        <div class="dz-actions">
          <button class="mini" type="button" data-action="pick-resume">选择文件</button>
          <button class="link" type="button" data-action="edit-resume">直接粘贴文本</button>
        </div>
      </div>
      <p class="tip">简历保存在本机浏览器，可本地核对技术要求。</p>`
    bindResumeDrop()
    return
  }

  const name = state.settings.name || guessName(state.resume.text) || '我的简历'
  card.innerHTML = `
    <div class="resume-ready">
      <div><h2 class="card-title"><span class="step-number">01</span>我的简历 <span class="ok-tag">已就绪</span></h2>
        <p class="resume-ready-meta">${esc(name)} · ${state.resume.text.length.toLocaleString('zh-CN')} 字 <span class="resume-file">· ${esc(state.resume.fileName || '粘贴的文本')}</span></p></div>
      <button class="mini" type="button" data-action="edit-resume">管理</button>
    </div>`
}

function bindResumeDrop() {
  const zone = $('resumeDrop')
  if (!zone) return
  zone.addEventListener('dragover', (event) => {
    event.preventDefault()
    zone.classList.add('over')
  })
  zone.addEventListener('dragleave', () => zone.classList.remove('over'))
  zone.addEventListener('drop', async (event) => {
    event.preventDefault()
    zone.classList.remove('over')
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
    if (file) await importResumeFile(file)
  })
}

async function importResumeFile(file) {
  const kind = fileKind(file.name)
  if (!kind) {
    toast('只支持 PDF / DOCX / TXT / Markdown 简历', 'error')
    return
  }
  toast(kind === 'pdf' ? '正在解析 PDF…' : '正在读取简历…')
  try {
    const parsed = await parseResumeFile(file)
    if (parsed.text.length < 40) throw new Error('简历内容太短，请确认文件是否正确')
    state.resume = await saveResume({ text: parsed.text, fileName: parsed.fileName })
    state.resumeEditing = false
    state.anchors = null
    persistView()
    if (!state.settings.name) {
      const name = guessName(parsed.text)
      if (name) {
        state.settings.name = name
        state.settings = await saveSettings(state.settings)
        const nameInput = $('setName')
        if (nameInput) nameInput.value = name
      }
    }
    renderResume()
    renderSettings()
    updateSetupBanner()
    toast(`已载入简历（${state.resume.text.length.toLocaleString('zh-CN')} 字）`)
  } catch (error) {
    toast(error && error.message ? error.message : '简历解析失败', 'error')
  }
}

async function saveResumeText() {
  const input = $('resumeInput')
  if (!input) return
  const text = input.value.trim()
  if (text.length < 40) {
    toast('简历内容太短了，至少粘贴完整的一段经历', 'error')
    return
  }
  const fileName = state.resume ? state.resume.fileName : ''
  state.resume = await saveResume({ text, fileName })
  state.resumeEditing = false
  state.anchors = null
  persistView()
  if (!state.settings.name) {
    const name = guessName(text)
    if (name) {
      state.settings.name = name
      state.settings = await saveSettings(state.settings)
      const nameInput = $('setName')
      if (nameInput) nameInput.value = name
    }
  }
  renderResume()
  renderSettings()
  toast('简历已保存')
}

/* ---------------- JD ---------------- */

function renderJd() {
  const input = $('jdInput')
  input.value = state.jd
  updateJdCount()
}

function updateJdCount() {
  refreshTechnicalMatch()
  const count = state.jd.length
  $('jdCount').textContent = count === 0 ? '0 字' : `${count.toLocaleString('zh-CN')} 字 · ${hanziCount(state.jd)} 汉字`
}

function setJd(text, options = {}) {
  state.jdRevision++
  if (!options.fromPage) clearPageRead()
  state.jd = String(text ?? '')
  const input = $('jdInput')
  input.value = state.jd
  updateJdCount()
  if (options.save !== false) scheduleSaveJd()
}

function scheduleSaveJd() {
  window.clearTimeout(saveJdTimer)
  saveJdTimer = window.setTimeout(() => {
    if (state.jd !== state.lastSavedJd) {
      state.lastSavedJd = state.jd
      saveLastJd(state.jd).catch(() => {})
    }
    persistView()
  }, 600)
}

function viewSnapshot() {
  if (state.generation) {
    const run = state.generation
    if (!run.results.length) return { ...run.previous, jd: state.jd, page: state.page, savedAt: Date.now() }
    return { jd: state.jd, jdAtGeneration: run.jd, anchors: run.anchors, page: state.page, results: run.results, savedAt: Date.now() }
  }
  return {
    jd: state.jd,
    jdAtGeneration: state.jdAtGeneration,
    anchors: state.anchors,
    page: state.page,
    results: state.results,
    savedAt: Date.now(),
  }
}

function persistView(options) {
  try {
    return saveView(viewSnapshot(), options).catch(() => false)
  } catch (error) {
    return Promise.resolve(false)
  }
}

function clearPageRead() {
  state.readCandidates = []
  state.readPending = false
  state.readError = ''
  state.page = { title: '', company: '', isChat: false }
  $('pageReadDetails').open = false
  renderReadPreview()
}

function pageRouteNotice() {
  if (!state.page.readMeta) return ''
  if (state.jobRouteId === null) return '请重新读取页面以核对职位'
  if (state.jobRouteId !== (state.page.jobRouteId ?? '')) return '职位已切换，请重新读取页面'
  return state.page.readNeedsConfirmation ? '上次读取失败，请重新读取页面' : ''
}

function updateJobRoute(jobRouteId) {
  if (typeof jobRouteId !== 'string' || jobRouteId === state.jobRouteId) return
  if (state.jobRouteId !== null && state.readPending) {
    state.readCandidates = []
    state.readPending = false
    state.readError = '职位已切换，请重新读取页面'
  }
  state.jobRouteId = jobRouteId
  renderReadPreview()
}

function updateJdPresentation() {
  const reviewing = !!state.page?.readMeta && !state.readPending && !state.readError && !pageRouteNotice() && $('pageReadDetails').open
  $('jdEditor').classList.toggle('hidden', reviewing)
  $('jdFoot').classList.toggle('hidden', reviewing)
}

function renderReadPreview() {
  refreshTechnicalMatch()
  const meta = state.page?.readMeta
  const notice = state.readError || pageRouteNotice()
  const show = !!meta || state.readPending || !!notice
  $('pageReadPreview').classList.toggle('hidden', !show)
  $('pageReadChoices').classList.toggle('hidden', !state.readPending)
  $('pageReadDetails').classList.toggle('hidden', !meta || state.readPending || !!notice)
  $('pageReadPreview').classList.toggle('read-attention', state.readPending || !!notice)
  $('pageReadMeta').classList.toggle('hidden', !meta || state.readPending || !!notice)
  $('pageReadWarnings').classList.add('hidden')
  updateJdPresentation()
  if (!state.busy) $('btnGenerate').disabled = state.readPending || state.reading
  if (!show) return
  if (state.readPending) {
    $('pageReadSummary').textContent = state.readError || '检测到多个职位区域，请选择要读取的职位。'
    const select = $('pageSourceChoice')
    select.replaceChildren()
    for (const [index, item] of state.readCandidates.entries()) {
      const option = document.createElement('option')
      option.value = item.id
      option.textContent = `${item.title || `职位区域 ${index + 1}`}${item.company ? ` · ${item.company}` : ''} · ${item.chars} 字符`
      select.appendChild(option)
    }
    return
  }
  if (notice) { $('pageReadSummary').textContent = notice; return }
  const changes = [meta.skippedBlocks && `略去 ${meta.skippedBlocks} 处操作或隐藏信息`, meta.removedLines && `过滤 ${meta.removedLines} 行按钮或福利`, meta.omittedLines && `精简 ${meta.omittedLines} 条内容`].filter(Boolean)
  $('pageReadSummary').textContent = state.page.title || '已读取当前职位'
  $('pageReadMeta').textContent = `已读取 · ${meta.keptChars.toLocaleString('zh-CN')} 字符${state.page.company ? ` · ${state.page.company}` : ''}`
  const warnings = meta.warnings || []
  $('pageReadWarnings').replaceChildren(...warnings.map(warning => {
    const item = document.createElement('li')
    item.textContent = warning
    return item
  }))
  $('pageReadWarnings').classList.toggle('hidden', !warnings.length)
  const labels = { duties: '岗位职责', requirements: '任职要求', preferred: '优先条件', background: '业务背景', other: '其他职位信息' }
  $('pageReadSections').innerHTML = Object.entries(labels).filter(([key]) => meta.sections?.[key]?.length).map(([key, label]) => `<section class="read-section"><h3>${label}<span>${meta.sections[key].length} 条</span></h3><ul>${meta.sections[key].map(line => `<li>${esc(line)}</li>`).join('')}</ul></section>`).join('') + `<p class="read-filter-note">原文 ${meta.originalChars} 字符 → 整理后 ${meta.keptChars} 字符。${esc(changes.join('；'))}${changes.length ? '。' : ''}优先保留职责、要求和优先条件；公司背景最多保留约 800 字符。收起分区后可编辑正文。</p>`
}

async function markReadFailed(message) {
  state.readError = message
  if (!state.page.readMeta || state.page.readNeedsConfirmation) return
  state.page = { ...state.page, readNeedsConfirmation: true }
  await persistView()
}

async function readPage(candidateId) {
  if (state.busy || state.reading) return
  const revision = state.jdRevision
  state.reading = true
  renderReadPreview()
  const button = $('btnReadPage')
  const old = button.textContent
  button.disabled = true
  button.textContent = '读取中…'
  try {
    const selection = typeof candidateId === 'string' ? { candidateId, expectedJobRouteId: state.jobRouteId } : {}
    const result = await requestHost('extract-page', selection, 10000)
    if (state.jdRevision !== revision) {
      toast('已保留你刚编辑的 JD；需要页面内容时请重新读取。')
      return
    }
    const route = result.page?.jobRouteId
    if (typeof route === 'string' && state.jobRouteId !== null && route !== state.jobRouteId) {
      toast('职位已切换，请重新读取页面', 'error')
      return
    }
    if (typeof route === 'string') state.jobRouteId = route
    if (result.ok) {
      $('pageReadDetails').open = false
      state.readPending = false
      state.readError = ''
      state.readCandidates = []
      const { jd, candidates, ...page } = result.page
      state.page = page
      setJd(jd, { fromPage: true })
      renderReadPreview()
      persistView()
      $('viewMain').scrollTop = 0
      toast('已读取所选职位并筛选内容，请核对预览')
    } else {
      state.readCandidates = result.page?.candidates || []
      state.readPending = state.readCandidates.length > 0
      const message = result.error || '未找到明确职位详情，请手动粘贴 JD。'
      await markReadFailed(message)
      if (state.jdRevision === revision) toast(message, 'error')
    }
  } catch (error) {
    if (state.jdRevision !== revision) return
    const message = error && error.message ? error.message : '读取失败'
    if (state.page.readMeta) await markReadFailed(message)
    if (state.jdRevision === revision) toast(message, 'error')
  } finally {
    state.reading = false
    button.disabled = false
    button.textContent = old
    renderReadPreview()
  }
}

/* ---------------- 截图识别 ---------------- */

async function shrinkImage(file) {
  let source
  try {
    source = await createImageBitmap(file)
  } catch (error) {
    source = await new Promise((resolve, reject) => {
      const img = new Image()
      const url = URL.createObjectURL(file)
      img.onload = () => {
        URL.revokeObjectURL(url)
        resolve(img)
      }
      img.onerror = () => {
        URL.revokeObjectURL(url)
        reject(new Error('图片无法读取'))
      }
      img.src = url
    })
  }
  const width = source.width || source.naturalWidth
  const height = source.height || source.naturalHeight
  const max = 1800
  const scale = Math.min(1, max / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  if (source.close) source.close()
  return canvas.toDataURL('image/jpeg', 0.88)
}

async function handleScreenshot(file) {
  if (!file) return
  if (!/^image\//.test(file.type || '')) {
    toast('请选择 PNG / JPEG / WebP 截图', 'error')
    return
  }
  if (file.size > 12 * 1024 * 1024) {
    toast('截图超过 12MB，请先压缩或裁剪', 'error')
    return
  }
  if (state.busy) {
    toast('正在生成，稍后再识别截图')
    return
  }

  const settings = state.settings
  if (!settings.baseURL || (!settings.apiKey && !isLocalBase(settings.baseURL))) {
    toast('先配置模型接口，才能识别截图', 'error')
    openSettings()
    return
  }

  let dataUrl
  try {
    dataUrl = await shrinkImage(file)
  } catch (error) {
    toast('图片无法读取，换一张试试', 'error')
    return
  }

  state.shotDataUrl = dataUrl
  $('shotImg').src = dataUrl
  $('shotPreview').classList.remove('hidden')
  $('shotMask').classList.remove('hidden')
  $('shotMaskText').textContent = settings.visionModel ? '识别中…' : '识别中（当前用文本模型，可能不支持图片）'

  const model = settings.visionModel || settings.model
  const usage = startUsage('screenshot')
  let usageStatus = 'failed'
  try {
    const raw = await transcribeImage({
      baseURL: settings.baseURL,
      apiKey: settings.apiKey,
      model,
      dataUrl,
      prompt: TRANSCRIBE_PROMPT,
      enableThinking: settings.fastMode === false ? undefined : false,
      onRequest: usage.request('screenshot'),
    })
    const text = String(raw || '').trim()
    if (!text) throw new Error('图里没有识别到招聘内容，换一张更清晰的截图')
    setJd(text.length > 20000 ? text.slice(0, 20000) : text)
    $('shotMask').classList.add('hidden')
    toast(`截图已识别（${text.length.toLocaleString('zh-CN')} 字），核对后点生成`)
    usageStatus = 'success'
  } catch (error) {
    $('shotMask').classList.add('hidden')
    const message = error && error.message ? error.message : '识别失败'
    const model = settings.visionModel || settings.model
    if (error && error.status === 404) {
      toast(
        `视觉模型「${model}」在该接口下不存在或没有开通（404）。到服务商控制台复制准确的模型 ID 填到「视觉模型」，或点设置里的「拉取模型」挑选；也可以先用「读取页面 / 粘贴文字」。`,
        'error',
      )
    } else if (!settings.visionModel) {
      toast(`${message}。可在设置里填写一个支持图片的「视觉模型」，或点「拉取模型」查看可用 ID。`, 'error')
    } else {
      toast(message, 'error')
    }
  } finally {
    if (!await usage.finish(usageStatus)) toast('截图识别用量保存失败', 'error')
  }
}

/* ---------------- 设置 ---------------- */

async function exportUsage() {
  try {
    const report = await loadUsageReport()
    const blob = new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'jd-agent-usage.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast('已导出本机模型用量')
  } catch {
    toast('本机模型用量导出失败', 'error')
  }
}

function renderSettings() {
  $('setBase').value = state.settings.baseURL || ''
  $('setKey').value = state.settings.apiKey || ''
  $('setModel').value = state.settings.model || ''
  $('setVision').value = state.settings.visionModel || ''
  $('setName').value = state.settings.name || ''
  $('setFast').checked = state.settings.fastMode !== false
  $('setAnchors').checked = state.settings.jdAnchors !== false

  const row = $('presetRow')
  row.innerHTML = ''
  for (const preset of PRESETS) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'preset-chip'
    button.textContent = preset.label
    button.title = preset.note
    button.addEventListener('click', () => {
      $('setBase').value = preset.baseURL
      $('setModel').value = preset.model
      $('setVision').value = preset.visionModel || ''
      toast(`已填入 ${preset.label}，再填上你的 API Key`)
    })
    row.appendChild(button)
  }
  renderResumeInfo()
}

function renderResumeInfo() {
  const resumeInfo = state.resume
    ? `${(state.settings.name || guessName(state.resume.text) || '简历')} · ${state.resume.text.length.toLocaleString('zh-CN')} 字`
    : '未上传简历'
  $('dataResume').textContent = resumeInfo
}

function openSettings() {
  $('workspaceNav').classList.add('hidden')
  $('composeActions').classList.add('hidden')
  $('viewMain').classList.add('hidden')
  $('viewSettings').classList.remove('hidden')
  $('viewSettings').scrollTop = 0
  renderSettings()
}

function closeSettings() {
  $('workspaceNav').classList.remove('hidden')
  $('composeActions').classList.toggle('hidden', state.workspace !== 'compose')
  $('viewSettings').classList.add('hidden')
  $('viewMain').classList.remove('hidden')
}

async function requestOriginPermission(baseURL) {
  if (typeof chrome === 'undefined' || !chrome.permissions || !chrome.permissions.request) return true
  const origin = originPattern(baseURL)
  if (!origin) return true
  try {
    // 直接 request：已授权时会立即返回 true；首次会弹出一次授权气泡。
    // 不要先 await contains，否则会丢掉点击手势，request 会报 "must be called during a user gesture"。
    return await chrome.permissions.request({ origins: [origin] })
  } catch (error) {
    // 手势已丢失（例如自动重试）时放行，让 fetch 自己报 CORS/权限错误。
    return true
  }
}

async function saveSettingsFromForm() {
  const next = currentSettingsFromForm()
  if ((next.baseURL && !next.apiKey && !isLocalBase(next.baseURL)) || (!next.baseURL && next.apiKey)) {
    toast('API 地址和 Key 需要一起填写（本地接口可只填地址）', 'error')
    return
  }
  if (next.baseURL && !next.model) {
    toast('再填一下文本模型名', 'error')
    return
  }
  if (next.baseURL) await requestOriginPermission(next.baseURL)
  state.settings = await saveSettings(next)
  state.style = state.settings.style
  state.variants = state.settings.variants
  renderSegments()
  updateSetupBanner()
  renderSettings()
  closeSettings()
  toast('设置已保存')
}

async function runTest() {
  const next = currentSettingsFromForm()
  if (!next.baseURL || !next.model || (!next.apiKey && !isLocalBase(next.baseURL))) {
    toast('先把 API 地址、模型名填完整（非本地接口还要填 Key）', 'error')
    return
  }
  const button = $('btnTest')
  const old = button.textContent
  button.disabled = true
  button.textContent = '测试中…'
  try {
    await requestOriginPermission(next.baseURL)
    const reply = await testConnection({
      ...next,
      enableThinking: next.fastMode === false ? undefined : false,
    })
    toast(`文本模型连接成功：${reply.slice(0, 30)}`)
  } catch (error) {
    toast(error && error.message ? error.message : '连接失败', 'error')
  } finally {
    button.disabled = false
    button.textContent = old
  }
}

/** 画一张测试图，专门用来验证视觉模型收不收图片。 */
function makeTestImageDataUrl() {
  const canvas = document.createElement('canvas')
  canvas.width = 180
  canvas.height = 110
  const context = canvas.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#111111'
  context.font = 'bold 34px sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText('TEST 123', canvas.width / 2, canvas.height / 2)
  return canvas.toDataURL('image/png')
}

async function runVisionTest() {
  const next = currentSettingsFromForm()
  const model = next.visionModel || next.model
  if (!next.baseURL || !model || (!next.apiKey && !isLocalBase(next.baseURL))) {
    toast('先填好 API 地址、Key 和视觉模型', 'error')
    return
  }
  if (!next.visionModel) {
    toast('还没有填「视觉模型」，现在用文本模型试——多数文本模型不支持图片', 'error')
  }
  const button = $('btnTestVision')
  const old = button.textContent
  button.disabled = true
  button.textContent = '测试中…'
  try {
    await requestOriginPermission(next.baseURL)
    const reply = await testVision({
      baseURL: next.baseURL,
      apiKey: next.apiKey,
      model,
      dataUrl: makeTestImageDataUrl(),
      enableThinking: next.fastMode === false ? undefined : false,
    })
    toast(`视觉模型可用（${model}）：${reply.slice(0, 20)}`)
  } catch (error) {
    const message = error && error.message ? error.message : '视觉模型测试失败'
    if (error && error.status === 404) {
      toast(`视觉模型「${model}」在该接口下不存在或未开通（404）。点「拉取模型」换一个实际可用的视觉模型 ID。`, 'error')
    } else {
      toast(message, 'error')
    }
  } finally {
    button.disabled = false
    button.textContent = old
  }
}

async function loadModelList() {
  const next = currentSettingsFromForm()
  if (!next.baseURL) {
    toast('先填 API 地址，再拉取模型列表', 'error')
    return
  }
  if (!next.apiKey && !isLocalBase(next.baseURL)) {
    toast('拉取模型列表需要先填 API Key', 'error')
    return
  }
  const button = $('btnListModels')
  const old = button.textContent
  button.disabled = true
  button.textContent = '拉取中…'
  try {
    await requestOriginPermission(next.baseURL)
    const models = await listModels({ baseURL: next.baseURL, apiKey: next.apiKey })
    if (models.length === 0) {
      toast('接口没有返回任何模型，直接手动填模型名即可', 'error')
      return
    }
    const datalist = $('modelOptions')
    datalist.innerHTML = ''
    for (const id of models) {
      const option = document.createElement('option')
      option.value = id
      datalist.appendChild(option)
    }
    const visionLike = models.filter((id) => /vl|vision|4v|omni/i.test(id))
    const hint = visionLike.length
      ? `，视觉类 ${visionLike.length} 个（如 ${visionLike.slice(0, 2).join(' / ')}）`
      : ''
    toast(`已获取 ${models.length} 个模型${hint}；点模型输入框下拉选择`)
    $('setVision').focus()
  } catch (error) {
    toast(error && error.message ? error.message : '拉取模型列表失败', 'error')
  } finally {
    button.disabled = false
    button.textContent = old
  }
}

/* ---------------- 生成 ---------------- */

function renderSegments() {
  document.querySelectorAll('#styleGroup button').forEach((button) => {
    button.classList.toggle('active', button.dataset.style === state.style)
    button.setAttribute('aria-pressed', String(button.dataset.style === state.style))
  })
  document.querySelectorAll('#variantGroup button').forEach((button) => {
    button.classList.toggle('active', Number(button.dataset.count) === state.variants)
    button.setAttribute('aria-pressed', String(Number(button.dataset.count) === state.variants))
  })
}

function angleLabels(count) {
  return count === 1 ? ['综合'] : ANGLES.slice(0, count).map((angle) => angle.id)
}

function renderSkeletons(labels = angleLabels(state.variants)) {
  const results = $('results')
  results.innerHTML = ''
  for (const [index, label] of labels.entries()) {
    const card = document.createElement('article')
    card.className = 'result skeleton'
    card.dataset.angle = label
    card.innerHTML = `
      <div class="result-head"><span class="result-number">版本 ${String(index + 1).padStart(2, '0')}</span><span class="badge" data-role="state">生成中…</span></div>
      <p class="result-focus">表达侧重：${esc(label)}</p>
      <div class="greeting">
        <div class="sk-line"></div><div class="sk-line"></div><div class="sk-line short"></div>
      </div>`
    results.appendChild(card)
  }
}

function updateSkeleton(angle, text, kind = '') {
  document.querySelectorAll('.result.skeleton').forEach((card) => {
    if (card.dataset.angle !== angle) return
    const badge = card.querySelector('[data-role="state"]')
    if (badge) {
      badge.textContent = text
      badge.className = `badge ${kind}`.trim()
    }
  })
}

async function ensurePermissionForGeneration() {
  if (!state.settings.baseURL) return true
  return requestOriginPermission(state.settings.baseURL)
}

async function onGenerate() {
  if (state.busy) {
    if (state.abort) state.abort.abort()
    setStatus('正在取消…')
    return
  }
  if (state.readPending) {
    toast('请先选择要读取的职位，或点击「保留当前 JD」', 'error')
    return
  }
  if (state.reading) return

  if (!isModelConfigured()) {
    toast('先配置模型 API，再生成打招呼', 'error')
    openSettings()
    return
  }
  if (!state.resume) {
    toast('请先上传或粘贴自己的简历', 'error')
    $('resumeCard').scrollIntoView({ block: 'nearest' })
    return
  }
  if (!state.jd.trim()) {
    toast('请先粘贴 JD，或上传 JD 截图', 'error')
    $('jdInput').focus()
    return
  }

  const granted = await ensurePermissionForGeneration()
  if (!granted) {
    toast('需要授权访问模型接口域名，才能生成', 'error')
    return
  }

  setBusy(true)
  state.generation = { previous: viewSnapshot(), jd: state.jd, anchors: null, results: [] }
  const previousResults = state.results
  const previousAnchors = state.anchors
  const jdUsed = state.jd
  const cachedAnchors = state.anchors && state.jdAtGeneration && state.jd.trim() === state.jdAtGeneration.trim()
    ? state.anchors
    : null
  state.results = []
  state.anchors = null
  state.abort = new AbortController()
  renderSkeletons()
  showWorkspace('drafts')
  setStatus(
    state.settings.jdAnchors === false
      ? '正在生成，通常需要十几秒…'
      : cachedAnchors
        ? '正在生成（复用上次提炼的 JD 关键词）…'
        : '正在从 JD 中提炼关键词并生成…',
  )
  const startedAt = Date.now()
  const usage = startUsage('generation')
  let usageStatus = 'failed'
  let usageVariants

  try {
    const { variants, failures } = await generateVariants({
      jd: state.jd,
      style: state.style,
      count: state.variants,
      settings: state.settings,
      resumeText: state.resume.text,
      page: state.page,
      signal: state.abort.signal,
      anchors: cachedAnchors,
      onRequest: usage.request,
      onEvent: (event) => {
        if (event.type === 'jd-prepared') toast(`JD 超过上限，已优先保留职责和要求；${event.detail.warnings.join(' ') || '请核对输入。'}`, 'error')
        if (event.type === 'anchors-start') setStatus('正在对照 JD 条件与简历证据，寻找优先匹配优势…')
        if (event.type === 'anchors-done') {
          state.anchors = event.anchors || null
          state.generation.anchors = state.anchors
          const words = event.anchors && Array.isArray(event.anchors.keywords) ? event.anchors.keywords : []
          const avoided = event.anchors && Array.isArray(event.anchors.unsupported) ? event.anchors.unsupported : []
          const prefix = event.cached ? '复用已提炼的 JD 关键词' : 'JD 关键词'
          const preferred = event.anchors?.facts?.filter(fact => fact.required) || []
          const engineering = event.anchors?.engineering?.selected || []
          if (preferred.length) setStatus(`重点匹配：${preferred.map(fact => fact.requirement).join(' / ')} · 正在生成…`)
          else if (engineering.length) setStatus(`岗位工程事实：${engineering.map(fact => fact.label).join(' / ')} · 正在生成…`)
          else if (words.length > 0) setStatus(`${prefix}：${words.join(' / ')} · 正在生成…`)
          else if (avoided.length > 0) setStatus(`正在核对匹配缺口（${avoided.join(' / ')}），如实说明现有证据…`)
          else setStatus('正在生成…')
        }
        if (event.type === 'start' && Array.isArray(event.angles)) renderSkeletons(event.angles)
        if (event.type === 'variant-start') updateSkeleton(event.angle, '生成中…')
        if (event.type === 'variant-retry') updateSkeleton(event.angle, '自检未通过，重写中…', 'warn')
        if (event.type === 'variant-done') {
          state.generation.results.push(event.variant)
          persistView({ updateRecent: true })
          updateSkeleton(event.angle, event.variant.checksPassed ? '已完成' : '待核对', event.variant.checksPassed ? 'ok' : 'warn')
        }
      },
    })
    usageStatus = failures.length ? 'partial' : 'success'
    usageVariants = { generated: variants.length, failed: failures.length, passedChecks: variants.filter(item => item.checksPassed).length }
    state.results = variants
    state.jdAtGeneration = jdUsed
    state.restoredScope = ''
    state.generation = null
    renderResults()
    const saved = await persistView({ updateRecent: true })
    if (!saved) toast('结果已生成，但本机保存失败；请先复制，避免切页丢失', 'error')
    $('viewMain').scrollTop = 0
    const seconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000))
    const failed = variants.filter((item) => !item.checksPassed).length
    if (failures.length > 0) {
      setStatus(`已生成 ${variants.length} / ${variants.length + failures.length} 个版本；${failures.map(item => `${item.angle}：${item.message}`).join('；')} · ${seconds} 秒`, 'error')
    } else if (failed > 0) {
      setStatus(
        `已生成 ${variants.length} 个版本 · ${failed} 个需核对，展开卡片查看 · ${seconds} 秒`,
        'error',
      )
    } else {
      setStatus(`已生成 ${variants.length} 个版本 · ${seconds} 秒`, 'success')
    }
  } catch (error) {
    const message = error && error.message ? error.message : '生成失败'
    state.results = previousResults
    state.anchors = previousAnchors
    state.generation = null
    if (state.abort && state.abort.signal.aborted) {
      setStatus(previousResults.length > 0 ? '已取消生成，保留上次结果' : '已取消生成')
    } else {
      setStatus(message, 'error')
    }
    if (previousResults.length > 0) {
      renderResults()
    } else {
      renderEmptyState()
    }
    persistView()
  } finally {
    if (state.abort?.signal.aborted) usageStatus = 'cancelled'
    const usageSaved = usage.finish(usageStatus, usageVariants)
    state.abort = null
    setBusy(false)
    if (!await usageSaved) toast('本次模型用量保存失败', 'error')
  }
}

function renderEmptyState() {
  updateDraftCount()
  $('results').innerHTML = `
    <div class="empty" id="emptyState">
      <svg viewBox="0 0 96 72" fill="none" aria-hidden="true">
        <rect x="14" y="10" width="52" height="46" rx="7" fill="#e8f8f8" stroke="#bfe9e9" />
        <path d="M25 24h30M25 32h30M25 40h18" stroke="#7ccfcf" stroke-width="3" stroke-linecap="round" />
        <rect x="46" y="30" width="36" height="32" rx="8" fill="#ffffff" stroke="#cfe9e9" />
        <path d="M55 42h18M55 50h12" stroke="#9adcdc" stroke-width="3" stroke-linecap="round" />
        <circle cx="74" cy="56" r="9" fill="#00a6a7" />
        <path d="m70.5 56 2.4 2.4 4.4-4.8" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <p>上传简历、贴入 JD<br />生成一条能直接发出去的开场白</p>
    </div>`
}

function resultNotice() {
  if (!state.results.length) return ''
  if (state.restoredScope === 'global') {
    return '已恢复上次生成的记录（可能对应之前浏览的职位）；重新生成会替换。'
  }
  if (state.jdAtGeneration && state.jd.trim() !== state.jdAtGeneration.trim()) {
    return '这些结果对应修改前的 JD；重新生成会替换。'
  }
  return ''
}

function renderResults() {
  updateDraftCount()
  const results = $('results')
  results.innerHTML = ''
  if (!state.results.length) {
    renderEmptyState()
    return
  }

  const notice = resultNotice()
  if (notice) {
    const banner = document.createElement('div')
    banner.className = 'restore-banner'
    banner.textContent = notice
    results.appendChild(banner)
  }

  const anchorWords = state.anchors && Array.isArray(state.anchors.keywords) ? state.anchors.keywords : []
  const avoidedWords = state.anchors && Array.isArray(state.anchors.unsupported) ? state.anchors.unsupported : []
  const facts = state.anchors?.facts || []
  const engineering = state.anchors?.engineering?.selected || []
  const evidence = document.createElement('details')
  evidence.className = 'evidence-drawer'
  evidence.innerHTML = '<summary>查看匹配依据与技术缺口</summary><p class="evidence-intro">下列内容用于说明草稿依据，请结合原始简历核对。</p>'
  if (engineering.length) {
    const details = document.createElement('details')
    details.className = 'anchor-line'
    const summary = document.createElement('summary')
    summary.textContent = `岗位工程事实 · ${engineering.length} 条`
    details.appendChild(summary)
    const list = document.createElement('ul')
    for (const fact of engineering) {
      const item = document.createElement('li')
      item.textContent = `JD：${fact.requirement} → ${fact.project || '相关经历'} · ${fact.role}：${fact.evidence}`
      list.appendChild(item)
    }
    details.appendChild(list)
    evidence.appendChild(details)
  }
  if (facts.length) {
    const details = document.createElement('details')
    details.className = 'anchor-line'
    const summary = document.createElement('summary')
    summary.textContent = `论文、奖项等匹配事实 · ${facts.length} 条`
    details.appendChild(summary)
    const list = document.createElement('ul')
    for (const fact of facts) {
      const item = document.createElement('li')
      item.textContent = `${fact.kind === 'preferred' ? '优先项' : '条件'}：${fact.requirement} → 简历原文：${fact.evidence}`
      list.appendChild(item)
    }
    details.appendChild(list)
    evidence.appendChild(details)
  }
  if (anchorWords.length > 0 || avoidedWords.length > 0) {
    const line = document.createElement('div')
    line.className = 'anchor-line'
    const parts = []
    parts.push(anchorWords.length > 0
      ? `本版依据的 JD 关键词：${anchorWords.join(' / ')}`
      : facts.length ? '本版优先突出已核对的论文、奖项等个人事实' : '未提炼出直接重合的技术关键词，请核对实际匹配情况')
    if (avoidedWords.length > 0) parts.push(`没有项目依据、不能声称做过：${avoidedWords.join(' / ')}`)
    line.textContent = parts.join('；')
    evidence.appendChild(line)
  }

  state.results.forEach((variant, index) => {
    const card = document.createElement('article')
    card.className = 'result'
    card.dataset.index = String(index)

    const head = document.createElement('div')
    head.className = 'result-head'
    head.innerHTML = `
      <span class="result-number">版本 ${String(index + 1).padStart(2, '0')}</span>
      <span class="badge ${variant.checksPassed ? 'ok' : 'warn'}">${variant.checksPassed ? '规则检查通过' : '需核对'}</span>
      <button class="mini" type="button" aria-label="复制版本 ${index + 1}" data-action="copy" data-index="${index}">复制</button>`
    const focus = document.createElement('p')
    focus.className = 'result-focus'
    focus.textContent = `表达侧重：${variant.angle || '综合'}`

    const greeting = document.createElement('p')
    greeting.className = 'greeting'
    greeting.textContent = variant.greeting

    const foot = document.createElement('div')
    foot.className = 'result-foot'
    const count = document.createElement('span')
    count.className = 'muted'
    count.textContent = `${variant.greeting.length} 字 · ${hanziCount(variant.greeting)} 汉字`
    const actions = document.createElement('div')
    actions.className = 'foot-actions'
    actions.innerHTML = `<button class="mini ghost" type="button" aria-label="将版本 ${index + 1} 填入聊天框" data-action="fill" data-index="${index}">填入聊天框</button>`
    foot.appendChild(count)
    foot.appendChild(actions)

    card.appendChild(head)
    card.appendChild(focus)
    card.appendChild(greeting)
    card.appendChild(foot)

    if (!variant.checksPassed && Array.isArray(variant.issues) && variant.issues.length) {
      const issues = document.createElement('details')
      issues.className = 'issues'
      issues.innerHTML = `<summary>需核对 ${variant.issues.length} 项 · 查看原因</summary><ul>${variant.issues.map((issue) => `<li>${esc(issue)}</li>`).join('')}</ul>`
      card.appendChild(issues)
    }

    results.appendChild(card)
  })
  if (engineering.length || facts.length || anchorWords.length || avoidedWords.length) results.appendChild(evidence)
}

/* ---------------- 复制 / 填入 ---------------- */

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch (error) {
    /* 退回 execCommand */
  }
  const area = document.createElement('textarea')
  area.value = text
  area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;'
  document.body.appendChild(area)
  area.focus()
  area.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch (error) {
    ok = false
  }
  area.remove()
  return ok
}

function requestHost(type, payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (window.parent === window) {
      reject(new Error('请从 BOSS 直聘页面打开这个面板'))
      return
    }
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    let timer = 0
    const onMessage = (event) => {
      const data = event.data
      if (event.source !== window.parent || !data || data.source !== 'jd-agent-host' || data.requestId !== requestId) return
      window.clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      resolve(data)
    }
    window.addEventListener('message', onMessage)
    timer = window.setTimeout(() => {
      window.removeEventListener('message', onMessage)
      reject(new Error('页面没有响应，请刷新后重试'))
    }, timeoutMs || 5000)
    window.parent.postMessage({ source: 'jd-agent-panel', type, requestId, ...payload }, '*')
  })
}

async function fillChat(text, button) {
  button.disabled = true
  const old = button.textContent
  button.textContent = '填入中…'
  try {
    const result = await requestHost('fill-chat', { text }, 4000)
    if (result.ok) toast('已填入聊天输入框，检查后发送')
    else toast(result.error || '没有找到聊天输入框，请复制后手动粘贴', 'error')
  } catch (error) {
    toast(`${error.message || '填入失败'}，可先复制再粘贴`, 'error')
  } finally {
    button.disabled = false
    button.textContent = old
  }
}

function closePanel() {
  if (window.parent !== window) {
    window.parent.postMessage({ source: 'jd-agent-panel', type: 'close' }, '*')
  } else {
    window.close()
  }
}

/* ---------------- 事件 ---------------- */

function bind() {
  $('btnCompose').addEventListener('click', () => showWorkspace('compose'))
  $('btnDrafts').addEventListener('click', () => showWorkspace('drafts'))
  $('btnCancelGeneration').addEventListener('click', onGenerate)
  $('pageReadDetails').addEventListener('toggle', () => {
    updateJdPresentation()
    if ($('pageReadDetails').open) $('pageReadPreview').scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
  $('btnClose').addEventListener('click', closePanel)
  $('btnSettings').addEventListener('click', openSettings)
  $('btnBack').addEventListener('click', closeSettings)
  $('setupBanner').addEventListener('click', openSettings)

  $('fileResume').addEventListener('change', async (event) => {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (file) await importResumeFile(file)
  })

  $('fileShot').addEventListener('change', async (event) => {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (file) await handleScreenshot(file)
  })

  $('btnShot').addEventListener('click', () => $('fileShot').click())
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || event.data?.source !== 'jd-agent-host' || event.data?.type !== 'job-route' || event.data.requestId) return
    updateJobRoute(event.data.jobRouteId)
  })
  $('btnReadPage').addEventListener('click', readPage)
  $('btnUsePageSource').addEventListener('click', () => readPage($('pageSourceChoice').value))
  $('btnKeepCurrentJd').addEventListener('click', () => {
    state.readPending = false
    state.readError = ''
    state.readCandidates = []
    renderReadPreview()
  })
  $('btnClearJd').addEventListener('click', () => {
    window.clearTimeout(saveJdTimer)
    setJd('')
    state.results = []
    state.jdAtGeneration = ''
    state.restoredScope = ''
    state.anchors = null
    state.shotDataUrl = ''
    $('shotPreview').classList.add('hidden')
    $('shotImg').removeAttribute('src')
    renderEmptyState()
    clearSavedView().catch(() => {})
    $('jdInput').focus()
  })
  $('btnShotClear').addEventListener('click', () => {
    state.shotDataUrl = ''
    $('shotPreview').classList.add('hidden')
    $('shotImg').removeAttribute('src')
  })

  $('resumeCard').addEventListener('click', async (event) => {
    const target = event.target.closest('[data-action]')
    if (!target) return
    const action = target.dataset.action
    if (action === 'pick-resume') $('fileResume').click()
    else if (action === 'edit-resume') {
      state.resumeEditing = true
      renderResume()
      const input = $('resumeInput')
      if (input) input.focus()
    } else if (action === 'cancel-resume') {
      state.resumeEditing = false
      renderResume()
    } else if (action === 'save-resume') {
      await saveResumeText()
    }
  })

  $('jdInput').addEventListener('input', (event) => {
    state.jdRevision++
    clearPageRead()
    state.jd = event.target.value
    updateJdCount()
    scheduleSaveJd()
  })

  $('jdCard').addEventListener('dragover', (event) => {
    event.preventDefault()
    $('dropHint').classList.remove('hidden')
  })
  $('jdCard').addEventListener('dragleave', (event) => {
    if (event.target === $('jdCard')) $('dropHint').classList.add('hidden')
  })
  $('jdCard').addEventListener('drop', async (event) => {
    event.preventDefault()
    $('dropHint').classList.add('hidden')
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
    if (!file) return
    if (/^image\//.test(file.type || '')) await handleScreenshot(file)
    else toast('JD 请粘贴文字或上传截图', 'error')
  })

  document.addEventListener('paste', async (event) => {
    if ($('matchExampleDialog').open) return
    const items = event.clipboardData && event.clipboardData.items
    if (!items) return
    for (const item of items) {
      if (item.type && item.type.indexOf('image/') === 0) {
        event.preventDefault()
        const file = item.getAsFile()
        if (file) await handleScreenshot(file)
        return
      }
    }
  })

  $('styleGroup').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-style]')
    if (!button) return
    state.style = button.dataset.style
    renderSegments()
    saveSettings({ ...state.settings, style: state.style, variants: state.variants }).then((saved) => {
      state.settings = saved
    })
  })

  $('variantGroup').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-count]')
    if (!button) return
    state.variants = Number(button.dataset.count)
    renderSegments()
    saveSettings({ ...state.settings, style: state.style, variants: state.variants }).then((saved) => {
      state.settings = saved
    })
  })

  $('btnGenerate').addEventListener('click', onGenerate)

  $('results').addEventListener('click', async (event) => {
    const target = event.target.closest('[data-action]')
    if (!target) return
    const index = Number(target.dataset.index)
    const variant = state.results[index]
    if (!variant) return
    if (target.dataset.action === 'copy') {
      const ok = await copyText(variant.greeting)
      if (!ok) {
        toast('复制失败，请手动选中文字复制', 'error')
        return
      }
      const old = target.textContent
      target.textContent = '已复制'
      target.classList.add('ghost')
      window.setTimeout(() => {
        target.textContent = old
        target.classList.remove('ghost')
      }, 1500)
      toast('已复制，去 BOSS 直聘粘贴发送')
    } else if (target.dataset.action === 'fill') {
      await fillChat(variant.greeting, target)
    }
  })

  $('btnTest').addEventListener('click', runTest)
  $('btnTestVision').addEventListener('click', runVisionTest)
  $('btnListModels').addEventListener('click', loadModelList)
  $('btnSaveSettings').addEventListener('click', saveSettingsFromForm)
  $('btnExportUsage').addEventListener('click', exportUsage)
  $('btnEye').addEventListener('click', () => {
    const input = $('setKey')
    const showing = input.type === 'text'
    input.type = showing ? 'password' : 'text'
    $('btnEye').textContent = showing ? '显示' : '隐藏'
  })

  $('btnClearResume').addEventListener('click', async () => {
    if (!window.confirm('清除已保存的简历？')) return
    await clearResume()
    state.resume = null
    state.resumeEditing = false
    renderResume()
    renderSettings()
    toast('简历已清除')
  })

  $('btnClearAll').addEventListener('click', async () => {
    if (!window.confirm('清除简历、API Key 和所有本地数据？')) return
    await clearAll()
    window.clearTimeout(saveJdTimer)
    await clearSavedView({ all: true })
    const clearedUsage = await clearUsageHistory().then(() => true, () => false)
    state.settings = await loadSettings()
    state.style = state.settings.style
    state.variants = state.settings.variants
    state.resume = null
    state.jd = ''
    state.results = []
    state.jdAtGeneration = ''
    state.restoredScope = ''
    state.anchors = null
    state.resumeEditing = false
    setJd('', { save: false })
    renderResume()
    renderSettings()
    renderSegments()
    renderEmptyState()
    updateSetupBanner()
    toast(clearedUsage ? '本地数据已清除' : '模型用量记录清除失败，请重试', clearedUsage ? '' : 'error')
  })

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || $('matchExampleDialog').open) return
    if (!$('viewSettings').classList.contains('hidden')) {
      closeSettings()
    } else {
      closePanel()
    }
  })

  // 防止把文件拖到面板其他位置时浏览器直接打开文件。
  window.addEventListener('dragover', (event) => event.preventDefault())
  window.addEventListener('drop', (event) => event.preventDefault())
  // Input debounce must not drop the current JD when navigation tears down the iframe.
  window.addEventListener('pagehide', () => { persistView() })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persistView()
  })
}

// 让首次打开时的空状态始终存在。
if (!$('results').children.length) renderEmptyState()
