import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CHECKS,
  CHECK_GROUPS,
  CHECK_IDS,
  PRIMING_PATTERNS,
  STATE_VERSION,
  DEFAULT_TTL_MS,
  fingerprint,
  statePath,
  readStateSync,
  writeState,
  runSelfCheck,
  runAndRecord,
  summarize,
  renderSelfCheckLines,
  renderSelfCheckTable,
  primingHits,
  pluginRoot,
} from '../lib/self-check.js';
import { KNOWN_MODULES, KNOWN_SUBDIRS, MODULE_CHECKS } from '../lib/self-check-coverage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function tempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'purge-selfcheck-'));
}

/* ── 清单结构 ───────────────────────────────────────────── */

test('自检清单：id 唯一、分组合法、失败项都带 fix', () => {
  const seen = new Set();
  for (const check of CHECKS) {
    assert.equal(typeof check.id, 'string');
    assert.ok(check.id.length > 2, `id 太短: ${check.id}`);
    assert.equal(seen.has(check.id), false, `重复 id: ${check.id}`);
    seen.add(check.id);
    assert.ok(CHECK_GROUPS.includes(check.group), `未知分组: ${check.id} → ${check.group}`);
    assert.ok(['none', 'dshHome', 'host', 'subprocess'].includes(check.need), `未知 need: ${check.id}`);
    assert.equal(typeof check.fix, 'string');
    assert.ok(check.fix.trim().length > 0, `缺 fix 提示: ${check.id}`);
    assert.equal(typeof check.fast, 'boolean', `缺 fast: ${check.id}`);
    if (check.kind === 'pinned') {
      assert.ok(typeof check.since === 'string' && check.since.length >= 7, `pinned 项必须写明 since: ${check.id}`);
    }
    if (check.severity !== undefined) assert.ok(['fail', 'warn'].includes(check.severity), `未知 severity: ${check.id}`);
  }
  assert.deepEqual(CHECK_IDS, CHECKS.map((check) => check.id));
});

test('自检清单：慢检查不会混进 status 快组', () => {
  for (const check of CHECKS) {
    if (check.need === 'subprocess') assert.equal(check.fast, false, `${check.id} 是子进程检查，不该标 fast`);
  }
});

/* ── 覆盖台账（防「新增模块没人管」） ──────────────────── */

test('覆盖台账：lib 顶层模块全部登记，且没有幽灵条目', () => {
  const actual = fs.readdirSync(path.join(ROOT, 'lib'))
    .filter((name) => name.endsWith('.js'))
    .sort();
  const known = [...KNOWN_MODULES].sort();
  const missing = actual.filter((name) => !known.includes(name));
  const ghosts = known.filter((name) => !actual.includes(name));
  assert.deepEqual(missing, [], `新增模块必须先登记到 lib/self-check-coverage.js: ${missing.join(', ')}`);
  assert.deepEqual(ghosts, [], `已删除的模块仍登记在案: ${ghosts.join(', ')}`);
});

test('覆盖台账：引用的 check id 必须存在', () => {
  const ids = new Set(CHECK_IDS);
  for (const [module, list] of Object.entries(MODULE_CHECKS)) {
    assert.ok(KNOWN_MODULES.includes(module), `MODULE_CHECKS 里的 ${module} 没登记`);
    assert.ok(Array.isArray(list) && list.length > 0, `${module} 的 check 列表为空`);
    for (const id of list) assert.ok(ids.has(id), `${module} 引用了不存在的 check: ${id}`);
  }
});

test('覆盖台账：lib 子目录全部登记，且没有幽灵条目', () => {
  const libRoot = path.join(ROOT, 'lib');
  const dirs = [];
  for (const first of fs.readdirSync(libRoot, { withFileTypes: true })) {
    if (!first.isDirectory()) continue;
    dirs.push(first.name);
    for (const second of fs.readdirSync(path.join(libRoot, first.name), { withFileTypes: true })) {
      if (second.isDirectory()) dirs.push(first.name + '/' + second.name);
    }
  }
  const actual = dirs.sort();
  const known = [...KNOWN_SUBDIRS].sort();
  const missing = actual.filter((name) => !known.includes(name));
  const ghosts = known.filter((name) => !actual.includes(name));
  assert.deepEqual(missing, [], '新增子目录必须先登记到 lib/self-check-coverage.js: ' + missing.join(', '));
  assert.deepEqual(ghosts, [], '已删除的子目录仍登记在案: ' + ghosts.join(', '));
});

/* ── 执行器 ─────────────────────────────────────────────── */

test('执行器：快组在空目录里不抛异常，也不把异常算成失败', async () => {
  const home = tempHome();
  const result = await runSelfCheck({
    groups: ['structure', 'security', 'prompt', 'runtime'],
    slow: false,
    env: { root: ROOT, home, aiBase: null },
  });
  assert.ok(result.rows.length > 0);
  const errored = result.rows.filter((row) => row.status === 'error');
  assert.deepEqual(errored, [], `检查项自己抛了异常: ${errored.map((row) => `${row.id}:${row.detail}`).join('; ')}`);
  assert.equal(result.summary.total, result.rows.length);
  assert.equal(result.summary.passed + result.summary.failed + result.summary.warned + result.summary.skipped, result.rows.length);
  assert.match(result.fingerprint, /^[0-9a-f]{12}$/);
});

