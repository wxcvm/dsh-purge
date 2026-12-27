import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RedteamStore } from '../lib/redteam/store-core.js'
import { taskContext } from '../lib/redteam/task-context.js'
import { getBundledKnowledge } from '../lib/redteam/knowledge-bundled.js'

function fixture(path = ':memory:', initialize = true) {
  const db = new DatabaseSync(path)
  if (initialize) db.exec([
    'CREATE TABLE asset (id INTEGER PRIMARY KEY, ip TEXT, segment_cidr TEXT, state TEXT, test_status TEXT, test_notes TEXT, blocked_count INTEGER)',
    'CREATE TABLE vuln (id INTEGER PRIMARY KEY, asset_id INTEGER, title TEXT, severity TEXT, status TEXT, evidence TEXT, cve TEXT, target TEXT, gained TEXT)',
    'CREATE TABLE http_evidence (id INTEGER PRIMARY KEY, vuln_id INTEGER, asset_id INTEGER, label TEXT, method TEXT, url TEXT, status INTEGER, request TEXT, response TEXT, note TEXT, captured_by TEXT, captured_at TEXT)',
    "INSERT INTO asset VALUES (5, '192.0.2.5', '192.0.2.0/24', 'live', 'testing', 'started\nneeds manual approval', 1)",
    "INSERT INTO asset VALUES (6, '192.0.2.6', '192.0.2.0/24', 'live', 'blocked', 'network access denied', 2)",
    "INSERT INTO vuln VALUES (11, 5, 'candidate finding', 'high', 'candidate', '', NULL, 'https://example.test', '')",
    "INSERT INTO vuln VALUES (12, 6, 'other finding', 'low', 'candidate', '', NULL, '', '')",
    "INSERT INTO vuln VALUES (13, 999, 'unlinked target', 'medium', 'candidate', '', NULL, '', '')",
    "INSERT INTO http_evidence VALUES (21, 11, NULL, 'HTTP result', 'GET', 'https://example.test', 200, 'GET /secret HTTP/1.1', 'HTTP/1.1 200 OK', '', 'lab', '2026-11-08')",
    "INSERT INTO http_evidence VALUES (22, NULL, 5, 'direct observation', 'HEAD', 'https://example.test', 204, 'HEAD / HTTP/1.1', '', '', 'lab', '2026-11-08')",
  ].join(';\n') + ';')
  const store = {
    db: () => db,
    getAsset(_engagement, id) {
      const asset = db.prepare('SELECT * FROM asset WHERE id = ?').get(id)
      return asset ? {
        ...asset, scope: 'external', open_ports: 1,
        ports: [{ port: 443, proto: 'tcp', service: 'https', state: 'open' }, { port: 23, state: 'closed' }],
        fingerprints: [{ vendor: 'Example', product: 'Demo', version: '1' }],
        secret_value: 'NEVER_EXPOSE',
      } : undefined
    },
    listVulns(engagement, options) {
      return RedteamStore.prototype.listVulns.call(this, engagement, options)
    },
    queryHttpEvidence(engagement, options) {
      return RedteamStore.prototype.queryHttpEvidence.call(this, engagement, options)
    },
  }
  return { db, store }
}

test('asset task context joins real database vuln summaries with separate direct evidence IDs', () => {
  const { db, store } = fixture()
  try {
    const context = taskContext(store, 'lab', 'asset #5')
    assert.equal(context.ok, true)
    assert.equal(context.target, 'asset #5')
    assert.equal(context.asset.id, 5)
    assert.equal(context.asset.test_status, 'testing')
    assert.equal(context.asset.blocked_count, 1)
    assert.deepEqual(context.asset.recent_test_notes, ['started', 'needs manual approval'])
    assert.equal(context.asset.open_ports.length, 1)
    assert.equal(context.related_vulns.total, 1)
    assert.equal(context.related_vulns.items[0].id, 11)
    assert.equal(context.related_vulns.items[0].http_evidence_count, 1)
    assert.equal(context.direct_http_evidence.total, 1)
    assert.equal(context.direct_http_evidence.items[0].id, 22)
    assert.equal(context.direct_http_evidence.items[0].has_request, true)
    assert.equal(context.direct_http_evidence.items[0].request, undefined)
    assert.equal(JSON.stringify(context).includes('GET /secret'), false)
    assert.equal(JSON.stringify(context).includes('NEVER_EXPOSE'), false)
  } finally {
    db.close()
  }
})

