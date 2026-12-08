import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  fetchSkillManifest,
  previewSkillSync,
  isSkillFileName,
  readSkillSyncState,
  remoteSkillsDir,
  skillSyncDue,
  syncSkills,
  MAX_SKILL_BYTES,
} from '../lib/redteam/skill-sync.js'

const sha = (text) => createHash('sha256').update(Buffer.from(text)).digest('hex')

function tempHome(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dshp-skill-sync-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** 用内存表模拟 raw.githubusercontent.com。 */
function fakeFetch(files) {
  const calls = []
  const impl = async (url) => {
    calls.push(url)
    if (url.endsWith('/manifest.json')) {
      const skills = {}
      for (const [name, body] of Object.entries(files)) skills[name] = sha(body)
      return { ok: true, status: 200, text: async () => JSON.stringify({ version: 1, repo: 'x/y', skills }) }
    }
    const name = url.split('/').pop()
    if (!(name in files)) return { ok: false, status: 404 }
    const body = files[name]
    return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(body) }
  }
  return { impl, calls }
}

test('文件名白名单挡掉路径穿越与非 markdown', () => {
  assert.equal(isSkillFileName('active-scan.md'), true)
  assert.equal(isSkillFileName('../evil.md'), false)
  assert.equal(isSkillFileName('sub/dir.md'), false)
  assert.equal(isSkillFileName('a\\b.md'), false)
  assert.equal(isSkillFileName('noext'), false)
  assert.equal(isSkillFileName('.md'), false)
})

test('首次同步下载全部，第二次跳过，hash 不符的内容不落盘', async (t) => {
  const home = tempHome(t)
  const good = '# A\n正文\n'
  const files = { 'alpha.md': good, 'beta.md': '# B\n' }
  const fake = fakeFetch(files)

  const first = await syncSkills({ home, fetchImpl: fake.impl })
  assert.equal(first.ok, true)
  assert.equal(first.downloaded, 2)
  assert.equal(first.skipped, 0)
  assert.equal(readFileSync(join(remoteSkillsDir(home), 'alpha.md'), 'utf8'), good)

  const second = await syncSkills({ home, fetchImpl: fake.impl })
  assert.equal(second.downloaded, 0)
  assert.equal(second.skipped, 2)

  // manifest 声明 hash 与内容不符 → 该条丢弃，不写盘
  const tampered = {
    impl: async (url) => {
      if (url.endsWith('/manifest.json')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ version: 1, skills: { 'gamma.md': sha('expected-body') } }) }
      }
      return { ok: true, status: 200, arrayBuffer: async () => Buffer.from('tampered-body') }
    },
  }
  const third = await syncSkills({ home, fetchImpl: tampered.impl })
  assert.equal(third.ok, false)
  assert.equal(third.failed.length, 1)
  assert.match(third.failed[0].reason, /sha256/)
  assert.equal(existsSync(join(remoteSkillsDir(home), 'gamma.md')), false)
})

test('单文件超过上限会被丢弃', async (t) => {
  const home = tempHome(t)
  const big = 'x'.repeat(MAX_SKILL_BYTES + 10)
  const fake = fakeFetch({ 'huge.md': big })
  const result = await syncSkills({ home, fetchImpl: fake.impl })
  assert.equal(result.ok, false)
  assert.match(result.failed[0].reason, /超过/)
  assert.equal(existsSync(join(remoteSkillsDir(home), 'huge.md')), false)
})

test('manifest 结构与状态文件', async (t) => {
  const home = tempHome(t)
  const fake = fakeFetch({ 'alpha.md': 'a' })
  const { manifest, url } = await fetchSkillManifest({ fetchImpl: fake.impl })
  assert.equal(manifest.version, 1)
  assert.match(url, /skills\/redteam\/manifest\.json$/)

  assert.equal(skillSyncDue(home), true)
  await syncSkills({ home, fetchImpl: fake.impl })
  const state = readSkillSyncState(home)
  assert.equal(state.repo, 'wxcvm/dsh-purge')
  assert.ok(state.syncedAt)
  assert.equal(skillSyncDue(home), false, '刚同步过不应立刻再同步')
})

test('manifest 拉取失败时报错而不是静默返回空', async () => {
  const impl = async () => ({ ok: false, status: 403, text: async () => '' })
  await assert.rejects(() => fetchSkillManifest({ fetchImpl: impl }), /HTTP 403/)
})

/** 带 commit 的 fake，用来验证差异预览。 */
function fakeFetchWithCommit(files, commit) {
  return async (url) => {
    if (url.endsWith('/manifest.json')) {
      const skills = {}
      for (const [name, body] of Object.entries(files)) skills[name] = sha(body)
      return { ok: true, status: 200, text: async () => JSON.stringify({ version: 1, commit, skills }) }
    }
    const name = url.split('/').pop()
    if (!(name in files)) return { ok: false, status: 404 }
    return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(files[name]) }
  }
}

test('预演：首次全新增，同步后归零，内容变化与远程删除都能列出来', async (t) => {
  const home = tempHome(t)
  const v1 = { 'a.md': '# A\n', 'b.md': '# B\n' }
  const first = await previewSkillSync({ home, fetchImpl: fakeFetchWithCommit(v1, 'c1') })
  assert.equal(first.pending, 2)
  assert.deepEqual(first.added.sort(), ['a.md', 'b.md'])
  assert.equal(first.commitChanged, true, '没同步过应视为有新提交')

  await syncSkills({ home, fetchImpl: fakeFetchWithCommit(v1, 'c1') })
  const clean = await previewSkillSync({ home, fetchImpl: fakeFetchWithCommit(v1, 'c1') })
  assert.equal(clean.pending, 0)
  assert.equal(clean.commitChanged, false)

  // 远程改了 a、删了 b、加了 c
  const v2 = { 'a.md': '# A changed\n', 'c.md': '# C\n' }
  const diff = await previewSkillSync({ home, fetchImpl: fakeFetchWithCommit(v2, 'c2') })
  assert.equal(diff.fromCommit, 'c1')
  assert.equal(diff.toCommit, 'c2')
  assert.equal(diff.commitChanged, true)
  assert.deepEqual(diff.changed, ['a.md'])
  assert.deepEqual(diff.removed, ['b.md'])
  assert.deepEqual(diff.added, ['c.md'])

  await syncSkills({ home, fetchImpl: fakeFetchWithCommit(v2, 'c2') })
  const state = readSkillSyncState(home)
  assert.equal(state.commit, 'c2')
  assert.equal(existsSync(join(remoteSkillsDir(home), 'a.md')), true)
})
