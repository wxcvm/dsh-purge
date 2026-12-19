#!/usr/bin/env node
/**
 * 把本仓库的构建产物同步到「宿主真正加载的那份」插件副本。
 *
 * 为什么需要这一步：`~/.dsh/profiles/<profile>/node_modules/dsh-purge` 是**软链接**，
 * 通常指向 `~/.dsh/plugins/dsh-purge-master`（或其它目录）——不是本仓库。只改仓库 + `npm run build:client`，
 * 运行中的 DSH 仍然加载旧副本，页面看起来"完全没变"（2026-12-08 现场就是这个）。
 *
 * 用法：
 *   node scripts/deploy-local.mjs                  # 自动解析活跃 profile 实际加载的目录
 *   node scripts/deploy-local.mjs --dest <PATH>    # 指定副本目录
 *   node scripts/deploy-local.mjs --check          # 只比对，不写
 *
 * 只覆盖同名文件，不删除目标里的额外文件（不 purge），也不处理 node_modules。
 * 同步完成后必须重启 DSH：client.js 是启动时加载的。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const { values } = parseArgs({
  options: {
    dest: { type: 'string' },
    profile: { type: 'string' },
    check: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
})

if (values.help) {
  console.log([
    'Usage: node scripts/deploy-local.mjs [--dest PATH] [--profile NAME] [--check]',
    '  --dest PATH      目标插件副本目录（默认解析活跃 profile 的 dsh-purge 链接）',
    '  --profile NAME   指定 profile（默认优先 desktop，其次第一个已安装 dsh-purge 的 profile）',
    '  --check       只比对 client.js 与 lib/，不一致时退出码 1',
  ].join('\n'))
  process.exit(0)
}

const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh')
const profilesDir = join(dshHome, 'profiles')

/** Resolve the plugin directory the host actually loads (profile node_modules link). */
function activeProfileTarget(profileName) {
  let names = []
  try {
    names = profileName ? [profileName] : ['desktop', ...readdirSync(profilesDir).filter((name) => name !== 'desktop').sort()]
  } catch { return null }
  for (const name of names) {
    const link = join(profilesDir, name, 'node_modules', 'dsh-purge')
    if (!existsSync(link)) continue
    try { return { profile: name, target: realpathSync(link) } } catch { /* broken link */ }
  }
  return null
}

const resolvedProfile = activeProfileTarget(values.profile)
const dest = values.dest || resolvedProfile?.target || join(dshHome, 'plugins', 'dsh-purge')

/** 要同步的东西：浏览器半侧 + host 侧 + 预设/技能 + 命令。 */
const FILES = ['client.js', 'cordis.patch.yml', 'package.json', 'MIRROR-NOTICE.md']
const DIRS = ['lib', 'skills', 'presets', 'bin', 'scripts']
/** 永远不进副本的：仓库工作区、依赖、测试、临时目录。 */
const SKIP = new Set(['node_modules', '.git', 'test', 'test-pending', '.scratch', '.tmp', 'tmp', 'runs'])

function walk(from, out = []) {
  for (const name of readdirSync(from)) {
    if (SKIP.has(name)) continue
    const full = join(from, name)
    const stat = statSync(full)
    if (stat.isDirectory()) walk(full, out)
    else out.push(relative(root, full).split('\\').join('/'))
  }
  return out
}

function main() {
  if (!existsSync(dest)) {
    console.error('目标不存在：' + dest)
    console.error('这是一份已安装副本的路径。若你还没装过，先 npm run install:local -- --profile <name>。')
    process.exitCode = 1
    return
  }
  const wanted = [...FILES, ...DIRS.flatMap((dir) => (existsSync(join(root, dir)) ? walk(join(root, dir)) : []))]
  let changed = 0
  const drift = []
  for (const rel of wanted) {
    const from = join(root, rel)
    const to = join(dest, rel)
    const exists = existsSync(to)
    const same = exists && statSync(to).size === statSync(from).size
      && readFileSync(from).equals(readFileSync(to))
    if (!same) { changed += 1; drift.push(rel) }
    if (values.check || same) continue
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(from, to)
  }
  if (values.check) {
    console.log(changed === 0
      ? '副本已是最新：' + dest
      : '副本落后 ' + changed + ' 个文件：' + drift.slice(0, 8).join('、') + (changed > 8 ? ' …' : ''))
    if (changed > 0) process.exitCode = 1
    return
  }
  console.log('同步 ' + changed + ' 个文件 → ' + dest
    + (resolvedProfile && !values.dest ? '（profile ' + resolvedProfile.profile + '）' : ''))
  console.log('client.js 是启动时加载的：请重启 DSH 后再看页面。')
}

main()