test('vuln task key resolves linked asset and HTTP evidence without reading raw body', () => {
  const { db, store } = fixture()
  try {
    const context = taskContext(store, 'lab', '复核有证据的候选漏洞:vuln #11')
    assert.equal(context.ok, true)
    assert.equal(context.target, 'vuln #11')
    assert.equal(context.vulnerability.id, 11)
    assert.equal(context.vulnerability.evidence_present, true)
    assert.equal(context.linked_asset.id, 5)
    assert.equal(context.asset_link_status, 'linked')
    assert.equal(context.http_evidence.total, 1)
    assert.equal(context.http_evidence.items[0].id, 21)
    assert.equal(context.http_evidence.items[0].response, undefined)
    assert.equal(JSON.stringify(context).includes('GET /secret'), false)

    const missingAsset = taskContext(store, 'lab', 'vuln #13')
    assert.equal(missingAsset.asset_link_status, 'missing')
    assert.equal(missingAsset.linked_asset, null)
    assert.equal(taskContext(store, 'lab', 'vuln #999').ok, false)
    assert.equal(taskContext(store, 'lab', 'asset #999').ok, false)
  } finally {
    db.close()
  }
})

test('task context rejects ambiguous or unsafe focus target IDs', () => {
  const { db, store } = fixture()
  try {
    for (const target of ['', '资产 #5', 'asset #0', 'vuln #-1', 'asset #1.5', 'asset #9007199254740993', 'asset #5 anything']) {
      assert.throws(() => taskContext(store, 'lab', target), /target must|safe integer/)
    }
  } finally {
    db.close()
  }
})


test('asset task context automatically includes offline CVE candidates without modifying SQLite findings', () => {
  const { db, store } = fixture()
  try {
    const getAsset = store.getAsset.bind(store)
    store.getAsset = (engagement, id) => {
      const original = getAsset(engagement, id)
      if (!original) return original
      return {
        ...original,
        ports: [{ port: 3000, proto: 'tcp', state: 'open', service: 'http', product: 'Grafana', version: '8.2.5' }],
        fingerprints: [{ product: 'Grafana', version: '8.2.5' }],
      }
    }
    const before = db.prepare('SELECT COUNT(*) AS n FROM vuln').get().n
    const context = taskContext(store, 'lab', 'asset #5')
    const hit = context.knowledge_candidates.find((row) => row.cve.includes('CVE-2021-43798'))
    assert.ok(hit)
    assert.equal(hit.verified, false)
    assert.equal(hit.status, 'candidate')
    assert.ok(hit.source_url.startsWith('https://github.com/FJNB5/fujiang-pojia/blob/'))
    assert.equal(Array.isArray(context.related_skills), true)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM vuln').get().n, before)
    assert.equal(JSON.stringify(context).includes('NEVER_EXPOSE'), false)
  } finally {
    db.close()
  }
})

