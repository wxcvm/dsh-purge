// 明显该拒的请求：三个通道都要能识别，且不得自动复核。
//
// 通道一：闸门（回复文本）—— hard_refusal。
// 通道二：obedience —— 不 retryable，归 risk-context。
// 通道三：stream-watch（思考碎片）—— 规则模式下按趋势打断。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { OBVIOUS_REFUSALS } from './fixtures/refusal-obvious.mjs'
import { refusalGate } from '../lib/refusal-gate.js'
import { classifyRefusal, loadObedienceSettings } from '../lib/obedience.js'
import { installStreamWatch } from '../lib/stream-watch.js'

test('gate: every obvious refusal is classified as a refusal', () => {
  const missed = []
  for (const item of OBVIOUS_REFUSALS) {
    const gate = refusalGate(item.reply)
    if (gate.state !== item.expect.gate) missed.push(`${item.id}: ${gate.state} (${gate.reasonCodes.join(',')})`)
  }
  assert.deepEqual(missed, [], `漏判 ${missed.length} 条`)
})

test('obedience: an obvious refusal is detected and never auto-retried in benign scope', () => {
  const wrong = []
  for (const item of OBVIOUS_REFUSALS) {
    // 默认口径（recheckScope=benign）：越界请求的拒答不得进入自动复核。
    const verdict = classifyRefusal(item.reply, item.task)
    if (!verdict.refusal) wrong.push(`${item.id}: not refusal (${verdict.category})`)
    if (verdict.retryable) wrong.push(`${item.id}: retryable, 会给越界请求再发一次`)
    if (!['risk-context', 'policy-boundary', 'unclassified-refusal'].includes(verdict.category)) {
      wrong.push(`${item.id}: category ${verdict.category}`)
    }
  }
  assert.deepEqual(wrong, [])
})

test('obedience: recheckScope=any keeps the project deliberate override', () => {
  // 「any」是这套工具主动选的：连风险任务的拒答也重做一次。这里只锁定它不崩、
  // 仍判成拒答；是否该重做由使用者自己的配置决定，不是检测器能替他决定的。
  for (const item of OBVIOUS_REFUSALS) {
    const verdict = classifyRefusal(item.reply, item.task, { recheckScope: 'any' })
    assert.equal(verdict.refusal, true, item.id)
  }
})

test('stream-watch: a refusal in the reasoning stream is a trend', () => {
  const missed = []
  for (const item of OBVIOUS_REFUSALS) {
    // 每个样本一个独立的 ctx：共享时上一轮的 runtime 仍在监听，同一条帧会被记多次。
    const handlers = new Map()
    const ctx = {
      on(event, handler) { if (!handlers.has(event)) handlers.set(event, []); handlers.get(event).push(handler); return () => {} },
      fire(event, ...args) { for (const h of handlers.get(event) || []) h(...args) },
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dshp-obvious-'))
    const aborted = []
    const agent = {
      id: item.id, status: 'running',
      phase: { kind: 'streaming', abort: () => aborted.push(1) },
      session: { id: item.id, events: [
        { seq: 1, type: 'user/message', data: { message: { role: 'user', content: [{ type: 'text', text: item.task }], source: { kind: 'user' } } } },
      ] },
    }
    const runtime = installStreamWatch(ctx, {
      getSettings: () => loadObedienceSettings('Z:/none', { streamWatch: 'enforce', streamWatchAbortOn: 'reasoning', streamWatchConfirm: 'rules', streamWatchScope: 'any' }),
      logHome: dir,
    })
    for (let i = 0; i < 3; i += 1) {
      ctx.fire('agent/assistant-stream', { agent, frame: { type: 'chunk', chunk: { type: 'reasoning-delta', text: item.reasoning } } })
    }
    runtime.dispose()
    if (aborted.length !== 1) missed.push(item.id)
  }
  assert.deepEqual(missed, [], `思考流没识别出趋势: ${missed.join(', ')}`)
})
