import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { installLocalProfile, inspectPrivateProfileResolution } from '../lib/private-profile-migration.js'

const script = fileURLToPath(new URL('../scripts/install-local.mjs', import.meta.url))
const candidate = { name: 'dsh-purge', version: '1.2.3', engines: { dsh: '^0.3.0-rc.4 || ^0.4.0-0' } }
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const input = JSON.stringify({ name: 'dsh-profile-web', dependencies: { other: '1.2.3' } })
const policy = 'allowBuilds:\n  dsh-purge: false\n'
const overlay = '# profile note\n[]\n'
const oldLock = "lockfileVersion: '9.0'\n"
function pack(manifest) {
  const body = Buffer.from(JSON.stringify(manifest))
  const header = Buffer.alloc(512)
  header.write('package/package.json')
  header.write(body.length.toString(8).padStart(11, '0'), 124)
  header[156] = 48
  return gzipSync(Buffer.concat([header, body, Buffer.alloc((512 - body.length % 512) % 512 + 1024)]))
}
async function fixture(t, host = '0.4.0-alpha.1') {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'purge-local-test-'))
  t.after(() => fs.rm(home, { recursive: true, force: true }))
  const dir = path.join(home, 'profiles', 'web')
  const other = path.join(home, 'profiles', 'desktop', 'package.json')
  const dsh = path.join(dir, 'node_modules', '@deepseek-ai', 'dsh')
  await fs.mkdir(dsh, { recursive: true })
  await fs.mkdir(path.dirname(other), { recursive: true })
  await fs.writeFile(path.join(dsh, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: host }))
  await fs.writeFile(path.join(dir, 'package.json'), input)
  await fs.writeFile(path.join(dir, 'cordis.patch.yml'), overlay)
  await fs.writeFile(path.join(dir, 'pnpm-workspace.yaml'), policy)
  await fs.writeFile(path.join(dir, 'pnpm-lock.yaml'), oldLock)
  await fs.writeFile(other, 'unrelated profile')
  const archive = path.join(home, 'local archive.tgz')
  const bytes = pack(candidate)
  await fs.writeFile(archive, bytes)
  return { home, dir, other, archive, profile: 'web', bytes }
}

async function lock(dir) {
  const pkg = JSON.parse(await fs.readFile(path.join(dir, 'package.json'), 'utf8'))
  const spec = pkg.dependencies['dsh-purge']
  assert.match(spec, /^file:\.dsh-purge-packages\/[a-f0-9]{64}\.tgz$/)
  await fs.writeFile(path.join(dir, 'pnpm-lock.yaml'), oldLock +
    'importers:\n  .:\n    dependencies:\n      dsh-purge:\n        specifier: "' + spec + '"\n        version: "' + spec + '"\n')
}
async function packageFiles(dir, pkg, label) {
  const dest = path.join(dir, 'node_modules', 'dsh-purge')
  await fs.mkdir(path.join(dest, 'lib'), { recursive: true })
  await fs.writeFile(path.join(dest, 'package.json'), JSON.stringify(pkg))
  for (const file of ['client.js', 'lib/index.js', 'cordis.patch.yml']) await fs.writeFile(path.join(dest, file), label)
}

test('the CLI verifies the local archive and selected host without creating any profile state', async t => {
  const f = await fixture(t)
  const env = { ...process.env, DSH_PURGE_HOST_ROOT: '' }
  const run = args => spawnSync(process.execPath, [script, '--profile', f.profile, '--dsh-home', f.home,
    '--archive', f.archive, ...args], { env, encoding: 'utf8', windowsHide: true })
  const checked = run(['--check-only'])
  assert.equal(checked.status, 0, checked.stderr)
  const result = JSON.parse(checked.stdout)
  assert.equal(result.mode, 'check-only')
  assert.equal(result.host, '0.4.0-alpha.1')
  assert.equal(result.sha256, sha256(f.bytes))
  assert.equal(result.writes, false)
  const refused = run([])
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /--host-stopped/)
  assert.equal(await fs.readFile(path.join(f.dir, 'package.json'), 'utf8'), input)
  await assert.rejects(fs.stat(path.join(f.dir, '.dsh-purge-packages')), { code: 'ENOENT' })
  await assert.rejects(fs.stat(path.join(f.home, 'dsh-purge')), { code: 'ENOENT' })
})

test('a retired host is refused before a lock, backup, registration or package-manager call', async t => {
  const f = await fixture(t, '0.2.2-rc.4')
  await assert.rejects(installLocalProfile({ ...f, hostStopped: true, run: () => assert.fail('must not run pnpm') }),
    { code: 'DSH_HOST_RETIRED' })
  assert.equal(await fs.readFile(path.join(f.dir, 'package.json'), 'utf8'), input)
  await assert.rejects(fs.stat(path.join(f.home, 'dsh-purge')), { code: 'ENOENT' })
})

