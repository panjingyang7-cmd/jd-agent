/** Extract only visible job scopes; ambiguity is returned to the panel instead of guessed. */
import { MAX_JD_CHARS, prepareJd } from './jd.js'

const BODY = '.job-sec-text, .job-detail-section, .job-intro-container, .chat-job-detail'
const SCOPE = '.job-detail-box, .job-detail-container, .job-detail, .job-intro-container, .chat-job-detail, [role="dialog"], article'
const TITLE = '.job-banner h1, h1.name, .job-title, .job-name, [data-job-title]'
const COMPANY = '.job-banner .company-info a, .company-info a, .company-name, .sider-company .name'
// The current detail can itself live inside the site's recommendation workspace.
// Exclude recommendation lists/cards, never every descendant of a "recommend" ancestor.
const RECOMMENDATIONS = '.recommend,.recommend-list,.recommend-job-list,.job-recommend-list,.recommend-job-card,.job-recommend-card,.similar-jobs,.related-jobs,aside[class*="recommend"],aside[class*="similar"],aside[class*="related-job"]'
const SKIP_CONTEXT = '#jd-agent-host,' + RECOMMENDATIONS + ',.job-card-wrapper,.job-card-body,.message-list,.chat-history,.conversation-list,.chat-messages'
const EXCLUDE = 'script,style,noscript,iframe,textarea,input,select,button,nav,footer,svg,[role="button"],' + SKIP_CONTEXT
const MAX_SCAN_CHARS = 200000
const hasJobHeading = text => /岗位职责|工作职责|职位描述|工作内容|任职要求|任职资格|岗位要求|我们希望你|responsibilities|qualifications/i.test(text)

export function isVisible(element) {
  if (!element || (!element.getClientRects().length && element.ownerDocument.defaultView.getComputedStyle(element).display !== 'contents')) return false
  for (let node = element; node?.nodeType === 1; node = node.parentElement) {
    const style = node.ownerDocument.defaultView.getComputedStyle(node)
    if (node.hidden || node.getAttribute('aria-hidden') === 'true' || node.hasAttribute('inert') || style.display === 'none' || /hidden|collapse/.test(style.visibility) || style.opacity === '0') return false
  }
  return true
}

