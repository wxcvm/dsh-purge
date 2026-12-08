/**
 * On-demand, separate Yaklang skill checkouts.
 * No work at startup; installation is triggered by the UI or CLI.
 */
import { spawn } from 'node:child_process'
import { inspectGitSource } from './source-provenance.js'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { communitySkillsDir } from './skill-catalog.js'

export const communityPacks = Object.freeze({
  'hack-skills': { label: 'HackSkills', remote: 'https://github.com/yaklang/hack-skills.git', license: 'MIT', licenseFile: 'LICENSE' },
  'yak-skills': { label: 'Yak Skills', remote: 'https://github.com/yaklang/yak-skills.git', license: 'MIT', licenseFile: 'LICENSE' },
})
const jobs = new Map()

const destinationOf = (home, pack) => join(communitySkillsDir(home), pack)
function countSkills(root) {
  let count = 0
  const pending = [root]
  while (pending.length) {
    const dir = pending.pop()
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const item of entries) {
      if (item.isDirectory()) pending.push(join(dir, item.name))
      else if (item.isFile() && item.name === 'SKILL.md') count += 1
    }
  }
  return count
}
async function git(argv) {
  await new Promise((resolve, reject) => {
    const child = spawn('git', argv, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let log = ''
    const append = data => { log = (log + String(data)).slice(-1200) }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve() : reject(new Error('Git failed (' + code + '): ' + log)))
  })
}
/** 跑 git 并拿 stdout。只用于读操作（fetch/rev-parse/diff），不写工作区。 */
function gitCapture(argv) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', argv, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout?.on('data', (data) => { out += String(data) })
    child.stderr?.on('data', (data) => { err += String(data) })
    child.on('error', reject)
    child.on('close', (code) => code === 0
      ? resolve(out)
      : reject(new Error('Git failed (' + code + '): ' + err.slice(-600))))
  })
}

/**
 * 更新前预览：fetch 远端并比对 revision 与文件清单。
 * 只读操作（fetch 只更新 .git/FETCH_HEAD），不改工作区、不落技能内容。
 */
export async function previewCommunityUpdate({ home, pack, runGit = git, runGitCapture = gitCapture } = {}) {
  if (!Object.hasOwn(communityPacks, pack)) return { ok: false, error: '未知社区技能来源' }
  const dest = destinationOf(home, pack)
  if (!existsSync(join(dest, '.git'))) return { ok: false, error: '尚未安装该社区技能' }
  try {
    await runGit(['-C', dest, 'fetch', '--depth', '1', 'origin', 'main'])
    const currentRevision = inspectGitSource(dest).revision || null
    const remoteRevision = String(await runGitCapture(['-C', dest, 'rev-parse', 'FETCH_HEAD'])).trim()
    const names = String(await runGitCapture(['-C', dest, 'diff', '--name-only', 'HEAD', 'FETCH_HEAD', '--', 'skills']))
      .split('\n').map((line) => line.trim()).filter(Boolean)
    return {
      ok: true,
      pack,
      currentRevision,
      remoteRevision,
      upToDate: currentRevision === remoteRevision,
      changedFiles: names,
      changed: names.length,
    }
  } catch (error) {
    return { ok: false, error: String(error?.message || error).slice(0, 600) }
  }
}

const HASH_FILE = 'skills-hashes.json'

/** 递归算 skills 目录下每个 SKILL.md 的 sha256，键是相对路径。 */
export function hashCommunitySkills(skillsRoot) {
  const out = {}
  const pending = [skillsRoot]
  while (pending.length) {
    const dir = pending.pop()
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const item of entries) {
      const full = join(dir, item.name)
      if (item.isDirectory()) pending.push(full)
      else if (item.isFile() && item.name === 'SKILL.md') {
        try {
          out[relative(skillsRoot, full).split('\\').join('/')] = createHash('sha256').update(readFileSync(full)).digest('hex')
        } catch { /* 读不到就跳过这一条 */ }
      }
    }
  }
  return out
}

export function readCommunityHashes(home, pack) {
  try {
    const file = join(destinationOf(home, pack), HASH_FILE)
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return parsed && typeof parsed.skills === 'object' ? parsed.skills : null
  } catch { return null }
}

function writeCommunityHashes(home, pack, skills) {
  const file = join(destinationOf(home, pack), HASH_FILE)
  const tmp = file + '.tmp'
  writeFileSync(tmp, JSON.stringify({ pack, updatedAt: new Date().toISOString(), skills }, null, 2))
  renameSync(tmp, file)
}

