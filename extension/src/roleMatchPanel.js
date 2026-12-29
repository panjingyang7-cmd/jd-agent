import { analyzeRoleMatch, scoreRoleRows } from './core/roleMatch.js'
import { startUsage } from './core/usageStore.js'

const groups = { requirements: '任职要求', duties: '岗位职责', preferred: '加分项', other: 'JD 条目' }
const statuses = { direct: '有直接依据', related: '部分支持', missing: '简历未体现', unverified: '待核对' }

function element(tag, text, className) {
  const node = document.createElement(tag)
  node.textContent = text
  if (className) node.className = className
  return node
}

export function mountRoleMatch({ card, getInput, getSettings, requestPermission }) {
  const button = card.querySelector('button')
  const status = card.querySelector('[role="status"]')
  const result = card.querySelector('.role-match-result')
  let current, controller

  function updateButton() {
    button.textContent = controller ? '取消分析' : '分析岗位匹配'
    button.disabled = !controller && (!current.jd.trim() || !current.resume.trim() || !!current.pending)
  }

  function refresh() {
    const input = getInput()
    if (current && Object.keys(input).every(key => input[key] === current[key])) return
    if (controller) controller.abort()
    controller = null
    current = input
    result.replaceChildren()
    updateButton()
    status.textContent = input.pending
      || (!input.jd.trim() || !input.resume.trim() ? '请先在「填写资料」添加简历和 JD。' : '')
  }

  function render({ rows, omitted, truncated, partialResume }) {
    const fragment = document.createDocumentFragment()
    const { score, direct, related, unverified, total } = scoreRoleRows(rows)
    const limited = omitted || truncated || partialResume || unverified
    const overview = element('div', '', 'match-overview')
    const scoreLine = element('p', '', 'match-score-line')
    scoreLine.append(element('strong', score === null ? '暂无评分' : `${score}/100`, 'tech-match-score'))
    if (limited) scoreLine.append(element('span', '部分范围', 'badge warn'))
    overview.append(scoreLine)
    const missing = total - direct - related - unverified
    if (total) overview.append(element('p', `直接依据 ${direct} · 部分支持 ${related} · 未体现 ${missing} · 待核对 ${unverified}`, 'match-counts'))
    fragment.append(overview)
    for (const [group, label] of Object.entries(groups)) {
      const items = rows.filter(row => row.group === group)
      if (!items.length) continue
      const direct = items.filter(row => row.status === 'direct').length
      const details = document.createElement('details')
      details.open = group === 'requirements' || group === 'other' || !rows.some(row => row.group === 'requirements')
      details.append(element('summary', `${label} · ${direct}/${items.length} 项有直接依据`))
      const list = document.createElement('ul')
      for (const item of items) {
        const entry = element('li', '')
        entry.append(element('strong', statuses[item.status], `match-status-label ${item.status}`), element('p', item.text))
        if (item.evidence) entry.append(element('blockquote', item.evidence, 'tech-match-quote'))
        list.append(entry)
      }
      details.append(list)
      fragment.append(details)
    }
    const scope = document.createElement('details')
    scope.append(element('summary', '评分说明'))
    scope.append(element('p', '直接依据计 1 分，部分支持计 0.5 分，其余计 0 分。加分项单列。', 'muted'))
    const limits = [
      omitted && `另有 ${omitted} 条超出分析上限。`,
      truncated && 'JD 有截断。',
      partialResume && '简历仅分析了部分内容。',
    ].filter(Boolean).join('')
    if (limits) scope.append(element('p', limits, 'muted'))
    result.replaceChildren(fragment, scope)
  }

  button.addEventListener('click', async () => {
    if (controller) {
      controller.abort()
      controller = null
      status.textContent = '已取消分析'
      updateButton()
      return
    }
    const settings = getSettings()
    if (!settings) {
      status.textContent = '请先在设置中保存文本模型配置。'
      return
    }
    const input = current
    const run = new AbortController()
    controller = run
    updateButton()
    status.textContent = '正在分析当前岗位与简历…'
    let usage
    let outcome = 'error'
    try {
      const granted = await requestPermission(settings.baseURL)
      if (run.signal.aborted) return
      if (!granted) throw new Error('需要授权扩展访问模型接口域名。')
      usage = startUsage('role-match')
      const report = await analyzeRoleMatch({ ...input, settings, signal: run.signal, onRequest: usage.request('role-match') })
      if (run.signal.aborted) return
      render(report)
      status.textContent = ''
      outcome = 'success'
    } catch (error) {
      if (!run.signal.aborted) status.textContent = error.message || '岗位分析暂时不可用，请重试'
    } finally {
      await usage?.finish(run.signal.aborted ? 'cancelled' : outcome)
      if (controller === run) {
        controller = null
        updateButton()
      }
    }
  })
  window.addEventListener('pagehide', () => controller?.abort())
  refresh()
  return refresh
}
