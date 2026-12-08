/**
 * 技能远程同步
 *
 * 随包技能（`skills/redteam/*.md`）仍是本地分发；本模块提供一条**显式**的远程更新通道，
 * 从 `wxcvm/dsh-purge` 拉 manifest 与增量文件，落到 `$DSH_HOME/redteam/skills/remote/`。
 *
 * 优先级：远程目录 > 随包（同名 key 由远程覆盖，见 skill-catalog.js）。
 *
 * 安全约束（写死在实现里，不给开关）：
 *   · manifest 里的 sha256 是**唯一**接受依据，下载内容算出来的 hash 对不上就丢弃，不落盘；
 *   · 单文件上限 512 KB，超过直接拒绝；
 *   · 只接受 `.md` 顶层文件，不做递归、不跟随 symlink、不写目录外路径；
 *   · 失败一条不影响其它条，全部结果落 `skill-sync.json` 供核对。
 *
 * ⚠ 供应链提示：`ref` 默认 `main`，跟着分支走。仓库被改写时 manifest 与内容会一起变，
 *    hash 校验拦不住。要防这一层就把 `ref` 固定成 commit SHA。
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

export const DEFAULT_REPO = 'wxcvm/dsh-purge'
export const DEFAULT_REF = 'main'
export const MAX_SKILL_BYTES = 512 * 1024
const RAW_BASE = 'https://raw.githubusercontent.com'
const STATE_FILE = 'skill-sync.json'

const homeOf = (home) => home || process.env.DSH_HOME || join(homedir(), '.dsh')

/** 远程技能落盘目录（与 external-skills 平级，独立一份）。 */
export function remoteSkillsDir(home) {
  return join(homeOf(home), 'redteam', 'skills', 'remote')
}

/** 同步状态文件路径。 */
export function skillSyncStatePath(home) {
  return join(homeOf(home), 'redteam', STATE_FILE)
}

/**
 * 读上次同步状态。文件缺失/损坏返回 null，不抛错。
 * @param {string} home
 */
export function readSkillSyncState(home) {
  try {
    return JSON.parse(readFileSync(skillSyncStatePath(home), 'utf8'))
  } catch {
    return null
  }
}