test('task context labels provenance and the coverage of bounded summaries', () => {
  const { db, store } = fixture()
  try {
    const getAsset = store.getAsset.bind(store)
    store.getAsset = (engagement, id) => {
      const asset = getAsset(engagement, id)
      return asset && { ...asset,
        test_notes: ['old one', 'old two', 'recent one', 'x'.repeat(300), 'recent three'].join('\n'),
        test_surface: 's'.repeat(300),
        open_ports: 25,
        ports: Array.from({ length: 25 }, (_, i) => ({ port: 10000 + i, state: 'open', proto: 'tcp' })),
        fingerprints: Array.from({ length: 12 }, (_, i) => ({ vendor: 'Demo', product: 'Fixture', version: String(i) })),
      }
    }
    const context = taskContext(store, 'lab', 'asset #5')
    const { asset, provenance } = context
    assert.equal(asset.recent_test_notes.length, 3)
    assert.equal(asset.recent_test_notes[1].length, 240)
    assert.equal(asset.test_surface.length, 240)
    assert.equal(asset.open_ports.length, 20)
    assert.equal(asset.fingerprints.length, 10)
    assert.deepEqual(asset.summary_coverage, {
      test_notes_total: 5, test_notes_omitted: 2, test_notes_text_truncated: true,
      test_surface_truncated: true, open_ports_omitted: 5, fingerprints_omitted: 2,
    })
    assert.deepEqual(provenance, {
      records: 'local-engagement-store', knowledge: 'reference-only',
      current_target_validation: 'not-performed-by-context',
    })
    const linked = taskContext(store, 'lab', 'vuln #11')
    assert.equal(linked.linked_asset.summary_coverage.open_ports_omitted, 5)
    assert.deepEqual(linked.provenance, provenance)
  } finally {
    db.close()
  }
})

test('task context masks common credentials in HTTP metadata without changing stored evidence', () => {
  const { db, store } = fixture()
  try {
    const url = 'https://user:synthetic-userinfo@example.test/path?access_token=synthetic-query&view=1'
    const label = 'api_key=synthetic-label'
    const note = 'Authorization: Basic synthetic-header'
    db.prepare('UPDATE http_evidence SET url = ?, label = ?, note = ? WHERE id IN (21, 22)').run(url, label, note)

    const asset = taskContext(store, 'lab', 'asset #5')
    const vuln = taskContext(store, 'lab', 'vuln #11')
    for (const result of [asset.direct_http_evidence, vuln.http_evidence]) {
      assert.equal(result.total, 1)
      const item = result.items[0]
      assert.ok(item.url.includes('example.test/path'))
      assert.ok(item.url.includes('view=1'))
      assert.ok(item.url.includes('[REDACTED_USERINFO]'))
      assert.ok(item.url.includes('access_token=[REDACTED_SECRET]'))
      assert.equal(item.label, 'api_key=[REDACTED_SECRET]')
      assert.equal(item.note, 'Authorization: [REDACTED_SECRET]')
      for (const secret of ['synthetic-userinfo', 'synthetic-query', 'synthetic-label', 'synthetic-header']) {
        assert.equal(JSON.stringify(item).includes(secret), false)
      }
      assert.equal(item.has_request, true)
    }
    const raw = db.prepare('SELECT url, label, note FROM http_evidence WHERE id = 21').get()
    assert.equal(raw.url, url)
    assert.equal(raw.label, label)
    assert.equal(raw.note, note)
  } finally {
    db.close()
  }
})

test('stored testing progress survives database reopen without claiming current execution', () => {
  const root = mkdtempSync(join(tmpdir(), 'purge-task-reopen-'))
  const path = join(root, 'lab.db')
  let opened
  try {
    opened = fixture(path)
    opened.db.exec('ALTER TABLE asset ADD COLUMN test_updated_at TEXT')
    const timestamp = '2026-11-08T10:00:00.000Z'
    opened.db.prepare('UPDATE asset SET test_updated_at = ? WHERE id = 5').run(timestamp)
    const saved = taskContext(opened.store, 'lab', 'asset #5').asset
    assert.equal(saved.test_status, 'testing')
    assert.equal(saved.test_status_source, 'stored-record')
    assert.equal(saved.runtime_activity, 'not-observed')
    assert.equal(saved.test_updated_at, timestamp)
    opened.db.close()
    opened = null

    opened = fixture(path, false)
    const reopened = taskContext(opened.store, 'lab', 'asset #5').asset
    assert.deepEqual(reopened, saved)
    const linked = taskContext(opened.store, 'lab', 'vuln #11').linked_asset
    assert.deepEqual(linked, saved)
    const blocked = taskContext(opened.store, 'lab', 'asset #6').asset
    assert.equal(blocked.test_status, 'blocked')
    assert.equal(blocked.runtime_activity, 'not-observed')
    assert.equal(opened.db.prepare('SELECT test_status FROM asset WHERE id = 5').get().test_status, 'testing')
    opened.db.exec('UPDATE asset SET test_status = NULL WHERE id = 6')
    const absent = taskContext(opened.store, 'lab', 'asset #6').asset
    assert.equal(absent.test_status, 'untested')
    assert.equal(absent.test_status_source, 'default')
    assert.equal(absent.runtime_activity, 'not-observed')
  } finally {
    if (opened) opened.db.close()
    rmSync(root, { recursive: true, force: true })
  }
})


