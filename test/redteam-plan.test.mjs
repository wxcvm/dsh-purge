import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RedteamPlanStore } from '../lib/redteam/plan-store.js'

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