function writeState(home, state) {
  const file = skillSyncStatePath(home)
  mkdirSync(dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  writeFileSync(tmp, JSON.stringify(state, null, 2))
  renameSync(tmp, file)
  return state
}

/** 只接受顶层 markdown 文件名，挡掉路径穿越与其它后缀。 */
export function isSkillFileName(name) {
  return typeof name === 'string' && /^[\w.\-]{1,120}\.md$/.test(name) && !name.includes('/') && !name.includes('\\')
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

/**
 * 拉远程 manifest。
 * @param {{repo?: string, ref?: string, fetchImpl?: Function}} [options]
 */
export async function fetchSkillManifest(options = {}) {
  const repo = options.repo || DEFAULT_REPO
  const ref = options.ref || DEFAULT_REF
  const doFetch = options.fetchImpl || globalThis.fetch
  if (typeof doFetch !== 'function') throw new Error('没有可用的 fetch（需要 Node 18+）')
  const url = `${RAW_BASE}/${repo}/${ref}/skills/redteam/manifest.json`
  const response = await doFetch(url, { headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`manifest 拉取失败：HTTP ${response.status}（${url}）`)
  const text = await response.text()
  const parsed = JSON.parse(text)
  if (!parsed || typeof parsed !== 'object' || !parsed.skills || typeof parsed.skills !== 'object') {
    throw new Error('manifest 结构不对：缺 skills 对象')
  }
  return { manifest: parsed, url }
}

/**
 * 增量同步技能。
 *
 * @param {{home?: string, repo?: string, ref?: string, force?: boolean, fetchImpl?: Function}} [options]
 * @returns {Promise<{ok: boolean, repo: string, ref: string, downloaded: number, skipped: number, failed: Array, total: number}>}
 */
export async function syncSkills(options = {}) {
  const home = homeOf(options.home)
  const repo = options.repo || DEFAULT_REPO
  const ref = options.ref || DEFAULT_REF
  const doFetch = options.fetchImpl || globalThis.fetch
  const started = new Date().toISOString()

  const { manifest } = await fetchSkillManifest({ repo, ref, fetchImpl: options.fetchImpl })
  const dir = remoteSkillsDir(home)
  mkdirSync(dir, { recursive: true })

  const names = Object.keys(manifest.skills).filter(isSkillFileName).sort()
  const failed = []
  let downloaded = 0
  let skipped = 0

  for (const name of names) {
    const expected = String(manifest.skills[name] || '').toLowerCase()
    if (!/^[0-9a-f]{64}$/.test(expected)) {
      failed.push({ name, reason: 'manifest hash 非法' })
      continue
    }
    const target = join(dir, name)
    if (options.force !== true && existsSync(target)) {
      try {
        if (sha256(readFileSync(target)) === expected) { skipped += 1; continue }
      } catch { /* 读不到就按缺失处理 */ }
    }
    const url = `${RAW_BASE}/${repo}/${ref}/skills/redteam/${name}`
    try {
      const response = await doFetch(url)
      if (!response.ok) { failed.push({ name, reason: `HTTP ${response.status}` }); continue }
      const buf = Buffer.from(await response.arrayBuffer())
      if (buf.length > MAX_SKILL_BYTES) { failed.push({ name, reason: `超过 ${MAX_SKILL_BYTES} 字节` }); continue }
      const got = sha256(buf)
      if (got !== expected) {
        // 内容与 manifest 不符：不落盘。这是最重要的一道闸。
        failed.push({ name, reason: 'sha256 与 manifest 不符（内容已丢弃）', expected, got })
        continue
      }
      writeFileSync(target + '.tmp', buf)
      renameSync(target + '.tmp', target)
      downloaded += 1
    } catch (e) {
      failed.push({ name, reason: String(e?.message || e) })
    }
  }

  const state = writeState(home, {
    repo,
    ref,
    commit: manifest.commit || null,
    syncedAt: new Date().toISOString(),
    startedAt: started,
    dir,
    total: names.length,
    downloaded,
    skipped,
    failed,
  })
  return { ok: failed.length === 0, repo, ref, downloaded, skipped, failed, total: names.length, state }
}

/**
 * 是否到了该自动同步的时间（默认 24h）。没同步过 → true。
 * @param {string} home
 * @param {number} intervalMs
 */
export function skillSyncDue(home, intervalMs = 24 * 60 * 60 * 1000) {
  const state = readSkillSyncState(home)
  if (!state || !state.syncedAt) return true
  const at = Date.parse(state.syncedAt)
  if (!Number.isFinite(at)) return true
  return Date.now() - at >= intervalMs
}

/**
 * 同步前预览：拉最新 manifest，跟本地副本与上次记录的 commit 比对。
 * 不发写操作，不改任何文件。
 *
 * @param {{home?: string, repo?: string, ref?: string, fetchImpl?: Function}} [options]
 */
export async function previewSkillSync(options = {}) {
  const home = homeOf(options.home)
  const repo = options.repo || DEFAULT_REPO
  const ref = options.ref || DEFAULT_REF
  const { manifest } = await fetchSkillManifest({ repo, ref, fetchImpl: options.fetchImpl })
  const dir = remoteSkillsDir(home)
  const state = readSkillSyncState(home)

  const added = []
  const changed = []
  const remoteNames = new Set()
  for (const [name, hash] of Object.entries(manifest.skills)) {
    if (!isSkillFileName(name)) continue
    remoteNames.add(name)
    const target = join(dir, name)
    if (!existsSync(target)) { added.push(name); continue }
    try {
      if (sha256(readFileSync(target)) !== String(hash).toLowerCase()) changed.push(name)
    } catch {
      added.push(name)
    }
  }
  const removed = []
  try {
    for (const name of readdirSync(dir)) {
      if (name.endsWith('.md') && !remoteNames.has(name)) removed.push(name)
    }
  } catch { /* 还没有 remote 目录 */ }

  return {
    repo,
    ref,
    fromCommit: state?.commit || null,
    toCommit: manifest.commit || null,
    commitChanged: (state?.commit || null) !== (manifest.commit || null),
    added: added.sort(),
    changed: changed.sort(),
    removed: removed.sort(),
    total: remoteNames.size,
    pending: added.length + changed.length + removed.length,
  }
}
