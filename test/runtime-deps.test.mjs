import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  dependencyFailure, dependencyPresent, dependencySpecs, ensurePluginDependencies,
  installArguments, isInsideNodeModules, missingDependencies, npmInvocation, probeModuleLoad, probeTargets,
} from '../lib/runtime-deps.js'

const MANIFEST = {
  name: 'fixture-plugin',
  version: '1.0.0',
  main: 'lib/index.js',
  dependencies: { semver: '^7.7.2', '@scope/pkg': '1.2.3' },
  optionalDependencies: { 'better-sqlite3': '^12.11.1' },
}

function pluginDir(manifest = MANIFEST) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purge-deps-'))
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest, null, 2))
  fs.mkdirSync(path.join(dir, 'lib'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'lib', 'index.js'), 'export const name = "fixture"\n')
  return dir
}

function addDep(dir, name, version = '1.0.0') {
  const target = path.join(dir, 'node_modules', name)
  fs.mkdirSync(target, { recursive: true })
  fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify({ name, version }))
}

function cleanup(dir) {
  assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep))
  fs.rmSync(dir, { recursive: true, force: true })
}

test('missingDependencies splits required and optional and follows on-disk state', () => {
  const dir = pluginDir()
  try {
    assert.deepEqual(missingDependencies(dir), {
      required: ['semver', '@scope/pkg'],
      optional: ['better-sqlite3'],
    })
    addDep(dir, 'semver')
    assert.deepEqual(missingDependencies(dir), {
      required: ['@scope/pkg'],
      optional: ['better-sqlite3'],
    })
    addDep(dir, '@scope/pkg', '1.2.3')
    assert.deepEqual(missingDependencies(dir), { required: [], optional: ['better-sqlite3'] })
    assert.equal(dependencyPresent(dir, 'semver'), true)
    assert.equal(dependencyPresent(dir, '@scope/pkg'), true)
  } finally {
    cleanup(dir)
  }
})

test('a dependency folder without a readable manifest does not count as installed', () => {
  const dir = pluginDir()
  try {
    fs.mkdirSync(path.join(dir, 'node_modules', 'semver', 'lib'), { recursive: true })
    assert.equal(dependencyPresent(dir, 'semver'), false)
    assert.ok(missingDependencies(dir).required.includes('semver'))
  } finally {
    cleanup(dir)
  }
})

test('dependency specs stay inside the declared manifest and reject injected names', () => {
  const manifest = { dependencies: { semver: '^7.7.2', range: '>=1 <2' } }
  assert.deepEqual(dependencySpecs(manifest, ['semver', 'range']), ['semver@^7.7.2', 'range@>=1 <2'])
  assert.throws(() => dependencySpecs(manifest, ['semver --registry=http://evil.example']), /非法的依赖名/)
  assert.throws(() => dependencySpecs(manifest, ['__proto__']), /非法的依赖名/)
  assert.deepEqual(installArguments(manifest, ['semver']), [
    'install', '--omit=dev', '--no-save', '--no-package-lock', '--no-audit', '--no-fund',
    '--loglevel=error', 'semver@^7.7.2',
  ])
})

test('npm resolution prefers a bundled npm-cli.js and falls back to the PATH shim', () => {
  const cli = npmInvocation({ execPath: 'C:/node/node.exe', platform: 'win32', exists: () => true, env: {} })
  assert.equal(cli.shell, false)
  assert.deepEqual(cli.prefix, [path.join('C:/node', 'node_modules', 'npm', 'bin', 'npm-cli.js')])
  // PATH 分隔符随平台变化（冒号在 POSIX 上会把盘符切开），用 path.delimiter + 中立目录构造。
  const nodeDir = path.join(os.tmpdir(), 'fake-nodejs')
  const onPath = path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js')
  const fromPath = npmInvocation({
    execPath: path.join(nodeDir, 'DeepSeek Harness.exe'),
    platform: 'win32',
    env: { PATH: nodeDir },
    exists: candidate => candidate === onPath,
  })
  assert.deepEqual(fromPath, { file: path.join(nodeDir, 'DeepSeek Harness.exe'), prefix: [onPath], shell: false })
  const fallback = npmInvocation({ execPath: '/usr/bin/node', platform: 'win32', exists: () => false, env: {} })
  assert.deepEqual({ file: fallback.file, shell: fallback.shell }, { file: 'npm.cmd', shell: true })
  const posix = npmInvocation({ execPath: '/usr/bin/node', platform: 'linux', exists: () => false, env: {} })
  assert.deepEqual({ file: posix.file, shell: posix.shell }, { file: 'npm', shell: false })
})

