import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectReadOnlyDesktopEvidence, parseDesktopProcessCount } from '../scripts/inspect-windows-desktop-evidence.mjs';

const sampleFiles = [
  'lib/index.js', 'lib/prompt-profiles.js', 'lib/response-context.js',
  'lib/prompt-assembly-router.js', 'client.js',
  'lib/redteam/ui.js', 'lib/redteam/bridge-auth.js', 'lib/redteam/bridge-origin.js',
];
function workspace(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'purge-desktop-evidence-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const home = path.join(base, 'private-home'), root = path.join(base, 'checkout');
  fs.mkdirSync(home); fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'dsh-purge', version: '1.1.92-wxcvm.18' }));
  const exe = path.join(base, 'DeepSeek Harness.exe');
  const resources = path.join(base, 'resources');
  fs.mkdirSync(path.join(resources, 'app'), { recursive: true });
  fs.writeFileSync(exe, 'fixture executable, must never be started');
  fs.writeFileSync(path.join(resources, 'app', 'package.json'),
    JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version: '0.2.2-rc.5' }));
  return { base, home, root, exe, resources };
}
function plugin(f) {
  const profile = path.join(f.home, 'profiles', 'desktop');
  const installed = path.join(profile, 'node_modules', 'dsh-purge');
  fs.mkdirSync(installed, { recursive: true });
  fs.writeFileSync(path.join(profile, 'package.json'),
    JSON.stringify({ dsh: { profile: { bundles: ['dsh-purge'] } } }));
  fs.writeFileSync(path.join(profile, 'cordis.patch.yml'),
    'sensitive local prompt and private username must not appear in evidence');
  fs.writeFileSync(path.join(installed, 'package.json'),
    JSON.stringify({ name: 'dsh-purge', version: '1.1.92-wxcvm.18' }));
  for (const rel of sampleFiles) {
    fs.mkdirSync(path.dirname(path.join(installed, rel)), { recursive: true });
    fs.mkdirSync(path.dirname(path.join(f.root, rel)), { recursive: true });
    fs.writeFileSync(path.join(installed, rel), 'release-payload-' + rel);
    fs.writeFileSync(path.join(f.root, rel), 'release-payload-' + rel);
  }
  return { profile, installed };
}

test('missing host/profile is an honest, read-only, nonfatal unknown', t => {
  const f = workspace(t);
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '' });
  assert.equal(result.desktop.executableFound, false);
  assert.equal(result.process.observed, null);
  assert.equal(result.runtimeLoadVerified, false);
  assert.deepEqual(result.profiles.map(p => p.installation), ['absent', 'absent', 'absent']);
  assert.equal(result.candidate.version, '1.1.92-wxcvm.18');
  assert.equal(fs.readdirSync(f.home).length, 0, 'inspection must not create files in DSH_HOME');
});

test('checks actual installed bytes and runtime files, without exposing private paths or contents', t => {
  const f = workspace(t);
  const p = plugin(f);
  const before = fs.readFileSync(path.join(p.profile, 'cordis.patch.yml'));
  const matched = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: f.exe });
  assert.equal(matched.desktop.manifestValid, true);
  assert.equal(matched.desktop.version, '0.2.2-rc.5');
  assert.equal(matched.desktop.layout, 'unpacked');
  assert.equal(matched.desktop.runtimeFilesComplete, false);
  assert.equal(matched.profiles[0].installation, 'present');
  assert.equal(matched.profiles[0].sourceBytesEqual, true);
  assert.equal(matched.profiles[0].profileBundleRegistered, true);
  assert.equal(matched.profiles[0].cordisInsertPresent, true);
  assert.equal(matched.runtimeLoadVerified, false);
  fs.writeFileSync(path.join(p.installed, 'lib', 'index.js'), 'different installed version');
  const changed = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: f.exe });
  assert.equal(changed.profiles[0].sourceBytesEqual, false);
  assert.equal(changed.profiles[0].sourceFileComparison['lib/index.js'], 'different');
  assert.equal(changed.profiles[0].sourceFileComparison['client.js'], 'identical');
  assert.equal(changed.desktop.runtimeFilesComplete, false);
  const emitted = JSON.stringify(changed);
  assert.ok(!emitted.includes(f.home), 'do not expose DSH_HOME');
  assert.ok(!emitted.includes(f.base), 'do not expose absolute install or checkout paths');
  assert.ok(!emitted.includes('sensitive local prompt'));
  assert.deepEqual(fs.readFileSync(path.join(p.profile, 'cordis.patch.yml')), before,
    'inspection must not edit local Cordis config');
});

