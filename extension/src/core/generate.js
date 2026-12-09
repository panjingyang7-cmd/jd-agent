/** 生成编排：并行写 1–3 个版本，每个版本自检不通过时自动重写一次。 */

import { ANGLES, MAX_JD_CHARS, buildRevisionNote, buildSystemPrompt, buildUserPrompt } from './prompt.js'
import { checkGreeting, normalizeGreeting } from './check.js'
import { chatCompletion } from './llm.js'
import { extractAnchors } from './anchors.js'
import { MATCHING_VERSION, matchingContext, matchingMetadata, prepareResumeContext, engineeringAngles, writingResume } from './matching.js'
import { resolveCandidateName } from './identity.js'
import { prepareJd } from './jd.js'

const MAX_ATTEMPTS = 2

async function generateOne({ angle, index, basePrompt, systemPrompt, settings, anchors, signal, onEvent, onRequest }) {
  const label = angle ? angle.id : '综合'
  const anchorKeywords = anchors && Array.isArray(anchors.keywords) ? anchors.keywords : []
  const anchorAliases = anchors && anchors.aliases && typeof anchors.aliases === 'object' ? anchors.aliases : {}
  const anchorGroups = anchorKeywords.map((term) => [
    term,
    ...(Array.isArray(anchorAliases[term]) ? anchorAliases[term] : []),
  ])
  const forbiddenKeywords = anchors && Array.isArray(anchors.unsupported) ? anchors.unsupported : []
  let draft = ''
  let issues = []
  onEvent({ type: 'variant-start', angle: label })

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (signal && signal.aborted) throw new Error('已取消生成')
    if (attempt > 1) onEvent({ type: 'variant-retry', angle: label, attempt, issues })
    const userPrompt = attempt === 1 ? basePrompt : `${basePrompt}${buildRevisionNote(draft, issues, anchors, angle)}`
    const raw = await chatCompletion({
      baseURL: settings.baseURL,
      apiKey: settings.apiKey,
      model: settings.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      maxTokens: 1600,
      temperature: 0.7,
      enableThinking: settings.fastMode === false ? undefined : false,
      signal,
      timeoutMs: 150000,
      onRequest: onRequest?.(attempt === 1 ? 'writing' : 'rewrite', index + 1),
    })
    draft = normalizeGreeting(raw)
    issues = checkGreeting(draft, { name: settings.name, anchorGroups, forbiddenKeywords, matching: anchors, angle })
    if (issues.length === 0) {
      const variant = { angle: label, greeting: draft, checksPassed: true, attempts: attempt }
      onEvent({ type: 'variant-done', variant })
      return variant
    }
  }

  const variant = { angle: label, greeting: draft, checksPassed: false, attempts: MAX_ATTEMPTS, issues }
  onEvent({ type: 'variant-done', variant })
  return variant
}

/**
 * @param {object} options
 * @param {string} options.jd
 * @param {string} options.style
 * @param {number} options.count 1–3
 * @param {object} options.settings { baseURL, apiKey, model, name }
 * @param {string} options.resumeText
 * @param {{title?:string, company?:string}} [options.page]
 * @param {AbortSignal} [options.signal]
 * @param {(event:object)=>void} [options.onEvent]
 * @param {(stage:string, variant?:number)=>Function} [options.onRequest] Creates an observer for each request stage.
 */
export async function generateVariants(options) {
  const { jd, style, count, settings, resumeText, page, signal, anchors: providedAnchors, onEvent = () => {}, onRequest } = options
  const cleanJd = String(jd ?? '').trim()
  if (!cleanJd) throw new Error('请先粘贴 JD，或上传 JD 截图识别')
  if (!String(resumeText ?? '').trim()) throw new Error('请先上传或粘贴自己的简历')

  const preparedJd = prepareJd(cleanJd, { limit: MAX_JD_CHARS })
  const safeJd = preparedJd.text
  if (cleanJd.length > MAX_JD_CHARS) onEvent({ type: 'jd-prepared', detail: preparedJd })
  const rawResume = String(resumeText).trim()
  const candidateName = resolveCandidateName(settings.name, rawResume)
  const safeResume = prepareResumeContext(safeJd, rawResume)
  const safeCount = Math.min(Math.max(Number(count) || 3, 1), ANGLES.length)

  const localPlan = matchingMetadata(safeJd, safeResume)
  let anchors = { ...localPlan, keywords: [], aliases: {}, unsupported: [] }
  if (settings.jdAnchors !== false) {
    const reusable = providedAnchors?.matchingVersion === MATCHING_VERSION && providedAnchors.contextKey === matchingContext(safeJd, safeResume)
    if (reusable) {
      // 同一份 JD 重新生成时复用上次提炼结果，省一次模型调用。
      anchors = providedAnchors
      onEvent({ type: 'anchors-done', anchors, cached: true })
    } else {
      onEvent({ type: 'anchors-start' })
      try {
        anchors = await extractAnchors({ settings, jd: safeJd, resume: safeResume, signal, onRequest: onRequest?.('matching') }) || anchors
      } catch (error) {
        if (signal?.aborted) throw error
        onEvent({ type: 'matching-fallback', message: '条件提炼暂不可用，保留本地可核对的优先项' })
      }
      onEvent({ type: 'anchors-done', anchors })
    }
  } else if (anchors) {
    onEvent({ type: 'anchors-done', anchors, local: true })
  }

  const position = (page && page.title) || (anchors && anchors.role) || ''
  const company = (page && page.company) || (anchors && anchors.company) || ''
  const promptOptions = {
    jd: safeJd,
    style,
    position,
    company,
    anchors,
  }
  const basePrompt = buildUserPrompt({ ...promptOptions, angle: undefined })
  const angles = engineeringAngles(anchors, safeCount) || (safeCount === 1 ? [null] : ANGLES.slice(0, safeCount))

  onEvent({ type: 'start', count: angles.length, angles: angles.map((angle) => (angle ? angle.id : '综合')) })

  const settled = await Promise.allSettled(
    angles.map((angle, index) =>
      generateOne({
        angle,
        index,
        basePrompt: angle ? buildUserPrompt({ ...promptOptions, angle }) : basePrompt,
        systemPrompt: buildSystemPrompt(writingResume(safeResume, anchors, angle), candidateName),
        settings: { ...settings, name: candidateName },
        anchors,
        signal,
        onEvent,
        onRequest,
      }),
    ),
  )

  const failures = settled.flatMap((item, index) => item.status === 'rejected'
    ? [{ angle: angles[index]?.id ?? '综合', message: item.reason instanceof Error ? item.reason.message : '生成失败' }]
    : [])
  const variants = settled.filter((item) => item.status === 'fulfilled').map((item) => item.value)
  if (variants.length === 0) {
    const failure = settled.find((item) => item.status === 'rejected')
    throw failure && failure.reason instanceof Error ? failure.reason : new Error('生成失败，请重试')
  }
  return { variants, count: angles.length, failures }
}