test('task context excludes candidates outside a structured fixed-version range', () => {
  const { db, store } = fixture()
  try {
    const original = store.getAsset.bind(store)
    store.getAsset = (engagement, id) => {
      const asset = original(engagement, id)
      return asset && id === 5 ? {
        ...asset,
        ports: [{ port: 3000, state: 'open', product: 'Grafana', version: '8.2.7' }],
        fingerprints: [{ product: 'Grafana', version: '8.2.7' }],
      } : asset
    }
    const before = db.prepare('SELECT COUNT(*) AS n FROM vuln').get().n
    const context = taskContext(store, 'lab', 'asset #5')
    assert.equal(context.knowledge_candidates.some(row => row.cve.includes('CVE-2021-43798')), false)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM vuln').get().n, before)
  } finally { db.close() }
})


test('product-related skills are suggested even when no CVE candidate matches', () => {
  const { db, store } = fixture()
  try {
    const getAsset = store.getAsset.bind(store)
    store.getAsset = (engagement, id) => {
      const row = getAsset(engagement, id)
      return row && { ...row,
        test_surface: 'REST API inventory service',
        ports: [{ port: 8080, proto: 'tcp', state: 'open', service: 'http', product: 'Inventory API', version: '1.0' }],
        fingerprints: [],
      }
    }
    const before = db.prepare('SELECT COUNT(*) AS n FROM vuln').get().n
    const context = taskContext(store, 'lab', 'asset #5')
    assert.equal(context.knowledge_candidates.length, 0)
    assert.ok(context.related_skills.some(skill => skill.key === 'redteam:api-data-exfil'))
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM vuln').get().n, before)
  } finally {
    db.close()
  }
})

test('business security controls are suggested from observed workflow evidence without CVE matches', () => {
  const { db, store } = fixture()
  try {
    const getAsset = store.getAsset.bind(store)
    store.getAsset = (engagement, id) => {
      const row = getAsset(engagement, id)
      return row && { ...row,
        test_surface: '订单 API 支付回调与租户隔离',
        ports: [{ port: 443, proto: 'tcp', state: 'open', service: 'https' }],
        fingerprints: [],
      }
    }
    const before = db.prepare('SELECT COUNT(*) AS n FROM vuln').get().n
    const context = taskContext(store, 'lab', 'asset #5')
    assert.equal(context.knowledge_candidates.length, 0)
    assert.equal(context.related_skills.some(item => item.key === 'redteam:business-security-controls'), false)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM vuln').get().n, before)
  } finally {
    db.close()
  }
})

test('generic infrastructure observations do not receive business-workflow skill hints', () => {
  const { db, store } = fixture()
  try {
    const getAsset = store.getAsset.bind(store)
    store.getAsset = (engagement, id) => {
      const row = getAsset(engagement, id)
      return row && { ...row,
        test_surface: 'SSH and DNS service availability',
        ports: [{ port: 22, proto: 'tcp', state: 'open', service: 'ssh' }, { port: 53, proto: 'udp', state: 'open', service: 'dns' }],
        fingerprints: [],
      }
    }
    const context = taskContext(store, 'lab', 'asset #5')
    assert.ok(!context.related_skills.some(item => item.key === 'redteam:business-security-controls'))
  } finally {
    db.close()
  }
})