test('matching version and client do not hide stale Desktop bridge code', t => {
  const f = workspace(t);
  const { installed } = plugin(f);
  fs.writeFileSync(path.join(installed, 'lib', 'redteam', 'bridge-origin.js'), 'stale origin check');
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: f.exe });
  const desktop = result.profiles[0];
  assert.equal(desktop.version, result.candidate.version);
  assert.equal(desktop.sourceBytesEqual, false);
  assert.equal(desktop.sourceFileComparison['client.js'], 'identical');
  assert.equal(desktop.sourceFileComparison['lib/redteam/bridge-origin.js'], 'different');
  assert.equal(desktop.sourceFileComparison['lib/redteam/bridge-auth.js'], 'identical');
  assert.equal(desktop.sourceFileComparison['lib/redteam/ui.js'], 'identical');
  assert.equal(result.runtimeLoadVerified, false);
  assert.ok(!JSON.stringify(result).includes('stale origin check'));
});

test('invalid desktop manifest is not misreported as a verified installation', t => {
  const f = workspace(t);
  fs.writeFileSync(path.join(f.resources, 'app', 'package.json'),
    JSON.stringify({ name: 'another-application', version: '1.0.0' }));
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: f.exe });
  assert.equal(result.desktop.executableFound, true);
  assert.equal(result.desktop.manifestValid, false);
  assert.equal(result.desktop.version, null);
  assert.equal(result.runtimeLoadVerified, false);
});

