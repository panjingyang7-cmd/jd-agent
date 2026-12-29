import { extractEngineeringFacts } from './core/engineering.js'
import { assessTechnicalMatch } from './core/technicalMatch.js'
import { parseTechnicalRequirements } from './core/technicalRequirements.js'
import { evidenceQuery, keywordCandidates, matchCriterionLines } from './core/technicalRetrieval.js'

const MAX_RESUME_CHARS = 60000
const MAX_MODEL_FACTS = 64
const MAX_MODEL_QUERIES = 48

const statuses = { direct: '已满足', partial: '部分支持', missing: '未体现', unmet: '明确不满足', unverified: '无法核对' }
const reasons = {
  'knowledge-supported': '原文直接支持这项技能',
  'project-supported': '原文有对应技术、项目动作和本人角色',
  'production-supported': '原文有本人在生产环境的实际操作',
  'depth-or-action-gap': '原文有同项技术，要求的深度、动作或条件证据不足',
  'explicit-denial': '原文明示缺少这项经历或技能',
  'denial-only': '原文存在否定表述，需核对具体范围',
  'no-matching-excerpt': '候选原文中未找到对应技术证据',
  'conflicting-evidence': '原文同时存在支持与否定表述',
  'other-owner': '原文指向团队或其他成员',
  'planned-work': '原文描述计划中的工作',
  'ambiguous-criterion': '要求的条件无法确定',
  'retrieval-incomplete': '这项要求超出本次可核对范围',
  'unclear-personal-role': '原文未确认本人在项目中的角色',
  'mention-only': '原文仅提及相关技术',
}
const points = { direct: 1, partial: 0.5, missing: 0, unmet: 0, unverified: 0 }
const sourceLabels = { skills: '技能栏', project: '项目经历', other: '简历其他原文' }
const evidenceLabels = { project: '项目动作', listed: '技能或技术提及', awareness: '了解或学习' }

function element(tag, text, className) {
  const node = document.createElement(tag)
  node.textContent = text
  if (className) node.className = className
  return node
}

function renderCriterion(item, sources, scored, candidates) {
  const entry = document.createElement('details')
  const label = [item.hard && '硬性', statuses[item.status], scored && `${points[item.status]} 分`].filter(Boolean).join(' · ')
  entry.append(element('summary', `${label} · ${item.text}`))
  for (const source of sources) entry.append(element('blockquote', source, 'tech-match-quote'))
  entry.append(element('p', reasons[item.reason], 'tech-match-reason'))
  for (const fact of item.evidence) {
    entry.append(element('p', [sourceLabels[fact.source], fact.project, fact.role, evidenceLabels[fact.strength]].filter(Boolean).join(' · '), 'tech-match-reason'))
    entry.append(element('blockquote', fact.quote, 'tech-match-quote'))
    if (fact.roleEvidence && fact.role !== '未明确' && fact.roleEvidence !== fact.quote) {
      entry.append(element('blockquote', fact.roleEvidence, 'tech-match-quote'))
    }
  }
  const otherCandidates = candidates.filter(fact => !item.evidence.some(evidence => evidence.id === fact.id))
  if (otherCandidates.length) {
    const related = document.createElement('details')
    related.append(element('summary', '查看相关检索候选'))
    for (const fact of otherCandidates) {
      related.append(element('p', [sourceLabels[fact.source], fact.project].filter(Boolean).join(' · '), 'tech-match-reason'))
      related.append(element('blockquote', fact.evidence, 'tech-match-quote'))
    }
    entry.append(related)
  }
  return entry
}

