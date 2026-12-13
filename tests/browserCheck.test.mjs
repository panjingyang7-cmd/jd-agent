import assert from 'node:assert/strict'
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { finishBrowserCheck, startCheckProcess } from '../dev/browserCheck.mjs'
import { connectUrl } from '../dev/cdp.mjs'

test('a browser check removes its profile after a failed post-exit check', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-browser-check-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const profile = await mkdtemp(join(directory, 'profile-'))
  const report = join(directory, 'report.json')
  await writeFile(report, '{}')

  const browser = await startCheckProcess(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
  t.after(() => {
    if (browser.exitCode === null && browser.signalCode === null) browser.kill()
  })
  let pageClosed = false
  const page = {
    async send(method) {
      assert.equal(method, 'Browser.close')
      browser.kill()
    },
    close() { pageClosed = true },
  }
  const failure = new Error('synthetic network verification failure')
  await assert.rejects(finishBrowserCheck({
    profile, browser, pages: [page],
    async afterBrowserExit() {
      assert.ok(browser.exitCode !== null || browser.signalCode !== null)
      await access(profile)
      throw failure
    },
  }), error => error === failure)

  assert.equal(pageClosed, true)
  await assert.rejects(access(profile), { code: 'ENOENT' })
  await access(report)
})

test('losing Chromium rejects its pending browser command', async t => {
  const original = globalThis.WebSocket
  t.after(() => { globalThis.WebSocket = original })
  globalThis.WebSocket = class TestWebSocket extends EventTarget {
    static OPEN = 1
    readyState = 0

    constructor() {
      super()
      queueMicrotask(() => {
        this.readyState = TestWebSocket.OPEN
        this.dispatchEvent(new Event('open'))
      })
    }

    send(message) {
      const { id, method } = JSON.parse(message)
      queueMicrotask(() => {
        if (method === 'Runtime.evaluate') {
          this.readyState = 3
          this.dispatchEvent(new Event('close'))
        } else {
          this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ id, result: {} }) }))
        }
      })
    }
  }

  const page = await connectUrl('ws://fixture.invalid')
  await assert.rejects(page.evaluate('true'), /CDP connection closed/)
  await assert.rejects(page.send('Page.captureScreenshot'), /CDP connection closed/)
})
