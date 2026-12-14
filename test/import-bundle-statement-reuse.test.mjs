import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RedteamStore } from '../lib/redteam/store-core.js'

test('importBundle reuses prepared statements across a multi-asset batch', () => {
  const root = mkdtempSync(join(tmpdir(), 'purge-import-prepare-'))
  const store = new RedteamStore(root, { secretKey: '' })
  try {
    store.openEngagement('bench', ['10.0.0.0/8'], { bindCurrent: false })
    const db = store.db('bench')
    const originalPrepare = db.prepare.bind(db)
    let prepares = 0
    db.prepare = (sql) => { prepares++; return originalPrepare(sql) }
    const assets = Array.from({ length: 25 }, (_, i) => ({
      ip: `10.0.0.${i + 1}`,
      state: 'live',
      primary_name: `h${i}.bench.local`,
      provenance: 'passive',
      tool: 'bench',
      names: [{ name: `h${i}.bench.local`, kind: 'domain' }],
      ports: [
        { port: 443, proto: 'tcp', state: 'open', service: 'https', product: 'bench', version: '1', fingerprints: [{ category: 'web', product: 'bench' }] },
        { port: 8443, proto: 'tcp', state: 'open', service: 'https-alt', product: 'bench', version: '1' },
      ],
    }))
    const first = store.importBundle('bench', { scan: { tool: 'bench', argv: ['bench'] }, assets })
    assert.equal(first.counts.assets, 25)
    assert.equal(first.counts.ports, 50)
    assert.equal(first.counts.services, 50)
    assert.equal(first.counts.fingerprints, 25)
    // Per-row preparation used hundreds of statements for this batch. A fixed
    // set of cached statements keeps the count independent of input size.
    assert.ok(prepares < 40, `expected cached statements, observed ${prepares} prepare() calls`)
    const firstPrepareCount = prepares
    const second = store.importBundle('bench', { scan: { tool: 'bench', argv: ['bench'] }, assets })
    assert.equal(prepares - firstPrepareCount, firstPrepareCount, 'a second batch needs the same fixed statement set')
    assert.equal(second.counts.services_refreshed, 50)
    assert.equal(second.counts.fingerprints_refreshed, 25)
    assert.equal(second.stats.assets, 25)
    assert.equal(second.stats.openPorts, 50)
  } finally {
    store.close()
    rmSync(root, { recursive: true, force: true })
  }
})
