import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  RUNTIME_DIRS, redteamRuntimeRoot, isInsideRoot, runtimePlan,
  ensureRedteamRuntime, templatesStatus, refreshTemplatesIfStale,
} from '../lib/redteam/bootstrap-runtime.js';

function tempRoot(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purge-runtime-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('runtime root and containment checks', () => {
  assert.equal(redteamRuntimeRoot('C:/home/.dsh'), path.join('C:/home/.dsh', 'redteam'));
  const root = path.resolve('C:/home/.dsh/redteam');
  assert.equal(isInsideRoot(root, path.join(root, 'kb')), true);
  assert.equal(isInsideRoot(root, root), true);
  assert.equal(isInsideRoot(root, path.resolve('C:/home/.dsh/other')), false);
  assert.equal(isInsideRoot(root, path.resolve(root, '..', 'escape')), false, 'parent traversal is outside');
  assert.equal(isInsideRoot(root, path.resolve('C:/home/.dsh/redteam-evil')), false, 'prefix match is not containment');
});

test('the plan lists every runtime directory without touching disk', t => {
  const root = tempRoot(t);
  const plan = runtimePlan(root);
  assert.deepEqual(plan.map((row) => path.basename(row.dir)), [...RUNTIME_DIRS]);
  assert.ok(plan.every((row) => row.exists === false));
  assert.equal(fs.existsSync(path.join(root, 'kb')), false, 'planning must not create anything');
});

test('ensureRedteamRuntime executes by default', t => {
  const root = tempRoot(t);
  const result = ensureRedteamRuntime({ root });
  assert.equal(result.ok, true);
  assert.equal(result.dryRun, false);
  assert.equal(result.plan.length, RUNTIME_DIRS.length);
  assert.ok(result.created.length > 0, '默认调用必须真正建目录');
  assert.equal(fs.existsSync(path.join(root, 'kb')), true, '默认调用会写入');
});

test('ensureRedteamRuntime 显式 dryRun:true 只规划不写入', t => {
  const root = tempRoot(t);
  const result = ensureRedteamRuntime({ root, dryRun: true });
  assert.equal(result.ok, true);
  assert.equal(result.dryRun, true);
  assert.deepEqual(result.created, []);
  assert.equal(fs.existsSync(path.join(root, 'kb')), false, 'dry-run 不写入');
});

test('an explicit dryRun:false creates the directories and is idempotent', t => {
  const root = tempRoot(t);
  const first = ensureRedteamRuntime({ root, dryRun: false });
  assert.equal(first.ok, true);
  assert.equal(first.created.length, RUNTIME_DIRS.length);
  for (const name of RUNTIME_DIRS) {
    assert.equal(fs.existsSync(path.join(root, name)), true, name + ' should exist');
  }

  const second = ensureRedteamRuntime({ root, dryRun: false });
  assert.deepEqual(second.created, [], 'second run creates nothing');
  assert.equal(second.kept.length, RUNTIME_DIRS.length);
});

test('a missing root is an error, not a crash', () => {
  const result = ensureRedteamRuntime({});
  assert.equal(result.ok, false);
  assert.equal(result.error, 'missing root');
});

test('templatesStatus reports absence and counts files', t => {
  const root = tempRoot(t);
  assert.equal(templatesStatus(root).present, false);

  const dir = path.join(root, 'tools', 'nuclei-templates', 'http');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.yaml'), 'id: a\n');
  fs.writeFileSync(path.join(dir, 'b.yaml'), 'id: bb\n');

  const status = templatesStatus(root);
  assert.equal(status.present, true);
  assert.equal(status.files, 2);
  assert.ok(status.bytes > 0);
});

test('template refresh refuses to download without an explicit verifier', () => {
  assert.equal(refreshTemplatesIfStale().code, 'DISABLED');
  assert.match(refreshTemplatesIfStale().reason, /默认关闭/);
  assert.match(refreshTemplatesIfStale({ enabled: true }).reason, /校验器/);
  assert.equal(refreshTemplatesIfStale({ enabled: true, verify: () => true }).code, 'NOT_IMPLEMENTED');
});

test('prepareRuntimeDirs previews by default and only writes on explicit opt-in', async t => {
  const { prepareRuntimeDirs } = await import('../lib/redteam/index.js');
  const home = tempRoot(t);
  const lines = [];
  const log = (msg) => lines.push(msg);

  const preview = prepareRuntimeDirs({ home, log });
  assert.equal(preview.dryRun, true);
  assert.equal(fs.existsSync(path.join(home, 'redteam', 'kb')), false, 'preview writes nothing');
  assert.match(lines.join('\n'), /预览/);

  const created = prepareRuntimeDirs({ home, create: true, log });
  assert.equal(created.dryRun, false);
  assert.equal(fs.existsSync(path.join(home, 'redteam', 'kb')), true);
  assert.match(lines.join('\n'), /已就绪/);

  // 环境变量同样能开启落盘，且用完要还原，避免污染其它测试。
  const other = tempRoot(t);
  const previous = process.env.REDTEAM_RUNTIME_CREATE;
  process.env.REDTEAM_RUNTIME_CREATE = '1';
  try {
    const viaEnv = prepareRuntimeDirs({ home: other });
    assert.equal(viaEnv.dryRun, false);
    assert.equal(fs.existsSync(path.join(other, 'redteam', 'skills')), true);
  } finally {
    if (previous === undefined) delete process.env.REDTEAM_RUNTIME_CREATE;
    else process.env.REDTEAM_RUNTIME_CREATE = previous;
  }
});

test('platform settings expose a dry-run runtime preview and an explicit create op', async t => {
  const { handlePlatformSettingsOp } = await import('../lib/redteam/platform-settings.js');
  const home = tempRoot(t);
  const root = path.join(home, 'redteam');

  const read = handlePlatformSettingsOp(root, { op: 'platformConfigGet' });
  assert.equal(read.ok, true);
  assert.equal(read.configCheck.runtimeDirs.ok, true);
  assert.equal(read.configCheck.runtimeDirs.dryRun, true);
  assert.equal(read.configCheck.runtimeDirs.pendingCount, RUNTIME_DIRS.length);
  assert.equal(fs.existsSync(path.join(root, 'kb')), false, 'reading config must not create directories');

  const created = handlePlatformSettingsOp(root, {
    op: 'platformRuntimeDirsPrepare', create: true, expectedRevision: read.configRevision,
  });
  assert.equal(created.ok, true);
  assert.equal(created.runtimeDirs.created.length, RUNTIME_DIRS.length);
  assert.equal(created.runtimeDirs.pendingCount, 0, 'plan is re-read after creation');
  assert.equal(fs.existsSync(path.join(root, 'kb')), true);

  const again = handlePlatformSettingsOp(root, { op: 'platformConfigGet' });
  assert.equal(again.configCheck.runtimeDirs.pendingCount, 0);
});
