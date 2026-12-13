import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { rm } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

export async function startCheckProcess(command, args, options) {
  const child = spawn(command, args, options)
  await once(child, 'spawn')
  return child
}

function running(child) {
  return child?.pid && child.exitCode === null && child.signalCode === null
}

export async function finishBrowserCheck({ profile, server, browser, pages, afterBrowserExit }) {
  try {
    if (running(browser)) {
      const exited = once(browser, 'exit')
      const [page] = pages
      if (page) {
        page.send('Browser.close').catch(() => {})
        await Promise.race([exited, delay(5000, undefined, { ref: false })])
      }
      for (const signal of ['SIGTERM', 'SIGKILL']) {
        if (!running(browser)) break
        browser.kill(signal)
        await Promise.race([exited, delay(2000, undefined, { ref: false })])
      }
      if (running(browser)) throw new Error('Isolated Chromium did not exit; its temporary profile was preserved')
    }
    await afterBrowserExit?.()
  } finally {
    for (const page of pages) page?.close()
    if (running(server)) server.kill()
    if (!running(browser)) await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
