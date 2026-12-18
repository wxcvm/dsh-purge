/** Verify the npm tarball's published file contract without creating an archive. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const releaseTag = `v${manifest.version}`;
assert.equal(manifest.dsh?.install?.preferred, 'tarball', 'preferred install format must be explicit');
for (const [label, value] of [['tarball', manifest.dsh?.install?.tarball], ['zip', manifest.dsh?.install?.zip]]) {
  assert.ok(typeof value === 'string' && new URL(value).pathname.endsWith(`/refs/tags/${releaseTag}`),
    `${label} install URL must point at ${releaseTag}`);
}
const command = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const result = spawnSync(command, ['pack', '--dry-run', '--json', '--ignore-scripts'], {
  cwd: root,
  encoding: 'utf8',
  shell: process.platform === 'win32',
  windowsHide: true,
  env: { ...process.env, npm_config_update_notifier: 'false' },
});
if (result.error) throw result.error;
if (result.status !== 0) {
  throw new Error('npm pack --dry-run failed: ' + (result.stderr || result.stdout || result.status));
}
let packed;
try {
  packed = JSON.parse(String(result.stdout || '').trim());
} catch {
  throw new Error('npm pack did not return valid JSON: ' + String(result.stdout || '').slice(0, 1000));
}
assert.ok(Array.isArray(packed) && packed.length === 1, 'expected one npm pack result');
const item = packed[0];
assert.equal(item.filename, `dsh-purge-${manifest.version}.tgz`, 'tarball filename must match package.json');
assert.ok(Array.isArray(item.files), 'npm pack must report its file list');
const files = new Set(item.files.map(entry => entry.path));
const required = [
  'package.json',
  'client.js',
  'cordis.patch.yml',
  'lib/index.js',
  'lib/redteam/client.js',
  'lib/redteam/store-core.js',
  'lib/redteam/tools.js',
  'lib/redteam/task-context.js',
  'lib/redteam/agent-work-items.js',
  'bin/dsh-purge.js',
  'scripts/secret-vault.mjs',
  'skills/redteam/deepseek-web-intel.md',
  'skills/redteam/source-manifest.json',
  'maintenance/Harness-Recovery.ps1',
  'docs/OPERATIONS_GUIDE.zh-CN.md',
  'README.md',
  'README.zh-CN.md',
  'LICENSE',
  'NOTICE',
];
for (const file of required) assert.ok(files.has(file), `required package file missing: ${file}`);
for (const file of files) {
  assert.notEqual(file, 'lib/default-prompt-inject.md', 'sealed default prompt must not be packed');
  assert.ok(!(file.startsWith('maintenance/') && file.includes('/dist/')), `generated maintenance dist must not be packed: ${file}`);
  assert.ok(!['test/', 'test-pending/', '.github/'].some(prefix => file.startsWith(prefix)),
    `development-only path must not be packed: ${file}`);
}
assert.equal(item.entryCount, files.size, 'entryCount must match the reported file list');

// 安装 URL 指向 tag；tag 必须存在，且（默认）指向 HEAD —— 否则同一个版本号会对应
// 两棵不同的树：从 tarball 装的和仓库里跑的不是同一份代码。CI 用 --expect-commit 显式传。
function git(args) {
  return spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 15000 });
}
const expectArg = process.argv.find(arg => arg.startsWith('--expect-commit='));
const expectedCommit = expectArg ? expectArg.slice('--expect-commit='.length) : null;
const tagRef = git(['rev-parse', '--verify', `refs/tags/${releaseTag}^{commit}`]);
if (tagRef.status !== 0) {
  throw new Error(`release tag ${releaseTag} does not exist; the install URLs point at it, so publishing would 404`);
}
const tagCommit = String(tagRef.stdout || '').trim();
const headRef = git(['rev-parse', 'HEAD']);
const headCommit = expectedCommit || (headRef.status === 0 ? String(headRef.stdout || '').trim() : tagCommit);
if (tagCommit !== headCommit) {
  // 发布提交之后的普通开发提交是常态：tag 是 HEAD 的祖先 → 只警告（release.yml 会拒绝
  // 从当前 master 重发同版本，这正是它该做的）。tag 不在 HEAD 历史里才是真事故。
  const ancestor = git(['merge-base', '--is-ancestor', tagCommit, 'HEAD']);
  if (ancestor.status !== 0) {
    throw new Error(`release tag ${releaseTag} points at ${tagCommit.slice(0, 8)}, which is not an ancestor of ${headCommit.slice(0, 8)}; the tag was reused for different history`);
  }
  if (expectedCommit) {
    throw new Error(`release tag ${releaseTag} points at ${tagCommit.slice(0, 8)}, expected ${headCommit.slice(0, 8)}; bump the version instead of reusing a tag`);
  }
  const ahead = git(['rev-list', '--count', `${tagCommit}..HEAD`]);
  console.warn(`note: HEAD is ${String(ahead.stdout || '').trim() || '?'} commit(s) ahead of tag ${releaseTag}; bump the version before releasing.`);
}

// 与 package.json files 的 negation 对齐：这些形态永远不该进包。
const forbidden = [
  [/(^|\/)\.env(\.|$)/, 'env file'],
  [/(^|\/)(\.npmrc|\.pypirc|\.netrc|_netrc)$/, 'credential config'],
  [/\.(pem|key|p12|pfx|keystore|jks)$/i, 'private key / keystore'],
  [/(^|\/)(id_rsa|id_dsa|id_ecdsa|id_ed25519)$/, 'ssh private key'],
  [/(^|\/)(credentials|credentials\.[^/]*|service-account[^/]*)\.json$/, 'credential json'],
  [/\.(asar|tgz|log|db|sqlite|zip|7z)$|\.bak(?:$|[.-])/i, 'artifact or secret carrier'],
];
for (const file of files) {
  for (const [pattern, label] of forbidden) {
    assert.ok(!pattern.test(file), `forbidden ${label} must not be packed: ${file}`);
  }
}
console.log(`npm pack contract passed: ${item.filename}; ${files.size} files; tag ${releaseTag} → ${tagCommit.slice(0, 8)}; required runtime, skills, maintenance and docs present; sealed prompt, credentials and development files excluded.`);
