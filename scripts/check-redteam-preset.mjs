#!/usr/bin/env node
/**
 * 红队模式自检：确认「红队模式」预设在本机宿主里能不能注册、有没有 never-started 条目。
 *
 * 用法：
 *   node scripts/check-redteam-preset.mjs
 *   node scripts/check-redteam-preset.mjs --home "D:\\DeepSeek Harness\\.dsh"
 *   node scripts/check-redteam-preset.mjs --install-root "D:\\dsh\\resources\\app"
 *
 * 判读：
 *   HEALTHY            → 重启宿主后模式下拉里就有「红队模式」
 *   ACTIVE BROKEN      → 说明预设文件里还有解析不到的包名，按输出的 id/name 修
 *   preset missing     → 插件没跑过，先在宿主里启用 dsh-purge-safe 并重启
 *   declare phase 非 registered → 插件注册失败，看 error 字段
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { findMissingRelativeImports } from '../lib/redteam/import-graph.js'

const args = process.argv.slice(2)

/** 取 `--flag value` 形式的参数值。 */
function flagValue(name) {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}

/** 宿主安装根（…/resources/app 或 …/resources）。 */
function installRootFlag() {
  return flagValue('--install-root')
}

const DSH_HOME = flagValue('--home') || process.env.DSH_HOME || path.join(os.homedir(), '.dsh')

function exists(p) {
  try { return fs.existsSync(p) } catch { return false }
}

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return null }
}

/**
 * 宿主装着 `@deepseek-ai/dsh` 的那棵 node_modules 是唯一可信的解析基准。
 *
 * `DSH_INSTALL_DIR` 可能是三种写法，都要认：
 *   `/…/@deepseek-ai/dsh`              → 取它自己的 package.json
 *   `/…/@deepseek-ai/dsh/package.json` → 直接用
 *   `/…/@deepseek-ai/dsh/lib/index.js` → 上溯到 dsh 包目录
 * 早前只取 "/@deepseek-ai/" 之前那段拼 package.json，得到的是 node_modules
 * 目录本身 —— 那底下没有 package.json，于是这个 base 静默失效，
 * 服务器上把 dsh-tool-web / tool-todo / tool-schedule 全伪报成解析失败。
 */
function installDirBase(installDir) {
  const p = installDir.replace(/\\/g, '/').replace(/\/+$/, '')
  const candidates = []
  if (p.endsWith('/package.json')) candidates.push(p)
  const at = p.lastIndexOf('/@deepseek-ai/dsh')
  if (at > 0) candidates.push(p.slice(0, at + '/@deepseek-ai/dsh'.length) + '/package.json')
  // 传的是安装根（…/resources 或 …/resources/app）时，宿主挂在 app/dsh 下；
  // 根目录自己的 package.json 不是解析基准。上一版直接取 root/package.json，
  // 于是 base 静默失效，把 24 个 @deepseek-ai/* 条目全伪报成解析失败。
  for (const suffix of [
    'node_modules/@deepseek-ai/dsh/package.json',
    'dsh/node_modules/@deepseek-ai/dsh/package.json',
    'app/node_modules/@deepseek-ai/dsh/package.json',
    'app/dsh/node_modules/@deepseek-ai/dsh/package.json',
  ]) {
    candidates.push(p + '/' + suffix)
  }
  candidates.push(p + '/package.json', path.dirname(p) + '/package.json')
  for (const pkg of candidates) {
    if (exists(pkg)) return pkg
  }
  return null
}

function requireBases(home) {
  const list = []
  for (const profile of ['desktop', 'web', 'default', 'headless']) {
    const pkg = path.join(home, 'profiles', profile, 'package.json')
    if (exists(pkg)) list.push(pkg)
  }
  const installDir = installRootFlag() || process.env.DSH_INSTALL_DIR
  if (installDir) {
    const base = installDirBase(installDir)
    if (base) list.push(base)
  }
  const guesses = [
    'D:/DeepseekHarnessDesktop/resources/app/dsh/node_modules/@deepseek-ai/dsh/package.json',
    'C:/Program Files/DeepSeek Harness/resources/app/dsh/node_modules/@deepseek-ai/dsh/package.json',
    path.join(home, 'npm-global', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
    // Linux 全局装的宿主：`npm i -g @deepseek-ai/dsh` 落在 <prefix>/lib/node_modules
    '/usr/lib/node_modules/@deepseek-ai/dsh/package.json',
    '/usr/local/lib/node_modules/@deepseek-ai/dsh/package.json',
    '/data/deepseek-harness/npm-global/lib/node_modules/@deepseek-ai/dsh/package.json',
  ]
  for (const g of guesses) if (exists(g)) list.push(g)
  // 预设里 `dsh-purge-safe/redteam/tools` 这类本插件自己的子路径，
  // 在没有 profile 的裸 home 下也要能解析，否则自检会伪报 redteam-tools 缺失。
  const selfPkg = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'package.json')
  if (exists(selfPkg)) list.push(selfPkg)
  return [...new Set(list)]
}

