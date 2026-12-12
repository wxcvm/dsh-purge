import fs from 'node:fs';
import path from 'node:path';
import semver from 'semver';
import { openArchive } from '../maintenance/archive-evidence.mjs';
import { detectSurface } from './surface.js';

export const MINIMUM_HOST = '0.3.0-alpha.1';
const cliName = '@deepseek-ai/dsh';
const desktopHost = '@deepseek-ai/dsh-desktop-host';
const desktopApp = '@deepseek-ai/dsh-desktop';

export function readJsonManifest(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/u, '')); }
  catch { return null; }
}

const currentManifest = new URL('../package.json', import.meta.url);

export function classifyHostSupport(version, manifest = readJsonManifest(currentManifest)) {
  const valid = typeof version === 'string' ? semver.valid(version) : null;
  if (!valid) return { status: 'unknown', version: null };
  if (semver.lt(valid, MINIMUM_HOST)) return { status: 'retired', version: valid };
  const range = manifest?.engines?.dsh;
  if (typeof range !== 'string' || !range.trim() || !semver.validRange(range)) {
    return { status: 'unverified', version: valid };
  }
  return { status: semver.satisfies(valid, range) ? 'supported' : 'unverified', version: valid };
}

export function requireSupportedHost(version, manifest, label = '') {
  const result = classifyHostSupport(version, manifest);
  if (result.status === 'supported') return result;
  const message = result.status === 'retired'
    ? 'Harness ' + result.version + ' 低于最低支持版本 ' + MINIMUM_HOST + '，请先升级 Harness。'
    : result.status === 'unverified'
      ? 'Harness ' + result.version + ' 未在候选 Purge 包的兼容范围内。'
      : '未核实 Harness 版本；请指定所选宿主安装根（-InstallRoot / DSH_PURGE_HOST_ROOT）。';
  const error = new Error((label ? label + ': ' : '') + message);
  error.code = 'DSH_HOST_' + result.status.toUpperCase();
  throw error;
}

function versionOf(read, name) {
  const pkg = read();
  return pkg?.name === name && typeof pkg.version === 'string' ? semver.valid(pkg.version) : null;
}

function agreed(versions) {
  const found = new Set(versions.filter(Boolean));
  return found.size === 1 ? [...found][0] : null;
}

function aiBaseEvidence(base) {
  const versions = [cliName, desktopHost].flatMap(name => {
    const file = path.join(base, name.slice('@deepseek-ai/'.length), 'package.json');
    return fs.existsSync(file) ? [versionOf(() => readJsonManifest(file), name)] : [];
  });
  return { present: versions.length > 0, version: versions.every(Boolean) ? agreed(versions) : null };
}

export function hostVersionFromAiBase(base) {
  return base ? aiBaseEvidence(base).version : null;
}

function desktopVersion(resources) {
  const packed = path.join(resources, 'app.asar');
  if (fs.existsSync(packed)) {
    let archive;
    try {
      archive = openArchive(packed);
      const app = versionOf(() => archive.jsonMember('package.json'), desktopApp);
      const hosts = [cliName, desktopHost].map(name =>
        versionOf(() => {
          const member = 'dsh/node_modules/' + name + '/package.json';
          if (archive.files.get(member)?.kind === 'unpacked') {
            return readJsonManifest(path.join(resources, 'app.asar.unpacked', member));
          }
          return archive.jsonMember(member);
        }, name));
      return app && hosts.some(Boolean) ? agreed([app, ...hosts]) : null;
    } catch { return null; }
    finally { archive?.close(); }
  }
  const main = path.join(resources, 'app');
  const app = versionOf(() => readJsonManifest(path.join(main, 'package.json')), desktopApp);
  const host = hostVersionFromAiBase(path.join(main, 'dsh', 'node_modules', '@deepseek-ai'));
  return app && host ? agreed([app, host]) : null;
}

/** Explicit host roots are scoped to a Desktop installation or a concrete CLI package/tree. */
export function hostVersionFromRoot(root) {
  if (!root || !path.isAbsolute(root)) return null;
  const base = path.resolve(root);
  if (path.basename(base).toLowerCase() === 'resources') return desktopVersion(base);
  for (const resources of [path.join(base, 'resources'), path.join(base, 'Contents', 'Resources')]) {
    if (fs.existsSync(resources)) return desktopVersion(resources);
  }
  return agreed([
    versionOf(() => readJsonManifest(path.join(base, 'package.json')), cliName),
    versionOf(() => readJsonManifest(path.join(base, 'package.json')), desktopHost),
    hostVersionFromAiBase(path.join(base, 'node_modules', '@deepseek-ai')),
    path.basename(base) === '@deepseek-ai' ? hostVersionFromAiBase(base) : null,
  ]);
}

/** Inspect only the running DSH entry or its bundled Node runtime, not another app on PATH. */
export function runningHostVersion({ entry = process.argv[1], executable = process.execPath,
  resources = process.resourcesPath } = {}) {
  if (resources && path.isAbsolute(resources)) {
    const version = desktopVersion(resources);
    if (version) return version;
  }
  for (const file of [entry, executable]) {
    if (!file || !path.isAbsolute(file)) continue;
    let dir = path.dirname(file);
    for (let i = 0; i < 14; i++) {
      if (path.basename(dir).toLowerCase() === 'resources') {
        const version = desktopVersion(dir);
        if (version) return version;
        break;
      }
      const manifest = path.join(dir, 'package.json');
      const pkg = readJsonManifest(manifest);
      if (pkg?.name === cliName || pkg?.name === desktopHost) {
        return versionOf(() => pkg, pkg.name);
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

/** Never borrow a version from the other profile or scan unrelated Desktop installs. */
export function profileHostVersion(profileDir, { installRoot, runningVersion, env = process.env,
  argv = process.argv } = {}) {
  if (!profileDir) return runningVersion || null;
  const local = aiBaseEvidence(path.join(profileDir, 'node_modules', '@deepseek-ai'));
  if (local.present && !local.version) return null;
  const supplied = installRoot || env.DSH_PURGE_HOST_ROOT;
  if (supplied) {
    const chosen = hostVersionFromRoot(supplied);
    return chosen && (!local.present || local.version === chosen) ? chosen : null;
  }
  const profile = path.basename(profileDir);
  const profileFlag = argv.indexOf('--profile');
  const active = env.DSH_PROFILE || (profileFlag >= 0 ? argv[profileFlag + 1] : null)
    || argv.find(arg => arg.startsWith('--profile='))?.slice('--profile='.length)
    || (argv[2] === profile ? profile : detectSurface({ env, argv }));
  if (profile === active && runningVersion) {
    return local.present && local.version !== runningVersion ? null : runningVersion;
  }
  if (local.present) return local.version;
  if (profile === 'desktop') {
    try {
      const pinned = fs.readFileSync(path.join(profileDir, '..', '..', 'dsh-purge', 'desktop-install.txt'), 'utf8').trim();
      return hostVersionFromRoot(pinned);
    } catch { /* No recorded selected Desktop. */ }
  }
  return null;
}
