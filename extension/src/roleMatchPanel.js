import { analyzeRoleMatch, createRoleResumeIndex, prepareRoleMatch } from './core/roleMatch.js'
import { startUsage } from './core/usageStore.js'
import { createRoleSemanticSearch } from './roleSemanticSearch.js'

const groups = { gate: '明确门槛', duties: '核心职责', requirements: '一般要求', other: '其他 JD 条目', preferred: '加分项' }
const statuses = { direct: '有直接依据', transferable: '经验可迁移', partial: '部分支持', missing: '简历未体现', unverified: '待确认', unmet: '明确不符' }
const recommendations = {
  priority: '建议优先投递',
  apply: '可以投，突出已有经历',
  confirm: '先确认，再决定',
  lower: '暂不优先',
}

function element(tag, text, className) {
  const node = document.createElement(tag)
  node.textContent = text
  if (className) node.className = className
  return node
}

function recommendationText({ code, criterion, strength }, limited) {
  const lines = []
  if (criterion) {
    const labels = criterion.group === 'gate' ? (criterion.status === 'unmet' ? '明确不符的门槛' : '先向招聘方确认的门槛') : '重点核对或补充'
    lines.push(`${labels}：${criterion.text}`)
  } else if (code === 'confirm') {
    lines.push(limited ? '资料范围有限，先补齐 JD 或简历，再决定。' : '现有证据不足，先核对重点职责或补充对应项目。')
  } else if (code === 'lower') {
    lines.push('现有简历对核心职责的支持较少，可以优先看更贴合的岗位。')
  }
  if (strength && code !== 'lower') lines.push(`开场白可突出：${strength.evidence[0]?.text || strength.text}`)
  return lines
}

