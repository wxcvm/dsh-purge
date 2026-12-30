import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../lib/redteam/ui.js', import.meta.url), 'utf8')

function loadFunction(name, nextMarker) {
  const a = source.indexOf('function ' + name + '(')
  const b = source.indexOf(nextMarker, a)
  assert.ok(a >= 0 && b > a, name + ' not found')
  return new Function('stripAnsiControls', source.slice(a, b) + '\nreturn ' + name + ';')
}

const stripAnsiControls = new Function(source.slice(source.indexOf('function stripAnsiControls('), source.indexOf('/** 从 nuclei 日志里挑出可读的一行')) + '\nreturn stripAnsiControls;')()
const readableUpdaterError = loadFunction('readableUpdaterError', '/** 本地 nuclei 的 -update-templates')(stripAnsiControls)

test('nuclei 更新日志的 ANSI 颜色码不会漏进界面错误文案', () => {
  const raw = '\u001b[1;31mFTL\u001b[0m Could not initialize protocols: could not create dialer: mkdir C:\\Temp\\nuclei: Access is denied.'
  assert.equal(stripAnsiControls(raw), 'FTL Could not initialize protocols: could not create dialer: mkdir C:\\Temp\\nuclei: Access is denied.')
  const msg = readableUpdaterError(raw + '\n', 'fallback')
  assert.equal(msg, 'Could not initialize protocols: could not create dialer: mkdir C:\\Temp\\nuclei: Access is denied.')
  assert.ok(!msg.includes('\u001b'))
  assert.match(readableUpdaterError('[INF] banner\n[FTL] boom\n[INF] tail', 'fb'), /^boom$/)
})

test('nuclei 更新失败时退回本机模板目录的 git pull --ff-only，并保留可读原因', () => {
  assert.match(source, /function gitPullTemplates\(/)
  assert.match(source, /pull', '--ff-only'/)
  assert.match(source, /fallbackToGit\(/)
  assert.match(source, /via: 'git'/)
  assert.match(source, /git pull 也失败：/)
  assert.match(source, /args = \['-update-templates', '-silent'\]/)
})
