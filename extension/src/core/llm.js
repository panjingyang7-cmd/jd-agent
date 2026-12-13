/** 调用任意 OpenAI 兼容接口（/chat/completions），支持文本与图片输入。 */

export class LlmError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'LlmError'
    this.status = status || 0
  }
}

/** 把用户填的地址规范成完整的 /chat/completions 端点。 */
export function resolveEndpoint(baseURL) {
  let base = String(baseURL ?? '').trim()
  if (!base) throw new LlmError('还没有填写 API 地址，请先在设置里配置模型接口')
  if (!/^https?:\/\//i.test(base)) base = `https://${base}`
  base = base.replace(/\/+$/, '')
  if (/\/chat\/completions$/i.test(base)) return base
  if (/\/v\d+(\.\d+)?$/i.test(base)) return `${base}/chat/completions`
  return `${base}/v1/chat/completions`
}

export function originPattern(baseURL) {
  try {
    const url = new URL(resolveEndpoint(baseURL))
    return `${url.protocol}//${url.hostname}/*`
  } catch (error) {
    return ''
  }
}

function friendlyStatus(status, detail) {
  if (status === 401 || status === 403) return `API Key 无效或没有访问权限（HTTP ${status}）${detail ? `：${detail}` : ''}`
  if (status === 404) return `接口地址或模型名不对（HTTP 404）${detail ? `：${detail}` : ''}`
  if (status === 429) return '请求太频繁或额度不足（HTTP 429），稍后再试或检查账户余额'
  if (status >= 500) return `模型服务暂时不可用（HTTP ${status}），稍后再试`
  return `模型接口返回错误（HTTP ${status}）${detail ? `：${detail}` : ''}`
}

const tokenCount = value => Number.isSafeInteger(value) && value >= 0 ? value : null

function responseUsage(usage) {
  return {
    inputTokens: tokenCount(usage?.prompt_tokens) ?? tokenCount(usage?.input_tokens),
    outputTokens: tokenCount(usage?.completion_tokens) ?? tokenCount(usage?.output_tokens),
    cachedInputTokens: tokenCount(usage?.prompt_tokens_details?.cached_tokens) ?? tokenCount(usage?.prompt_cache_hit_tokens),
    uncachedInputTokens: tokenCount(usage?.prompt_cache_miss_tokens),
    reasoningTokens: tokenCount(usage?.completion_tokens_details?.reasoning_tokens),
  }
}

async function requestCompletion({ baseURL, apiKey, model, messages, maxTokens, temperature, signal, timeoutMs, enableThinking, onRequest }) {
  const endpoint = resolveEndpoint(baseURL)
  const key = String(apiKey ?? '').trim()
  if (!String(model ?? '').trim()) throw new LlmError('还没有填写模型名，请先在设置里配置')
  let local = false
  try {
    const host = new URL(endpoint).hostname
    local = ['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '::1'].includes(host)
  } catch (error) {
    local = false
  }
  if (!key && !local) throw new LlmError('还没有填写 API Key，请先在设置里配置')

  const controller = new AbortController()
  const effectiveTimeoutMs = timeoutMs || 150000
  const timer = window.setTimeout(() => controller.abort(), effectiveTimeoutMs)
  const onAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', onAbort, { once: true })
  }

  try {
    if (signal?.aborted) throw new LlmError('已取消生成')
    const headers = { 'content-type': 'application/json' }
    if (key) headers.authorization = `Bearer ${key}`
    const payload = {
      model: String(model).trim(),
      messages,
      temperature: temperature === undefined ? 0.7 : temperature,
      max_tokens: maxTokens || 1500,
      stream: false,
    }

    // Qwen3 系列默认开启思考模式，短文案会等很久；快速模式下显式关掉。
    // 老模型或非 Qwen 模型不认这个参数，遇到 400 时自动去掉重试一次。
    const qwenFast = /qwen3(\.\d+)?|qwen-vl/i.test(String(model))
    let sentThinkingFlag = false
    if (enableThinking === false && qwenFast) {
      payload.enable_thinking = false
      sentThinkingFlag = true
    }

    async function send(compatibilityRetry) {
      const finish = onRequest?.({ model: payload.model, compatibilityRetry })
      const started = performance.now()
      let status, httpStatus, data
      try {
        const response = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(payload), signal: controller.signal })
        httpStatus = response.status
        const text = await response.text()
        try { data = JSON.parse(text) } catch { /* The caller formats invalid responses. */ }
        const content = extractContent(data)
        status = !response.ok ? 'http-error' : data === undefined ? 'invalid-response' : content ? 'success' : 'empty-response'
        return { response, text, data, content }
      } catch (error) {
        status = signal?.aborted ? 'cancelled' : controller.signal.aborted ? 'timeout' : 'network-error'
        throw error
      } finally {
        finish?.({ status, httpStatus: httpStatus ?? null, elapsedMs: Math.round(performance.now() - started), ...responseUsage(data?.usage) })
      }
    }

    let result = await send(false)
    if (!result.response.ok && sentThinkingFlag && (result.response.status === 400 || result.response.status === 422)) {
      delete payload.enable_thinking
      if (signal?.aborted) throw new LlmError('已取消生成')
      result = await send(true)
    }

    const { response, text, data, content } = result
    if (data === undefined) {
      if (!response.ok) throw new LlmError(friendlyStatus(response.status, text.slice(0, 200)), response.status)
      throw new LlmError('接口返回的不是合法 JSON，请检查 API 地址是否填成了网页地址')
    }

    if (!response.ok) {
      const detail = data && data.error && (data.error.message || data.error.code || data.message)
      throw new LlmError(friendlyStatus(response.status, detail ? String(detail).slice(0, 300) : ''), response.status)
    }

    if (!content) throw new LlmError('模型返回了空内容，换一个模型或稍后再试')
    return content
  } catch (error) {
    if (error instanceof LlmError) throw error
    if (error && error.name === 'AbortError') {
      if (signal && signal.aborted) throw new LlmError('已取消生成')
      throw new LlmError(`请求超时（${effectiveTimeoutMs / 1000} 秒），模型可能较慢，请重试或换更快的模型`)
    }
    const message = error && error.message ? error.message : String(error)
    if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
      throw new LlmError('无法连接模型接口：请检查 API 地址、网络，以及是否允许扩展访问该域名')
    }
    throw new LlmError(`请求失败：${message}`)
  } finally {
    window.clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onAbort)
  }
}

