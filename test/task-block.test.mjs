import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DDL, RedteamStore, migrate } from '../lib/redteam/store-core.js'
import { nextTaskCard, planUntestedAssetTasks, unblockedTaskWindow } from '../lib/redteam/score-triage.js'

const methods = {
  db(id) { return this.databases[id] },
  recordTaskBlock: RedteamStore.prototype.recordTaskBlock,
  blockedTaskKeys: RedteamStore.prototype.blockedTaskKeys,
  hardBlockedTaskKeys: RedteamStore.prototype.hardBlockedTaskKeys,
  listTaskBlocks: RedteamStore.prototype.listTaskBlocks,
  clearTaskBlock: RedteamStore.prototype.clearTaskBlock,
}

test('confirmed blocked keys persist across database reopen and do not cross engagements', () => {
  const root = mkdtempSync(join(tmpdir(), 'redteam-task-blocks-'))
  const labPath = join(root, 'lab.db')
  const otherPath = join(root, 'other.db')
  let lab = new DatabaseSync(labPath)
  const other = new DatabaseSync(otherPath)
  const store = { ...methods, databases: { lab, other } }
  const key = '漏洞发现:asset #8'
  try {
    lab.exec(DDL)
    other.exec(DDL)
    lab.exec(DDL) // DDL must be reentrant for an existing engagement
    store.recordTaskBlock('lab', key, 'waiting for permission')
    assert.deepEqual(store.blockedTaskKeys('lab'), [key])
    assert.deepEqual(store.blockedTaskKeys('other'), [])

    // Second write updates the reason without creating another block.
    store.recordTaskBlock('lab', key, 'access approval still pending')
    const page = store.listTaskBlocks('lab')
    assert.equal(page.total, 1)
    assert.equal(page.items[0].task_key, key)
    assert.equal(page.items[0].reason, 'access approval still pending')
    assert.match(page.items[0].blocked_at, /^\d{4}-\d\d-/)

    lab.close()
    lab = new DatabaseSync(labPath)
    store.databases.lab = lab
    lab.exec(DDL)
    assert.deepEqual(store.blockedTaskKeys('lab'), [key])

    const assets = Array.from({ length: 70 }, (_, index) => ({
      id: index + 1, ip: '192.0.2.' + (index + 1), state: 'live', test_status: 'untested',
    }))
    for (const asset of assets.slice(0, 39)) {
      store.recordTaskBlock('lab', '漏洞发现:asset #' + asset.id, 'test environment unavailable')
    }
    const picked = unblockedTaskWindow(assets, '漏洞发现', 'asset', store.blockedTaskKeys('lab'))
    assert.equal(picked.skipped.length, 39)
    assert.deepEqual(picked.items.map((asset) => asset.id),
      Array.from({ length: 30 }, (_, index) => index + 40))
    assert.equal(nextTaskCard(planUntestedAssetTasks(picked.items)).target, 'asset #40')

    const first = store.listTaskBlocks('lab', { limit: 10 })
    assert.equal(first.total, 39)
    assert.equal(first.items.length, 10)
    assert.equal(first.hasMore, true)
    assert.equal(first.nextOffset, 10)
    assert.equal(store.listTaskBlocks('lab', { limit: 10, offset: 35 }).items.length, 4)

    assert.deepEqual(store.clearTaskBlock('lab', key), { task_key: key, cleared: true })
    assert.deepEqual(store.clearTaskBlock('lab', key), { task_key: key, cleared: false })
    const recovered = unblockedTaskWindow(assets, '漏洞发现', 'asset', store.blockedTaskKeys('lab'))
    assert.equal(recovered.items[0].id, 8)
    assert.deepEqual(store.blockedTaskKeys('other'), [])
  } finally {
    lab.close()
    other.close()
    rmSync(root, { recursive: true, force: true })
  }
})