export function mountTechnicalMatch({ card, getInput, onCopy, keywordOnly = false }) {
  const score = card.querySelector('.tech-match-score')
  const status = card.querySelector('.tech-match-status')
  const gap = card.querySelector('.tech-match-gap')
  const coverage = card.querySelector('.tech-match-coverage')
  const details = card.querySelector('.tech-match-details')
  const retry = card.querySelector('.tech-match-retry')
  const copy = card.querySelector('.tech-match-copy')
  let checklist = ''
  copy?.addEventListener('click', () => {
    if (checklist) onCopy(checklist)
  })
  let worker, active, previous, timer, idleTimer, revision = 0

  function reset(message) {
    score.textContent = ''
    status.textContent = message
    gap.textContent = ''
    coverage.textContent = ''
    details.open = false
    details.hidden = true
    details.querySelector('.tech-match-items').replaceChildren()
    checklist = ''
    if (copy) copy.hidden = true
  }

  function render(assessment, parsed, candidates, mode, modelFailed, limit) {
    const { required, preferred, hardGaps, counts, highMatch, recommend, displayScore, reason } = assessment
    const unknownHard = [...new Set(parsed.unresolved.filter(item => item.hard).map(item => item.text))]
    const totalGaps = hardGaps.length + unknownHard.length
    score.textContent = displayScore === null ? '暂无分数' : [`${displayScore} 分`, recommend ? '技术证据充分' : highMatch && '技术匹配度较高'].filter(Boolean).join(' · ')
    gap.textContent = totalGaps ? `${totalGaps} 项硬性要求待核对`
      : !parsed.scopeComplete || reason === 'confirmed-scope-only' ? '硬性要求范围待核对'
        : required.length ? '未发现硬性缺口' : ''
    status.textContent = [
      mode === 'hybrid' ? 'BGE-M3 稀疏 + 稠密 · 本地' : mode === 'keyword' ? 'BGE-M3 本地模型不可用 · 关键词核对' : '',
      reason === 'no-required-criteria' ? 'JD 未识别到可评分的必需技术要求' : '',
      !parsed.scopeComplete || reason === 'confirmed-scope-only' ? '仅核对可确认范围' : '',
      parsed.truncated ? 'JD 超出核对范围' : '',
      limit,
    ].filter(Boolean).join(' · ')
    if (required.length) coverage.textContent = Object.entries(statuses).map(([key, label]) => `${label} ${counts[key]} 项`).join(' · ')
    const items = details.querySelector('.tech-match-items')
    for (const [label, rows, scored] of [['必需项', required, true], ['加分项', preferred, false]]) {
      if (!rows.length) continue
      items.append(element('h3', `${label}（${rows.length} 项）`))
      for (const item of rows) {
        const sources = parsed.requirements.find(source => source.id === item.id)?.sources || [item.text]
        items.append(renderCriterion(item, sources, scored, candidates.get(item.id) ?? []))
      }
    }
    const unresolved = [...new Set(parsed.unresolved.filter(item => item.hard || ['requirements', 'other'].includes(item.section)).map(item => item.text))]
    if (unresolved.length) {
      items.append(element('h3', '需人工核对的 JD 原文'))
      for (const quote of unresolved) items.append(element('blockquote', quote, 'tech-match-quote'))
    }
    details.firstElementChild.textContent = preferred.length ? `查看要求与原文证据 · 加分项 ${preferred.length} 项` : '查看要求与原文证据'
    details.hidden = !items.childElementCount
    retry.hidden = !modelFailed
    if (copy && !details.hidden) {
      checklist = [
        '技术要求核对清单',
        score.textContent,
        gap.textContent,
        status.textContent,
        ...[['必需项', required], ['加分项', preferred]].flatMap(([label, rows]) => rows.length
          ? [label, ...rows.map(item => `- [${[item.hard && '硬性', statuses[item.status]].filter(Boolean).join(' · ')}] ${item.text}`)]
          : []),
        ...(unresolved.length ? ['需人工核对的 JD 原文', ...unresolved.map(quote => `- ${quote}`)] : []),
      ].filter(Boolean).join('\n')
      copy.hidden = false
    }
  }

  function stopWorker() {
    worker?.terminate()
    worker = null
  }

  function retrieve(id, queries, excerpts) {
    clearTimeout(idleTimer)
    return new Promise(resolve => {
      try {
        if (!worker) {
          worker = new Worker(new URL('./core/technicalMatchWorker.js', import.meta.url), { type: 'module' })
          worker.onmessage = ({ data }) => {
            if (active?.id !== data.id) return
            const { finish } = active
            finish(data)
          }
          worker.onerror = () => active?.finish({ unavailable: true })
        }
        active = {
          id,
          finish(data) {
            clearTimeout(timeout)
            active = null
            if (data?.unavailable) stopWorker()
            else idleTimer = setTimeout(stopWorker, 20000)
            resolve(data)
          },
        }
        const timeout = setTimeout(() => active?.finish({ unavailable: true }), 120000)
        worker.postMessage({ id, queries, excerpts })
      } catch {
        if (active) active.finish({ unavailable: true })
        else resolve({ unavailable: true })
      }
    })
  }

  async function evaluate(input, id) {
    const parsed = parseTechnicalRequirements(input.jd, { truncated: input.truncated })
    const required = parsed.requirements.filter(item => item.section === 'requirements')
    const preferred = parsed.requirements.filter(item => item.section === 'preferred')
    // Inline preferences can precede later mandatory requirements in the source JD.
    const criteria = [...required, ...preferred]
    const queries = criteria.map(evidenceQuery)
    const overLimit = input.resume.length > MAX_RESUME_CHARS
    const resume = overLimit ? input.resume.slice(0, Math.max(0, input.resume.lastIndexOf('\n', MAX_RESUME_CHARS))) : input.resume
    const facts = extractEngineeringFacts(resume, { includeProvenance: true, matchTechnicalLine: matchCriterionLines(criteria) })
    const byId = new Map(facts.map(fact => [fact.id, fact]))
    const excerpts = facts.map(fact => ({ id: fact.id, text: fact.evidence }))
    const model = !keywordOnly && queries.length && excerpts.length
      ? await retrieve(id, queries.slice(0, MAX_MODEL_QUERIES), excerpts.slice(0, MAX_MODEL_FACTS))
      : null
    if (id !== revision) return

    const mode = model?.rankings ? 'hybrid' : model?.unavailable ? 'keyword' : ''
    const rankings = model?.rankings ?? keywordCandidates(queries, excerpts)
    const candidates = new Map([...rankings].map(([key, ids]) => [key, ids.map(factId => byId.get(factId))]))
    const hybrid = mode === 'hybrid'
    const limitedEvidence = hybrid && (!model.evidenceComplete || excerpts.length > MAX_MODEL_FACTS)
    const limitedRequired = hybrid && required.some(item => !rankings.has(item.id))
    const limitedPreferred = hybrid && preferred.some(item => !rankings.has(item.id))
    const scopeComplete = parsed.scopeComplete && !overLimit && !limitedEvidence && !limitedRequired
    const assessment = assessTechnicalMatch({ requirements: criteria, candidates, hardEvidence: facts, resumeAvailable: true, scopeComplete, retrieval: mode || 'keyword' })
    const limits = [
      overLimit && '简历超出核对范围',
      limitedEvidence && '部分简历片段超出本地模型上限',
      limitedRequired && '部分必需项超出本地模型上限',
      limitedPreferred && '部分加分项超出本地模型上限',
    ]
    render(assessment, parsed, candidates, mode, model?.unavailable, limits.filter(Boolean).join(' · '))
  }

  function refresh(force = false) {
    const input = getInput()
    if (!force && previous && Object.keys(input).every(key => input[key] === previous[key])) return
    previous = input
    const id = ++revision
    clearTimeout(timer)
    if (active) {
      worker.postMessage({ id: active.id, cancel: true })
      active.finish(null)
    }
    retry.hidden = true
    if (input.pending || (!input.jd.trim() && !input.truncated) || !input.resume.trim()) {
      reset(input.pending || (!input.jd.trim() ? '读取或粘贴 JD 后开始核对' : '载入简历后开始核对'))
      return
    }
    reset('正在本地核对技术要求…')
    timer = setTimeout(() => {
      evaluate(input, id).catch(() => {
        if (id !== revision) return
        reset('技术要求暂时无法核对')
        retry.hidden = false
      })
    }, 350)
  }
  retry.addEventListener('click', () => refresh(true))
  refresh()
  return refresh
}
