import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { matchingMetadata, checkEvidenceCoverage, matchingInstructions, prepareResumeContext } from '../extension/src/core/matching.js'
import { extractAnchors } from '../extension/src/core/anchors.js'
import { generateVariants } from '../extension/src/core/generate.js'
import { checkGreeting as checkDsh } from '../jd-agent/index.js'
globalThis.window = globalThis

const jd = '岗位职责：用 Python、FastAPI、RAG 开发资料问答服务。\n加分项：发表过优秀论文的优先。'
const publication = '学术成果：以第一作者发表会议论文《校园资料检索方法研究》，研究方向为检索增强与来源引用。'
const resume = `姓名：李雷\n项目：参与 Python、FastAPI、RAG 资料问答服务开发。\n${publication}`
const settings = { baseURL: 'http://localhost/v1', model: 'mock', name: '李雷', jdAnchors: false }
const fill = '在资料问答项目中，我参与接口开发与检索流程整理，为回答保留来源引用，并根据错误案例核对输出，逐步调整已有提示词。'
const generic = `我是李雷，主做后端与知识库应用。${fill.repeat(3)}希望有机会和团队交流，一起把事情做好。`
const specific = `我是李雷，曾以第一作者发表检索研究会议论文。${fill.repeat(3)}希望有机会将这些实践用于资料问答服务，和团队一起把事情做好。`
const response = text => new Response(JSON.stringify({ choices: [{ message: { content: text } }] }))

test('technology-only extraction cannot omit an evidenced publication preference', async t => {
  t.mock.method(globalThis, 'fetch', async () => response(JSON.stringify({ keywords: [
    { term: 'FastAPI', supported: true, evidence: '参与 Python、FastAPI、RAG 资料问答服务开发' },
  ] })))
  const plan = await extractAnchors({ settings, jd, resume })
  assert.equal(plan.facts[0].category, 'publication')
  assert.equal(plan.facts[0].kind, 'preferred')
  assert.equal(plan.facts[0].evidence, publication)
  assert.match(matchingInstructions(plan), /每个版本必须写到/)
  assert.match(matchingInstructions(plan), /不能.*升级|不能.*顶会/)
})

test('generic research ability and omission of first authorship fail coverage', () => {
  const plan = matchingMetadata(jd, resume)
  assert.ok(checkEvidenceCoverage(generic, plan).some(x => x.includes('遗漏')))
  assert.ok(checkEvidenceCoverage('我是李雷，已发表会议论文。研究能力强。', plan).some(x => x.includes('遗漏')))
  assert.deepEqual(checkEvidenceCoverage(specific, plan), [])
  assert.deepEqual(checkEvidenceCoverage('我是李雷，以第一作者发表《校园资料检索方法研究》。', plan), [])
  assert.ok(checkDsh(generic, { matching: plan }).some(x => x.includes('遗漏')))
})

test('a differentiating preferred fact must appear in the opening two sentences', () => {
  const issues = checkEvidenceCoverage('我是李雷。参与接口开发。以第一作者发表会议论文。', matchingMetadata(jd, resume))
  assert.ok(issues.some(x => x.includes('开头两句')))
})

test('ordinary publication is not evidence of prestige and coauthor is not first author', () => {
  const plan = matchingMetadata(jd, resume)
  assert.ok(checkEvidenceCoverage('我是李雷，以第一作者发表优秀论文，发表于顶会并被 SCI 收录。', plan).some(x => x.includes('成果升级')))
  const coauthor = matchingMetadata(jd, '以共同作者身份发表会议论文《资料检索研究》。')
  assert.ok(checkEvidenceCoverage('我是李雷，以第一作者发表会议论文。', coauthor).some(x => x.includes('作者身份升级')))
})

test('unpublished, missing and irrelevant publications are never promoted to a publication match', () => {
  for (const text of ['研究能力强，阅读过论文。', '第一作者论文投稿中，尚未发表。', '课程论文写作练习。', '论文预印本 arXiv，未录用。']) {
    assert.equal(matchingMetadata(jd, text).facts.length, 0)
  }
  assert.equal(matchingMetadata('岗位只要求 Python 接口开发。', resume).facts.length, 0)
  assert.equal(matchingMetadata('不要求论文发表经历。', resume).facts.length, 0)
  assert.ok(checkEvidenceCoverage('我是李雷，尚未以第一作者发表论文。', matchingMetadata(jd, resume)).length)
})

test('a quoted unrelated project cannot back a paper requirement', () => {
  const plan = matchingMetadata(jd, '参与 FastAPI 接口开发。', [{ category: 'publication', kind: 'preferred', requirement: '发表过优秀论文的优先', evidence: '参与 FastAPI 接口开发。' }])
  assert.deepEqual(plan.facts, [])
})