export function mountRoleMatch({ card, getInput, getSettings, requestPermission }) {
  const button = card.querySelector('#btnRoleMatch')
  const reviewButton = card.querySelector('#btnRoleReview')
  const status = card.querySelector('[role="status"]')
  const result = card.querySelector('.role-match-result')
  const semanticSearch = createRoleSemanticSearch()
  const recent = new Map()
  let current, controller, latest, resumeIndex, indexedResume

  function updateButton() {
    button.textContent = controller ? '取消分析' : '分析岗位匹配'
    card.classList.toggle('is-running', !!controller)
    button.disabled = !controller && (!current.jd.trim() || !current.resume.trim() || !!current.pending)
    reviewButton.hidden = !latest?.report.canReview || !getSettings()
    reviewButton.disabled = !!controller
  }

  function refresh() {
    const input = getInput()
    if (current && Object.keys(input).every(key => input[key] === current[key])) return
    if (controller) controller.abort()
    if (!input.resume.trim()) {
      recent.clear()
      resumeIndex = indexedResume = null
    }
    controller = latest = null
    current = input
    result.replaceChildren()
    updateButton()
    status.textContent = input.pending
      || (!input.jd.trim() || !input.resume.trim() ? '请先在「填写资料」添加简历和 JD。' : '')
  }

  function render(report) {
    const { rows, omitted, truncated, partialResume, unclassified, metrics, recommendation } = report
    const fragment = document.createDocumentFragment()
    const overview = element('div', '', 'match-overview')
    overview.dataset.recommendation = recommendation.code
    const header = element('div', '', 'match-overview-head')
    header.append(element('span', '证据匹配分', 'match-overview-label'),
      element('h3', recommendations[recommendation.code], 'role-recommendation'))
    overview.append(header)
    const scoreLine = element('p', '', 'match-score-line')
    const score = element('strong', metrics.score === null ? '暂无可用评分' : String(metrics.score), 'tech-match-score')
    if (metrics.score === null) score.classList.add('score-unavailable')
    else score.append(element('span', '/100', 'match-score-denominator'))
    scoreLine.append(score)
    overview.append(scoreLine)
    if (metrics.score !== null) {
      const meter = element('div', '', 'match-meter')
      meter.setAttribute('aria-hidden', 'true')
      const fill = element('span', '', 'match-meter-fill')
      fill.style.setProperty('--fill', `${metrics.score}%`)
      meter.append(fill)
      overview.append(meter)
    }
    const coreCount = metrics.core.total ? ` · 核心职责直接支持 ${metrics.core.direct}/${metrics.core.total}` : ''
    if (metrics.total) overview.append(element('p', `已核对 ${metrics.resolved}/${metrics.total} 个计分项${coreCount}`, 'match-counts'))
    for (const line of recommendationText(recommendation, truncated || partialResume || unclassified || omitted)) {
      overview.append(element('p', line, 'role-advice'))
    }
    fragment.append(overview)
    for (const [group, label] of Object.entries(groups)) {
      const items = rows.filter(row => row.group === group)
      if (!items.length) continue
      const direct = items.filter(row => row.status === 'direct').length
      const details = document.createElement('details')
      details.open = group === (rows.some(row => row.group === 'gate') ? 'gate' : rows[0].group)
      details.append(element('summary', `${label} · ${direct}/${items.length} 项有直接依据`))
      const list = document.createElement('ul')
      for (const item of items) {
        const entry = element('li', '')
        entry.append(element('strong', statuses[item.status], `match-status-label ${item.status}`), element('p', item.text))
        for (const evidence of item.evidence.slice(0, 4)) {
          if (evidence.project) entry.append(element('p', evidence.project, 'muted'))
          entry.append(element('blockquote', evidence.text, 'tech-match-quote'))
        }
        list.append(entry)
      }
      details.append(list)
      fragment.append(details)
    }
    const scope = document.createElement('details')
    scope.append(element('summary', '评分与用量说明'))
    scope.append(element('p', '核心职责占 70%，一般要求占 30%。只有一组时按该组计算。直接支持、可迁移和部分支持分别计 1、0.6 和 0.3。按 5 分档显示，门槛和加分项单列。', 'muted'))
    const limits = [
      omitted && `另有 ${omitted} 项超出分析上限。`,
      truncated && 'JD 有截断。',
      partialResume && '简历仅核对了部分内容。',
      unclassified && 'JD 缺少明确分区，暂缓评分。',
      report.semantic ? '已使用本地语义与关键词检索。' : '已使用本地关键词与别名检索。',
      report.modelUsed ? '本轮向文本模型发送了限定的候选证据。' : '本轮未调用文本模型。',
    ].filter(Boolean).join('')
    scope.append(element('p', limits, 'muted'))
    result.replaceChildren(fragment, scope)
  }

  async function run(extra = false) {
    if (controller) {
      controller.abort()
      controller = null
      status.textContent = '已取消分析'
      updateButton()
      return
    }

    const settings = getSettings()
    if (extra && (!settings || !latest?.report.canReview)) return
    const input = current
    // Keep a small in-memory cache. Credentials and analyses are never persisted by this panel.
    const key = JSON.stringify([input.jd, input.resume, input.truncated, settings?.baseURL, settings?.model, settings?.fastMode])
    const cached = recent.get(key)
    if (!extra && cached) {
      latest = cached
      render(cached.report)
      status.textContent = '已复用本页结果，未重复调用模型。'
      updateButton()
      return
    }
    if (extra && !cached) return

    const active = new AbortController()
    controller = active
    updateButton()
    status.textContent = extra ? '正在复核其他候选证据…' : '正在核对岗位与简历…'
    let usage, denied = false, outcome = 'error'
    try {
      if (indexedResume !== input.resume) {
        resumeIndex = createRoleResumeIndex(input.resume)
        indexedResume = input.resume
      }
      const prepared = cached?.prepared || prepareRoleMatch({ ...input, resumeIndex })
      const semantic = cached?.semantic ?? await semanticSearch(prepared, active.signal)
      if (active.signal.aborted) return
      const report = await analyzeRoleMatch({ prepared, previous: extra ? cached.report : undefined, semantic,
        settings, signal: active.signal,
        beforeReview: async () => {
          const granted = await requestPermission(settings.baseURL)
          if (active.signal.aborted || !granted) {
            denied = !granted
            return false
          }
          usage = startUsage('role-match')
          return { onRequest: usage.request('role-match') }
        },
      })
      if (active.signal.aborted) return
      latest = { report, prepared, semantic }
      recent.set(key, latest)
      if (recent.size > 4) recent.delete(recent.keys().next().value)
      render(report)
      status.textContent = denied ? '模型域名未授权，已显示本地结果。'
        : report.reviewFailed ? '模型复核未完成，已保留本地证据。'
          : !settings && report.canReview ? '配置文本模型后，可复核待确认项。' : ''
      outcome = report.reviewFailed ? 'error' : 'success'
    } catch (error) {
      if (!active.signal.aborted) status.textContent = error.message || '岗位分析暂时不可用，请重试'
    } finally {
      await usage?.finish(active.signal.aborted ? 'cancelled' : outcome)
      if (controller === active) {
        controller = null
        updateButton()
      }
    }
  }

  button.addEventListener('click', () => run())
  reviewButton.addEventListener('click', () => run(true))
  window.addEventListener('pagehide', () => controller?.abort())
  refresh()
  return refresh
}
