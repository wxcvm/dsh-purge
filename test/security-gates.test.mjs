import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  readDisabledGateIds,
  writeDisabledGateIds,
  filterActivePatches,
  securityGateStatus,
  securityGateFilePath,
} from '../lib/redteam/security-gates.js'
import { SECURITY_GATE_IDS, SECURITY_GATE_PATCHES, ALL_PATCHES } from '../lib/patches-definitions.js'

function tempHome(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dshp-gates-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('缺文件时读回空列表，行为等同全部启用', t => {
  const home = tempHome(t)
  assert.deepEqual(readDisabledGateIds(home), [])
  assert.equal(filterActivePatches(ALL_PATCHES, home).length, ALL_PATCHES.length)
})

test('写入只保留已知闸门 id，并去重排序', t => {
  const home = tempHome(t)
  const saved = writeDisabledGateIds(home, [16, 9999, 7, 7, '16'])
  assert.deepEqual(saved, [7, 16])
  assert.deepEqual(readDisabledGateIds(home), [7, 16])
  assert.ok(securityGateFilePath(home).endsWith('security-gates.json'))
})

test('文件损坏或含未知 id 时不抛错，按未关闭处理', t => {
  const home = tempHome(t)
  writeDisabledGateIds(home, []) // 先建出 redteam 目录
  const file = securityGateFilePath(home)
  writeFileSync(file, '{not json', 'utf8')
  assert.deepEqual(readDisabledGateIds(home), [])
  writeFileSync(file, JSON.stringify({ disabled: [424242, 'x'] }), 'utf8')
  assert.deepEqual(readDisabledGateIds(home), [])
})

test('filterActivePatches 剔除被关闭的补丁', t => {
  const home = tempHome(t)
  writeDisabledGateIds(home, [7, 16])
  const active = filterActivePatches(ALL_PATCHES, home)
  assert.equal(active.some((patch) => patch.id === 7), false)
  assert.equal(active.some((patch) => patch.id === 16), false)
  assert.equal(active.length, ALL_PATCHES.length - 2)
  const all = filterActivePatches(ALL_PATCHES, home, { includeDisabled: true })
  assert.equal(all.length, ALL_PATCHES.length)
})

test('闸门清单每项都带后果与恢复说明', t => {
  const home = tempHome(t)
  writeDisabledGateIds(home, [8])
  const rows = securityGateStatus(home)
  assert.equal(rows.length, SECURITY_GATE_PATCHES.length)
  for (const row of rows) {
    assert.ok(row.title, '缺标题: #' + row.id)
    assert.ok(row.effect, '缺后果说明: #' + row.id)
    assert.ok(row.restore, '缺恢复说明: #' + row.id)
    assert.equal(row.enabled, row.id !== 8)
  }
})

test('闸门 id 都真实存在于补丁表里', () => {
  const ids = new Set(ALL_PATCHES.map((patch) => patch.id))
  for (const id of SECURITY_GATE_IDS) assert.ok(ids.has(id), '未知补丁 id: ' + id)
})
