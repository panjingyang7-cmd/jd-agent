import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { extractEngineeringFacts } from '../extension/src/core/engineering.js'
import { splitJd } from '../extension/src/core/jd.js'
import { assessTechnicalMatch } from '../extension/src/core/technicalMatch.js'
import { parseTechnicalRequirements } from '../extension/src/core/technicalRequirements.js'

const parse = (lines, options) => parseTechnicalRequirements(`任职要求：\n${lines}`, options)
const terms = item => item.alternatives.map(option => option.terms[0])

test('an inline bonus preserves the hard requirement and the original JD line', () => {
  const line = '必须有 Java 项目经验，Redis 加分。'
  const jd = `任职要求：\n${line}\n岗位职责：\n使用 Python 开发\n公司介绍：使用 Kafka\n福利待遇：Kubernetes 课程`
  assert.deepEqual(splitJd(jd).sections.requirements, [])
  const result = parseTechnicalRequirements(jd)
  assert.equal(result.scopeComplete, true)
  assert.deepEqual(result.requirements.map(item => [item.section, item.hard, terms(item), item.text]), [
    ['requirements', true, ['Java'], line], ['preferred', false, ['Redis'], line], ['duties', false, ['Python'], '使用 Python 开发'],
  ])
  assert.notEqual(result.requirements[0].queryText, result.requirements[1].queryText)
})

test('explicit alternatives count once, conjunctions count separately, and parentheses settle mixed operators', () => {
  const [choice, python, redis, java] = parse('必须具备 (Java 或 Go) 且 Python 项目经验。\n熟悉 Redis 和 Java。').requirements
  assert.deepEqual(terms(choice), ['Java', 'Go'])
  assert.equal(choice.hard, true)
  assert.equal(python.hard, true)
  assert.deepEqual(terms(python), ['Python'])
  assert.deepEqual([terms(redis), terms(java)], [['Redis'], ['Java']])
  assert.deepEqual(terms(parse('Java、Go 任选其一。').requirements[0]), ['Java', 'Go'])
  assert.deepEqual(terms(parse('必须掌握 Java、Go 中的任意一种。').requirements[0]), ['Java', 'Go'])
  assert.deepEqual(terms(parse('Must have experience with either Java or Go.').requirements[0]), ['Java', 'Go'])
  const mixed = parse('熟悉 Java 且具备 Go 生产部署经验。')
  assert.deepEqual(mixed.requirements.map(item => item.alternatives[0].depth), ['knowledge', 'production'])
})

test('equivalent aliases and alternative order are deduplicated with all source lines and the stricter hard flag', () => {
  const lines = ['熟悉 K8s 或 Go。', '必须掌握 Golang 或 Kubernetes。', '必须熟悉 JavaScript。', '熟悉 Java。']
  const result = parse(lines.join('\n'))
  assert.equal(result.scopeComplete, true)
  assert.equal(result.requirements.length, 3)
  assert.deepEqual(result.requirements[0].sources, lines.slice(0, 2))
  assert.equal(result.requirements[0].hard, true)
  assert.deepEqual(result.requirements.map(terms), [['Kubernetes', 'Go'], ['JavaScript'], ['Java']])
})

test('mixed operators, unrecognized techniques, count constraints, and incompatible priority cues stay pending', () => {
  for (const clause of [
    '必须掌握 Java 或 Go 和 Python。',
    '必须掌握 Java 或 (Go 且 Python)。',
    '必须有 Java、未知框架的生产部署经验。',
    '本科及以上且必须掌握未登记的云平台。',
    '必须有 Java 17 项目经验。',
    'Must have three years of Java development experience.',
    '必须熟悉 Java 或 Go 优先。',
  ]) {
    const result = parse(clause)
    assert.equal(result.scopeComplete, false, clause)
    assert.equal(result.requirements.length, 0, clause)
    assert.equal(result.unresolved[0].text, clause)
    assert.equal(result.unresolved[0].hard, true)
  }
  const mixed = parse('必须掌握 Java，且熟悉 Go。')
  assert.ok(mixed.requirements.every(item => item.hard))
  assert.equal(parse('本科及以上学历。\n熟悉 Go。').scopeComplete, true)
})

