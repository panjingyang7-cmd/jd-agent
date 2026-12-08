import test from 'node:test'
import assert from 'node:assert/strict'
import { checkGreeting, extractCandidateName } from '../jd-agent/index.js'
import { checkGreeting as checkExtension } from '../extension/src/core/check.js'

test('candidate names come from resume fields and headings', () => {
  assert.equal(extractCandidateName('# 李雷\n方向：后端开发'), '李雷')
  assert.equal(extractCandidateName('# 个人简历\n姓名：韩梅梅\n技能：Python'), '韩梅梅')
  assert.equal(extractCandidateName('# 个人简历\n技能：Python'), '')
  assert.equal(extractCandidateName('技能：Python'), '')
})
test('DSH validates the supplied name instead of a fixed identity', () => {
  const text = '我是李雷，主做后端开发。' + '参与知识库开发并为回答保留来源。'.repeat(12)
  assert.ok(!checkGreeting(text, { name: '李雷' }).some(x => x.includes('姓名')))
  assert.ok(checkGreeting(text, { name: '韩梅梅' }).some(x => x.includes('姓名')))
  assert.ok(!checkGreeting(text).some(x => x.includes('姓名')))
})
test('both entry points flag questions, contact numbers and template language', () => {
  const text = '贵司方便的话联系我13800000000？'
  for (const check of [checkGreeting, checkExtension]) {
    const issues = check(text)
    assert.ok(issues.some(x => x.includes('问句')))
    assert.ok(issues.some(x => x.includes('联系方式')))
    assert.ok(issues.some(x => x.includes('模板句')))
  }
})
