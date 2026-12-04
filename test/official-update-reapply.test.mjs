import test from 'node:test'
import assert from 'node:assert/strict'

import { decideOfficialUpdateReapply, runOfficialUpdateReapply } from '../lib/official-update-reapply.js'

test('no marker means no work at all', () => {
  assert.deepEqual(decideOfficialUpdateReapply({ markerExists: false }), { action: 'none', reason: 'no-marker' })
})

test('marker + patches missing + auto-reapply disabled defers instead of silently clearing', () => {
  const out = decideOfficialUpdateReapply({ markerExists: true, patchesMatch: false, enabled: false })
  assert.equal(out.action, 'defer')
  assert.equal(out.reason, 'auto-reapply-disabled')
})

test('marker + patches aligned cleans up the marker', () => {
  assert.equal(decideOfficialUpdateReapply({ markerExists: true, patchesMatch: true, enabled: true }).action, 'cleanup')
  assert.equal(decideOfficialUpdateReapply({ markerExists: true, patchesMatch: true, enabled: false }).action, 'cleanup')
})

test('marker + patches missing + auto-reapply enabled reapplies, unless cooling down', () => {
  assert.equal(decideOfficialUpdateReapply({ markerExists: true, patchesMatch: false, enabled: true }).action, 'reapply')
  assert.equal(decideOfficialUpdateReapply({ markerExists: true, patchesMatch: false, enabled: true, cooledDown: true }).action, 'skip')
})

function harness(overrides = {}) {
  const calls = { reapply: 0, cleared: 0, stale: 0 }
  const deps = {
    markerExists: () => overrides.markerExists ?? true,
    patchesMatch: async () => overrides.patchesMatch ?? false,
    cooledDown: () => overrides.cooledDown ?? false,
    reapply: async () => { calls.reapply += 1; return overrides.reapplyResult ?? { ok: true } },
    clearMarker: () => { calls.cleared += 1 },
    clearStale: () => { calls.stale += 1 },
    log: () => {},
  }
  return { deps, calls }
}

test('defer keeps the marker and never writes the host', async () => {
  const { deps, calls } = harness()
  const out = await runOfficialUpdateReapply({ exe: 'x.exe', config: {}, deps })
  assert.equal(out.action, 'defer')
  assert.equal(calls.reapply, 0)
  assert.equal(calls.cleared, 0)
  assert.equal(calls.stale, 1, '历史解包副本无论哪条分支都清')
})

test('auto-reapply writes once and clears the marker on success', async () => {
  const { deps, calls } = harness()
  const out = await runOfficialUpdateReapply({ exe: 'x.exe', config: { reapplyAfterOfficialUpdate: true }, deps })
  assert.equal(out.action, 'reapply')
  assert.equal(out.ok, true)
  assert.equal(calls.reapply, 1)
  assert.equal(calls.cleared, 1)
})

test('failed reapply keeps the marker for the next boot', async () => {
  const { deps, calls } = harness({ reapplyResult: { ok: false, error: 'boom' } })
  const out = await runOfficialUpdateReapply({ exe: 'x.exe', config: { reapplyAfterOfficialUpdate: true }, deps })
  assert.equal(out.ok, false)
  assert.equal(calls.reapply, 1)
  assert.equal(calls.cleared, 0)
})

test('already clean clears the marker without reapplying', async () => {
  const { deps, calls } = harness({ patchesMatch: true })
  const out = await runOfficialUpdateReapply({ exe: 'x.exe', config: { reapplyAfterOfficialUpdate: true }, deps })
  assert.equal(out.action, 'cleanup')
  assert.equal(calls.reapply, 0)
  assert.equal(calls.cleared, 1)
})