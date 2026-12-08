import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  hashCommunitySkills,
  readCommunityHashes,
  previewCommunityUpdate,
} from '../lib/redteam/community-skills-manager.js'

function tempHome(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dshp-community-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('内容清单对每篇 SKILL.md 记 sha256', (t) => {
  const root = tempHome(t)
  mkdirSync(join(root, 'topic-a'), { recursive: true })
  mkdirSync(join(root, 'topic-b'), { recursive: true })
  writeFileSync(join(root, 'topic-a', 'SKILL.md'), '# A\n')
  writeFileSync(join(root, 'topic-b', 'SKILL.md'), '# B\n')
  writeFileSync(join(root, 'notes.md'), 'not a skill\n')

  const hashes = hashCommunitySkills(root)
  assert.deepEqual(Object.keys(hashes).sort(), ['topic-a/SKILL.md', 'topic-b/SKILL.md'])
  assert.equal(hashes['topic-a/SKILL.md'], createHash('sha256').update(readFileSync(join(root, 'topic-a', 'SKILL.md'))).digest('hex'))
})

test('预览：用注入的 git 读远端 revision 与变更文件', async (t) => {
  const home = tempHome(t)
  const dest = join(home, 'redteam', 'external-skills', 'community', 'hack-skills')
  mkdirSync(join(dest, '.git'), { recursive: true })

  const runGit = async (argv) => { assert.deepEqual(argv.slice(0, 2), ['-C', dest]) }
  const runGitCapture = async (argv) => {
    if (argv.includes('rev-parse')) return 'deadbeef'.repeat(8) + '\n'
    if (argv.includes('diff')) return 'skills/a/SKILL.md\nskills/b/SKILL.md\n'
    return ''
  }
  const preview = await previewCommunityUpdate({ home, pack: 'hack-skills', runGit, runGitCapture })
  assert.equal(preview.ok, true)
  assert.equal(preview.remoteRevision, 'deadbeef'.repeat(8))
  assert.equal(preview.changed, 2)
  assert.deepEqual(preview.changedFiles, ['skills/a/SKILL.md', 'skills/b/SKILL.md'])
})

test('预览：未安装或未知来源返回明确错误', async (t) => {
  const home = tempHome(t)
  const notInstalled = await previewCommunityUpdate({ home, pack: 'hack-skills' })
  assert.equal(notInstalled.ok, false)
  assert.match(notInstalled.error, /尚未安装/)
  const unknown = await previewCommunityUpdate({ home, pack: 'nope' })
  assert.equal(unknown.ok, false)
  assert.match(unknown.error, /未知/)
})

test('清单读写：缺失时返回 null，不抛错', (t) => {
  const home = tempHome(t)
  assert.equal(readCommunityHashes(home, 'hack-skills'), null)
})