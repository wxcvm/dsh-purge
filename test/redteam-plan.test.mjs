import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RedteamPlanStore } from '../lib/redteam/plan-store.js'
import { RedteamStore } from '../lib/redteam/store-core.js'

test('redteam plan persists scoped hypotheses through their terminal state', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'purge-plan-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const store = new RedteamPlanStore(root)
  const plan = store.set('eng-1', { objectives: ['verify authorized access'], scope: ['10.0.0.0/24'], deadline: '2026-12-01T00:00:00Z', noise_budget: '1 rps', stop_conditions: 'account lock' })
  assert.equal(plan.scope[0], '10.0.0.0/24')
  const hypothesis = store.hypothesis('eng-1', { statement: 'service exposes an authorized management path', entry: 'https://example', expected_evidence: 'session' })
  assert.equal(hypothesis.status, 'proposed')
  store.updateHypothesis('eng-1', hypothesis.id, 'refuted', 'controlled negative response')
  const loaded = new RedteamPlanStore(root).read('eng-1')
  assert.equal(loaded.hypotheses[0].status, 'refuted')
  assert.equal(loaded.hypotheses[0].evidence, 'controlled negative response')
  assert.throws(() => store.set('eng-1', { deadline: 'not-a-date' }), /deadline/)
  assert.throws(() => store.read('../escape'), /invalid engagement/)
  assert.throws(() => store.updateHypothesis('eng-1', hypothesis.id, 'proposed'), /status/)
})

test('campaign plan participates in store planning snapshot and scheduler state', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'purge-plan-scheduler-'))
  const store = new RedteamStore(root)
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }) })
  const engagement = store.openEngagement('scheduled', ['192.0.2.0/24'])
  const id = engagement.id || engagement
  const initial = store.planningSnapshot(id)
  assert.equal(initial.plan.plan, null)
  const plans = new RedteamPlanStore(store.root)
  plans.set(id, { objectives: ['verify the authorized target'], scope: ['192.0.2.0/24'], deadline: '2099-01-01T00:00:00Z' })
  const hypothesis = plans.hypothesis(id, { statement: 'authorized web entry', expected_evidence: 'observed response' })
  plans.hypothesis(id, { statement: 'independent credential path', expected_evidence: 'verified login' })
  const current = store.planningSnapshot(id)
  assert.equal(current.plan.plan.goal, 'verify the authorized target')
  assert.equal(current.plan.counts.total, 2)
  assert.equal(current.plan.counts.open, 2)
  assert.equal(current.plan.expired, false)
  plans.updateHypothesis(id, hypothesis.id, 'confirmed', 'verified fixture evidence')
  assert.equal(store.getPlan(id).counts.open, 1)
})
