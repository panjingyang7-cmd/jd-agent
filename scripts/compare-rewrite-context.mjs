/** Offline comparison of one change: omit the second copy of the same evidence in a rewrite request. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { generateVariants } from '../extension/src/core/generate.js'
import { engineeringAngles, matchingInstructions } from '../extension/src/core/matching.js'
import { ANGLES } from '../extension/src/core/prompt.js'

globalThis.window = globalThis

const fixtureFiles = ['evaluation-cases.json', 'engineering-cases.json', 'matching-cases.json']
const fixtures = (await Promise.all(fixtureFiles.map(async file => JSON.parse(await readFile(new URL(`../examples/${file}`, import.meta.url), 'utf8'))))).flat()
const long = {
  id: 'long-input-tail-evidence', count: 3,
  jd: `公司简介\n${'示例公司背景。'.repeat(2400)}\n岗位职责\n实现后台任务队列并支持 Worker 领取。\n优先条件\n已发表论文者优先。`,
  resume: `姓名：李雷\n## 教育背景\n${'其他背景。'.repeat(2300)}\n## 项目经历\n### 示例预约服务\n项目角色：\n协助开发\n- 实现后台任务队列，通过\nPostgreSQL 持久化任务并支持 Worker 并发领取。\n## 其他经历\n${'其他信息。'.repeat(2300)}\n学术成果：以第一作者发表论文《虚构队列实验》。`,
}
const settings = { baseURL: 'http://127.0.0.1/v1', model: 'offline-fixed', jdAnchors: true, name: '李雷' }
const badDraft = '贵司方便聊聊吗？'
const revisionMarker = '\n【上一版未通过检查，请在保持事实不变的前提下修正后重写整条】'
const bytes = payload => Buffer.byteLength(JSON.stringify(payload), 'utf8')

async function compare(fixture) {
  const count = fixture.count || 1
  const rows = []
  let plan, stage, variant
  globalThis.fetch = async (url, { body }) => {
    assert.equal(url, `${settings.baseURL}/chat/completions`)
    if (stage === 'rewrite') {
      const payload = JSON.parse(body)
      const [system, user] = payload.messages
      const angles = engineeringAngles(plan, count) || (count === 1 ? [null] : ANGLES.slice(0, count))
      const evidence = matchingInstructions(plan, angles[variant - 1])
      const boundary = user.content.indexOf(revisionMarker)
      assert.ok(boundary > 0)
      let candidate = user.content
      if (evidence) {
        const block = `\n${evidence}\n`
        const original = user.content.indexOf(block)
        const duplicate = user.content.lastIndexOf(block)
        assert.ok(original >= 0 && original < boundary && duplicate > boundary, `${fixture.id} variant ${variant}`)
        candidate = user.content.slice(0, duplicate) + '\n' + user.content.slice(duplicate + block.length)
        assert.ok(candidate.includes(block))
        assert.equal(candidate.slice(0, boundary), user.content.slice(0, boundary))
        assert.equal(candidate.slice(duplicate), user.content.slice(duplicate + block.length - 1))
      }
      assert.ok(candidate.includes(`上一版：${badDraft}`) && candidate.includes('\n- 包含问句'))
      if (fixture === long) {
        assert.ok(candidate.includes('虚构队列实验') && candidate.includes('PostgreSQL 持久化任务'))
        assert.ok(system.content.includes('示例预约服务；角色：参与'))
      }
      const baselineBytes = bytes(payload)
      const candidateBytes = bytes({ ...payload, messages: [system, { ...user, content: candidate }] })
      rows.push({ variant, baselineBytes, candidateBytes, removedBytes: baselineBytes - candidateBytes })
    }
    const content = stage === 'matching' ? '{"keywords":[]}' : badDraft
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }))
  }
  const result = await generateVariants({ jd: fixture.jd, resumeText: fixture.resume, count, style: '亲和真诚', settings,
    onEvent(event) { if (event.type === 'anchors-done') plan = event.anchors },
    onRequest(requestStage, version) { return () => { stage = requestStage; variant = version } },
  })
  assert.equal(result.failures.length, 0)
  assert.equal(rows.length, count)
  return { id: fixture.id, rewrites: rows }
}

const originalFetch = globalThis.fetch
const results = []
try {
  for (const fixture of [...fixtures, long]) results.push(await compare(fixture))
} finally {
  globalThis.fetch = originalFetch
}
const rows = results.flatMap(item => item.rewrites)
const totals = {
  fixtures: results.length,
  rewrites: rows.length,
  changed: rows.filter(row => row.removedBytes > 0).length,
  baselineBytes: rows.reduce((sum, row) => sum + row.baselineBytes, 0),
  candidateBytes: rows.reduce((sum, row) => sum + row.candidateBytes, 0),
}
assert.ok(totals.changed > 0)
console.log(JSON.stringify({ status: 'offline_request_bytes_only', providerCalls: 0, totals, results }, null, 2))