function extractContent(data) {
  const choice = data && Array.isArray(data.choices) ? data.choices[0] : undefined
  const content = choice && choice.message ? choice.message.content : undefined
  if (typeof content === 'string') return content.trim()
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part && typeof part.text === 'string' ? part.text : ''))
      .join('')
      .trim()
  }
  return ''
}

/** 纯文本对话。 */
export function chatCompletion(options) {
  return requestCompletion({ ...options, maxTokens: options.maxTokens || 1500 })
}

/** 把 JD 截图交给视觉模型转录成文字。 */
export function transcribeImage(options) {
  const { dataUrl, prompt, signal } = options
  return requestCompletion({
    ...options,
    maxTokens: 2500,
    temperature: 0.1,
    signal,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ],
  })
}

/** 设置页的「测试连接」。 */
export async function testConnection({ baseURL, apiKey, model, enableThinking }) {
  const reply = await chatCompletion({
    baseURL,
    apiKey,
    model,
    enableThinking,
    maxTokens: 20,
    temperature: 0,
    messages: [
      { role: 'system', content: '只回复两个字：成功' },
      { role: 'user', content: '连接测试' },
    ],
    timeoutMs: 45000,
  })
  return reply
}

/** 用一张测试图验证「视觉模型」是否真的能收图片。 */
export async function testVision({ baseURL, apiKey, model, dataUrl, signal }) {
  return transcribeImage({
    baseURL,
    apiKey,
    model,
    dataUrl,
    prompt: '只回复两个字：OK。不要解释。',
    signal,
    timeoutMs: 60000,
  })
}

/** 拉取该接口下的模型 ID 列表（OpenAI 兼容的 GET /models）。 */
export async function listModels({ baseURL, apiKey, signal, timeoutMs = 30000 }) {
  const chatEndpoint = resolveEndpoint(baseURL)
  const endpoint = chatEndpoint.replace(/\/chat\/completions$/i, '/models')
  const key = String(apiKey ?? '').trim()

  let local = false
  try {
    const host = new URL(endpoint).hostname
    local = ['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '::1'].includes(host)
  } catch (error) {
    local = false
  }
  if (!key && !local) throw new LlmError('拉取模型列表需要先填 API Key')

  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', onAbort, { once: true })
  }

  try {
    const headers = {}
    if (key) headers.authorization = `Bearer ${key}`
    const response = await fetch(endpoint, { headers, signal: controller.signal })
    const text = await response.text()
    let data
    try {
      data = JSON.parse(text)
    } catch (error) {
      throw new LlmError('这个接口没有返回模型列表（可能不支持 /models）')
    }
    if (!response.ok) {
      const detail = data && data.error && (data.error.message || data.error.code)
      if (response.status === 404) throw new LlmError('这个接口没有 /models 列表，直接手动填模型名即可')
      throw new LlmError(friendlyStatus(response.status, detail ? String(detail).slice(0, 200) : ''), response.status)
    }
    const rows = Array.isArray(data && data.data) ? data.data : Array.isArray(data) ? data : []
    return rows
      .map((item) => (typeof item === 'string' ? item : item && (item.id || item.model || item.name)))
      .filter((item) => typeof item === 'string' && item.length > 0)
      .sort((a, b) => a.localeCompare(b))
  } catch (error) {
    if (error instanceof LlmError) throw error
    if (error && error.name === 'AbortError') throw new LlmError(signal?.aborted ? '已取消拉取模型列表' : '拉取模型列表超时')
    throw new LlmError(`拉取模型列表失败：${error && error.message ? error.message : String(error)}`)
  } finally {
    window.clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onAbort)
  }
}
