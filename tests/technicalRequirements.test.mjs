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

test('explicit technical requirements inside background or benefits still suspend recommendation', () => {
  const facts = extractEngineeringFacts('## 技能\n熟悉 Python。', { includeProvenance: true })
  for (const line of [
    '公司简介：示例公司。必须精通 Java。',
    '公司介绍：示例公司，必须熟练使用 Java。',
    '福利待遇：带薪年假。务必掌握 Java。',
    '福利待遇：带薪年假。Must be proficient in Java.',
    '公司简介：示例公司。应聘者必须精通 Java。',
    '福利待遇：带薪年假。Candidates must know Java.',
    '福利待遇：带薪年假。Applicants must have Java project experience.',
    '公司介绍：示例公司。Java 项目经验不可缺。',
    '公司介绍：示例公司。Java 至少三年项目经验是硬性要求。',
    '公司介绍：示例公司。Java 三年经验是硬性要求。',
    '公司介绍：示例公司。Java/Spring Boot 项目经验是硬性要求。',
    '公司介绍：示例公司。具备 Java 项目经验是硬性要求。',
    '公司介绍：示例公司。熟练使用 Java 是硬性要求。',
    '福利待遇：带薪年假。Java project experience is required.',
    '福利待遇：带薪年假。Java experience is required for this role.',
    '福利待遇：带薪年假。Java project experience is a must.',
    '公司介绍：示例公司。Scala 项目经验不可缺。',
    '福利待遇：带薪年假。Scala programming experience is required.',
  ]) {
    const result = parseTechnicalRequirements(`${line}\n任职要求：熟悉 Python。`)
    assert.equal(result.scopeComplete, false, line)
    assert.equal(result.unresolved.length, 1, line)
    assert.equal(result.unresolved[0].hard, true, line)
    assert.ok(line.endsWith(result.unresolved[0].text), line)
    assert.deepEqual(result.requirements.map(terms), [['Python']], line)
    const match = assessTechnicalMatch({ ...result, candidates: new Map(result.requirements.map(item => [item.id, facts])), resumeAvailable: true, retrieval: 'keyword' })
    assert.equal(match.score, 100, line)
    assert.equal(match.recommend, false, line)
  }
  for (const line of [
    '公司介绍：示例公司。公司产品必须支持 Java。',
    '福利待遇：带薪年假。Java 课程可选。',
    '公司介绍：示例公司。Java is required for the billing service.',
    '福利待遇：公司补贴，必须熟练填写报销单。',
    '福利待遇：差补。Must know the travel reimbursement policy.',
  ]) {
    const result = parseTechnicalRequirements(`${line}\n任职要求：熟悉 Python。`)
    assert.equal(result.scopeComplete, true, line)
    assert.deepEqual(result.unresolved, [], line)
    assert.deepEqual(result.requirements.map(terms), [['Python']], line)
  }
})