test('node_modules copies are left to the package manager', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purge-deps-'))
  try {
    const nested = path.join(dir, 'node_modules', 'dsh-purge')
    fs.mkdirSync(path.join(nested, 'lib'), { recursive: true })
    fs.writeFileSync(path.join(nested, 'package.json'), JSON.stringify(MANIFEST))
    fs.writeFileSync(path.join(nested, 'lib', 'index.js'), 'export const name = "fixture"\n')
    assert.equal(isInsideNodeModules(nested), true)
    let probed = 0
    const report = await ensurePluginDependencies(nested, { probe: async () => { probed++; return { ok: true } } })
    assert.equal(report.ok, true)
    assert.equal(report.action, 'skipped')
    assert.equal(report.reason, 'package-manager')
    assert.equal(probed, 0)
  } finally {
    cleanup(dir)
  }
})

test('a plugin whose entry already imports installs nothing', async () => {
  const dir = pluginDir()
  try {
    let ran = 0
    let probed = 0
    const report = await ensurePluginDependencies(dir, {
      probe: async () => { probed++; return { ok: true, entry: 'entry' } },
      run: async () => { ran++; return { code: 0, stdout: '', stderr: '' } },
    })
    assert.equal(report.ok, true)
    assert.equal(report.action, 'probe-ok')
    assert.equal(ran, 0)
    assert.equal(probed, 1)
  } finally {
    cleanup(dir)
  }
})

test('probeTargets installs only what the import error names, never an unused dependency', () => {
  const missing = ['semver', 'yaml']
  assert.deepEqual(probeTargets("Cannot find package 'semver' imported from x", missing), ['semver'])
  assert.deepEqual(probeTargets("Cannot find module 'yaml'", missing), ['yaml'])
  // 错误里提到的传递依赖不属于本仓库声明，不构成安装目标
  assert.deepEqual(probeTargets("Cannot find package 'ms' imported from x", missing), missing)
  assert.deepEqual(probeTargets('', missing), missing)
  assert.deepEqual(probeTargets("Cannot find package 'ms'", []), [])
})

test('only the package named in the import error is installed', async () => {
  const dir = pluginDir()
  try {
    const calls = []
    const report = await ensurePluginDependencies(dir, {
      probe: async () => dependencyPresent(dir, 'semver')
        ? { ok: true }
        : { ok: false, error: "Cannot find package 'semver' imported from lib/host-support.js" },
      run: async (file, args) => {
        calls.push(args)
        addDep(dir, 'semver')
        // 只补 semver 就能让入口通过；@scope/pkg 仍然缺失但没被用到
        return { code: 0, stdout: '', stderr: '' }
      },
    })
    assert.equal(report.ok, true)
    assert.deepEqual(report.targets, ['semver'])
    assert.deepEqual(report.installed, ['semver'])
    assert.equal(calls[0].includes('semver@^7.7.2'), true)
    assert.equal(calls[0].some(arg => arg.startsWith('@scope/pkg')), false)
  } finally {
    cleanup(dir)
  }
})

test('probeModuleLoad puts the import error before the stack so it stays actionable', async () => {
  const dir = pluginDir()
  try {
    const stderr = [
      'node:internal/modules/package_json_reader:301',
      '  throw new ERR_MODULE_NOT_FOUND(packageName, fileURLToPath(base), null);',
      '        ^',
      '',
      "Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'semver' imported from /plugin/lib/host-support.js",
      '    at Object.getPackageJSONURL (node:internal/modules/package_json_reader:301:9)',
    ].join('\n')
    const probe = await probeModuleLoad(dir, { run: async () => ({ code: 1, stdout: '', stderr }) })
    assert.equal(probe.ok, false)
    assert.match(probe.error.split('\n')[0], /Cannot find package 'semver'/)
    assert.deepEqual(probeTargets(probe.error, ['semver', 'yaml']), ['semver'])
  } finally {
    cleanup(dir)
  }
})