export function communitySkillStatus({ home } = {}) {
  const packs = Object.entries(communityPacks).map(([id, info]) => {
    const dest = destinationOf(home, id)
    const job = jobs.get(dest)
    const skills = countSkills(join(dest, 'skills'))
    const checkout = existsSync(join(dest, '.git'))
    const directory = existsSync(dest)
    const sourceUrl = info.remote.replace(/\.git$/, '')
    const provenance = checkout
      ? job?.busy
        ? { revision: null, license: null, licenseFile: null, licenseStatus: 'updating' }
        : inspectGitSource(dest)
      : directory
        ? { revision: null, license: null, licenseFile: null, licenseStatus: 'unknown' }
        : { revision: null, license: info.license || null, licenseFile: info.licenseFile || null,
            licenseStatus: info.license ? 'upstream-declared' : 'not-declared' }
    return {
      id, label: info.label, source: 'yaklang/' + id, sourceUrl,
      installed: checkout && skills > 0, skills,
      busy: !!job?.busy,
      phase: job?.busy ? job.phase : job?.error ? 'error' : checkout && skills > 0 ? 'ready' : 'not_installed',
      error: job?.error || null,
      ...provenance,
      revisionUrl: provenance.revision ? sourceUrl + '/commit/' + provenance.revision : null,
    }
  })
  return { ok: true, packs, busy: packs.some(p => p.busy) }
}

/** Awaits the actual operation; reusable from the CLI and unit tests. */
export async function installCommunitySkillPack({ home, pack, update = false, runGit = git } = {}) {
  if (!Object.hasOwn(communityPacks, pack)) return { ok: false, error: '未知社区技能来源' }
  const dest = destinationOf(home, pack)
  const active = jobs.get(dest)
  if (active?.busy) return { ...communitySkillStatus({ home }), ok: false, error: '技能安装或更新仍在进行' }
  if (update && !existsSync(join(dest, '.git')))
    return { ...communitySkillStatus({ home }), ok: false, error: '尚未安装该社区技能，无法更新' }
  if (!update && existsSync(dest))
    return { ...communitySkillStatus({ home }), ok: false, error: '目标目录已存在，请检查或使用更新' }

  const job = { busy: true, phase: update ? 'updating' : 'installing', error: null }
  jobs.set(dest, job)
  const stage = dest + '.install-' + process.pid + '-' + Date.now()
  try {
    if (update) {
      await runGit(['-C', dest, 'pull', '--ff-only'])
      await runGit(['-C', dest, 'sparse-checkout', 'set', 'skills'])
    } else {
      mkdirSync(communitySkillsDir(home), { recursive: true })
      await runGit(['clone', '--depth', '1', '--filter=blob:none', '--sparse', '--branch', 'main',
        communityPacks[pack].remote, stage])
      await runGit(['-C', stage, 'sparse-checkout', 'set', 'skills'])
      if (!countSkills(join(stage, 'skills'))) throw new Error('上游未找到 SKILL.md')
      renameSync(stage, dest)
    }
    if (!countSkills(join(dest, 'skills'))) throw new Error('未找到有效 SKILL.md')
    // 落一份内容清单，下次更新前可以对比哪几篇正文被改过。
    writeCommunityHashes(home, pack, hashCommunitySkills(join(dest, 'skills')))
  } catch (error) {
    job.error = String(error?.message || error).slice(0, 600)
    if (!update) {
      try { rmSync(stage, { recursive: true, force: true }) } catch { /* cleanup only this staging path */ }
    }
  } finally {
    job.busy = false
    job.phase = job.error ? 'error' : 'ready'
  }
  return { ...communitySkillStatus({ home }), ok: !job.error, ...(job.error ? { error: job.error } : {}) }
}

/** Removes only a recognized local Git checkout for one selected pack. */
export function removeCommunitySkillPack({ home, pack } = {}) {
  if (!Object.hasOwn(communityPacks, pack)) return { ok: false, removed: false, error: '未知社区技能来源' }
  const dest = destinationOf(home, pack)
  if (jobs.get(dest)?.busy) return { ...communitySkillStatus({ home }), ok: false, removed: false, error: '技能仍在安装或更新' }
  if (!existsSync(dest)) return { ...communitySkillStatus({ home }), removed: false }
  if (!existsSync(join(dest, '.git'))) return { ...communitySkillStatus({ home }), ok: false, removed: false,
    error: '该目录不是 Git 检出；为保留本地资料，不执行删除' }
  try { rmSync(dest, { recursive: true, force: true }) }
  catch (error) { return { ...communitySkillStatus({ home }), ok: false, removed: false, error: String(error.message || error) } }
  jobs.delete(dest)
  return { ...communitySkillStatus({ home }), removed: true }
}

/** Begins the same operation without blocking the desktop bridge response. */
export function startCommunitySkillPack(options = {}) {
  const pack = options.pack
  if (!Object.hasOwn(communityPacks, pack)) return { ok: false, error: '未知社区技能来源' }
  const dest = destinationOf(options.home, pack)
  if (jobs.get(dest)?.busy) return { ...communitySkillStatus(options), ok: false, error: '技能安装或更新仍在进行' }
  if (options.update && !existsSync(join(dest, '.git')))
    return { ...communitySkillStatus(options), ok: false, error: '尚未安装该社区技能，无法更新' }
  if (!options.update && existsSync(dest))
    return { ...communitySkillStatus(options), ok: false, error: '目标目录已存在，请检查或使用更新' }
  void installCommunitySkillPack(options)
  return communitySkillStatus(options)
}
