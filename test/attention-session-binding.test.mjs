import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { RedteamStore, dispatch } from '../lib/redteam/store-core.js'
import { bindSession } from '../lib/redteam/session-bindings.js'

test('attention resolves the requesting session binding before the global active target', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dshp-attn-bind-'))
  const store = new RedteamStore(root, { secretKey: randomBytes(32).toString('hex') })
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
  const a = store.openEngagement('alpha').id
  const b = store.openEngagement('beta').id
  store.setActiveEngagement(a)
  const exec = { agent: { session: { id: 'session-owner' } } }
  bindSession(store, exec, b)
  const bound = dispatch(store, { op: 'attention', session: 'session-owner' })
  assert.equal(bound.ok, true)
  assert.equal(bound.engagement, b, 'session binding must beat the unrelated global pointer')
  bindSession(store, exec, null)
  const unbound = dispatch(store, { op: 'attention', session: 'session-owner' })
  assert.equal(unbound.engagement, a, 'unbound session falls back to the global active target')
})