test('a second missing dependency is installed in the next round', async () => {
  const dir = pluginDir({ ...MANIFEST, dependencies: { semver: '^7.7.2', yaml: '^2.9.1' } })
  try {
    const rounds = []
    const report = await ensurePluginDependencies(dir, {
      probe: async () => {
        if (!dependencyPresent(dir, 'semver')) {
          return { ok: false, error: "Cannot find package 'semver' imported from lib/host-support.js" }
        }
        if (!dependencyPresent(dir, 'yaml')) {
          return { ok: false, error: "Cannot find package 'yaml' imported from lib/index.js" }
        }
        return { ok: true }
      },
      run: async (file, args) => {
        const spec = args.at(-1)
        rounds.push(spec)
        if (spec.startsWith('semver@')) addDep(dir, 'semver')
        if (spec.startsWith('yaml@')) addDep(dir, 'yaml')
        return { code: 0, stdout: '', stderr: '' }
      },
    })
    assert.equal(report.ok, true)
    assert.equal(report.action, 'installed')
    assert.equal(report.rounds, 2)
    assert.deepEqual(rounds, ['semver@^7.7.2', 'yaml@^2.9.1'])
    assert.deepEqual(report.installed, ['semver', 'yaml'])
    assert.deepEqual(report.targets, ['semver', 'yaml'])
  } finally {
    cleanup(dir)
  }
})

test('a failing entry probe installs only the missing required packages and re-probes', async () => {
  const dir = pluginDir()
  try {
    const calls = []
    const report = await ensurePluginDependencies(dir, {
      probe: async () => ({ ok: dependencyPresent(dir, 'semver') && dependencyPresent(dir, '@scope/pkg') }),
      run: async (file, args, options) => {
        calls.push({ file, args, cwd: options.cwd })
        addDep(dir, 'semver')
        addDep(dir, '@scope/pkg', '1.2.3')
        return { code: 0, stdout: '', stderr: '' }
      },
    })
    assert.equal(report.ok, true)
    assert.equal(report.action, 'installed')
    assert.deepEqual(report.installed, ['semver', '@scope/pkg'])
    assert.equal(report.probe.before.ok, false)
    assert.equal(report.probe.after.ok, true)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].cwd, dir)
    assert.deepEqual(calls[0].args.slice(-2), ['semver@^7.7.2', '@scope/pkg@1.2.3'])
    assert.ok(calls[0].args.includes('--omit=dev'))
    // 可选依赖（better-sqlite3）永远不触发原生编译
    assert.equal(calls[0].args.some(arg => arg.startsWith('better-sqlite3')), false)
  } finally {
    cleanup(dir)
  }
})

test('a probe failure without missing dependencies is reported, never silently installed', async () => {
  const dir = pluginDir()
  try {
    addDep(dir, 'semver')
    addDep(dir, '@scope/pkg')
    let ran = 0
    const report = await ensurePluginDependencies(dir, {
      probe: async () => ({ ok: false, error: 'SyntaxError: fixture' }),
      run: async () => { ran++; return { code: 0, stdout: '', stderr: '' } },
    })
    assert.equal(report.ok, false)
    assert.equal(report.action, 'failed')
    assert.match(report.error, /SyntaxError: fixture/)
    assert.equal(ran, 0)
    assert.match(dependencyFailure([report]), /SyntaxError: fixture/)
  } finally {
    cleanup(dir)
  }
})

test('an install that does not fix the entry probe fails the update', async () => {
  const dir = pluginDir()
  try {
    const report = await ensurePluginDependencies(dir, {
      probe: async () => ({ ok: false, error: 'ERR_MODULE_NOT_FOUND: Cannot find package semver' }),
      run: async () => ({ code: 1, stdout: '', stderr: 'npm ERR! network' }),
    })
    assert.equal(report.ok, false)
    assert.equal(report.action, 'failed')
    assert.match(report.error, /仍无法导入/)
    assert.equal(report.install.code, 1)
    assert.match(report.install.output, /npm ERR! network/)
    assert.ok(dependencyFailure([report]).includes(dir))
    assert.equal(dependencyFailure([{ ok: true }, { ok: true }]), '')
  } finally {
    cleanup(dir)
  }
})

test('a throwing probe is contained instead of escaping the update path', async () => {
  const dir = pluginDir()
  try {
    const report = await ensurePluginDependencies(dir, {
      probe: async () => { throw new Error('probe exploded') },
      run: async () => ({ code: 0, stdout: '', stderr: '' }),
    })
    assert.equal(report.ok, false)
    assert.match(report.error, /probe exploded/)
  } finally {
    cleanup(dir)
  }
})