test('accepted papers retain their status and missing publications cannot be invented', () => {
  const plan = matchingMetadata(jd, '第一作者会议论文已录用，待发表。')
  assert.equal(plan.facts.length, 1)
  assert.deepEqual(checkEvidenceCoverage('我是李雷，第一作者会议论文已录用。', plan), [])
  assert.ok(checkEvidenceCoverage('我是李雷，以第一作者已发表会议论文。', plan).some(x => x.includes('状态升级')))
  const missing = matchingMetadata(jd, '参与接口开发，没有论文发表经历。')
  assert.ok(checkEvidenceCoverage('我是李雷，以第一作者发表会议论文。', missing).some(x => x.includes('补写论文')))
})

test('the same evidence planning also covers explicit competition and open-source preferences', () => {
  const plan = matchingMetadata('全国竞赛获奖优先。开源贡献优先。', '获得全国示例程序设计竞赛二等奖。\n参与示例开源项目贡献并提交修复，PR 已合并。')
  assert.deepEqual(plan.facts.map(x => x.category), ['award', 'open_source'])
  assert.ok(plan.facts.every(x => x.required))
  assert.equal(matchingMetadata('全国竞赛获奖优先。', '获得省级程序设计竞赛二等奖。').facts.length, 0)
})

test('long resumes retain JD-relevant academic evidence in the omitted middle', () => {
  const long = '参与接口实现与日常维护。'.repeat(1000) + '\n' + publication + '\n' + '其他背景资料。'.repeat(1000)
  const context = prepareResumeContext(jd, long)
  assert.ok(context.length <= 12000)
  assert.ok(context.includes(publication))
})

test('wrapped PDF lines retain author identity and status as one evidence quote', () => {
  const wrapped = '学术成果\n第一作者会议论文\n《校园资料检索方法研究》\n已录用，待发表。'
  const plan = matchingMetadata(jd, wrapped)
  assert.equal(plan.facts.length, 1)
  assert.ok(plan.facts[0].evidence.includes('第一作者'))
  assert.deepEqual(checkEvidenceCoverage('我是李雷，以第一作者撰写的会议论文已录用。', plan), [])
})

test('all three angles rewrite when the differentiating fact is missing, even with extraction disabled', async t => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (_url, request) => {
    calls++
    const payload = JSON.parse(request.body)
    return response(payload.messages[1].content.includes('上一版未通过检查') ? specific : generic)
  })
  const result = await generateVariants({ jd, resumeText: resume, settings, count: 3 })
  assert.equal(calls, 6)
  assert.equal(result.variants.length, 3)
  for (const variant of result.variants) {
    assert.ok(variant.checksPassed, variant.issues?.join(';'))
    assert.equal(variant.attempts, 2)
    assert.match(variant.greeting, /第一作者.*发表.*论文/)
  }
})

test('publication cannot be invented when model extraction is disabled', async t => {
  t.mock.method(globalThis, 'fetch', async () => response(specific))
  const result = await generateVariants({ jd, resumeText: '姓名：李雷。参与资料问答接口开发，没有论文发表记录。', settings, count: 1 })
  assert.equal(result.variants[0].checksPassed, false)
  assert.ok(result.variants[0].issues.some(issue => issue.includes('补写论文')))
})

test('extraction failure preserves local evidence and stale plans do not survive a changed resume', async t => {
  const old = { ...matchingMetadata(jd, resume), keywords: ['FastAPI'], aliases: {}, unsupported: [] }
  const events = []
  let extractionCalls = 0
  t.mock.method(globalThis, 'fetch', async (_url, request) => {
    const payload = JSON.parse(request.body)
    if (payload.messages[0].content.includes('招聘 JD 与简历匹配分析助手')) {
      extractionCalls++
      return new Response('{}', { status: 503 })
    }
    return response(specific)
  })
  await generateVariants({ jd, resumeText: resume + '\n补充：整理接口文档。', settings: { ...settings, jdAnchors: true }, count: 1, anchors: old, onEvent: event => events.push(event) })
  assert.equal(extractionCalls, 1)
  const event = events.find(x => x.type === 'anchors-done')
  assert.equal(event.anchors.facts[0].category, 'publication')
  assert.ok(!event.cached)
})

test('independently packaged extension and DSH use identical evidence rules', async () => {
  assert.equal(await readFile('extension/src/core/matching.js', 'utf8'), await readFile('jd-agent/matching.js', 'utf8'))
  const pkg = JSON.parse(await readFile('jd-agent/package.json', 'utf8'))
  assert.ok(pkg.files.includes('matching.js'))
})