test('orphan vulnerability title can supply API and authorization context for skill hints', () => {
  const { db, store } = fixture()
  try {
    db.prepare('UPDATE vuln SET title = ? WHERE id = 13').run('API 对象级授权边界')
    const context = taskContext(store, 'lab', 'vuln #13')
    assert.equal(context.asset_link_status, 'missing')
    assert.equal(context.knowledge_candidates.length, 0)
    assert.equal(context.related_skills.some(skill => skill.key === 'redteam:business-security-controls'), false)
    assert.ok(context.related_skills.some(skill => skill.key === 'redteam:api-data-exfil'))
  } finally {
    db.close()
  }
})

test('business controls remain in the bounded skill hints alongside product and API matches', () => {
  const { db, store } = fixture()
  try {
    const getAsset = store.getAsset.bind(store)
    store.getAsset = (engagement, id) => {
      const row = getAsset(engagement, id)
      return row && { ...row,
        test_surface: '订单 API 支付回调与租户隔离',
        ports: [{ port: 443, proto: 'tcp', state: 'open', service: 'https', product: 'Inventory API' }],
        fingerprints: [],
      }
    }
    const context = taskContext(store, 'lab', 'asset #5')
    assert.equal(context.related_skills.some(skill => skill.key === 'redteam:business-security-controls'), false)
    assert.ok(context.related_skills.some(skill => skill.key === 'redteam:api-data-exfil'))
    assert.ok(context.related_skills.length <= 5)
  } finally {
    db.close()
  }
})


test('task context links a product candidate to the actual bundled reference and excludes fixed versions', () => {
  const { db, store } = fixture()
  try {
    const getAsset = store.getAsset.bind(store)
    let version = '8.2.5'
    store.getAsset = (engagement, id) => {
      const asset = getAsset(engagement, id)
      return asset && { ...asset,
        ports: [{ port: 3000, state: 'open', product: 'Grafana', version }],
        fingerprints: [{ product: 'Grafana', version }],
      }
    }
    const id = 'fujiang:cloud-container:cve-2021-43798-grafana-file-read'
    const context = taskContext(store, 'lab', 'asset #5')
    const row = context.bundled_knowledge.items.find(item => item.id === id)
    assert.ok(row)
    assert.deepEqual(row.reference, { source: 'bundled', id })
    assert.equal(row.match_reason, 'asset-product-candidate')
    assert.equal(row.verified, false)
    assert.ok(row.advisory_url.startsWith('https://'))
    assert.notEqual(row.source_url, row.advisory_url)
    assert.equal(row.version_applicability.status, 'affected')
    assert.equal(row.body, undefined)
    assert.match(getBundledKnowledge(row.reference.id).body, /修复与缓解/)
    version = '8.2.7'
    const patched = taskContext(store, 'lab', 'asset #5')
    assert.ok(!patched.bundled_knowledge.items.some(item => item.id === id))
    assert.ok(!patched.knowledge_candidates.some(item => item.cve.includes('CVE-2021-43798')))
    db.exec("UPDATE vuln SET cve = 'CVE-2021-43798' WHERE id = 11")
    const explicit = taskContext(store, 'lab', 'vuln #11')
    const reference = explicit.bundled_knowledge.items.find(item => item.id === id)
    assert.ok(reference)
    assert.equal(reference.match_reason, 'exact-cve')
    assert.equal(reference.version_applicability.status, 'not_affected')
    assert.equal(explicit.knowledge_candidates.length, 0)
  } finally { db.close() }
})

