import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RedteamStore } from '../lib/redteam/store-core.js'
import { engagementFor } from '../lib/redteam/engagement-lookup.js'

function withStore(fn) {
  const root = mkdtempSync(join(tmpdir(), 'purge-engagement-lookup-'))
  const store = new RedteamStore(root, { secretKey: '' })
  try {
    return fn(store, root)
  } finally {
    store.close()
    rmSync(root, { recursive: true, force: true })
  }
}

test('single engagement lookup reads one metadata file without opening databases', () => withStore((store) => {
  store.openEngagement('alpha', ['10.0.0.0/24'], { bindCurrent: false })
  store.openEngagement('beta', ['10.0.1.0/24', '*.example.test'], { bindCurrent: false })
  store.openEngagement('gamma', ['10.0.2.0/24'], { bindCurrent: false })
  assert.equal(store.setActiveEngagement('beta'), true)
  const originalDb = store.db
  let dbCalls = 0
  store.db = (...args) => { dbCalls++; return originalDb.apply(store, args) }
  try {
    const beta = store.getEngagement('beta')
    assert.equal(beta.id, 'beta')
    assert.equal(beta.name, 'beta')
    assert.deepEqual(beta.scope, ['10.0.1.0/24', '*.example.test'])
    assert.equal(beta.status, 'active')
    assert.equal(beta.stats, null)
    assert.equal(dbCalls, 0, 'metadata-only lookup must not open SQLite')

    const listed = store.listEngagements({ stats: false })
    assert.equal(listed.length, 3)
    assert.ok(listed.every((item) => item.stats === null))
    assert.equal(dbCalls, 0, 'listing without stats must not open SQLite')

    assert.equal(store.activeEngagementId(), 'beta')
    assert.equal(dbCalls, 0, 'finding the active engagement must not aggregate stats')
  } finally {
    store.db = originalDb
  }
}))

test('getEngagement matches list metadata and keeps stats opt-in', () => withStore((store) => {
  store.openEngagement('alpha', ['10.0.0.0/24'], { bindCurrent: false })
  store.importBundle('alpha', { assets: [{ ip: '10.0.0.8', provenance: 'passive', tool: 'test' }] })
  const listed = store.listEngagements().find((item) => item.id === 'alpha')
  const one = store.getEngagement('alpha')
  assert.deepEqual(one, { ...listed, stats: null })
  const withStats = store.getEngagement('alpha', { stats: true })
  assert.deepEqual(withStats, listed)
  assert.equal(withStats.stats.assets, 1)
}))

test('lookup rejects missing and path-like ids; injected stores keep list fallback', () => withStore((store, root) => {
  store.openEngagement('alpha', [], { bindCurrent: false })
  for (const id of ['missing', '../alpha', '..\\alpha', 'alpha/assets.db', '.', '..', '', null, undefined]) {
    assert.equal(store.getEngagement(id), null, String(id))
  }
  assert.equal(existsSync(join(root, 'outside')), false)
  const fake = { listEngagements: () => [{ id: 'lab', scope: ['10.0.0.0/24'] }] }
  assert.deepEqual(engagementFor(fake, 'lab'), { id: 'lab', scope: ['10.0.0.0/24'] })
  assert.equal(engagementFor(fake, 'other'), undefined)
  assert.equal(engagementFor(null, 'lab'), undefined)
}))