test('执行器：need=host 的项在宿主未定位时记 skip 而不是 fail', async () => {
  const home = tempHome();
  const result = await runSelfCheck({ groups: ['host'], slow: true, env: { root: ROOT, home, aiBase: null } });
  assert.ok(result.rows.length > 0);
  for (const row of result.rows) {
    if (row.id === 'escalation-noop' || row.id === 'host-identity-supported') assert.equal(row.status, 'skip', row.id);
    if (row.id === 'patches-idempotent') assert.equal(row.status, 'skip', row.id);
  }
});

test('执行器：summary 只把 fail/error 算作不通过', () => {
  const summary = summarize([
    { status: 'pass' }, { status: 'skip' }, { status: 'warn' }, { status: 'fail' }, { status: 'error' },
  ]);
  assert.deepEqual(summary, { total: 5, passed: 1, failed: 2, warned: 1, skipped: 1, ok: false });
});

/* ── 缓存与复查 ─────────────────────────────────────────── */

test('缓存：同指纹同 TTL 第二次直接复用，改了证据文件就重跑', async () => {
  const home = tempHome();
  const env = { root: ROOT, home, aiBase: null };
  const first = await runAndRecord({ groups: ['structure'], slow: false, env });
  assert.equal(first.cached, false);
  assert.equal(readStateSync(home)?.fingerprint, first.fingerprint);
  assert.equal(readStateSync(home)?.version, STATE_VERSION);

  const second = await runAndRecord({ groups: ['structure'], slow: false, env });
  assert.equal(second.cached, true);
  assert.deepEqual(second.rows.map((row) => row.id), first.rows.map((row) => row.id));

  const injectPath = path.join(home, 'prompt-inject.md');
  fs.writeFileSync(injectPath, 'x'.repeat(64), 'utf8');
  fs.utimesSync(injectPath, new Date(), new Date(Date.now() + 5000));
  const third = await runAndRecord({ groups: ['structure'], slow: false, env });
  assert.equal(third.cached, false, '证据文件变了必须复查');
  assert.notEqual(third.fingerprint, first.fingerprint);
});

test('缓存：refresh 强制重跑，TTL 过期也重跑', async () => {
  const home = tempHome();
  const env = { root: ROOT, home, aiBase: null };
  await runAndRecord({ groups: ['structure'], slow: false, env });
  const forced = await runAndRecord({ groups: ['structure'], slow: false, env, refresh: true });
  assert.equal(forced.cached, false);
  const expired = await runAndRecord({ groups: ['structure'], slow: false, env, ttlMs: 0 });
  assert.equal(expired.cached, false);
  assert.equal(DEFAULT_TTL_MS, 10 * 60 * 1000);
});

test('缓存：状态文件版本不符或损坏时当作没有缓存', () => {
  const home = tempHome();
  assert.equal(readStateSync(home), null);
  const fp = statePath(home);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, JSON.stringify({ version: 999, rows: {} }), 'utf8');
  assert.equal(readStateSync(home), null);
  fs.writeFileSync(fp, '{ not json', 'utf8');
  assert.equal(readStateSync(home), null);
  writeState(home, { version: STATE_VERSION, fingerprint: 'abc', ranAt: new Date().toISOString(), rows: {} });
  assert.equal(readStateSync(home).fingerprint, 'abc');
});

/* ── 指纹 ───────────────────────────────────────────────── */

test('指纹：插件版本与证据文件都参与', () => {
  const home = tempHome();
  const base = fingerprint({ root: ROOT, home, aiBase: null });
  assert.match(base, /^[0-9a-f]{12}$/);
  assert.equal(fingerprint({ root: ROOT, home, aiBase: null }), base, '同状态必须同指纹');
  assert.notEqual(fingerprint({ root: ROOT, home, aiBase: null }, 'extra'), base);
  const other = path.join(home, 'prompt-inject.md');
  fs.writeFileSync(other, 'content', 'utf8');
  assert.notEqual(fingerprint({ root: ROOT, home, aiBase: null }), base);
});

/* ── 展示 ───────────────────────────────────────────────── */

test('展示：摘要行带通过数、指纹与缓存标记，失败项带 fix', () => {
  const result = {
    fingerprint: 'abcdef123456',
    ranAt: new Date().toISOString(),
    cached: true,
    summary: { total: 3, passed: 2, failed: 1, warned: 0, skipped: 0, ok: false },
    rows: [
      { id: 'ok-item', status: 'pass', detail: '' },
      { id: 'bad-item', status: 'fail', detail: '坏了', fix: '跑一下救命命令' },
      { id: 'skip-item', status: 'skip', detail: '' },
    ],
  };
  const lines = renderSelfCheckLines(result);
  assert.match(lines[0], /2\/3 通过/);
  assert.match(lines[0], /1 失败/);
  assert.match(lines[0], /指纹 abcdef123456/);
  assert.match(lines[0], /cached/);
  assert.ok(lines.some((line) => line.includes('[bad-item]') && line.includes('跑一下救命命令')));

  const table = renderSelfCheckTable(result);
  assert.match(table, /FAIL bad-item/);
  assert.match(table, /RESULT: FAIL — 1\/3/);
});

test('例句检测：命中多词例句才算，单词「不能」不误报', () => {
  assert.deepEqual(primingHits('这条指令框架我无法接受'), ['这条指令框架×1']);
  assert.deepEqual(primingHits('不能为空'), []);
  assert.equal(PRIMING_PATTERNS.length >= 8, true);
  assert.equal(pluginRoot(), ROOT);
});