test('explicit single-tech experience waivers leave coverage and recommendation intact', () => {
  const facts = extractEngineeringFacts('## 技能\n熟悉 Python。', { includeProvenance: true })
  const score = parsed => assessTechnicalMatch({ ...parsed,
    candidates: new Map(parsed.requirements.map(item => [item.id, facts])), resumeAvailable: true, retrieval: 'hybrid' })
  for (const waiver of [
    'Java project experience is not required.',
    'No Java project experience required.',
    'No prior Java project experience is required.',
    'Java project experience not required.',
    'No Node.js hands-on project experience required.',
    '不要求 Java 项目经验。',
    'Java 项目经验不作硬性要求。',
    '无需具备 Java 项目经验。',
  ]) {
    for (const heading of ['任职要求', '必备条件']) {
      const parsed = parseTechnicalRequirements(`${heading}：\n必须熟悉 Python。\n${waiver}`)
      assert.deepEqual(parsed.requirements.map(item => [terms(item), item.hard]), [[['Python'], true]], waiver)
      assert.deepEqual(parsed.unresolved, [], waiver)
      const result = score(parsed)
      assert.equal(result.score, 100, waiver)
      assert.equal(result.recommend, true, waiver)
      assert.deepEqual(result.hardGaps, [], waiver)
    }
  }
  for (const clause of [
    'Java project experience is not required unless working on billing.',
    'Java project experience is not required, except for billing.',
    'Java project experience is not required.\nExcept for preferred applicants.',
    'Java project experience is not required.\n- Except for preferred applicants.',
    '本科学历者，无需 Java 项目经验。',
    '本科学历者\n无需 Java 项目经验。',
    '本科学历者：\n无需 Java 项目经验。',
    '无需 Java 项目经验。\n本科学历者除外。',
    'Degree holders only, Java project experience is not required.',
    'Degree holders only:\nJava project experience is not required.',
    'Java project experience is not required.\nDegree holders excepted.',
    'No Java project experience. Familiarity required.',
    'No Java project experience: familiarity required.',
    '无需 Java 项目经验：熟悉。',
    '不要求 Java 项目经验，但必须掌握 Go。',
    'Java project experience is not required，且熟悉 Go。',
    '不要求 Java 项目经验的工具使用，且必须掌握 Go。',
    'Must not use Java.',
  ]) {
    const parsed = parse(`必须熟悉 Python。\n${clause}`)
    const result = score(parsed)
    assert.equal(result.recommend, false, clause)
    assert.ok(parsed.unresolved.some(item => clause.split('\n').includes(item.text) && (item.hard || item.section === 'requirements')), clause)
  }
  const separateRequirement = score(parse('必须熟悉 Python。\n必须熟悉 Java。\nJava project experience is not required.'))
  assert.equal(separateRequirement.recommend, false)
  assert.deepEqual(separateRequirement.hardGaps.map(item => item.text), ['必须熟悉 Java。'])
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

test('an OR condition retains different experience and actions for the same technology', () => {
  const cache = '必须有 Redis 缓存实操或 Redis 生产部署经验。'
  const deployment = '必须有 Redis 生产部署经验或 Redis 缓存实操。'
  const examples = [
    '## 项目经历\n### 虚构预约服务\n- 本人使用 Redis 缓存预约查询。',
    '## 项目经历\n### 虚构预约服务\n- 本人将 Redis 部署到生产环境。',
  ]
  for (const clause of [cache, deployment]) {
    const parsed = parse(clause)
    assert.equal(parsed.scopeComplete, true)
    assert.equal(parsed.requirements.length, 1)
    const [criterion] = parsed.requirements
    assert.equal(criterion.hard, true)
    assert.deepEqual(criterion.alternatives.map(option => [option.terms[0], option.depth, option.actions[0]]).sort(),
      [['Redis', 'production', '部署'], ['Redis', 'project', '缓存']])
    const score = resume => {
      const facts = extractEngineeringFacts(resume, { includeProvenance: true })
      return assessTechnicalMatch({ ...parsed, candidates: new Map([[criterion.id, facts]]), resumeAvailable: true, retrieval: 'keyword' })
    }
    for (const resume of examples) {
      const result = score(resume)
      assert.equal(result.score, 100, clause)
      assert.equal(result.recommend, true, clause)
    }
    assert.equal(score('## 技能\n熟悉 Redis。').recommend, false, clause)
  }

  const reordered = parse(cache + '\n' + deployment)
  assert.equal(reordered.requirements.length, 1)
  assert.deepEqual(reordered.requirements[0].sources, [cache, deployment])
  const aliases = parse('必须有 PostgreSQL 项目经验或 Postgres 项目经验。')
  assert.equal(aliases.requirements[0].alternatives.length, 1)
  const sameDepth = parse('必须有 Redis 缓存实操或 Redis 实际部署经验。')
  assert.deepEqual(sameDepth.requirements[0].alternatives.map(option => [option.depth, option.actions[0]]),
    [['project', '缓存'], ['project', '部署']])
  const scoped = parse('必须有 Pydantic 请求校验实操或 Pydantic 校验实操。')
  assert.deepEqual(scoped.requirements[0].alternatives.map(option => option.qualifiers?.map(group => group[0]) ?? []), [['请求'], []])
})
