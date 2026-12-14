/** Prepare an isolated, version-pinned official API fixture; never install or launch a host. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';

// Only Alpha3 remains supported; retain the historical baseline identifier for the legacy branch below.
const baseHost = '0.2.2-rc.5';
const previewHost = '0.3.0-rc.2';
const hostRange = '>=0.3.0-alpha.1 <0.4.0-0';
const supported = (v) => semver.satisfies(v, hostRange);
const version = process.argv[2] || previewHost;
if (!supported(version)) {
  throw new Error('Unsupported host fixture: pass a 0.3.x host version (got ' + version + ').');
}
const toolRoot = 'registry';
const root = fileURLToPath(new URL('../', import.meta.url));
const directory = path.join(root, '.scratch', 'hosts', version + '-child-native');
// The registry call resolves exactly one thing: the pinned Cordis peer baseline.
// It is not a dependency source — every package below is already pinned to `version`.
// So a runner that cannot reach the registry may still proceed when an earlier run
// left a matching manifest behind; only a cold cache is a real failure.
const metadataUrl = `https://registry.npmjs.org/@deepseek-ai%2Fdsh-tools/${encodeURIComponent(version)}`;
const manifestPath = path.join(directory, 'package.json');

function readPinnedManifest() {
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (parsed?.name !== `dsh-purge-host-fixture-${version}`) return null;
    if (parsed?.dependencies?.['@deepseek-ai/dsh-tools'] !== version) return null;
    const pinned = String(parsed?.dependencies?.['@deepseek-ai/cordis'] || '');
    return /^\d+\.\d+\.\d+(?:-[\w.]+)?$/.test(pinned) ? parsed : null;
  } catch {
    return null;
  }
}

async function fetchMetadata() {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(metadataUrl, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`official package metadata HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
  throw lastError;
}

let metadata;
try {
  metadata = await fetchMetadata();
} catch (error) {
  const warm = readPinnedManifest();
  if (!warm) throw error;
  console.error(`warning: registry unreachable (${error.message}); reusing pinned fixture ${directory}`);
  console.log(directory);
  process.exit(0);
}
const cordis = String(metadata.peerDependencies?.['@deepseek-ai/cordis'] || '').replace(/^~/, '');
if (!/^\d+\.\d+\.\d+(?:-[\w.]+)?$/.test(cordis)) throw new Error('Expected an exact Cordis fixture baseline.');
const dependencies = {
  // 0.3 起宿主把 session-store / goal / timeline 等拆成独立包，agent-loop 直接 import；
  // 只列十几条会和真实依赖树脱节。预览基线改为整包 + 显式 peer，避免夹具缺包。
  ...(supported(version) ? {
    '@deepseek-ai/dsh': version,
    // 0.3 把会话实现拆包，夹具必须显式钉住 agent-loop 直接 import 的两个包。
    '@deepseek-ai/dsh-session-store': version,
    '@deepseek-ai/dsh-session-data': version,
  } : {}),
  '@deepseek-ai/dsh-tools': version,
  '@deepseek-ai/dsh-system-prompt': version,
  '@deepseek-ai/dsh-scope': version,
  '@deepseek-ai/dsh-llm': version,
  '@deepseek-ai/cordis': cordis,
};
// P0 request-boundary test mounts the official Agent Loop, session and an inert LLM adapter.
// These are published host packages, not a live Desktop installation or model connection.
for (const name of [
  '@deepseek-ai/dsh-agent',
  '@deepseek-ai/dsh-agent-loop',
  '@deepseek-ai/dsh-session',
  '@deepseek-ai/dsh-session-persistence',
  '@deepseek-ai/dsh-session-projection',
  `@deepseek-ai/dsh-tool-${toolRoot}-native`,
  // P0 Windows-only real PowerShell tool execution regression (no Provider).
  '@deepseek-ai/dsh-tool-pwsh',
  '@deepseek-ai/dsh-pwsh-local',
  '@deepseek-ai/dsh-subprocess-local',
  '@deepseek-ai/dsh-shell-env',
  '@deepseek-ai/dsh-shell',
  '@deepseek-ai/dsh-sandbox',
  '@deepseek-ai/dsh-sandbox-policy',
  '@deepseek-ai/dsh-user-approval',
  '@deepseek-ai/dsh-jobs',
  // Runtime peers loaded by the published pwsh/subprocess/shell-env packages.
  '@deepseek-ai/dsh-subprocess',
  '@deepseek-ai/dsh-http-proxy',
  '@deepseek-ai/dsh-home-paths',
  '@deepseek-ai/dsh-timeout',
]) dependencies[name] = version;
// rc.2+ dsh-llm imports dsh-error at runtime. The fixture deliberately installs
// with --legacy-peer-deps, so explicitly pin this official peer/module.
dependencies['@deepseek-ai/dsh-error'] = version;
// Read-only patch-contract specimens must be pristine, not borrowed from the runner.
if (version === baseHost) {
  for (const name of ['dsh-session-telemetry-otel', 'dsh-skill-office', 'dsh-api-session-controller']) {
    dependencies['@deepseek-ai/' + name] = version;
  }
}
// Legacy tools import sandbox utilities; the 0.2.2 tool provider no longer does.
if (metadata.peerDependencies?.['@deepseek-ai/dsh-sandbox']) {
  dependencies['@deepseek-ai/dsh-sandbox'] = version;
  dependencies['@deepseek-ai/dsh-sandbox-policy'] = version;
  dependencies['@deepseek-ai/dsh-working-directory'] = version;
}
// Add only pinned official packages to the current fixture for PTC denial contracts.
for (const name of [`@deepseek-ai/dsh-tool-${toolRoot}-ptc`, '@deepseek-ai/dsh-ptc-runtime', '@deepseek-ai/dsh-working-directory', '@deepseek-ai/dsh-subagent', '@deepseek-ai/dsh-subagent-spawn-in-process', '@deepseek-ai/dsh-tool-subagent', '@deepseek-ai/dsh-session-persistence-jsonl', '@deepseek-ai/dsh-attachment', '@deepseek-ai/dsh-typert-protocol', '@deepseek-ai/dsh-util-time', '@deepseek-ai/dsh-brand']) dependencies[name] = version;
// The current isolated persistence test needs published platform binaries.
// Keep optional packages and install scripts disabled globally; pin just the
// binaries needed by the hosted x64 runners alongside their official wrappers.
if (process.arch === 'x64') {
  if (process.platform === 'win32') {
    dependencies.koffi = '3.1.1';
    dependencies['@koromix/koffi-win32-x64'] = '3.1.1';
  } else if (process.platform === 'linux') {
    dependencies['@deepseek-ai/node-addon-system'] = '0.1.2';
    dependencies['@deepseek-ai/node-addon-system-linux-x64'] = '0.1.2';
  }
}
const manifest = JSON.stringify({
  name: `dsh-purge-host-fixture-${version}`,
  private: true,
  type: 'module',
  dependencies,
}, null, 2) + '\n';
fs.mkdirSync(directory, { recursive: true });
const target = path.join(directory, 'package.json');
if (fs.existsSync(target)) {
  if (fs.readFileSync(target, 'utf8') !== manifest) throw new Error('Existing fixture manifest differs; select a fresh fixture directory.');
} else fs.writeFileSync(target, manifest, { flag: 'wx' });
console.log(directory);
