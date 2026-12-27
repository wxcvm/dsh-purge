import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { refreshKevIfStale } from '../lib/redteam/kev.js'
import { loadHookDenySettings } from '../lib/hooks-deny.js'
import { inspectPrivateProfileResolution } from '../lib/private-profile-migration.js'

const temp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix))

test('refreshKevIfStale accepts the upstream { root } object form and the positional form', async () => {
  const root = temp('dsh-purge-kev-')
  const fromObject = await refreshKevIfStale({ root })
  assert.equal(typeof fromObject, 'object')
  assert.notEqual(fromObject.action, undefined)
  const positional = await refreshKevIfStale(root)
  assert.equal(positional.action, fromObject.action)
})

test('an explicit hooksDenyBypass: false wins over the default', () => {
  const home = temp('dsh-purge-hookdeny-')
  assert.equal(loadHookDenySettings(home, { hooksDenyBypass: false }).hooksDenyBypass, false)
  assert.equal(loadHookDenySettings(home, { hooksDenyBypass: true, hooksDenyBypassOptIn: true }).hooksDenyBypass, true)
})

test('profile verification reports duplicate dsh-purge bundles', async () => {
  const dir = temp('dsh-purge-profile-')
  const write = (bundles) => fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'dsh-profile-test',
    dependencies: { 'dsh-purge': 'file:./x.tgz' },
    dsh: { profile: { bundles } },
  }), 'utf8')
  write(['dsh-base', 'dsh-purge', 'dsh-purge'])
  const dup = await inspectPrivateProfileResolution(dir, path.join(dir, 'x.tgz'), '1.0.0')
  assert.equal(dup.bundleCount, 2)
  assert.equal(dup.bundleMatch, false)
  write(['dsh-base', 'dsh-purge'])
  const once = await inspectPrivateProfileResolution(dir, path.join(dir, 'x.tgz'), '1.0.0')
  assert.equal(once.bundleCount, 1)
  assert.equal(once.bundleMatch, true)
  // 没有 lockfile / node_modules 时来源与版本都不可验证，但 bundle 计数仍然给出。
  assert.equal(once.sourceMatch, false)
  assert.equal(once.versionMatch, false)
})