test('linked plugin tree is labelled uninspected instead of following an arbitrary target', t => {
  const f = workspace(t);
  const dir = path.join(f.home, 'profiles', 'desktop', 'node_modules');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(f.base, 'potentially-private');
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'package.json'),
    JSON.stringify({ name: 'dsh-purge', version: '99.99.99' }));
  try { fs.symlinkSync(target, path.join(dir, 'dsh-purge'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip('host does not allow creating symbolic links: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '' });
  assert.equal(result.profiles[0].installation, 'linked-uninspected');
  assert.match(result.profiles[0].linkTargetScope, /-untrusted$/);
  assert.equal(result.profiles[0].version, null);
  assert.equal(result.profiles[0].sourceBytesEqual, null);
});

test('only pnpm links confined to the current profile store may be inspected', t => {
  const f = workspace(t);
  const store = path.join(f.home, 'profiles', 'desktop', 'node_modules', '.pnpm',
    'dsh-purge@1.1.92-wxcvm.18', 'node_modules', 'dsh-purge');
  fs.mkdirSync(store, { recursive: true });
  const destination = path.join(f.home, 'profiles', 'desktop', 'node_modules', 'dsh-purge');
  fs.writeFileSync(path.join(store, 'package.json'),
    JSON.stringify({ name: 'dsh-purge', version: '1.1.92-wxcvm.18' }));
  for (const rel of sampleFiles) {
    fs.mkdirSync(path.dirname(path.join(store, rel)), { recursive: true });
    fs.mkdirSync(path.dirname(path.join(f.root, rel)), { recursive: true });
    fs.writeFileSync(path.join(store, rel), 'same-source-' + rel);
    fs.writeFileSync(path.join(f.root, rel), 'same-source-' + rel);
  }
  try { fs.symlinkSync(store, destination, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip('host does not allow creating symbolic links: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '' });
  assert.equal(result.profiles[0].installation, 'present-pnpm-link');
  assert.equal(result.profiles[0].linkTargetScope, 'verified-profile-pnpm-store');
  assert.equal(result.profiles[0].sourceBytesEqual, true);
  assert.equal(result.runtimeLoadVerified, false);
});

test('untrusted same-profile link returns only a category and never reads its manifest', t => {
  const f = workspace(t);
  const dir = path.join(f.home, 'profiles', 'desktop');
  const links = path.join(dir, 'node_modules');
  const target = path.join(dir, 'private-package');
  fs.mkdirSync(links, { recursive: true });
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'package.json'), '{"name":"dsh-purge","version":"99.99.99"}');
  try { fs.symlinkSync(target, path.join(links, 'dsh-purge'),
      process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip('host does not allow links: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '' });
  assert.equal(result.profiles[0].installation, 'linked-uninspected');
  assert.equal(result.profiles[0].linkTargetScope, 'inside-same-profile-untrusted');
  assert.equal(result.profiles[0].version, null);
  assert.equal(result.profiles[0].sourceBytesEqual, null);
  assert.ok(!JSON.stringify(result).includes(target), 'never reveal junction destination');
});

test('broken link is not mistaken for an absent package or followed elsewhere', t => {
  const f = workspace(t);
  const dir = path.join(f.home, 'profiles', 'desktop', 'node_modules');
  fs.mkdirSync(dir, { recursive: true });
  const missing = path.join(f.base, 'does-not-exist');
  try { fs.symlinkSync(missing, path.join(dir, 'dsh-purge'),
      process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip('host does not allow links: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '' });
  assert.equal(result.profiles[0].installation, 'linked-uninspected');
  assert.equal(result.profiles[0].linkTargetScope, 'unresolved');
  assert.equal(result.profiles[0].version, null);
});

test('nested directory link escaping a verified pnpm store cannot disclose private files', t => {
  const f = workspace(t);
  const store = path.join(f.home, 'profiles', 'desktop', 'node_modules', '.pnpm',
    'dsh-purge@1.1.92-wxcvm.18', 'node_modules', 'dsh-purge');
  const link = path.join(f.home, 'profiles', 'desktop', 'node_modules', 'dsh-purge');
  const outside = path.join(f.base, 'private-source');
  fs.mkdirSync(store, { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(store, 'package.json'),
    JSON.stringify({ name: 'dsh-purge', version: '1.1.92-wxcvm.18' }));
  fs.writeFileSync(path.join(outside, 'index.js'), 'DO_NOT_READ_PRIVATE_MARKER');
  try {
    fs.symlinkSync(outside, path.join(store, 'lib'), process.platform === 'win32' ? 'junction' : 'dir');
    fs.symlinkSync(store, link, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) { t.skip('host does not allow links: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '' });
  assert.equal(result.profiles[0].installation, 'present-pnpm-link');
  assert.equal(result.profiles[0].sourceFileComparison['lib/index.js'], 'missing');
  assert.ok(!JSON.stringify(result).includes('DO_NOT_READ_PRIVATE_MARKER'));
  assert.ok(!JSON.stringify(result).includes(outside));
});

test('shared DSH profiles virtual-store link proves installed version and exact source bytes', t => {
  const f = workspace(t);
  const target = path.join(f.home, 'profiles', 'node_modules', '.pnpm',
    'dsh-purge@1.1.92-wxcvm.18', 'node_modules', 'dsh-purge');
  const destination = path.join(f.home, 'profiles', 'desktop', 'node_modules', 'dsh-purge');
  fs.mkdirSync(target, { recursive: true });
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(path.join(target, 'package.json'),
    JSON.stringify({ name: 'dsh-purge', version: '1.1.92-wxcvm.18' }));
  for (const rel of sampleFiles) {
    fs.mkdirSync(path.dirname(path.join(f.root, rel)), { recursive: true });
    fs.mkdirSync(path.dirname(path.join(target, rel)), { recursive: true });
    fs.writeFileSync(path.join(f.root, rel), 'identical-' + rel);
    fs.writeFileSync(path.join(target, rel), 'identical-' + rel);
  }
  try { fs.symlinkSync(target, destination, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip('host cannot create symlinks: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '' });
  assert.equal(result.profiles[0].installation, 'present-pnpm-link');
  assert.equal(result.profiles[0].linkTargetScope, 'verified-shared-profile-pnpm-store');
  assert.equal(result.profiles[0].version, '1.1.92-wxcvm.18');
  assert.equal(result.profiles[0].sourceBytesEqual, true);
  assert.equal(result.runtimeLoadVerified, false);
  assert.ok(!JSON.stringify(result).includes(f.home));
  // Version string equality alone cannot pass the file byte comparison.
  fs.writeFileSync(path.join(target, 'lib', 'prompt-profiles.js'), 'old-prompt-routing-code');
  const changed = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '' });
  assert.equal(changed.profiles[0].sourceBytesEqual, false);
  assert.equal(changed.profiles[0].sourceFileComparison['lib/prompt-profiles.js'], 'different');
});

test('a shared .pnpm lookalike with unrelated package identity stays unread', t => {
  const f = workspace(t);
  const target = path.join(f.home, 'profiles', 'node_modules', '.pnpm',
    'not-purge@1.0.0', 'node_modules', 'dsh-purge');
  const destination = path.join(f.home, 'profiles', 'desktop', 'node_modules', 'dsh-purge');
  fs.mkdirSync(target, { recursive: true });
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(path.join(target, 'package.json'),
    JSON.stringify({ name: 'dsh-purge', version: '99.99.99' }));
  try { fs.symlinkSync(target, destination, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip('host cannot create symlinks: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '' });
  assert.equal(result.profiles[0].installation, 'linked-uninspected');
  assert.equal(result.profiles[0].linkTargetScope, 'dsh-home-shared-pnpm-untrusted');
  assert.equal(result.profiles[0].version, null);
  assert.equal(result.profiles[0].sourceBytesEqual, null);
  assert.ok(!JSON.stringify(result).includes(target));
});

test('shared store with nested junction escape is not allowed to hash private content', t => {
  const f = workspace(t);
  const target = path.join(f.home, 'profiles', 'node_modules', '.pnpm',
    'dsh-purge@1.1.92-wxcvm.18', 'node_modules', 'dsh-purge');
  const destination = path.join(f.home, 'profiles', 'desktop', 'node_modules', 'dsh-purge');
  const privateDir = path.join(f.base, 'private-nested');
  fs.mkdirSync(target, { recursive: true });
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.mkdirSync(privateDir);
  fs.writeFileSync(path.join(target, 'package.json'),
    JSON.stringify({ name: 'dsh-purge', version: '1.1.92-wxcvm.18' }));
  fs.writeFileSync(path.join(privateDir, 'index.js'), 'PRIVATE_VALUE_NOT_FOR_DIAGNOSTICS');
  try {
    fs.symlinkSync(privateDir, path.join(target, 'lib'), process.platform === 'win32' ? 'junction' : 'dir');
    fs.symlinkSync(target, destination, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) { t.skip('host cannot create junctions: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '' });
  assert.equal(result.profiles[0].installation, 'present-pnpm-link');
  assert.equal(result.profiles[0].sourceFileComparison['lib/index.js'], 'missing');
  assert.equal(result.runtimeLoadVerified, false);
  assert.ok(!JSON.stringify(result).includes(privateDir));
  assert.ok(!JSON.stringify(result).includes('PRIVATE_VALUE_NOT_FOR_DIAGNOSTICS'));
});

test('DSH_HOME private checkout link stays uninspected even with a valid manifest', t => {
  const f = workspace(t);
  const target = path.join(f.home, 'dsh-purge-developer-checkout');
  const destination = path.join(f.home, 'profiles', 'desktop', 'node_modules', 'dsh-purge');
  fs.mkdirSync(target, { recursive: true });
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(path.join(target, 'package.json'),
    JSON.stringify({ name: 'dsh-purge', version: '1.1.92-wxcvm.18' }));
  try { fs.symlinkSync(target, destination, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip('host cannot create symlinks: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '' });
  assert.equal(result.profiles[0].installation, 'linked-uninspected');
  assert.equal(result.profiles[0].linkTargetScope, 'inside-dsh-home-untrusted');
  assert.equal(result.profiles[0].version, null);
});

test('nonstandard DSH_HOME plugin link stays unread by default and is fingerprinted only on opt-in', t => {
  const f = workspace(t);
  const target = path.join(f.home, 'private-plugin-workspace');
  const dest = path.join(f.home, 'profiles', 'desktop', 'node_modules', 'dsh-purge');
  fs.mkdirSync(target, { recursive: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(path.join(target, 'package.json'),
    JSON.stringify({ name: 'dsh-purge', version: '1.1.92-wxcvm.18' }));
  for (const rel of sampleFiles) {
    fs.mkdirSync(path.dirname(path.join(f.root, rel)), { recursive: true });
    fs.mkdirSync(path.dirname(path.join(target, rel)), { recursive: true });
    fs.writeFileSync(path.join(f.root, rel), 'source-' + rel);
    fs.writeFileSync(path.join(target, rel), 'source-' + rel);
  }
  try { fs.symlinkSync(target, dest, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip('host cannot create symlinks: ' + error.code); return; }
  const normal = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '' });
  assert.equal(normal.profiles[0].installation, 'linked-uninspected');
  assert.equal(normal.profiles[0].version, null);
  const permitted = inspectReadOnlyDesktopEvidence({
    home: f.home, root: f.root, exe: '', inspectHomeLinkedPlugin: true,
  });
  assert.equal(permitted.profiles[0].installation, 'present-operator-home-link');
  assert.equal(permitted.profiles[0].linkTargetScope, 'operator-opted-in-dsh-home-link');
  assert.equal(permitted.profiles[0].version, '1.1.92-wxcvm.18');
  assert.equal(permitted.profiles[0].sourceBytesEqual, true);
  fs.writeFileSync(path.join(target, 'lib', 'index.js'), 'earlier installed source');
  const changed = inspectReadOnlyDesktopEvidence({
    home: f.home, root: f.root, exe: '', inspectHomeLinkedPlugin: true,
  });
  assert.equal(changed.profiles[0].sourceBytesEqual, false);
  assert.equal(changed.profiles[0].sourceFileComparison['lib/index.js'], 'different');
  assert.equal(changed.runtimeLoadVerified, false);
  assert.ok(!JSON.stringify(changed).includes(target), 'do not show destination pathname');
});

test('operator opt-in never follows links outside DSH_HOME or symlinked private payloads', t => {
  const f = workspace(t);
  const outside = path.join(f.base, 'private-external-package');
  const dest = path.join(f.home, 'profiles', 'desktop', 'node_modules', 'dsh-purge');
  fs.mkdirSync(outside, { recursive: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(path.join(outside, 'package.json'),
    JSON.stringify({ name: 'dsh-purge', version: 'private-secret-value' }));
  try { fs.symlinkSync(outside, dest, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip('host cannot create symlinks: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({
    home: f.home, root: f.root, exe: '', inspectHomeLinkedPlugin: true,
  });
  assert.equal(result.profiles[0].installation, 'linked-uninspected');
  assert.equal(result.profiles[0].version, null);
  assert.equal(result.profiles[0].sourceBytesEqual, null);
  assert.ok(!JSON.stringify(result).includes(outside));
  assert.ok(!JSON.stringify(result).includes('private-secret-value'));
});

test('operator opt-in never reads a linked manifest or nested code escaping its plugin root', t => {
  const f = workspace(t);
  const target = path.join(f.home, 'private-plugin-workspace');
  const outside = path.join(f.base, 'external');
  const dest = path.join(f.home, 'profiles', 'desktop', 'node_modules', 'dsh-purge');
  fs.mkdirSync(target, { recursive: true });
  fs.mkdirSync(outside);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(path.join(outside, 'package.json'),
    JSON.stringify({ name: 'dsh-purge', version: '99.99.99' }));
  fs.writeFileSync(path.join(outside, 'index.js'), 'SECRET_NOT_READ');
  try {
    fs.symlinkSync(path.join(outside, 'package.json'), path.join(target, 'package.json'), 'file');
    fs.symlinkSync(outside, path.join(target, 'lib'), process.platform === 'win32' ? 'junction' : 'dir');
    fs.symlinkSync(target, dest, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) { t.skip('host cannot create symlinks: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({
    home: f.home, root: f.root, exe: '', inspectHomeLinkedPlugin: true,
  });
  assert.equal(result.profiles[0].installation, 'invalid-manifest');
  assert.equal(result.profiles[0].version, null);
  assert.ok(!JSON.stringify(result).includes('SECRET_NOT_READ'));
  assert.ok(!JSON.stringify(result).includes(outside));
});

test('reports fixed renderer build IDs without treating disk identity as loaded UI', t => {
  const f = workspace(t);
  const { installed } = plugin(f);
  const marker = id => 'const CLIENT_BUILD_ID = "' + id + '";\n';
  const candidate = '0123456789abcdef';
  const previous = 'fedcba9876543210';
  fs.writeFileSync(path.join(f.root, 'client.js'), marker(candidate));
  fs.writeFileSync(path.join(installed, 'client.js'), marker(previous) + 'private fixture text');
  const inspect = () => inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '' });
  const stale = inspect();
  assert.equal(stale.candidate.rendererBuildIdOnDisk, candidate);
  assert.equal(stale.profiles[0].rendererBuildIdOnDisk, previous);
  assert.equal(stale.profiles[0].sourceFileComparison['client.js'], 'different');
  assert.equal(stale.runtimeLoadVerified, false);
  assert.equal(stale.profiles[1].rendererBuildIdOnDisk, null);
  assert.ok(!JSON.stringify(stale).includes('private fixture text'));
  fs.writeFileSync(path.join(installed, 'client.js'), marker(candidate));
  const matching = inspect();
  assert.equal(matching.profiles[0].rendererBuildIdOnDisk, candidate);
  assert.equal(matching.runtimeLoadVerified, false);
  fs.writeFileSync(path.join(installed, 'client.js'), marker('invalid-marker'));
  assert.equal(inspect().profiles[0].rendererBuildIdOnDisk, null);
  fs.rmSync(path.join(installed, 'client.js'));
  assert.equal(inspect().profiles[0].rendererBuildIdOnDisk, null);
});

test('diagnostics do not inspect profiles or node_modules redirected outside their scope', t => {
  const f = workspace(t);
  const outside = path.join(f.base, 'external-profile');
  const externalModules = path.join(outside, 'node_modules');
  const externalPlugin = path.join(externalModules, 'dsh-purge');
  fs.mkdirSync(externalPlugin, { recursive: true });
  fs.writeFileSync(path.join(externalPlugin, 'package.json'), JSON.stringify({ name: 'dsh-purge', version: 'private-marker' }));
  fs.writeFileSync(path.join(outside, 'package.json'), JSON.stringify({ dsh: { profile: { bundles: ['dsh-purge'] } } }));
  const profiles = path.join(f.home, 'profiles');
  fs.mkdirSync(path.join(profiles, 'web'), { recursive: true });
  try {
    fs.symlinkSync(outside, path.join(profiles, 'desktop'), process.platform === 'win32' ? 'junction' : 'dir');
    fs.symlinkSync(externalModules, path.join(profiles, 'web', 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) { t.skip('host cannot create directory links: ' + error.code); return; }
  for (const inspectHomeLinkedPlugin of [false, true]) {
    const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: '', inspectHomeLinkedPlugin });
    assert.equal(result.profiles[0].linkTargetScope, 'profile-directory-untrusted');
    assert.equal(result.profiles[0].profileBundleRegistered, null);
    assert.equal(result.profiles[1].linkTargetScope, 'profile-modules-untrusted');
    for (const p of result.profiles.slice(0, 2)) {
      assert.equal(p.installation, 'linked-uninspected');
      assert.equal(p.version, null);
      assert.equal(p.rendererBuildIdOnDisk, null);
      assert.equal(p.sourceBytesEqual, null);
    }
    assert.ok(!JSON.stringify(result).includes('private-marker'));
  }
});

test('process count distinguishes an explicit zero from missing or malformed output', () => {
  assert.equal(parseDesktopProcessCount({ status: 0, stdout: '0\r\n' }), 0);
  assert.equal(parseDesktopProcessCount({ status: 0, stdout: ' 3\n' }), 3);
  for (const stdout of ['', ' ', '-1', '1.5', '1e2', '0x10', '9007199254740992', 'warning\n0']) {
    assert.equal(parseDesktopProcessCount({ status: 0, stdout }), null);
  }
  assert.equal(parseDesktopProcessCount({ status: 1, stdout: '0' }), null);
  assert.equal(parseDesktopProcessCount({ status: 0, stdout: '0', error: new Error('timeout') }), null);
});

test('malformed competing app directory remains visible beside a valid archive', t => {
  const f = workspace(t);
  const manifest = Buffer.from(JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version: '0.2.2-rc.5' }));
  const header = Buffer.from(JSON.stringify({ files: { 'package.json': { size: manifest.length, offset: '0' } } }));
  const pre = Buffer.alloc(16);
  pre.writeUInt32LE(4, 0);
  pre.writeUInt32LE(header.length + 8, 4);
  pre.writeUInt32LE(header.length, 12);
  fs.writeFileSync(path.join(f.resources, 'app.asar'), Buffer.concat([pre, header, manifest]));
  fs.rmSync(path.join(f.resources, 'app', 'package.json'));
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: f.exe });
  assert.equal(result.desktop.layout, 'sealed-and-unpacked');
  assert.equal(result.desktop.manifestValid, true);
  assert.equal(result.desktop.unpackedManifestValid, false);
  assert.equal(result.desktop.unpackedVersionMismatch, null);
  assert.equal(result.runtimeLoadVerified, false);
});

test('invalid archive entry is not treated as a clean unpacked installation', t => {
  const f = workspace(t);
  fs.writeFileSync(path.join(f.resources, 'app.asar'), '');
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: f.exe });
  assert.equal(result.desktop.layout, 'sealed-and-unpacked');
  assert.equal(result.desktop.manifestValid, false);
  assert.equal(result.desktop.unpackedManifestValid, true);
});

test('redirected app directory is reported without reading external manifest', t => {
  const f = workspace(t);
  const outside = path.join(f.base, 'external');
  fs.renameSync(path.join(f.resources, 'app'), outside);
  fs.writeFileSync(path.join(outside, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version: 'private-marker' }));
  try { fs.symlinkSync(outside, path.join(f.resources, 'app'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip('host cannot create links: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: f.exe });
  assert.equal(result.desktop.layout, 'unpacked');
  assert.equal(result.desktop.manifestValid, false);
  assert.equal(result.desktop.unpackedManifestValid, false);
  assert.equal(result.desktop.version, null);
  assert.ok(!JSON.stringify(result).includes('private-marker'));
});

test('official alpha.2 Node floor is checked against disk metadata without executing Node', t => {
  const f = workspace(t);
  const appManifest = path.join(f.resources, 'app', 'package.json');
  fs.writeFileSync(appManifest, JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version: '0.2.3-alpha.2' }));
  const runtime = path.join(f.resources, 'runtime');
  fs.mkdirSync(runtime);
  const metadata = path.join(runtime, 'versions.json');
  const inspect = () => inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: f.exe });
  assert.equal(inspect().desktop.alpha2NodeRequirementMet, null);
  for (const [node, expected] of [
    ['24.22.2', false], ['24.22.3', true], ['24.23.0', true],
    ['25.99.99', false], ['26.13.0', false], ['v26.13.1', true], ['27.0.0', true],
    ['24.22.3-rc.1', null], ['invalid', null], [null, null],
  ]) {
    fs.writeFileSync(metadata, JSON.stringify({ node }));
    const result = inspect();
    assert.equal(result.desktop.alpha2NodeRequirement, '^24.22.3 || >=26.13.1');
    assert.equal(result.desktop.alpha2NodeRequirementMet, expected, String(node));
    assert.equal(result.runtimeLoadVerified, false);
    assert.equal(result.desktop.runtimeFilesComplete, false);
  }
  fs.writeFileSync(appManifest, JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version: '0.2.2-rc.5' }));
  fs.writeFileSync(metadata, JSON.stringify({ node: '24.9.0' }));
  const older = inspect();
  assert.equal(older.desktop.nodeVersionOnDisk, '24.9.0');
  assert.equal(older.desktop.alpha2NodeRequirement, null);
  assert.equal(older.desktop.alpha2NodeRequirementMet, null);
});

test('Alpha 3 Node floor uses the selected Desktop runtime, not the running Node', t => {
  const f = workspace(t);
  fs.writeFileSync(path.join(f.resources, 'app', 'package.json'),
    JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version: '0.3.0-alpha.1' }));
  const manifest = path.join(f.resources, 'runtime', 'versions.json');
  fs.mkdirSync(path.dirname(manifest), { recursive: true });
  const inspect = () => inspectReadOnlyDesktopEvidence({ exe: f.exe, home: f.home, root: f.root }).desktop;
  assert.equal(inspect().nodeRequirementMet, null);
  for (const [node, expected] of [['24.22.2', false], ['24.22.3', true], ['25.0.0', false],
    ['26.13.0', false], ['26.13.1', true]]) {
    fs.writeFileSync(manifest, JSON.stringify({ node, pnpm: '11.28.5' }));
    const result = inspect();
    assert.equal(result.nodeVersionOnDisk, node);
    assert.equal(result.nodeRequirement, '^24.22.3 || >=26.13.1');
    assert.equal(result.nodeRequirementMet, expected);
    assert.equal(result.alpha2NodeRequirement, null);
  }
});

test('linked runtime manifest is not read for alpha.2 Node evidence', t => {
  const f = workspace(t);
  fs.writeFileSync(path.join(f.resources, 'app', 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version: '0.2.3-alpha.2' }));
  const runtime = path.join(f.resources, 'runtime');
  fs.mkdirSync(runtime);
  const outside = path.join(f.base, 'external-runtime');
  fs.writeFileSync(outside, JSON.stringify({ node: '26.99.99' }));
  try { fs.symlinkSync(outside, path.join(runtime, 'versions.json'), 'file'); }
  catch (error) { t.skip('host cannot create file links: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: f.exe });
  assert.equal(result.desktop.nodeVersionOnDisk, null);
  assert.equal(result.desktop.alpha2NodeRequirementMet, null);
});

test('redirected runtime directory is unverified rather than complete', t => {
  const f = workspace(t);
  const outside = path.join(f.base, 'external-runtime');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'versions.json'), JSON.stringify({ node: '24.22.3', pnpm: '11.28.5' }));
  try { fs.symlinkSync(outside, path.join(f.resources, 'runtime'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip('host cannot create directory links: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: f.exe });
  assert.equal(result.desktop.runtimeFilesComplete, null);
  assert.equal(result.desktop.nodeVersionOnDisk, null);
  assert.equal(result.desktop.runtimeManifestValid, null);
  assert.equal(result.desktop.missingRuntimeFiles.length, 0);
  assert.ok(result.desktop.unverifiedRuntimeFiles.includes('versions.json'));
  assert.ok(!JSON.stringify(result).includes(outside));
});

test('nested runtime junction is never counted as present', t => {
  const f = workspace(t);
  const runtime = path.join(f.resources, 'runtime');
  const outside = path.join(f.base, 'external-bin');
  fs.mkdirSync(runtime);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'node.cmd'), 'private marker');
  try { fs.symlinkSync(outside, path.join(runtime, 'bin'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip('host cannot create directory links: ' + error.code); return; }
  const result = inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: f.exe });
  assert.equal(result.desktop.runtimeFilesComplete, false);
  assert.ok(result.desktop.unverifiedRuntimeFiles.includes('bin/node.cmd'));
  assert.ok(!result.desktop.missingRuntimeFiles.includes('bin/node.cmd'));
});

test('runtime metadata validity is distinct from presence and Node floor', t => {
  const f = workspace(t);
  fs.writeFileSync(path.join(f.resources, 'app', 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version: '0.2.3-alpha.2' }));
  const runtime = path.join(f.resources, 'runtime');
  fs.mkdirSync(runtime);
  const manifest = path.join(runtime, 'versions.json');
  const inspect = () => inspectReadOnlyDesktopEvidence({ home: f.home, root: f.root, exe: f.exe }).desktop;
  assert.equal(inspect().runtimeManifestValid, false);
  fs.writeFileSync(manifest, '{bad json');
  assert.equal(inspect().runtimeManifestValid, false);
  assert.equal(inspect().alpha2NodeRequirementMet, null);
  fs.writeFileSync(manifest, JSON.stringify({ node: '24.22.3' }));
  assert.equal(inspect().runtimeManifestValid, false);
  assert.equal(inspect().alpha2NodeRequirementMet, true);
  fs.writeFileSync(manifest, JSON.stringify({ node: '24.22.3', pnpm: '11.28.5' }));
  assert.equal(inspect().runtimeManifestValid, true);
  assert.equal(inspect().runtimeFilesComplete, false);
});
