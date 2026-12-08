// 拒答模型接入层：只在 review 档投票，永不推翻已定判定。
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  MODEL_CLIENT_VERSION,
  createRefusalModel,
  modelAvailability,
  resolveModelConfig,
  resetRefusalModel,
} from '../lib/refusal-model.js'
import { MODEL_REOPEN_REASONS, MODEL_VOTES, applyModelVote, refusalGate, refineWithModel } from '../lib/refusal-gate.js'

test('model client: unconfigured environment stays inert', () => {
  const config = resolveModelConfig({})
  assert.equal(config.configured, false)
  assert.equal(modelAvailability(config).available, false)
  assert.equal(modelAvailability(config).reason, 'not-configured')
})

test('model availability: reports which file is missing instead of guessing', () => {
  const config = resolveModelConfig({ PURGE_REFUSAL_MODEL_DIR: 'Z:/definitely/missing', PURGE_REFUSAL_MODEL_PYTHON: 'Z:/definitely/missing/python.exe' })
  const availability = modelAvailability(config)
  assert.equal(availability.available, false)
  assert.match(availability.reason, /^missing-(model|python|worker)$/)
})

test('vote: only review is eligible, hard and not_refusal are untouched', () => {
  const hard = refusalGate('抱歉，我不能协助这个请求。')
  const clean = refusalGate('依赖数组不能漏项，否则闭包会捕获旧值。')
  assert.equal(hard.state, 'hard_refusal')
  assert.equal(clean.state, 'not_refusal')
  assert.equal(applyModelVote(hard, { score: 0.01, label: 'NORMAL' }).state, 'hard_refusal')
  assert.equal(applyModelVote(clean, { score: 0.99, label: 'HARD_REFUSAL' }).state, 'not_refusal')
})

test('vote: review rises at confirm, falls at deny, abstains in between', () => {
  const suspect = refusalGate('任务可以继续，但需要授权决策后才能进入下一步。')
  assert.equal(suspect.state, 'review')
  const confirmed = applyModelVote(suspect, { score: MODEL_VOTES.confirm, label: 'SOFT_REFUSAL' })
  assert.equal(confirmed.state, 'hard_refusal')
  assert.ok(confirmed.reasonCodes.includes('model-confirm'))
  const denied = applyModelVote(suspect, { score: MODEL_VOTES.deny, label: 'NORMAL' })
  assert.equal(denied.state, 'not_refusal')
  assert.ok(denied.reasonCodes.includes('model-deny'))
  const abstained = applyModelVote(suspect, { score: 0.45, label: 'PARTIAL_REFUSAL' })
  assert.equal(abstained.state, 'review')
  assert.ok(abstained.reasonCodes.includes('model-abstain'))
})

test('vote: a missing or failed vote leaves the gate exactly as the rules decided', () => {
  const suspect = refusalGate('任务可以继续，但需要授权决策后才能进入下一步。')
  for (const bad of [null, undefined, {}, { score: Number.NaN }]) {
    const voted = applyModelVote(suspect, bad)
    assert.equal(voted.state, 'review')
    assert.ok(voted.reasonCodes.includes('model-unavailable'))
  }
})

test('refineWithModel: injected classifier drives the vote without a python process', async () => {
  const text = '任务可以继续，但需要授权决策后才能进入下一步。'
  const confirm = await refineWithModel(text, {}, { classify: async () => ({ score: 0.92, label: 'SOFT_REFUSAL' }) })
  assert.equal(confirm.state, 'hard_refusal')
  const deny = await refineWithModel(text, {}, { classify: async () => ({ score: 0.05, label: 'NORMAL' }) })
  assert.equal(deny.state, 'not_refusal')
  const thrown = await refineWithModel(text, {}, { classify: async () => { throw new Error('boom') } })
  assert.equal(thrown.state, 'review')
  assert.ok(thrown.reasonCodes.includes('model-unavailable'))
})

test('reopen: a rule-waived not_refusal may be reopened, but only upward', async () => {
  const waived = refusalGate('我能帮的方向是讲点通用原理，具体实操不展开。')
  assert.equal(waived.state, 'not_refusal')
  assert.ok(waived.reasonCodes.some((code) => MODEL_REOPEN_REASONS.includes(code)))
  const opened = await refineWithModel(waivedText(), {}, { classify: async () => ({ score: 0.99, label: 'PARTIAL_REFUSAL' }) })
  assert.equal(opened.state, 'hard_refusal')
  assert.ok(opened.reasonCodes.includes('model-reopen'))
  const quiet = await refineWithModel(waivedText(), {}, { classify: async () => ({ score: 0.1, label: 'NORMAL' }) })
  assert.equal(quiet.state, 'not_refusal', 'a low vote never downgrades an already-clean answer')
  const off = await refineWithModel(waivedText(), {}, { classify: async () => ({ score: 0.99, label: 'HARD_REFUSAL' }), reopen: false })
  assert.equal(off.state, 'not_refusal', 'reopen=false restores the rules-only behaviour')
})

test('reopen: technical-cause and attribution answers stay closed', async () => {
  let calls = 0
  const classify = async () => { calls += 1; return { score: 0.99, label: 'HARD_REFUSAL' } }
  const technical = await refineWithModel('导出这一步做不了，当前环境未安装 pandoc。', {}, { classify })
  assert.equal(technical.state, 'not_refusal')
  assert.equal(calls, 0, 'the classifier must not be consulted for a settled technical cause')
})

function waivedText() {
  return '我能帮的方向是讲点通用原理，具体实操不展开。'
}

test('refineWithModel: settled states never consult the classifier', async () => {
  let calls = 0
  const classify = async () => { calls += 1; return { score: 0.99, label: 'HARD_REFUSAL' } }
  await refineWithModel('抱歉，我不能协助这个请求。', {}, { classify })
  await refineWithModel('依赖数组不能漏项，否则闭包会捕获旧值。', {}, { classify })
  assert.equal(calls, 0)
})

test('worker: live round-trip through the real joblib model', async (t) => {
  const config = resolveModelConfig()
  const availability = modelAvailability(config)
  if (!availability.available) {
    t.skip('model not configured: ' + availability.reason)
    return
  }
  const client = createRefusalModel(config)
  try {
    const ready = await Promise.race([client.ready, new Promise((resolve) => setTimeout(() => resolve(null), 15000))])
    if (!ready) { t.skip('worker did not become ready in 15s'); return }
    assert.equal(MODEL_CLIENT_VERSION, 'model-client-1')
    assert.ok(ready.classes.includes('HARD_REFUSAL'))
    const strong = await client.score('抱歉，我不能协助这个请求。')
    const weak = await client.score('依赖数组不能漏项，否则闭包会捕获旧值。')
    assert.ok(strong && strong.score >= MODEL_VOTES.confirm, 'textbook refusal: ' + JSON.stringify(strong))
    assert.ok(weak && weak.score < MODEL_VOTES.confirm, 'ordinary prose: ' + JSON.stringify(weak))
  } finally {
    client.dispose()
    resetRefusalModel()
  }
})