/**
 * 极简 YAML 读法：只取 `- id:` / `name:` / `disabled:` 三样。
 * 预设里有 `!!js` 标签，正规 YAML 库会警告，这里绕开。
 */
function readEntries(text) {
  const rows = []
  let cur = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\t/g, '  ')
    const idMatch = /^\s*-\s*id:\s*(\S+)\s*$/.exec(line)
    if (idMatch) {
      if (cur) rows.push(cur)
      cur = { id: idMatch[1], name: null, disabled: null }
      continue
    }
    if (!cur) continue
    const nameMatch = /^\s*name:\s*(.+?)\s*$/.exec(line)
    if (nameMatch && cur.name === null) {
      let value = nameMatch[1]
      if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
        value = value.slice(1, -1)
      }
      cur.name = value
      continue
    }
    const disabledMatch = /^\s*disabled:\s*(true|false)\s*$/.exec(line)
    if (disabledMatch && cur.disabled === null) cur.disabled = disabledMatch[1] === 'true'
  }
  if (cur) rows.push(cur)
  return rows
}

const presetRoot = path.join(DSH_HOME, '.agent-presets')
const declareFile = path.join(DSH_HOME, 'redteam', 'preset-declare.json')

console.log('DSH_HOME :', DSH_HOME)

/* 检查全部预设：主预设 + 执行角色预设（redteam-worker*）。
   执行角色预设是主会话派活时用 `agentPreset` 选的；漏检它们等于「最可能出问题的地方无人检查」。 */
const presetDirs = []
try {
  for (const name of fs.readdirSync(presetRoot)) {
    if (name === 'redteam' || name.startsWith('redteam-worker')) {
      const dir = path.join(presetRoot, name)
      try { if (fs.statSync(dir).isDirectory()) presetDirs.push({ id: name, dir }) } catch { /* skip */ }
    }
  }
} catch { /* presetRoot 不存在，下面按空处理 */ }

if (presetDirs.length === 0) {
  console.log('预设目录 :', presetRoot, '（没找到任何 redteam* 预设）')
  console.log('\n结果: preset missing —— 先在宿主里启用 dsh-purge-safe 并重启一次，让插件落地预设。')
  process.exit(1)
}

const bases = requireBases(DSH_HOME)
console.log('解析基准 :', bases.length ? bases.join(', ') : '（没找到宿主 package.json）')
console.log('预设数   :', presetDirs.length, '（主预设 + 执行角色预设）')

// 宿主内置包（@deepseek-ai/*）只有宿主那棵树能解析，且子路径名要走宿主的
// ESM 解析（`…/subagent-control/list-agents` 这类不在 package.json 的 exports
// 里，require 条件解析不到，但宿主仍能装载）。所以它们解析不到时只列为提示：
// 是否可用由宿主版本与兼容策略决定，preset-declare.json 才是权威结论。
const hostBaseFound = bases.some((base) => {
  try { createRequire(base).resolve('@deepseek-ai/dsh-tools'); return true } catch { return false }
})

// 包能解析 ≠ 包内导入齐全。ESM 静态导入要到求值才解析，缺文件会抛
// ERR_MODULE_NOT_FOUND，宿主把该条目记成 `never started` 并让整份预设
// registered-broken；只做 resolve 的自检在这里会报假 HEALTHY。
const pluginRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const graphGaps = findMissingRelativeImports(path.join(pluginRoot, 'lib'))