test('a task block requires an explicit task key and real reason; invalid pagination is rejected', () => {
  const db = new DatabaseSync(':memory:')
  const store = { ...methods, databases: { lab: db } }
  try {
    db.exec(DDL)
    for (const key of ['', 'asset #8', ':asset #8', '漏洞发现:', 'a'.repeat(510) + ':asset #8']) {
      assert.throws(() => store.recordTaskBlock('lab', key, 'blocked'), /task_key/)
    }
    assert.throws(() => store.recordTaskBlock('lab', '漏洞发现:asset #8', ''), /reason/)
    assert.throws(() => store.recordTaskBlock('lab', '漏洞发现:asset #8', 'x'.repeat(1001)), /reason/)
    assert.throws(() => store.clearTaskBlock('lab', ''), /task_key/)
    assert.throws(() => store.listTaskBlocks('lab', { offset: -1 }), /offset/)
    assert.throws(() => store.listTaskBlocks('lab', { limit: 0 }), /limit/)
    assert.deepEqual(store.blockedTaskKeys('lab'), [])
  } finally {
    db.close()
  }
})

test('blocker kinds persist; only hard kinds are listed by hardBlockedTaskKeys', () => {
  const db = new DatabaseSync(':memory:')
  const store = { ...methods, databases: { lab: db } }
  try {
    db.exec(DDL)
    const hard = store.recordTaskBlock('lab', '打洞:asset #81', '主机失联', { blocker_kind: 'host_unreachable', unlock_condition: '对端恢复后重测存活' })
    assert.equal(hard.blocker_kind, 'host_unreachable')
    assert.equal(hard.unlock_condition, '对端恢复后重测存活')
    const soft = store.recordTaskBlock('lab', '漏洞发现:asset #8', '试了几次没打中', { blocker_kind: 'exploit_failed' })
    assert.equal(soft.blocker_kind, 'exploit_failed')
    const legacy = store.recordTaskBlock('lab', 'fuzz:vuln #4', 'legacy reason')
    assert.equal(legacy.blocker_kind, null)
    assert.equal(legacy.unlock_condition, null)
    assert.equal(store.blockedTaskKeys('lab').length, 3)
    assert.deepEqual(store.hardBlockedTaskKeys('lab'), ['打洞:asset #81'])
    const page = store.listTaskBlocks('lab')
    assert.equal(page.total, 3)
    assert.equal(page.items.find((x) => x.task_key === '打洞:asset #81').unlock_condition, '对端恢复后重测存活')
    // Re-registering a legacy soft block as hard rewrites kind and unlock condition on the same key.
    store.recordTaskBlock('lab', 'fuzz:vuln #4', '确认失联', { blocker_kind: 'host_unreachable', unlock_condition: '恢复后先测连通' })
    assert.equal(store.hardBlockedTaskKeys('lab').length, 2)
    const row = store.listTaskBlocks('lab').items.find((x) => x.task_key === 'fuzz:vuln #4')
    assert.equal(row.blocker_kind, 'host_unreachable')
    assert.equal(row.unlock_condition, '恢复后先测连通')
  } finally {
    db.close()
  }
})

test('legacy task_block table gains blocker_kind/unlock_condition via idempotent migrate', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(DDL)
    db.exec('DROP TABLE task_block')
    db.exec('CREATE TABLE task_block (task_key TEXT PRIMARY KEY, reason TEXT NOT NULL, blocked_at TEXT NOT NULL)')
    db.prepare('INSERT INTO task_block(task_key, reason, blocked_at) VALUES (?,?,?)')
      .run('漏洞发现:asset #8', '旧阻塞', '2026-12-01T00:00:00.000Z')
    migrate(db)
    migrate(db)
    const cols = db.prepare('PRAGMA table_info(task_block)').all().map((r) => r.name)
    assert.ok(cols.includes('blocker_kind'))
    assert.ok(cols.includes('unlock_condition'))
    const row = db.prepare('SELECT * FROM task_block WHERE task_key = ?').get('漏洞发现:asset #8')
    assert.equal(row.reason, '旧阻塞')
    assert.equal(row.blocker_kind, null)
    assert.equal(row.unlock_condition, null)
    const store = { ...methods, databases: { lab: db } }
    assert.deepEqual(store.blockedTaskKeys('lab'), ['漏洞发现:asset #8'])
    assert.deepEqual(store.hardBlockedTaskKeys('lab'), [])
  } finally {
    db.close()
  }
})
