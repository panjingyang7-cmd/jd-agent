/**
 * 极简 CDP 客户端：连接 Chromium DevTools WebSocket，提供 evaluate / screenshot。
 * 使用 Node 内置 WebSocket（Node 22+），不需要额外依赖。
 */

export async function connectUrl(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
    ws.addEventListener('close', () => reject(new Error('CDP connection closed')), { once: true })
  })

  let id = 0
  const pending = new Map()
  ws.addEventListener('close', () => {
    for (const { reject } of pending.values()) reject(new Error('CDP connection closed'))
    pending.clear()
  }, { once: true })

  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const item = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) item.reject(new Error(message.error.message))
      else item.resolve(message.result)
      return
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const detail = message.params.exceptionDetails
      console.error('[page exception]', detail.exception?.description || detail.text)
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      const text = message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ')
      if (message.params.type === 'error' || message.params.type === 'warning') {
        console.log(`[console.${message.params.type}]`, text)
      }
    }
  })

  function send(method, params = {}) {
    if (ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error('CDP connection closed'))
    return new Promise((resolve, reject) => {
      const requestId = ++id
      pending.set(requestId, { resolve, reject })
      try {
        ws.send(JSON.stringify({ id: requestId, method, params }))
      } catch (error) {
        pending.delete(requestId)
        reject(error)
      }
    })
  }

  async function evaluate(expression, awaitPromise = true) {
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue: true,
      userGesture: true,
    })
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails
      throw new Error(detail.exception?.description || detail.text || 'evaluate failed')
    }
    return result.result.value
  }

  async function screenshot(path) {
    const result = await send('Page.captureScreenshot', { format: 'png' })
    const fs = await import('node:fs')
    fs.writeFileSync(path, Buffer.from(result.data, 'base64'))
    return path
  }

  async function waitFor(expression, timeoutMs = 10000, interval = 150) {
    const started = Date.now()
    let last
    while (Date.now() - started < timeoutMs) {
      try {
        last = await evaluate(expression)
        if (last) return last
      } catch (error) {
        last = error.message
      }
      await new Promise((resolve) => setTimeout(resolve, interval))
    }
    throw new Error(`等待超时：${expression}（最后一次：${JSON.stringify(last)}）`)
  }

  await send('Runtime.enable')
  await send('Page.enable')

  return { send, evaluate, screenshot, waitFor, close: () => ws.close() }
}

export async function connect(debugPort = 9222, pageUrlPart = '', type = 'page') {
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
  const target = targets.find((item) => item.type === type && (!pageUrlPart || item.url.includes(pageUrlPart)))
  if (!target) {
    throw new Error(`找不到 ${type} 目标 ${pageUrlPart}，现有：${targets.map((t) => `${t.type}:${t.url}`).join(', ')}`)
  }
  const client = await connectUrl(target.webSocketDebuggerUrl)
  client.pageUrl = target.url
  client.targetId = target.id
  return client
}