let scanned = 0
const allBroken = []
for (const { id, dir } of presetDirs) {
  const presetFile = path.join(dir, 'agent.cordis.yml')
  const metaFile = path.join(dir, 'preset.yml')
  console.log('\n── ' + id + ' ──')
  if (!exists(presetFile)) {
    console.log('  agent.cordis.yml 缺失 —— 跳过')
    continue
  }
  if (exists(metaFile)) {
    const meta = fs.readFileSync(metaFile, 'utf8').trim().split(/\r?\n/)
    console.log('  元数据:', meta.join(' | '))
  }
  scanned += 1
  const rows = readEntries(fs.readFileSync(presetFile, 'utf8'))
  const hostWarnings = []
  const skippedHostRows = []
  const required = [] // 本插件拥有的行：解析不到就是真缺口
  let skippedDisabled = 0
  for (const row of rows) {
    const name = row.name
    if (!name || name.startsWith('.') || name.startsWith('cordis:')) continue
    // 宿主审计同样跳过 disabled 行，这里保持一致，否则会把有意停用的行报成缺包。
    if (row.disabled === true) {
      skippedDisabled += 1
      continue
    }
    if (!hostBaseFound && name.startsWith('@deepseek-ai/')) {
      skippedHostRows.push(row)
      continue
    }
    let ok = false
    for (const base of bases) {
      try { createRequire(base).resolve(name); ok = true; break } catch { /* next base */ }
    }
    if (ok) continue
    if (name.startsWith('@deepseek-ai/')) hostWarnings.push(row)
    else required.push(row)
  }
  const active = required.filter((r) => r.disabled !== true)
  console.log('  条目总数 :', rows.length, skippedDisabled ? `（停用 ${skippedDisabled} 行不校验）` : '')
  if (skippedHostRows.length > 0) {
    console.log(`  宿主内置包: 未找到宿主解析基准，跳过 ${skippedHostRows.length} 个 @deepseek-ai/* 条目`)
    console.log('              （--install-root <…/resources 或 …/resources/app> 或 DSH_INSTALL_DIR 可一并校验）')
  }
  if (required.length === 0) {
    console.log('  解析失败 : 无')
  } else {
    for (const r of required) {
      console.log(`  解析失败 : id=${r.id}  name=${r.name}  disabled=${r.disabled === true}`)
    }
  }
  if (hostWarnings.length > 0) {
    console.log(`  宿主内置包未解析: ${hostWarnings.length} 个（子路径/版本由宿主裁定，不计入结论）`)
    for (const r of hostWarnings) console.log(`    · id=${r.id}  name=${r.name}`)
  }
  if (active.length) allBroken.push({ id, active })
}

if (graphGaps.length === 0) {
  console.log('\n导入图缺文件: 无')
} else {
  for (const gap of graphGaps) {
    console.log(`导入图缺文件: ${gap.file} -> ${gap.specifier}  （ESM 求值期报错，宿主记 never started）`)
  }
}

if (exists(declareFile)) {
  const dec = readJson(declareFile)
  console.log('\n上次注册 :', dec ? `${dec.phase}  ok=${dec.ok}  plugins=${dec.plugins}` : '（读不出）')
  if (dec && dec.broken) console.log('broken   :', String(dec.broken).replace(/\n/g, ' / '))
  if (dec && dec.error) console.log('error    :', dec.error, dec.error === 'line 35: unexpected indentation' ? '（历史残留，writeStatus 是 merge 写入，非当前错误）' : '')
  /* 执行角色预设的注册结果（由 lib/redteam/index.js 的 writeStatus 写入）。
     缺字段时说明宿主跑的是旧版插件，打印「未记录」而不是报错。 */
  const workerFields = ['workerPresets', 'workerRegistered', 'workerBroken']
  console.log('执行角色预设:')
  if (dec) {
    for (const k of workerFields) {
      const v = dec[k]
      console.log('  ' + k.padEnd(16) + ':', v === undefined ? '未记录（宿主可能跑的是旧版插件）' : v)
    }
  } else {
    console.log('  （读不出注册状态，无法判断执行角色预设是否注册成功）')
  }
} else {
  console.log('\n上次注册 : preset-declare.json 不存在（宿主还没跑过带红队入口的那次启动）')
}

console.log('')
console.log('扫描预设 :', scanned, '个')
if (allBroken.length || graphGaps.length) {
  for (const { id, active } of allBroken) {
    console.log(`ACTIVE BROKEN : ${id} —— ${active.length} 条活跃条目解析不到`)
    for (const r of active) console.log(`  id=${r.id}  name=${r.name}`)
  }
  console.log('结果: ACTIVE BROKEN —— 上面这些条目解析不到，对应预设会被标记 registered-broken，')
  console.log('      模式下拉里就没有它。把 name 改成实际安装的包名，或给它加 disabled: true。')
  if (graphGaps.length) {
    console.log('      包内相对导入指向不存在的文件：补回缺的文件（或改导入路径）再重启宿主。')
  }
  process.exit(2)
}
console.log('结果: HEALTHY —— 没有活跃的缺失条目。托盘完全退出宿主再启动，预设会出现在模式下拉里。')
