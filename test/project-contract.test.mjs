import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkProjectContract } from '../scripts/check-project-contract.mjs'

const root = new URL('../', import.meta.url)
const read = (rel) => readFileSync(new URL(rel, root), 'utf8')
const currentVersion = JSON.parse(read('package.json')).version

test('repository satisfies the cross-file project contract', () => {
  const result = checkProjectContract()
  assert.deepEqual(result.errors, [])
  assert.equal(result.ok, true)
  assert.equal(result.facts.nodeMin, '24.9.0')
  assert.equal(result.facts.hostRange, '^0.3.0-rc.4 || ^0.4.0-0')
})

test('contract rejects a runtime declaration that still accepts old Node releases', () => {
  const manifest = JSON.parse(read('package.json'))
  delete manifest.engines.node
  const result = checkProjectContract({ overrides: { 'package.json': JSON.stringify({ ...manifest, engines: { ...manifest.engines, node: '>=18' } }) } })
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((line) => line.includes('below required 24.9.0')))
  assert.ok(result.errors.some((line) => line.includes('accepts unsupported Node 18.20.0')))
})

test('contract rejects drifted README version, host badge and Node requirement', () => {
  for (const [name, mutate, expected] of [
    ['README.en.md', (text) => text.replace(currentVersion, '1.1.92-wxcvm.73'), 'current version'],
    ['README.ja.md', (text) => text.replace('>=24.9.0', '>=18'), 'required Node.js'],
    ['README.md', (text) => text.replace('^0.3.0-rc.4 || ^0.4.0-0', '>=0.2.3-alpha.3'), 'host range'],
  ]) {
    const result = checkProjectContract({ overrides: { [name]: mutate(read(name)) } })
    assert.equal(result.ok, false, name)
    assert.ok(result.errors.some((line) => line.includes(name) && line.includes(expected)), result.errors.join('\n'))
  }
})

test('contract rejects stale lockfile metadata and unpinned or offline CI runners', () => {
  const lock = JSON.parse(read('package-lock.json'))
  lock.packages[''].engines.node = '>=18'
  let result = checkProjectContract({ overrides: { 'package-lock.json': JSON.stringify(lock) } })
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((line) => line.includes('package-lock root engines differs')))

  let workflow = read('.github/workflows/compatibility.yml').replaceAll('24.22.3', '24')
  let compatibilityOverride = { '.github/workflows/compatibility.yml': workflow }
  result = checkProjectContract({ overrides: compatibilityOverride })
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((line) => line.includes('must pin an exact Node version')))

  workflow = read('.github/workflows/compatibility.yml') + '\n  runs-on: [self-hosted, Windows]\n'
  result = checkProjectContract({ overrides: { '.github/workflows/compatibility.yml': workflow } })
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((line) => line.includes('GitHub-hosted runners')))

  workflow = read('.github/workflows/compatibility.yml').replace('check-host-fixture.mjs 0.4.0-alpha.1', 'check-host-fixture.mjs 0.3.0-alpha.1')
  result = checkProjectContract({ overrides: { '.github/workflows/compatibility.yml': workflow } })
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((line) => line.includes('default fixture version')))
})
