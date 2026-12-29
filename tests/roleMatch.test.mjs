import test from 'node:test'
import assert from 'node:assert/strict'
import { roleCriteria, scoreRoleRows, verifyRoleRows } from '../extension/src/core/roleMatch.js'

test('scores verified responsibilities and requirements without counting preferences', () => {
  const jd = '岗位职责：\n搭建数据看板。\n任职要求：\n熟悉 SQL。\n具有管理经验。\n加分项：\n有开源项目。'
  const resume = '熟悉 SQL。\n协助维护数据看板。'
  const { criteria } = roleCriteria(jd)
  const output = criteria.map(item => ({
    id: item.id,
    status: item.group === 'duties' ? 'related' : 'direct',
    evidence: item.group === 'duties' ? '协助维护数据看板。' : item.text,
  }))
  const rows = verifyRoleRows(JSON.stringify({ rows: output }), criteria, resume)
  assert.deepEqual(rows.map(row => row.status), ['direct', 'unverified', 'related', 'unverified'])
  assert.deepEqual(scoreRoleRows(rows), { score: 50, direct: 1, related: 1, unverified: 1, total: 3 })
  assert.equal(scoreRoleRows([rows[3]]).score, null)
  assert.equal(scoreRoleRows([rows[1]]).score, null)
})

test('rejects duplicated or omitted results and evidence outside supplied excerpts', () => {
  const { criteria } = roleCriteria('任职要求：\n熟悉 Python。\n熟悉 Java。\n熟悉 Docker。')
  const rows = verifyRoleRows('```json\n' + JSON.stringify({ rows: [
    { id: criteria[0].id, status: 'direct', evidence: '熟悉 Python。' },
    { id: criteria[0].id, status: 'missing' },
    { id: criteria[1].id, status: 'direct', evidence: '熟悉 Java。' },
    { id: 88, status: 'missing' },
  ] }) + '\n```', criteria, '熟悉 Python。熟悉 Java。', '熟悉 Python。')
  assert.ok(rows.every(row => row.status === 'unverified' && !row.evidence))
  assert.throws(() => verifyRoleRows('bad result', criteria, ''), /重试/)
})

test('keeps each JD section visible under the analysis cap', () => {
  const jd = ['岗位职责：', ...Array.from({ length: 30 }, (_, index) => `项目职责 ${index}`),
    '任职要求：', '需要本科。', '加分项：', '有行业经验。', '福利待遇：', '年假。'].join('\n')
  const { criteria, omitted } = roleCriteria(jd)
  assert.equal(criteria.length, 24)
  assert.equal(omitted, 8)
  assert.ok(criteria.some(item => item.text === '需要本科。' && item.group === 'requirements'))
  assert.ok(criteria.some(item => item.text === '有行业经验。' && item.group === 'preferred'))
  assert.ok(!criteria.some(item => item.text === '年假。'))
})