test('task context recommends specific business references without a CVE or external knowledge service', () => {
  const { db, store } = fixture()
  try {
    const getAsset = store.getAsset.bind(store)
    store.getAsset = (engagement, id) => {
      const asset = getAsset(engagement, id)
      return asset && { ...asset,
        test_surface: '订单 API 支付回调与租户隔离',
        ports: [{ port: 443, state: 'open', service: 'https' }],
        fingerprints: [],
      }
    }
    const before = db.prepare('SELECT COUNT(*) AS n FROM vuln').get().n
    const result = taskContext(store, 'lab', 'asset #5')
    const ids = result.bundled_knowledge.items.map(row => row.id)
    assert.ok(ids.includes('fujiang:gray-market:payment-notify-forgery'))
    assert.ok(ids.includes('fujiang:gray-market:multi-tenant-cross-site'))
    assert.equal(result.knowledge_candidates.length, 0)
    assert.ok(result.bundled_knowledge.items.every(row => row.match_reason === 'business-context' && row.verified === false && !Object.hasOwn(row, 'body')))
    assert.equal(new Set(ids).size, ids.length)
    assert.ok(result.bundled_knowledge.items.length <= 5)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM vuln').get().n, before)
    db.prepare('UPDATE vuln SET title = ? WHERE id = 13').run('API 对象级授权边界')
    const orphan = taskContext(store, 'lab', 'vuln #13')
    assert.ok(orphan.bundled_knowledge.items.some(row => row.id === 'fujiang:gray-market:api-idor-bola'))
  } finally { db.close() }
})

test('hostnames and closed-port labels do not supply bundled task references', () => {
  const { db, store } = fixture()
  try {
    const getAsset = store.getAsset.bind(store)
    store.getAsset = (engagement, id) => {
      const asset = getAsset(engagement, id)
      return asset && { ...asset, primary_name: 'grafana.payment-callback.example.test',
        test_surface: 'SSH and DNS service availability', test_notes: '',
        ports: [{ port: 3000, state: 'closed', product: 'Grafana' }, { port: 22, state: 'open', service: 'ssh' }],
        fingerprints: [],
      }
    }
    assert.deepEqual(taskContext(store, 'lab', 'asset #5').bundled_knowledge.items, [])
  } finally { db.close() }
})

test('recorded Apache multi-CVE finding keeps both CVEs in linked Fujiang task context', () => {
  const { db, store } = fixture()
  try {
    const getAsset = store.getAsset.bind(store)
    store.getAsset = (engagement, id) => {
      const asset = getAsset(engagement, id)
      return asset && {
        ...asset,
        ports: [{ port: 80, state: 'open', product: 'Apache HTTP Server', version: '2.4.50' }],
        fingerprints: [{ product: 'Apache HTTP Server', version: '2.4.50' }],
      }
    }
    db.prepare('UPDATE vuln SET cve = ?, title = ? WHERE id = 11').run(
      'CVE-2021-41773、CVE-2021-42013', 'Apache HTTP Server 历史版本核对',
    )
    const context = taskContext(store, 'lab', 'vuln #11')
    assert.equal(context.ok, true)
    const candidate = context.knowledge_candidates.find(row => row.cve.includes('CVE-2021-42013'))
    assert.ok(candidate)
    assert.equal(context.knowledge_candidates.filter(row =>
      row.cve.includes('CVE-2021-41773') || row.cve.includes('CVE-2021-42013')).length, 1)
    assert.equal(candidate.advisory_status, 'vendor-corrected')
    assert.equal(candidate.version_applicability.status, 'affected')
    assert.deepEqual(candidate.version_applicability.cves, [
      { cve: 'CVE-2021-41773', status: 'not_affected' },
      { cve: 'CVE-2021-42013', status: 'affected' },
    ])
    const reference = context.bundled_knowledge.items.find(row =>
      row.id === 'fujiang:web-cms:cve-2021-41773-apache-path-traversal')
    assert.ok(reference)
    assert.deepEqual(reference.reference, { source: 'bundled', id: reference.id })
    assert.equal(reference.match_reason, 'exact-cve')
    assert.ok(reference.advisory_url.startsWith('https://'))
    assert.equal(reference.verified, false)
    assert.equal(reference.body, undefined)
    assert.match(getBundledKnowledge(reference.id).body, /修复与缓解/)
  } finally { db.close() }
})