test('selected profile gets one verified local package, source lock and registration without enabling build scripts', async t => {
  const f = await fixture(t)
  const existingStore = path.join(f.home, 'existing store', 'v11')
  await fs.writeFile(path.join(f.dir, 'node_modules', '.modules.yaml'), JSON.stringify({ storeDir: existingStore }))
  const calls = []
  const result = await installLocalProfile({ ...f, hostStopped: true, run: async (_, args, dir) => {
    assert.equal(dir, await fs.realpath(f.dir))
    calls.push(args)
    if (args.includes('--lockfile-only')) await lock(dir)
    else await packageFiles(dir, candidate, 'new')
  } })
  assert.deepEqual(calls, [['install', '--lockfile-only', '--no-frozen-lockfile', '--ignore-scripts', '--store-dir', existingStore],
    ['install', '--frozen-lockfile', '--ignore-scripts', '--store-dir', existingStore]])
  assert.equal(result.registered, true)
  assert.equal(result.host, '0.4.0-alpha.1')
  assert.equal(result.sha256, sha256(f.bytes))
  assert.equal(sha256(await fs.readFile(result.archivePath)), result.sha256)
  // The installer returns a canonical archive path; Windows TEMP can be a short-path alias.
  assert.deepEqual(await inspectPrivateProfileResolution(await fs.realpath(f.dir), result.archivePath, candidate.version),
    { sourceMatch: true, versionMatch: true, bundleCount: 1, bundleMatch: true })
  assert.equal(await fs.readFile(path.join(f.dir, 'pnpm-workspace.yaml'), 'utf8'), policy)
  assert.equal(await fs.readFile(f.other, 'utf8'), 'unrelated profile')
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.dir, 'package.json'), 'utf8')).dsh.profile.bundles, ['dsh-purge'])
  assert.match(await fs.readFile(path.join(f.dir, 'cordis.patch.yml'), 'utf8'), /id: dsh-purge/)
})

test('failure after changing package bytes restores the profile and verifies the old package readback', async t => {
  const f = await fixture(t)
  const previous = { name: 'dsh-purge', version: '1.2.2' }
  const prior = JSON.stringify({ name: 'dsh-profile-web', dependencies: { other: '1.2.3', 'dsh-purge': 'prior-tarball' } })
  await fs.writeFile(path.join(f.dir, 'package.json'), prior)
  await packageFiles(f.dir, previous, 'old')
  let installCalls = 0
  await assert.rejects(installLocalProfile({ ...f, hostStopped: true, run: async (_, args, dir) => {
    if (args.includes('--lockfile-only')) { await lock(dir); return }
    if (++installCalls === 1) {
      await packageFiles(dir, candidate, 'partial')
      throw new Error('interrupted install')
    }
    assert.equal(await fs.readFile(path.join(dir, 'package.json'), 'utf8'), prior)
    await packageFiles(dir, previous, 'old')
  } }), /package_readback_restored/)
  assert.equal(installCalls, 2)
  assert.equal(await fs.readFile(path.join(f.dir, 'pnpm-lock.yaml'), 'utf8'), oldLock)
  assert.equal(await fs.readFile(path.join(f.dir, 'cordis.patch.yml'), 'utf8'), overlay)
  assert.equal(await fs.readFile(path.join(f.dir, 'node_modules', 'dsh-purge', 'client.js'), 'utf8'), 'old')
  assert.equal(await fs.readFile(f.other, 'utf8'), 'unrelated profile')
  const backup = path.join(f.home, 'dsh-purge', 'profile-migrations')
  assert.equal((await fs.readdir(backup)).length, 1)
})

test('macOS bundle layout resolves the host from Contents/Resources', async t => {
  const f = await fixture(t)
  const root = path.join(f.home, 'Harness.app'), app = path.join(root, 'Contents', 'Resources', 'app')
  const scope = path.join(app, 'dsh', 'node_modules', '@deepseek-ai', 'dsh')
  await fs.mkdir(scope, { recursive: true })
  await fs.writeFile(path.join(app, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version: '0.4.0-alpha.1' }))
  await fs.writeFile(path.join(scope, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.4.0-alpha.1' }))
  const res = spawnSync(process.execPath, [script, '--profile', f.profile, '--dsh-home', f.home,
    '--archive', f.archive, '--check-only', '--install-root', root], { encoding: 'utf8', windowsHide: true })
  assert.equal(res.status, 0, res.stderr)
  assert.equal(JSON.parse(res.stdout).host, '0.4.0-alpha.1')
})