test('production and practical experience requirements cannot become familiarity score rows', () => {
  for (const [clause, depth] of [
    ['必须有 PostgreSQL 生产使用经验。', 'production'],
    ['必须有 PostgreSQL 线上使用经验。', 'production'],
    ['必须有 PostgreSQL 实际运维经验。', 'project'],
    ['Must have practical experience with PostgreSQL.', 'project'],
    ['Must have deployment experience with PostgreSQL.', 'project'],
  ]) {
    const parsed = parse(clause)
    assert.equal(parsed.requirements[0].alternatives[0].depth, depth, clause)
    assert.equal(parsed.requirements[0].hard, true, clause)
    const facts = extractEngineeringFacts('## 技能\n熟悉 PostgreSQL。', { includeProvenance: true })
    const result = assessTechnicalMatch({ ...parsed, candidates: new Map([[parsed.requirements[0].id, facts]]), resumeAvailable: true, retrieval: 'hybrid' })
    assert.equal(result.recommend, false, clause)
    assert.equal(result.hardGaps[0].status, 'partial', clause)
  }
  assert.equal(parse('Have to use Go.').requirements[0].hard, true)
})

test('headings and ambiguous continuation do not hide hard requirements', () => {
  for (const location of [
    '岗位职责：必须有 Go 项目经验。',
    '公司介绍：示例公司\n必备条件：\n熟悉 Go。',
    '公司介绍：示例公司\n关于岗位硬性要求：掌握 Go。',
    '公司介绍：示例公司\nMinimum qualifications:\nGo project experience.',
  ]) {
    const result = parseTechnicalRequirements(`${location}\n任职要求：\n熟悉 Python。`)
    assert.ok(result.requirements.some(item => terms(item)[0] === 'Go' && item.hard), location)
    assert.equal(result.requirements.find(item => terms(item)[0] === 'Python').hard, false, location)
  }
  assert.equal(parseTechnicalRequirements('岗位职责：必须使用 Go 开发').requirements[0].section, 'duties')
  assert.equal(parseTechnicalRequirements('公司简介：示例公司。必须有 Go 项目经验。\n任职要求：熟悉 Python。').scopeComplete, false)
  assert.equal(parseTechnicalRequirements('公司简介：示例公司，必须有 Go 项目经验。\n任职要求：熟悉 Python。').scopeComplete, false)
  const optional = parse('熟悉 Python。\n未知框架加分。')
  assert.equal(optional.scopeComplete, true)
  assert.equal(optional.unresolved[0].section, 'preferred')
  for (const lines of ['必须掌握 Python，\n且熟悉 Go。\n熟悉 Java。', '熟悉 Go（Redis 加分）。\n熟悉 Python。', '熟悉 Go 且 Redis 加分。\n熟悉 Python。']) {
    const result = parse(lines)
    assert.equal(result.scopeComplete, false, lines)
    assert.ok(result.unresolved.some(item => item.section === 'requirements' && item.text.includes('Go')), lines)
  }
})

test('cut and previously truncated scope never allows a high match to recommend', () => {
  const partial = parse('熟悉 Java。\n必须具备 Go 项目经验。', { limit: 19 })
  assert.equal(partial.truncated, true)
  assert.equal(partial.scopeComplete, false)
  assert.deepEqual(partial.requirements.map(terms), [['Java']])
  const alreadyCut = parse('熟悉 Java 和 Go。', { truncated: true })
  const facts = extractEngineeringFacts('## 技能\n熟悉 Java\n熟悉 Go', { includeProvenance: true })
  const score = assessTechnicalMatch({ ...alreadyCut, candidates: new Map(alreadyCut.requirements.map(item => [item.id, facts])), resumeAvailable: true, retrieval: 'hybrid' })
  assert.equal(score.highMatch, true)
  assert.equal(score.recommend, false)
  assert.deepEqual(parseTechnicalRequirements('公司介绍：使用 Redis\n福利待遇：Java 培训').requirements, [])
  assert.deepEqual(parseTechnicalRequirements('').requirements, [])
})

test('labeled browser fixtures map to their original technical queries', () => {
  const fixtures = JSON.parse(readFileSync(new URL('../examples/technical-matching-probe.json', import.meta.url), 'utf8'))
  for (const fixture of fixtures) {
    const parsed = parseTechnicalRequirements(fixture.jd)
    assert.equal(parsed.scopeComplete, true, fixture.id)
    assert.deepEqual(parsed.requirements.map(item => [item.section, item.hard, item.queryText]),
      fixture.queries.map(item => [item.section, item.hard, item.source]), fixture.id)
    const required = fixture.queries.filter(item => item.section === 'requirements')
    const points = required.reduce((total, item) => total + (item.expected === 'direct' ? 1 : item.expected === 'partial' ? 0.5 : 0), 0)
    const highMatch = points > required.length * 0.8
    assert.deepEqual(fixture.expectedOutcome, {
      highMatch,
      recommend: highMatch && required.every(item => !item.hard || item.expected === 'direct'),
    }, fixture.id)
  }
})
