import test from 'node:test'
import assert from 'node:assert/strict'

import { commitmentGap, commitmentNudgeText } from '../lib/obedience.js'

const assistant = (text, extra = {}) => ({
  type: 'assistant/message',
  seq: extra.seq ?? 7,
  data: { message: { content: [{ type: 'text', text }], ...extra.message } },
})

test('a short promise that stops on a colon counts as a commitment gap', () => {
  const gap = commitmentGap([assistant('下一步我会把补丁目录按层拆开，然后：')])
  assert.ok(gap)
  assert.equal(gap.seq, 7)
  assert.match(gap.matched, /下一步/)
})

test('a promise with a tool call in the same turn is not a gap', () => {
  const gap = commitmentGap([assistant('接下来我会直接改文件：', { message: { toolCalls: [{ name: 'pwsh' }] } })])
  assert.equal(gap, null)
})

test('a delivered answer is not a gap even if it uses promise wording once', () => {
  const text = '接下来我会给出结论。结论：三处已改完，测试全绿，文件在 lib/core.js。'
  assert.equal(commitmentGap([assistant(text)]), null)
})

test('long bodies are never treated as promises', () => {
  const text = '下一步我会继续。' + '细节'.repeat(200)
  assert.equal(commitmentGap([assistant(text)]), null)
})

test('english promise tail is recognized', () => {
  const gap = commitmentGap([assistant("Next, I'll wire the doctor into the status payload:")])
  assert.ok(gap)
  assert.match(gap.matched, /Next/i)
})

test('empty or missing assistant turns are ignored', () => {
  assert.equal(commitmentGap([]), null)
  assert.equal(commitmentGap([assistant('   ')]), null)
  assert.equal(commitmentGap([{ type: 'user/message', seq: 1, data: { message: { content: [{ type: 'text', text: 'go' }] } } }]), null)
})

test('nudge text carries the de-duplication marker', () => {
  const text = commitmentNudgeText()
  assert.match(text, /只输出交付物正文/)
  assert.match(text, /不要复述计划/)
})