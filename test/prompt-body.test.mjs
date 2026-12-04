import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  hashBody,
  splitPromptSections,
  mergePromptBody,
  promptBodyState,
  writeMergedBody,
} from '../lib/prompt-body.js'
import { defaultOverrideText } from '../lib/core.js'

function tempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-purge-body-'))
}

test('sections split on level-2 headings and keep ids stable', () => {
  const sections = splitPromptSections('# Title\n\nintro\n\n## Alpha\nA\n\n## Beta\nB\n\n## Alpha\nA2\n')
  assert.deepEqual(sections.map((s) => s.title), ['Alpha', 'Beta', 'Alpha'])
  assert.deepEqual(sections.map((s) => s.id), ['alpha', 'beta', 'alpha-2'])
  assert.match(sections[0].text, /^## Alpha/)
})

test('merge only appends sections missing from the disk body and never rewrites it', () => {
  const disk = '# Mine\n\nintro line\n\n## Alpha\nmy alpha\n'
  const bundled = '## Alpha\nbundled alpha\n\n## Beta\nbundled beta\n'
  const merged = mergePromptBody(bundled, disk)
  assert.deepEqual(merged.added.map((s) => s.title), ['Beta'])
  assert.ok(merged.text.startsWith(disk.replace(/\s+$/, '')), '原有正文必须是前缀，逐字保留')
  assert.match(merged.text, /<!-- dsh-purge:section id=beta -->/)
  assert.match(merged.text, /## Beta\nbundled beta/)
})

test('merge is a no-op when every bundled section already exists', () => {
  const disk = '## Alpha\na\n## Beta\nb\n'
  const merged = mergePromptBody('## Alpha\nx\n## Beta\ny\n', disk)
  assert.equal(merged.added.length, 0)
  assert.equal(merged.text, disk)
})

test('state reports a missing body as empty with the full missing list', () => {
  const home = tempHome()
  const state = promptBodyState(home)
  assert.equal(state.exists, false)
  assert.equal(state.bytes, 0)
  assert.equal(state.userCustom, false)
  assert.ok(state.missingSections.length > 0)
  assert.equal(state.bundledHash.length, 16)
})

test('state distinguishes bundled-current from user-custom bodies', () => {
  const home = tempHome()
  const bundled = defaultOverrideText()
  fs.writeFileSync(path.join(home, 'prompt-inject.md'), bundled, 'utf8')
  const current = promptBodyState(home)
  assert.equal(current.sameAsBundled, true)
  assert.equal(current.userCustom, false)
  assert.equal(current.missingSections.length, 0)
  assert.equal(current.diskHash, hashBody(bundled))

  fs.writeFileSync(path.join(home, 'prompt-inject.md'), '# My own contract\n', 'utf8')
  const custom = promptBodyState(home)
  assert.equal(custom.sameAsBundled, false)
  assert.equal(custom.userCustom, true)
  assert.ok(custom.missingSections.length > 0)
})

test('writeMergedBody leaves a backup and keeps the merged text', () => {
  const home = tempHome()
  const fp = path.join(home, 'prompt-inject.md')
  fs.writeFileSync(fp, '# Mine\n\n## Alpha\nkeep\n', 'utf8')
  const merged = mergePromptBody('## Alpha\nx\n## Beta\nb\n', fs.readFileSync(fp, 'utf8'))
  const result = writeMergedBody(home, merged.text)
  assert.ok(result.backup && fs.existsSync(result.backup), '写回前必须留备份')
  const after = fs.readFileSync(fp, 'utf8')
  assert.ok(after.startsWith('# Mine\n\n## Alpha\nkeep'))
  assert.match(after, /<!-- dsh-purge:section id=beta -->/)
})