function scopedText(root, limit = MAX_SCAN_CHARS) {
  let count = 0, scanned = 0, clipped = false, skippedBlocks = 0
  const out = []
  function visit(node) {
    if (++scanned > 30000 || count >= limit) { clipped = true; return }
    if (node.nodeType === 3) {
      const value = node.textContent.replace(/[\t ]+/g, ' ')
      const text = value.slice(0, limit - count)
      if (text.length < value.length) clipped = true
      out.push(text); count += text.length
      return
    }
    if (node.nodeType !== 1) return
    if (node !== root && (node.matches(EXCLUDE) || !isVisible(node))) { skippedBlocks++; return }
    const block = /^(DIV|P|LI|UL|OL|SECTION|ARTICLE|H[1-6]|DT|DD|TR|BR)$/.test(node.tagName)
    if (block) out.push('\n')
    for (const child of node.childNodes) visit(child)
    if (block) out.push('\n')
  }
  visit(root)
  return { text: out.join('').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), clipped, skippedBlocks }
}
function first(root, selector) {
  for (const part of selector.split(',')) for (const element of root.querySelectorAll(part)) {
    if (isVisible(element) && !element.closest(SKIP_CONTEXT)) return element.innerText.trim().replace(/\s+/g, ' ').slice(0, 120)
  }
  return ''
}
function scopeFor(element) {
  const known = element.closest(SCOPE)
  if (known && [...known.querySelectorAll(TITLE)].some(isVisible)) return known
  let scope = known || element
  for (let parent = scope.parentElement, i = 0; parent && !/^(BODY|HTML)$/.test(parent.tagName) && i < 5; parent = parent.parentElement, i++) {
    const titles = [...parent.querySelectorAll(TITLE)].filter(node => isVisible(node) && !node.closest(SKIP_CONTEXT))
    if (titles.length > 1 || jobIds(parent).length > 1) break
    if (titles.length === 1) { scope = parent; break }
  }
  return scope
}
function jobIds(root) {
  const values = new Set()
  for (const node of [root, ...root.querySelectorAll('[data-jobid],[data-job-id],a[href*="/job_detail/"]')]) {
    if (node !== root && (!isVisible(node) || node.closest(SKIP_CONTEXT))) continue
    const id = node.getAttribute('data-jobid') || node.getAttribute('data-job-id') || node.getAttribute('href')?.match(/\/job_detail\/([^/?#.]+)/)?.[1]
    if (id) values.add(id)
  }
  return [...values]
}
function fingerprint(text) {
  let value = 2166136261
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619)
  return (value >>> 0).toString(16)
}

export function extractJobPage(doc, { candidateId } = {}) {
  const url = new URL(doc.location.href)
  const currentJobId = url.pathname.match(/\/job_detail\/([^/.]+)/)?.[1] || url.searchParams.get('jobId') || url.searchParams.get('jobid') || ''
  const visibleNodes = [...doc.querySelectorAll(BODY)].filter(node => isVisible(node) && !node.closest(SKIP_CONTEXT))
  const leaves = visibleNodes.filter(node => !visibleNodes.some(other => other !== node && node.contains(other)))
  let scopes = [...new Set(leaves.map(scopeFor))]
  if (!scopes.length) scopes = [...doc.querySelectorAll('.job-detail-box,.job-detail-container,.job-detail,article,section,main')].slice(0, 400)
    .filter(node => isVisible(node) && !node.closest(SKIP_CONTEXT) && hasJobHeading(node.innerText) && jobIds(node).length <= 1 && [...node.querySelectorAll(TITLE)].filter(item => isVisible(item) && !item.closest(SKIP_CONTEXT)).length <= 1)
    .filter((node, _, all) => !all.some(other => other !== node && node.contains(other) && hasJobHeading(other.innerText)))
  const candidates = []
  let incompleteScopes = scopes.length > 30
  for (const scope of scopes.slice(0, 30)) {
    if (!isVisible(scope) || jobIds(scope).length > 1) continue
    const bodies = leaves.filter(node => scope.contains(node))
    const read = []
    let remaining = MAX_SCAN_CHARS
    for (const body of bodies.length ? bodies : [scope]) {
      if (remaining <= 0) { read[read.length - 1].clipped = true; break }
      const item = scopedText(body, remaining)
      read.push(item)
      remaining -= item.text.length + 2
    }
    const combined = read.map(item => item.text).join('\n\n')
    const raw = combined.slice(0, MAX_SCAN_CHARS)
    const scanClipped = combined.length > MAX_SCAN_CHARS || read.some(item => item.clipped)
    incompleteScopes ||= scanClipped
    if (raw.length < 30 || (!hasJobHeading(raw) && (!bodies.length || !/负责|熟悉|经验|学历|要求|开发|设计|experience|develop/i.test(raw)))) continue
    const title = first(scope, TITLE) || first(scope, 'h1') || (currentJobId ? doc.title.replace(/[-_｜|].*$/, '').trim().slice(0, 120) : '')
    const company = first(scope, COMPANY)
    const prepared = prepareJd(raw, { cleanNoise: true, title, company })
    if (!prepared.text || !Object.values(prepared.sections).some(lines => lines.length)) continue
    const identity = jobIds(scope)
    const technicalJdTruncated = raw.length > MAX_JD_CHARS || scanClipped
    const technicalJd = technicalJdTruncated ? raw.slice(0, Math.max(0, raw.lastIndexOf('\n', MAX_JD_CHARS - 1))) : raw
    const item = { id: fingerprint(`${title}\0${company}\0${raw}`), title, company, jd: prepared.text, technicalJd, technicalJdTruncated,
      readMeta: { ...prepared, text: undefined, scanClipped, skippedBlocks: read.reduce((sum, item) => sum + item.skippedBlocks, 0), source: bodies.length ? '职位描述区域' : '含职责/要求的局部区域' },
      urlMatch: !!currentJobId && identity.includes(currentJobId),
      active: !!scope.closest('[aria-selected="true"],[data-active="true"],.job-detail.active,.job-detail-box.active,.job-detail-container.active'),
      dialog: !!scope.closest('[role="dialog"],.job-detail-dialog,.job-detail-modal') }
    if (item.readMeta.scanClipped) item.readMeta.warnings.push('局部页面内容过长，扫描已达上限，请核对末尾要求。')
    if (!candidates.some(existing => existing.id === item.id)) candidates.push(item)
  }
  let selected = candidateId ? candidates.find(item => item.id === candidateId) : candidates.length === 1 && !incompleteScopes ? candidates[0] : null
  if (!selected && !candidateId && !incompleteScopes) for (const key of ['dialog', 'urlMatch', 'active']) {
    const matches = candidates.filter(item => item[key])
    if (matches.length === 1) { selected = matches[0]; break }
  }
  const choices = candidates.map(({ id, title, company, readMeta }) => ({ id, title, company, chars: readMeta.originalChars }))
  if (!selected) return { jd: '', title: '', company: '', candidates: choices,
    error: candidateId ? '职位内容已变化，请重新读取后选择。' : incompleteScopes ? '部分职位内容超过扫描上限，请选择并核对预览，或手动粘贴完整职责和要求。' : choices.length ? '检测到多个职位区域，请选择要读取的职位。' : '未找到明确的当前职位详情，请先打开职位详情，或手动粘贴 JD。' }
  const { id, title, company, jd, technicalJd, technicalJdTruncated, readMeta } = selected
  return { candidateId: id, title, company, jd, technicalJd, technicalJdTruncated, readMeta, candidates: choices }
}
