import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import {
  classifyHostSupport, hostVersionFromRoot, profileHostVersion, requireSupportedHost, runningHostVersion,
} from '../lib/host-support.js';
import { ensureAllProfileInstall } from '../lib/profile-insert.js';
import { applyUpdate, readUpdateCandidateManifest } from '../lib/update.js';

const repo = fileURLToPath(new URL('../', import.meta.url));
const put = (file, value) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
};
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const writeHost = (prefix, version) => put(
  path.join(prefix, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
  { name: '@deepseek-ai/dsh', version },
);

function disposable(t) {
  const home = mkdtempSync(path.join(tmpdir(), 'purge-host-policy-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const profile = path.join(home, 'profiles', 'desktop');
  const file = path.join(profile, 'package.json');
  put(file, { name: 'dsh-profile-desktop', dsh: { profile: { bundles: ['dsh-purge'] } },
    dependencies: { 'dsh-purge': 'existing-source' } });
  return { home, profile, file };
}

test('0.3.0-rc.4 is the inclusive floor for the 0.3 and 0.4 lines', () => {
  for (const v of ['0.3.0-rc.4', '0.3.0-rc.5', '0.3.0', '0.3.1', '0.4.0-alpha.1', '0.4.0', '0.4.9']) {
    assert.equal(requireSupportedHost(v).status, 'supported');
  }
  for (const v of ['0.2.1-rc.5', '0.2.1', '0.2.2-rc.4', '0.2.2-rc.5', '0.2.2', '0.2.3-alpha.1', '0.2.3-alpha.2', '0.2.3-alpha.3', '0.2.3-alpha.4', '0.2.3', '0.3.0-alpha.0', '0.3.0-alpha.1', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3']) {
    assert.throws(() => requireSupportedHost(v), { code: 'DSH_HOST_RETIRED' });
  }
  for (const v of ['0.5.0-alpha.1', '0.5.0', '1.0.0']) {
    assert.throws(() => requireSupportedHost(v), { code: 'DSH_HOST_UNVERIFIED' });
  }
  for (const v of [null, '', 'alpha3', 'development', '0.3.0-alpha.01']) {
    assert.throws(() => requireSupportedHost(v), { code: 'DSH_HOST_UNKNOWN' });
  }
  assert.equal(classifyHostSupport('0.3.0-rc.4', { engines: { dsh: '=0.2.3-alpha.3' } }).status, 'unverified');
  assert.equal(classifyHostSupport('0.2.3-alpha.3', { engines: { dsh: '=0.2.3-alpha.3' } }).status, 'retired');
  assert.equal(classifyHostSupport('0.2.3-alpha.4', { engines: { dsh: '=0.2.3-alpha.4' } }).status, 'retired');
  assert.throws(() => requireSupportedHost('0.2.3-alpha.3', { engines: { dsh: '=0.2.3-alpha.3 || =0.3.0-rc.4' } }), { code: 'DSH_HOST_RETIRED' });
});

test('read exact candidate engines from GitHub, including a base64 content response', async () => {
  const sha = 'a'.repeat(40);
  const manifest = { name: 'dsh-purge', version: '1.2.3', engines: { dsh: '=0.3.0-alpha.1' } };
  assert.deepEqual(await readUpdateCandidateManifest(sha, async (url, _, headers) => {
    assert.match(url, new RegExp('/contents/package.json\\?ref=' + sha + '$'));
    assert.equal(headers.accept, 'application/vnd.github.raw+json');
    return { encoding: 'base64', content: Buffer.from(JSON.stringify(manifest)).toString('base64') };
  }), manifest);
  await assert.rejects(readUpdateCandidateManifest(sha, async () => ({ ...manifest, name: 'other' })),
    /候选包兼容声明/);
});

test('reads only the nominated installation/active profile and refuses conflicting manifests', t => {
  const { home, profile } = disposable(t);
  const install = path.join(home, 'selected');
  const resources = path.join(install, 'resources');
  const app = path.join(resources, 'app');
  put(path.join(app, 'package.json'), { name: '@deepseek-ai/dsh-desktop', version: '0.3.0-alpha.1' });
  writeHost(path.join(app, 'dsh'), '0.3.0-alpha.1');
  assert.equal(hostVersionFromRoot(install), '0.3.0-alpha.1');
  assert.equal(runningHostVersion({ resources, executable: '', entry: '' }), '0.3.0-alpha.1');
  assert.equal(profileHostVersion(profile, { installRoot: install, env: {} }), '0.3.0-alpha.1');
  assert.equal(profileHostVersion(profile, { runningVersion: '0.3.0-alpha.1', env: { DSH_PROFILE: 'web' } }), null);
  assert.equal(profileHostVersion(profile, { runningVersion: '0.3.0-alpha.1', env: {},
    argv: ['node', 'cli', '--profile', 'desktop'] }), '0.3.0-alpha.1');
  writeHost(profile, '0.2.2-rc.5');
  assert.equal(profileHostVersion(profile, { installRoot: install, env: {} }), null);
  put(path.join(profile, 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'package.json'),
    { name: '@deepseek-ai/dsh-desktop-host', version: '0.3.0-alpha.1' });
  assert.equal(profileHostVersion(profile, { installRoot: install, env: {} }), null);
  put(path.join(resources, 'app.asar'), 'not an active archive');
  assert.equal(hostVersionFromRoot(install), null, 'do not silently substitute a stale unpacked host');
});

test('old or unverified bootstrap never changes profile, plugin or data; supported hosts activate it', t => {
  for (const v of ['0.2.2-rc.4', '0.2.2-rc.10', null, '0.2.2-rc.5', '0.2.3-alpha.1', '0.2.3-alpha.2', '0.2.3-alpha.4', '0.3.0-alpha.1']) {
    const { home, profile, file } = disposable(t);
    if (v) writeHost(profile, v);
    const plugin = path.join(profile, 'node_modules', 'dsh-purge', 'client.js');
    const data = path.join(home, 'dsh-purge', 'user-data');
    const lock = path.join(profile, 'pnpm-lock.yaml');
    put(plugin, 'old plugin');
    put(data, 'user data');
    put(lock, 'old lock');
    const paths = [file, plugin, data, lock];
    const before = paths.map(hash);
    const patch = path.join(profile, 'cordis.patch.yml');
    const builds = path.join(profile, 'pnpm-workspace.yaml');
    const env = { ...process.env, DSH_HOME: home, DSH_PURGE_HOST_ROOT: '', INIT_CWD: profile };
    const ran = spawnSync(process.execPath, [path.join(repo, 'scripts', 'ensure-profile-bundle.mjs')], {
      cwd: profile, env, encoding: 'utf8', windowsHide: true,
    });
    const status = classifyHostSupport(v).status;
    if (status === 'supported') {
      assert.equal(ran.status, 0, ran.stderr);
      assert.match(readFileSync(patch, 'utf8'), /id: dsh-purge/);
      assert.deepEqual(paths.slice(1).map(hash), before.slice(1));
    } else {
      assert.equal(ran.status, 1, ran.stderr);
      assert.deepEqual(paths.map(hash), before);
      assert.equal(existsSync(patch), false);
      assert.equal(existsSync(builds), false);
      const [result] = ensureAllProfileInstall(home, null);
      assert.equal(result.ok, false);
      assert.deepEqual(paths.map(hash), before);
      assert.equal(existsSync(patch), false);
    }
  }
});

test('running updater refuses a retired profile before changing even its update receipt', async t => {
  const { home, profile, file } = disposable(t);
  const old = process.env.DSH_HOME, root = process.env.DSH_PURGE_HOST_ROOT;
  process.env.DSH_HOME = home;
  delete process.env.DSH_PURGE_HOST_ROOT;
  t.after(() => {
    if (old === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = old;
    if (root !== undefined) process.env.DSH_PURGE_HOST_ROOT = root;
  });
  const lock = path.join(profile, 'pnpm-lock.yaml');
  const data = path.join(profile, 'user-data.json');
  put(lock, 'original lockfile');
  put(data, { marker: 'preserve user data' });
  const paths = [file, lock, data];
  const before = paths.map(hash);
  for (const version of ['0.2.2-rc.5', '0.2.3-alpha.1', '0.2.3-alpha.2']) {
    writeHost(profile, version);
    await assert.rejects(applyUpdate([{ kind: 'dsh', profileDir: profile }], { ref: 'e'.repeat(40) }),
      { code: 'DSH_HOST_RETIRED' });
    assert.deepEqual(paths.map(hash), before, version);
    assert.equal(existsSync(path.join(home, 'dsh-purge')), false, version);
  }
});
