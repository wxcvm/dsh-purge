/**
 * dsh-purge 演练台自举（host 半侧）
 *
 * 资产库、工具、预设、技能都在本插件目录内。本文件负责：
 *   1. 首次把 `presets/redteam` 落到 `$DSH_HOME/.agent-presets/redteam/`
 *   2. 随包技能落到 `$DSH_HOME/redteam/skills`，预设用 `dshHomePath` 指向它
 *   3. 已有用户预设时只修失效路径 / 旧包名，不整份覆盖
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPresetDefinition } from './preset-composition.js'
import { sanitizePresetMetadata } from './preset-metadata.js'
import { ensureRedteamRuntime, redteamRuntimeRoot } from './bootstrap-runtime.js'
import { installNativeRedteamTeams } from './native-team-mode.js'
import { adaptPresetPlugins, detectPresetCompatibility } from './preset-compat.js'
import { scheduleClearOwnedSelectedDefault } from '../preset-default.js'
import { ensureAllProfileBodyInserts } from '../profile-insert.js'

/** Cordis 插件名。 */
export const name = 'dsh-purge-redteam'

/** 与梁神一致：不硬依赖 agentPresets，就绪后软取并声明。 */
export const inject = []

/** 模式下拉里的预设 id（目录名 / registry id）。 */
const REDTEAM_PRESET_ID = 'redteam'

/**
 * 执行角色的预设（`redteam-worker` 系列）。
 *
 * 为什么是独立预设：DSH 0.2.1 起 `dsh-tool-subagent` 不再接受 `persona` /
 * `toolFilter`（写了会在 apply() 直接抛错），子会话的人设与工具集必须由一个
 * 独立 Agent Preset 提供，再用主预设的 `tool-subagent.agentPreset` 选中。
 *
 * `id` 是注册进 registry 的 id，`profile` 是传给 `dsh-purge-safe/redteam/tools`
 * 的裁剪开关（见 tools.js 的 PROFILE_EXCLUDES）。`profile: ''` = 不裁剪（全工具）。
 *
 * 顺序即 registry 里的注册顺序，也决定模式下拉里的展示顺序。
 *
 * `label` / `profile` 与 `desc` 是**权威副本**：`_tools/gen-workers.mjs` 的 `ROLES`
 * 表也各持一份（那份是「提取上游时」用的）。两张表必须一致 —— 由
 * `test/redteam-core.mjs` 断言渲染结果守住漂移，不靠 import 互相耦合
 * （本模块刻意不引 `store-core.js`：那会经 `tools.js` 把 `node:sqlite` 拉进加载链）。
 *
 * `label` 的取值规则是 `ROLE_TITLES[profile] + '执行角色'`（基座特例为「执行角色」），
 * 权威源是 `lib/redteam/store-core.js` 的 `ROLE_TITLES`。
 */
/* 执行角色预设表 —— 运行期的**唯一权威源**。
   `order` 必须在这里：它被 `renderWorkerPreset` 写进 `preset.yml`，而
   `preset-composition.js:376` 对 `order` 有硬校验（非 number 直接抛
   `CompositionError`），所以缺字段会让整份预设注册失败。
   顺序 90–96 与上游 `cordis.patch.yml` 的 7 个 `preset-*` 块一致；
   `_tools/gen-workers.mjs` 的 ROLES 表是它的开发期对照副本，漂移由
   test/redteam-core.mjs 守住。 */
const WORKER_PRESETS = [
  { id: 'redteam-worker', dir: 'worker', title: '红队执行角色', label: '执行角色', profile: '', order: 90,
    desc: '红队主会话派活时自动选用的执行角色预设（信息收集 / 资产梳理 / 漏洞发现 / 漏洞利用 / 内网信息收集 / 内网渗透）。不含任何委派工具，请不要手动选择。' },
  { id: 'redteam-worker-recon', dir: 'worker-recon', title: '红队执行角色 · 信息收集', label: '信息收集执行角色', profile: 'recon', order: 91,
    desc: '红队主会话派活时自动选用的信息收集执行预设（按角色裁剪工具），请不要手动选择。' },
  { id: 'redteam-worker-assess', dir: 'worker-assess', title: '红队执行角色 · 资产梳理', label: '资产梳理执行角色', profile: 'assess', order: 92,
    desc: '红队主会话派活时自动选用的资产梳理执行预设（按角色裁剪工具），请不要手动选择。' },
  { id: 'redteam-worker-vuln-scan', dir: 'worker-vuln-scan', title: '红队执行角色 · 漏洞发现', label: '漏洞发现执行角色', profile: 'vuln-scan', order: 93,
    desc: '红队主会话派活时自动选用的漏洞发现执行预设（按角色裁剪工具），请不要手动选择。' },
  { id: 'redteam-worker-exploit', dir: 'worker-exploit', title: '红队执行角色 · 漏洞利用', label: '漏洞利用执行角色', profile: 'exploit', order: 94,
    desc: '红队主会话派活时自动选用的漏洞利用执行预设（按角色裁剪工具），请不要手动选择。' },
  { id: 'redteam-worker-internal-recon', dir: 'worker-internal-recon', title: '红队执行角色 · 内网信息收集', label: '内网信息收集执行角色', profile: 'internal-recon', order: 95,
    desc: '红队主会话派活时自动选用的内网信息收集执行预设（按角色裁剪工具），请不要手动选择。' },
  { id: 'redteam-worker-internal', dir: 'worker-internal', title: '红队执行角色 · 内网渗透', label: '内网渗透执行角色', profile: 'internal', order: 96,
    desc: '红队主会话派活时自动选用的内网渗透执行预设（按角色裁剪工具），请不要手动选择。' },
]

/* 模板里的整行占位标记（`presets/redteam/workers/_template/agent.cordis.yml`）。 */
const WORKER_LABEL_MARK = '{{WORKER_LABEL}}'
const WORKER_PROFILE_MARK = '{{WORKER_PROFILE_BLOCK}}'

/* 导出给回归测试用：测试直接遍历运行期那张表，避免在测试里再抄一份。
   表被改动而渲染逻辑没跟上时，测试会立刻报出。 */
export { WORKER_PRESETS }

export { sanitizePresetMetadata }

/** 插件根目录（lib/redteam → 上两级）。 */
export function packagePaths() {
  const root = fileURLToPath(new URL('../..', import.meta.url))
  return {
    root,
    presets: join(root, 'presets'),
    presetDir: join(root, 'presets', 'redteam'),
    /* 执行角色预设源目录（每个子目录一份 agent.cordis.yml + preset.yml）。 */
    workerPresetDir: join(root, 'presets', 'redteam', 'workers'),
    skills: join(root, 'skills', 'redteam'),
    setupScript: join(root, 'scripts', 'redteam-setup.sh'),
  }
}

/** 环境数据目录（与 store/tools 用的同一份约定）。 */
export function redteamDataDir() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'redteam')
}

/**
 * 把随包分发的环境安装脚本落到 `$DSH_HOME/redteam/setup.sh`。
 *
 * 市场包用户装完只有 node_modules，仓库不在盘上；预检若只说"从仓库取脚本"，
 * 用户拿不到脚本、首次引导就断了。所以脚本随包走，启动时落一份可执行的副本。
 * 语义：目标不存在 → 装；已存在但内容不同 → 覆盖（脚本无用户可改状态）；
 *       内容相同 → 不动（避免每次启动都写盘）。
 *
 * @returns `{ action: 'installed'|'updated'|'kept'|'missing', path }`
 */
export function installSetupScript() {
  const paths = packagePaths()
  const target = join(redteamDataDir(), 'setup.sh')
  if (!existsSync(paths.setupScript)) return { action: 'missing', path: target }
  let wanted
  try {
    wanted = readFileSync(paths.setupScript, 'utf8')
  } catch {
    return { action: 'missing', path: target }
  }
  try {
    mkdirSync(redteamDataDir(), { recursive: true })
    if (existsSync(target)) {
      let current
      try { current = readFileSync(target, 'utf8') } catch { current = '' }
      if (current === wanted) {
        /* 权限可能被外部改掉，这里顺手补回来（脚本要能直接 bash 执行） */
        try { chmodSync(target, 0o755) } catch { /* 忽略 */ }
        return { action: 'kept', path: target }
      }
      writeFileSync(target, wanted, { encoding: 'utf8', mode: 0o755 })
      return { action: 'updated', path: target }
    }
    writeFileSync(target, wanted, { encoding: 'utf8', mode: 0o755 })
    return { action: 'installed', path: target }
  } catch (error) {
    return { action: 'missing', path: target, error: error && error.message ? error.message : String(error) }
  }
}

/** 用户 preset 根（与 dsh-agent-presets 的 USER_PRESET_DIR 保持一致）。 */
export function userPresetRoot() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, '.agent-presets')
}

/**
 * 运行时目录：预览或铺装。
 *
 * 默认 **dry-run**——只把"将会创建哪些目录"写进日志，不落盘。
 * 要真建必须显式设 `REDTEAM_RUNTIME_CREATE=1` 或传 `create: true`。
 * 与上游"点应用就铺"不同：写盘的决定权留给用户，插件启动不该悄悄建目录。
 *
 * @param {{ home?: string, create?: boolean, log?: (msg: string) => void }} options
 */
export function prepareRuntimeDirs(options = {}) {
  const home = options.home || process.env.DSH_HOME || join(homedir(), '.dsh')
  const root = redteamRuntimeRoot(home)
  const create = options.create === true || String(process.env.REDTEAM_RUNTIME_CREATE || '') === '1'
  const log = options.log ?? (() => {})
  const result = ensureRedteamRuntime({ root, dryRun: !create })
  if (!result.ok) {
    log(`运行时目录检查失败：${result.error}`)
    return result
  }
  if (result.dryRun) {
    const pending = result.plan.filter((row) => !row.exists).map((row) => row.dir)
    log(pending.length > 0
      ? `运行时目录预览（未创建，设 REDTEAM_RUNTIME_CREATE=1 才落盘）：${pending.join('、')}`
      : '运行时目录已齐备')
  } else {
    log(`运行时目录已就绪：新建 ${result.created.length} 个，保留 ${result.kept.length} 个`)
  }
  return result
}

/**
 * 预设模板里技能目录的占位符（build.mjs 写进打包预设，落地时才替换）。
 * 扩展名等都不允许写成别的形式，否则替换会漏。
 */
const SKILLS_PLACEHOLDER = '{{REDTEAM_SKILLS_DIR}}'

/** customSkillDirs 里"像本包 skills/ 目录"的那一行（老的绝对路径 / 占位符都算）。 */
function isSkillsDirLine(line) {
  const text = line.trim().replace(/^-\s*/, '')
  if (text === SKILLS_PLACEHOLDER) return true
  return /[/\\](dsh-redteam-mode|redteam-bundle)[/\\]skills\/?$/.test(text)
    || /[/\\]vendor[/\\]redteam[/\\]skills\/?$/.test(text)
    || /[/\\]skills[/\\]redteam\/?$/.test(text)
}

/** 预设里随包技能那一行。加载时按当前 DSH_HOME 解析，不写本机绝对路径。 */
const BUNDLED_SKILLS_EXPR = "!!js dshHomePath('redteam/skills')"

/**
 * 把占位符或写死的本机路径改成 `dshHomePath('redteam/skills')`。
 *
 * 占位符留在 YAML 里会被解析成对象，整个预设挂不上。写死
 * `profiles/desktop/node_modules/...` 又只在这一台桌面安装上成立，
 * Web、另一台机器、换过安装位置都会指空。技能文件由 installBundledSkills
 * 放到 `$DSH_HOME/redteam/skills`。
 */
function renderSkillsDir(text) {
  if (text.includes(SKILLS_PLACEHOLDER)) {
    return { text: text.split(SKILLS_PLACEHOLDER).join(BUNDLED_SKILLS_EXPR), changed: true, reason: 'placeholder' }
  }
  let changed = false
  const out = text.split('\n').map((line) => {
    if (!isSkillsDirLine(line)) return line
    const indent = /^(\s*)/.exec(line)[1]
    const wanted = indent + '- ' + BUNDLED_SKILLS_EXPR
    if (line === wanted) return line
    changed = true
    return wanted
  }).join('\n')
  return { text: out, changed, reason: changed ? 'stale-path' : 'none' }
}

/**
 * 技能同步目标目录（第一个是主目标，其余是"顺手补一份"）。
 *
 * `$DSH_HOME` 有两个可能来源：插件进程的 `process.env.DSH_HOME || homedir()/.dsh`，
 * 与宿主 `dshHomePath()` 解析出的 home。换盘 / 换 profile / `HOME` 为空的机器上两者
 * 会分叉 —— 技能只落到一边，预设指向另一边时就是"装了却列不出来 / 显示不可用"。
 * 所以：主目标必写，另外那个候选 home 只要在本机真实存在就补一份（不凭空造 home）。
 */
function skillSyncTargets() {
  const homes = []
  const push = (p) => { if (p && !homes.includes(p)) homes.push(p) }
  push(process.env.DSH_HOME)
  push(join(homedir(), '.dsh'))
  const primary = join(redteamDataDir(), 'skills')
  const dirs = [primary]
  for (const home of homes) {
    if (!existsSync(home)) continue
    const dir = join(home, 'redteam', 'skills')
    if (!dirs.includes(dir)) dirs.push(dir)
  }
  return dirs
}

/**
 * 把包内 `skills/redteam/*.md` 同步到 `$DSH_HOME/redteam/skills`（分叉时两个 home 都放一份）。
 * 同名文件按包内内容覆盖。用户自己的副本在 `$DSH_HOME/skills`，不在这里改。
 */
export function installBundledSkills() {
  const paths = packagePaths()
  const targets = skillSyncTargets()
  if (!existsSync(paths.skills)) return { action: 'missing', path: targets[0], copied: 0 }
  const files = readdirSync(paths.skills).filter((f) => f.endsWith('.md'))
  let copied = 0
  for (const target of targets) {
    mkdirSync(target, { recursive: true })
    for (const file of files) {
      const wanted = readFileSync(join(paths.skills, file))
      const dest = join(target, file)
      let same = false
      try { same = readFileSync(dest).equals(wanted) } catch { same = false }
      if (same) continue
      writeFileSync(dest, wanted)
      if (target === targets[0]) copied += 1
    }
  }
  return { action: copied > 0 ? 'updated' : 'kept', path: targets[0], copied, targets }
}

/**
 * Harness 0.4.0-alpha.1 退役的红队组合行：id → 包名。
 *
 * · `dsh-tool-subagent-control/list-agents`：list_agents 已合进
 *   `dsh-tool-subagent-control` 的 apply，子路径导出不再存在；
 * · `dsh-workflow-worker-thread` / `dsh-workflow-ptc` / `dsh-tool-workflow` /
 *   `dsh-tool-ralph`：官方包已移除，留着会让整份预设 broken。
 *
 * 静态模板不再带这些行；旧已安装副本只在 installPreset 自愈时做定点清理，
 * 不再因为「缺 workflow-ptc」就整份覆盖用户预设。
 */
export const RETIRED_COMPOSITION_ROWS = Object.freeze({
  'tool-subagent-list-agents': '@deepseek-ai/dsh-tool-subagent-control/list-agents',
  'workflow-worker-thread': '@deepseek-ai/dsh-workflow-worker-thread',
  'workflow-ptc': '@deepseek-ai/dsh-workflow-ptc',
  'tool-workflow': '@deepseek-ai/dsh-tool-workflow',
  'tool-ralph': '@deepseek-ai/dsh-tool-ralph',
})

/** 一行的缩进宽度（tab 按 1 列计，够用于块边界比较）。 */
function yamlIndent(line) {
  return (/^[ \t]*/.exec(line) || [''])[0].length
}

/** 行内 `name:` 的标量值（去掉引号与行尾注释）；不是 name 行返回 null。 */
function rowNameValue(line) {
  const m = /^[ \t]+name:[ \t]*(.+?)[ \t]*$/.exec(line)
  if (!m) return null
  let value = m[1].replace(/[ \t]+#.*$/, '').trim()
  if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
    value = value.slice(1, -1)
  }
  return value
}

/**
 * 旧副本自愈：从已有预设正文里摘掉退役行（连同它的缩进子行/注释），其余内容原样保留。
 *
 * 定点判据：同一块里 `id` 与 `name` 都和退役表一致才删。用户自己加的行、改了 id
 * 或改了 name 的行都不动。纯函数，不改入参。
 *
 * @param {string} text agent.cordis.yml 原文
 * @returns {{ text: string, changed: boolean, removed: string[] }}
 */
export function retireCompositionRows(text) {
  const lines = String(text ?? '').split(/\r?\n/)
  const out = []
  const removed = []
  let changed = false
  for (let i = 0; i < lines.length; i += 1) {
    const start = /^([ \t]*)-[ \t]+id:[ \t]*([^\s#]+)[ \t]*(?:#.*)?$/.exec(lines[i])
    const wantedName = start ? RETIRED_COMPOSITION_ROWS[start[2]] : undefined
    if (!wantedName) {
      out.push(lines[i])
      continue
    }
    const indent = start[1].length
    // 行块范围：缩进更深的行都是这一行的属性；空行/注释先记着，直到看见下一条同级内容。
    let end = i + 1
    let lastContent = i
    while (end < lines.length) {
      const line = lines[end]
      if (/^[ \t]*$/.test(line)) {
        end += 1
        continue
      }
      if (/^[ \t]*#/.test(line)) {
        if (yamlIndent(line) > indent) lastContent = end
        end += 1
        continue
      }
      if (yamlIndent(line) <= indent) break
      lastContent = end
      end += 1
    }
    // 只认该行自身属性缩进上的 name:，避免把嵌套子行的包名当成这一行的包名。
    let propIndent = -1
    let rowName = null
    for (let j = i + 1; j <= lastContent; j += 1) {
      const line = lines[j]
      if (/^[ \t]*$/.test(line) || /^[ \t]*#/.test(line)) continue
      const lineIndent = yamlIndent(line)
      if (propIndent < 0) propIndent = lineIndent
      if (lineIndent !== propIndent) continue
      const value = rowNameValue(line)
      if (value !== null) {
        rowName = value
        break
      }
    }
    if (rowName !== wantedName) {
      out.push(lines[i])
      continue
    }
    changed = true
    removed.push(start[2])
    i = lastContent
    // 保留一个分隔空行，然后吞掉块后多余的空行，避免删一块多留一段空白。
    if (out.length > 0 && !/^[ \t]*$/.test(out[out.length - 1])
      && i + 1 < lines.length && /^[ \t]*$/.test(lines[i + 1])) {
      out.push('')
    }
    while (i + 1 < lines.length && /^[ \t]*$/.test(lines[i + 1])) i += 1
  }
  return { text: out.join('\n'), changed, removed }
}

/** 0.2.1 已废弃 toolFilter：旧用户预设里还留着就会让红队模式整份加载失败。 */
function stripToolFilter(text) {
  const lines = String(text || '').split(/\r?\n/)
  const out = []
  let skipIndent = null
  let changed = false
  for (const line of lines) {
    if (skipIndent !== null) {
      const indent = (/^(\s*)/.exec(line) || ['', ''])[1].length
      if (line.trim() !== '' && indent > skipIndent) {
        changed = true
        continue
      }
      skipIndent = null
    }
    const block = /^(\s*)toolFilter:\s*(?:#.*)?$/.exec(line)
    if (block) {
      skipIndent = block[1].length
      changed = true
      continue
    }
    if (/^\s*toolFilter:\s+\S/.test(line)) {
      changed = true
      continue
    }
    out.push(line)
  }
  return { text: out.join('\n'), changed }
}

/** 从独立红队包迁进 dsh-purge 后，预设里的工具行包名要跟着改。 */
function renderToolsPackage(text) {
  if (!text.includes('dsh-redteam-mode/tools')) {
    return { text, changed: false }
  }
  return {
    text: text.split('dsh-redteam-mode/tools').join('dsh-purge/redteam/tools'),
    changed: true,
  }
}

/**
 * 自愈：指挥职责标题 + 在 Agent Teams profile 下强制重新启用 classic subagent。
 * 不整份覆盖用户预设，只改会让派活失败的几处。
 */
function repairDelegation(text) {
  let next = String(text || "")
  let changed = false
  if (next.includes("## 你是谁、你不做什么")) {
    next = next.split("## 你是谁、你不做什么").join("## 指挥职责（硬约束）")
    changed = true
  }
  const mark = "**必须用原生 `subagent` 工具派活**"
  // 老模板把这行的反引号写成了 \`（YAML 块里是字面反斜杠）；两种写法都算已有，
  // 否则每次自愈都会在模板副本里再插一行重复的派活约束。
  const markPresent = next.includes(mark) || next.includes(mark.replaceAll('`', '\\`'))
  if (next.includes("## 指挥职责") && !markPresent) {
    const needle = "`redteam_session_info`。"
    const at = next.indexOf(needle)
    if (at >= 0) {
      next =
        next.slice(0, at + needle.length) +
        "\n      " + mark +
        "；不要改用 Agent Teams 的 `spawn_teammate`（红队角色稿 / 并发闸门 / 叶子约束都挂在 `subagent` 路径上）。" +
        next.slice(at + needle.length)
      changed = true
    }
  }
  for (const id of [
    "tool-subagent-control",
    "tool-subagent",
  ]) {
    const idLine = `- id: ${id}`
    let from = 0
    while (from < next.length) {
      const at = next.indexOf(idLine, from)
      if (at < 0) break
      const endId = at + idLine.length
      const ch = next[endId] || "\n"
      // 避免 tool-subagent 误匹配 tool-subagent-control / fork / codex
      if (ch !== "\n" && ch !== "\r" && ch !== " " && ch !== "\t") {
        from = endId
        continue
      }
      const after = endId
      const rest = next.slice(after)
      const endRel = rest.search(/\n[ \t]*- id: /)
      const block = endRel < 0 ? rest : rest.slice(0, endRel)
      if (/disabled:\s*false/.test(block)) break
      if (/disabled:\s*true/.test(block)) {
        const patched = block.replace(/disabled:\s*true/, "disabled: false")
        next = next.slice(0, after) + patched + next.slice(after + block.length)
        changed = true
        break
      }
      const indentMatch = /\n([ \t]+)name:/.exec(block)
      const indent = indentMatch ? indentMatch[1] : "      "
      next = next.slice(0, after) + `\n${indent}disabled: false` + next.slice(after)
      changed = true
      break
    }
  }
  // Unlike the fresh-spawn tool, the fork provider can replay parent-owned
  // pending inbox entries into the child. Keep it disabled until the host fixes
  // the inherited-prefix boundary; this also upgrades existing user presets.
  const forkId = "- id: tool-subagent-fork"
  const forkAt = next.indexOf(forkId)
  if (forkAt >= 0) {
    const after = forkAt + forkId.length
    const rest = next.slice(after)
    const endRel = rest.search(/\n[ \t]*- id: /)
    const block = endRel < 0 ? rest : rest.slice(0, endRel)
    const disabled = /\n([ \t]*)disabled:\s*(true|false)\b/.exec(block)
    if (disabled && disabled[2] !== "true") {
      const replacement = disabled[0].replace("false", "true")
      next = next.slice(0, after) + block.slice(0, disabled.index) + replacement
        + block.slice(disabled.index + disabled[0].length) + rest.slice(block.length)
      changed = true
    } else if (!disabled) {
      const indent = /\n([ \t]+)name:/.exec(block)?.[1] || "      "
      next = next.slice(0, after) + "\n" + indent + "disabled: true" + rest
      changed = true
    }
  }
  return { text: next, changed }
}

/** 包内锚点门相对预设模板的标记，用来给已有用户预设补一行，不整份覆盖。 */
const ANCHOR_ROW_MARK = '- id: anchor-gate'
const ANCHOR_BLOCK_START = '# 锚点门'
const REDTEAM_TOOLS_MARK = '- id: redteam-tools'

function anchorBlockBounds(ymlText) {
  const start = ymlText.indexOf(ANCHOR_BLOCK_START)
  const end = ymlText.indexOf(REDTEAM_TOOLS_MARK)
  if (start === -1 || end === -1 || start >= end) return null
  return { start, end }
}

function readAnchorBlockFromTemplate() {
  let template = ''
  try {
    template = readFileSync(join(packagePaths().presetDir, 'agent.cordis.yml'), 'utf8')
  } catch {
    return null
  }
  const bounds = anchorBlockBounds(template)
  if (!bounds) return null
  return template.slice(bounds.start, bounds.end).trim()
}

/**
 * 修 `preset.yml`：那是选择器里给人看的元数据，不该出现工具行。
 * 历史上有过把 `- id: tool-schedule` 写进元数据文件的坏状态，选择器读到的
 * "预设"里于是混进一个工具数组，表现为能挂载但显示错乱、每次自愈都要重写。
 * 读不到文件不算问题（老版本没有这个文件），直接跳过。
 * @returns 是否真的改过。
 */
function repairPresetMetadataFile(targetDir, log) {
  const fp = join(targetDir, 'preset.yml')
  let text
  try {
    text = readFileSync(fp, 'utf8')
  } catch {
    return false
  }
  const repaired = sanitizePresetMetadata(text)
  if (!repaired.changed) return false
  writeFileSync(fp, repaired.text, 'utf8')
  log(`${fp}：已移除误写进元数据文件的工具行（${repaired.removed.join('、')}）`)
  return true
}

/**
 * 锚点门脚本每次用包内副本覆盖（没有用户可改状态）。
 * YAML 里锚点配置块与包内模板不一致时也会替换（bootstrapMaxTokens 等），其余 preset 正文保留。
 * @returns {'inserted'|'updated'|'config-updated'|'kept'|'missing'}
 */
function syncAnchorGate(targetDir) {
  const src = join(packagePaths().presetDir, 'anchor-gate.mjs')
  const dest = join(targetDir, 'anchor-gate.mjs')
  if (!existsSync(src)) return 'missing'
  mkdirSync(targetDir, { recursive: true })
  const wanted = readFileSync(src, 'utf8')
  let current = ''
  try { current = readFileSync(dest, 'utf8') } catch { current = '' }
  let script = 'kept'
  if (current !== wanted) {
    writeFileSync(dest, wanted, 'utf8')
    script = 'updated'
  }
  const presetFile = join(targetDir, 'agent.cordis.yml')
  if (!existsSync(presetFile)) return script
  let text
  try { text = readFileSync(presetFile, 'utf8') } catch { return script }
  const templateBlock = readAnchorBlockFromTemplate()
  if (!templateBlock) return script
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const rendered = templateBlock.replace(/\r\n/g, '\n').replace(/\n/g, nl)

  if (text.includes(ANCHOR_ROW_MARK)) {
    const bounds = anchorBlockBounds(text)
    if (!bounds) return script
    const currentBlock = text.slice(bounds.start, bounds.end).trim()
    if (currentBlock === rendered.trim()) return script
    const next = text.slice(0, bounds.start) + rendered + nl + nl + text.slice(bounds.end)
    writeFileSync(presetFile, next, 'utf8')
    return script === 'updated' ? 'updated' : 'config-updated'
  }

  const at = text.indexOf(REDTEAM_TOOLS_MARK)
  const next = at === -1
    ? text.replace(/\s*$/, '') + nl + nl + rendered + nl
    : text.slice(0, at) + rendered + nl + nl + text.slice(at)
  writeFileSync(presetFile, next, 'utf8')
  return 'inserted'
}

/**
 * 由「唯一正文模板 + 角色表」渲染出一份执行角色预设。
 *
 * 7 个执行角色预设的正文**逐字相同**（实测两两真 diff 恰好 1 行：人设首行的角色标签；
 * 除基座外的 6 份另带 `config:/profile:` 两行）。所以源目录只留一份模板
 * （`workers/_template/agent.cordis.yml`），落盘时按角色注入这两处差异。
 *
 * 纯函数：不读不写 `$DSH_HOME`。这样测试可以直接渲染并与黄金参照逐字节比对，
 * 不必真的落盘 —— FR-010 的「语义等价」因此可以用**字节相等**证明。
 *
 * @param role - `WORKER_PRESETS` 里的一项（用 `label` / `title` / `desc` / `profile` / `order`）。
 * @param templateText - 模板原文。
 * @returns `{ agent, preset }` 两份文件的内容。
 */
export function renderWorkerPreset(role, templateText) {
  const profile = String(role.profile ?? '').trim()
  /* `order` 缺了就产出字面量 `order: undefined`，而 preset-composition.js:376
     对 `order` 有硬校验（非 number 抛 CompositionError）—— 整份预设会注册失败。
     所以这里**拒绝**渲染，把缺陷停在源头而不是写进用户目录。 */
  if (!Number.isFinite(role.order)) {
    throw new Error(`worker preset ${role.id ?? role.dir}: order 必须是有限数字，收到 ${String(role.order)}`)
  }
  const rows = []
  for (const line of templateText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
    if (line.includes(WORKER_LABEL_MARK)) {
      rows.push(line.split(WORKER_LABEL_MARK).join(role.label))
      continue
    }
    if (line.trim() === WORKER_PROFILE_MARK) {
      /* 空 profile = 基座，不裁剪：整块**移除**，不能留 `profile: ` 空值
         （空串会被当成一个叫空名的档，与「缺省 all」语义不同）。 */
      if (!profile) continue
      const indent = /^(\s*)/.exec(line)[1]
      rows.push(indent + 'config:', indent + '  profile: ' + profile)
      continue
    }
    rows.push(line)
  }
  const agent = rows.join('\n')
  const preset = 'name: ' + role.title + '\ndescription: ' + role.desc + '\norder: ' + role.order + '\n'
  return { agent, preset }
}

/**
 * 落地执行角色预设（`redteam-worker` 系列）。
 *
 * 每个预设一个独立目录：`$DSH_HOME/.agent-presets/<id>/`，里面有
 * `agent.cordis.yml` + `preset.yml`。宿主按目录发现，插件再按 id 注册进 registry。
 *
 * 与主预设一样，只做渲染（技能目录 / 工具包名），不整份覆盖用户已改的副本：
 * 已存在且内容一致 → 不动；内容不同 → 只在「源模板比副本新」时覆盖。
 * 但 worker 预设是插件的内部件（用户不该手改），所以这里采取「源为准」：
 * 只要和源渲染结果不同就覆盖，保证随包升级后角色工具集跟着更新。
 *
 * 缺 `workers/` 源目录时不报错也不阻塞 —— 老包 / 打包裁剪过的包可能没有它，
 * 那就只是没有按角色裁剪的预设，主预设仍能跑（子会话继承父预设）。
 */
function writeWorkerPresetTemplates(log, skillCount, bundledPath) {
  const paths = packagePaths()
  const templatePath = join(paths.workerPresetDir, '_template', 'agent.cordis.yml')
  if (!existsSync(templatePath)) return { action: 'missing', written: 0 }
  const template = readFileSync(templatePath, 'utf8')
  const root = userPresetRoot()
  let written = 0
  for (const preset of WORKER_PRESETS) {
    const { agent, preset: meta } = renderWorkerPreset(preset, template)
    const target = join(root, preset.id)
    mkdirSync(target, { recursive: true })
    for (const [file, text] of [['agent.cordis.yml', agent], ['preset.yml', meta]]) {
      const rendered = renderToolsPackage(renderSkillsDir(text).text).text
        .replace(/\r\n/g, '\n').replace(/\r/g, '\n')
      const dest = join(target, file)
      let same = false
      try { same = readFileSync(dest, 'utf8') === rendered } catch { same = false }
      if (same) continue
      writeFileSync(dest, rendered, 'utf8')
      written += 1
    }
  }
  if (written > 0) log(`执行角色预设已安装（${WORKER_PRESETS.length} 个，技能 ${skillCount} 个，目录 ${bundledPath}）`)
  return { action: written > 0 ? 'updated' : 'kept', written }
}

/**
 * 把包内预设落地到用户 preset 根。
 *
 * 语义（v0.9.0 起）：
 *   · 目标不存在 → 完整安装（占位符替换成真实路径）；
 *   · 目标已存在 → **默认不覆盖用户内容，但会自愈**：只要里面还留着
 *     `{{REDTEAM_SKILLS_DIR}}` 或写死的本机技能路径，就改成 `dshHomePath('redteam/skills')`。
 *     0.4 退役的失效行（见 RETIRED_COMPOSITION_ROWS）整块摘掉；锚点门脚本会更新，
 *     缺了那一行会补上。其余内容（含用户自己加的行）保留。
 *   · `force: true` 才用包内模板整体覆盖。
 *
 * @param options - `{ force?: boolean, log?: (msg: string) => void }`
 * @returns `{ action: 'installed'|'kept'|'repaired', dir, skillsDir, skills, repaired? }`
 */
export function installPreset(options = {}) {
  const paths = packagePaths()
  const bundled = installBundledSkills()
  const target = join(userPresetRoot(), 'redteam')
  const log = options.log ?? (() => {})
  /* 运行时目录：默认只预览，不落盘（见 prepareRuntimeDirs 头注释）。 */
  try { prepareRuntimeDirs({ log }) } catch (error) { log(`运行时目录检查异常：${error?.message ?? error}`) }
  const skillCount = existsSync(paths.skills)
    ? readdirSync(paths.skills).filter((f) => f.endsWith('.md')).length
    : 0
  const presetFile = join(target, 'agent.cordis.yml')

  if (existsSync(presetFile) && options.force !== true) {
    /* 自愈：占位符没替换 / 技能目录指向已失效的旧包路径 → 就地修好 */
    let text
    try {
      text = readFileSync(presetFile, 'utf8')
    } catch (error) {
      log(`读取 ${presetFile} 失败：${error && error.message ? error.message : String(error)}`)
      return { action: 'kept', dir: target, skillsDir: bundled.path, skills: skillCount }
    }
    const rendered = renderSkillsDir(text)
    const tools = renderToolsPackage(rendered.text)
    const filter = stripToolFilter(tools.text)
    const retirement = retireCompositionRows(filter.text)
    const delegation = repairDelegation(retirement.text)
    const next = delegation.text
    const priorChanged = rendered.changed || tools.changed || filter.changed
    if (priorChanged || retirement.changed || delegation.changed) {
      writeFileSync(presetFile, next.replace(/\r\n/g, '\n').replace(/\r/g, '\n'), 'utf8')
      log(
        (rendered.changed
          ? (rendered.reason === 'placeholder'
            ? '预设里还留着 ' + SKILLS_PLACEHOLDER + '（会导致整个预设挂载失败）'
            : '预设里的技能目录写成了本机绝对路径')
            + '，已改为 dshHomePath(\'redteam/skills\')'
          : '')
        + (tools.changed ? (rendered.changed ? '；' : '') + '工具包名已改为 dsh-purge/redteam/tools' : '')
        + (filter.changed
          ? ((rendered.changed || tools.changed) ? '；' : '') + '已去掉 0.2.1 废弃的 toolFilter'
          : '')
        + (retirement.changed
          ? (priorChanged ? '；' : '') + '已移除 0.4 退役的失效行（' + retirement.removed.join('、') + '），其余内容保留'
          : '')
        + (delegation.changed
          ? ((priorChanged || retirement.changed) ? '；' : '') + '已修复指挥派活约束 / 保持 spawn 可用并禁用存在上游缺陷的 fork'
          : ''),
      )
    }
    /* 主预设保留用户副本，但执行角色预设是插件内部件（用户不该手改），
       每轮都要落地，否则随包升级后角色工具集会停在旧版。 */
    writeWorkerPresetTemplates(log, skillCount, bundled.path)
    const metadata = repairPresetMetadataFile(target, log)
    const anchor = syncAnchorGate(target)
    if (anchor === 'inserted') log('已把锚点门补进现有预设（其余内容保留）')
    else if (anchor === 'updated') log('已更新锚点门脚本')
    else if (anchor === 'config-updated') log('已同步锚点门配置（bootstrapMaxTokens / maxBootstrapSteps 等）')
    const repaired = [
      rendered.changed ? rendered.reason : null,
      tools.changed ? 'tools-package' : null,
      filter.changed ? 'toolFilter' : null,
      retirement.changed ? 'retired-rows' : null,
      delegation.changed ? 'delegation' : null,
      metadata ? 'preset-metadata' : null,
      anchor === 'inserted' ? 'anchor-gate' : null,
      anchor === 'updated' ? 'anchor-script' : null,
      anchor === 'config-updated' ? 'anchor-config' : null,
    ].filter(Boolean)
    if (repaired.length > 0) {
      return {
        action: 'repaired', dir: target, skillsDir: bundled.path, skills: skillCount,
        repaired: repaired.join('+'),
      }
    }
    log(`已存在用户自己的预设 ${target}，保留不动（要覆盖：REDTEAM_PRESET_REFRESH=1 启动一次）`)
    return { action: 'kept', dir: target, skillsDir: bundled.path, skills: skillCount }
  }

  mkdirSync(target, { recursive: true })
  for (const file of readdirSync(paths.presetDir)) {
    if (file === 'workers') continue /* 子目录：执行角色预设，单独落地 */
    const text = readFileSync(join(paths.presetDir, file), 'utf8')
    let rendered = renderToolsPackage(renderSkillsDir(text).text).text
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
    // 元数据文件不参与工具渲染：模板里万一混进工具行，落盘前摘掉。
    if (file === 'preset.yml') rendered = sanitizePresetMetadata(rendered).text
    writeFileSync(join(target, file), rendered, 'utf8')
  }
  syncAnchorGate(target)
  writeWorkerPresetTemplates(log, skillCount, bundled.path)
  log(`预设已安装到 ${target}（随包技能 ${skillCount} 个，目录 ${bundled.path}）`)
  return { action: 'installed', dir: target, skillsDir: bundled.path, skills: skillCount }
}

/**
 * 预设里写的是 `name: ./anchor-gate.mjs`，宿主按 profile 目录（baseUrl）解析；
 * 真身只有一份在 `.agent-presets/redteam/`，所以给声明了该行的 profile 补一份转发文件。
 * 只动带生成标记的文件，用户自己放的同名文件不碰。
 * @returns 本次写过的桥接文件路径。
 */
function ensureAnchorGateBridge(home, presetDir) {
  const marker = '[dsh-purge] anchor-gate bridge (generated)'
  if (!existsSync(join(presetDir, 'anchor-gate.mjs'))) return []
  const profilesRoot = join(home, 'profiles')
  if (!existsSync(profilesRoot)) return []
  const written = []
  for (const entry of readdirSync(profilesRoot)) {
    const dir = join(profilesRoot, entry)
    try {
      if (!existsSync(join(dir, 'cordis.patch.yml'))) continue
      const target = join(dir, 'anchor-gate.mjs')
      if (existsSync(target) && !readFileSync(target, 'utf8').includes(marker)) continue
      writeFileSync(target, [
        '// ' + marker,
        '// presets/redteam/agent.cordis.yml 写的是 name: ./anchor-gate.mjs，宿主按 profile 目录解析。',
        '// 真身只有一份：$DSH_HOME/.agent-presets/redteam/anchor-gate.mjs，这里只做转发。',
        'export * from "../../.agent-presets/redteam/anchor-gate.mjs";',
        '',
      ].join('\n'), 'utf8')
      written.push(target)
    } catch { /* 单个 profile 失败不影响其它 */ }
  }
  return written
}

/**
 * @param ctx - 插件上下文。
 */
export function apply(ctx, config = {}) {
  try {
    const home = process.env.DSH_HOME || join(homedir(), '.dsh')
    const healed = ensureAllProfileBodyInserts(home)
    for (const item of healed) {
      if (item.wrote) {
        ctx.logger?.info?.('redteam-mode: 已补本体 insert %s（下次启动加载主插件）', item.path)
      }
    }
  } catch { /* 自愈失败不挡预设落地 */ }

  try {
    const home = process.env.DSH_HOME || join(homedir(), '.dsh')
    const bridged = ensureAnchorGateBridge(home, join(userPresetRoot(), REDTEAM_PRESET_ID))
    for (const p of bridged) ctx.logger?.info?.('redteam-mode: 已补 anchor-gate 桥接 %s', p)
  } catch { /* 桥接失败不挡预设落地 */ }

  const paths = packagePaths()
  let result
  try {
    result = installPreset({
      // 只有显式要求刷新才整份覆盖。旧副本的退役行由 installPreset 的
      // 非破坏式自愈定点清理，用户自定义内容保留。
      force: process.env.REDTEAM_PRESET_REFRESH === '1',
      log: (msg) => ctx.logger?.info?.('redteam-mode: ' + msg),
    })
  } catch (error) {
    ctx.logger?.error?.('redteam-mode: 预设安装失败：%s', error && error.message ? error.message : String(error))
    result = { action: 'failed', dir: join(userPresetRoot(), 'redteam'), skillsDir: join(redteamDataDir(), 'skills'), skills: 0 }
  }
  let setupResult
  try {
    setupResult = installSetupScript()
  } catch (error) {
    setupResult = { action: 'missing', error: error && error.message ? error.message : String(error) }
  }
  if (setupResult.action === 'installed' || setupResult.action === 'updated') {
    ctx.logger?.info?.('redteam-mode: 环境安装脚本已就位 %s（%s）', setupResult.path, setupResult.action)
  }

  /*
   * Web 0.1.7+ 模式下拉只认 agent-preset registry.register()，
   * 扫磁盘 .agent-presets 不会出现在下拉里（梁神同款）。
   */
  const statusFile = join(redteamDataDir(), 'preset-declare.json')
  const writeStatus = (patch) => {
    try {
      mkdirSync(redteamDataDir(), { recursive: true })
      let prev = {}
      try { prev = JSON.parse(readFileSync(statusFile, 'utf8')) } catch { /* first */ }
      writeFileSync(statusFile, JSON.stringify({ ...prev, ...patch, at: new Date().toISOString() }, null, 2), 'utf8')
    } catch { /* ignore */ }
  }
  writeStatus({ ok: false, phase: 'apply-start', skillsDir: result.skillsDir, presetDir: result.dir })

  let releaseDeclared
  /** 执行角色预设的 dispose 句柄（与主预设分开存，便于单独清理）。 */
  const workerDeclared = []
  let closed = false
  const softRegistry = () => {
    try {
      if (ctx.agentPresets && typeof ctx.agentPresets.register === 'function') return ctx.agentPresets
    } catch { /* without inject */ }
    try {
      const reg = ctx.get('agentPresets')
      if (reg && typeof reg.register === 'function') return reg
    } catch { /* missing */ }
    return null
  }
  const undeclare = async () => {
    const dispose = releaseDeclared
    releaseDeclared = undefined
    /* 执行角色预设一并撤下：先撤 worker 再撤主预设，避免主预设还引用着已注销的 id。 */
    while (workerDeclared.length > 0) {
      const one = workerDeclared.pop()
      try { await one() } catch (error) {
        ctx.logger?.warn?.('redteam-mode: undeclare worker preset failed: %s', error?.message || String(error))
      }
    }
    if (!dispose) return
    try { await dispose() } catch (error) {
      ctx.logger?.warn?.('redteam-mode: undeclare failed: %s', error?.message || String(error))
    }
  }
  const buildDefinition = () => {
    const fromDisk = join(userPresetRoot(), 'redteam')
    if (!existsSync(join(fromDisk, 'agent.cordis.yml'))) {
      installPreset({ force: false, log: () => {} })
    }
    const readyDir = existsSync(join(userPresetRoot(), 'redteam', 'agent.cordis.yml'))
      ? join(userPresetRoot(), 'redteam')
      : paths.presetDir
    const definition = readPresetDefinition(REDTEAM_PRESET_ID, readyDir)
    const compatibility = detectPresetCompatibility([process.argv[1], import.meta.url])
    return { ...definition, plugins: adaptPresetPlugins(definition.plugins, compatibility) }
  }
  /**
   * 执行角色预设的声明。主预设 `tool-subagent.agentPreset` 会引用它们，
   * 没注册就等于 `mount()` 抛 `agent-preset/not-found`，子智能体一个都派不出去。
   * 读不到源目录时返回 null —— 缺预设只影响「按角色裁剪工具」，不挡主预设。
   */
  const buildWorkerDefinition = (preset) => {
    const fromDisk = join(userPresetRoot(), preset.id)
    const readyDir = existsSync(join(fromDisk, 'agent.cordis.yml')) ? fromDisk : null
    if (readyDir === null) return null
    const definition = readPresetDefinition(preset.id, readyDir)
    const compatibility = detectPresetCompatibility([process.argv[1], import.meta.url])
    return { ...definition, plugins: adaptPresetPlugins(definition.plugins, compatibility) }
  }
  const registerOnce = (registry) => {
    let definition
    try {
      definition = buildDefinition()
    } catch (error) {
      writeStatus({ ok: false, phase: 'read-failed', error: error?.message || String(error) })
      ctx.logger?.warn?.('redteam-mode: read preset failed: %s', error?.message || String(error))
      return
    }
    writeStatus({
      ok: false,
      phase: 'registering',
      id: definition.id,
      name: definition.name,
      plugins: Array.isArray(definition.plugins) ? definition.plugins.length : -1,
    })
    Promise.resolve()
      .then(async () => {
        await undeclare()
        releaseDeclared = await registry.register(definition)
        let broken = null
        try {
          const row = (await registry.list()).find((p) => p.id === REDTEAM_PRESET_ID)
          broken = row?.broken || null
        } catch { /* ignore */ }
        writeStatus({
          ok: !broken,
          phase: broken ? 'registered-broken' : 'registered',
          id: definition.id,
          name: definition.name,
          plugins: Array.isArray(definition.plugins) ? definition.plugins.length : -1,
          broken,
        })
        if (broken) ctx.logger?.warn?.('redteam-mode: declared but broken: %s', broken)
        else ctx.logger?.info?.('redteam-mode: declared for mode dropdown: %s', definition.name || REDTEAM_PRESET_ID)
        /* 主预设注册完再注册执行角色预设。worker 出问题不该把主预设一起拖垮：
           单独 try/catch，缺一个就少一个裁剪档，主预设照常可用。 */
        const workerBroken = []
        for (const preset of WORKER_PRESETS) {
          let def = null
          try {
            def = buildWorkerDefinition(preset)
          } catch (error) {
            workerBroken.push(`${preset.id}: read ${error?.message || String(error)}`)
            continue
          }
          if (def === null) continue
          try {
            const dispose = await registry.register(def)
            workerDeclared.push(dispose)
          } catch (error) {
            workerBroken.push(`${preset.id}: ${error?.message || String(error)}`)
          }
        }
        writeStatus({
          workerPresets: WORKER_PRESETS.length,
          workerRegistered: workerDeclared.length,
          ...(workerBroken.length ? { workerBroken: workerBroken.join(' / ') } : {}),
        })
        if (workerBroken.length) {
          ctx.logger?.warn?.('redteam-mode: 执行角色预设未全部注册：%s', workerBroken.join(' / '))
        }
      })
      .catch((error) => {
        writeStatus({ ok: false, phase: 'register-failed', error: error?.message || String(error) })
        ctx.logger?.warn?.('redteam-mode: register failed: %s', error?.message || String(error))
      })
  }

  ctx.effect(() => {
    let tries = 0
    const tick = () => {
      if (closed) return true
      tries += 1
      const registry = softRegistry()
      if (!registry) {
        writeStatus({ ok: false, phase: 'waiting-registry', tries })
        return false
      }
      registerOnce(registry)
      return true
    }
    let timer
    let stop
    if (!tick()) {
      timer = setInterval(() => {
        if (tick()) {
          clearInterval(timer)
          timer = undefined
          if (stop) clearTimeout(stop)
        }
      }, 400)
      if (typeof timer.unref === 'function') timer.unref()
      stop = setTimeout(() => {
        if (timer) {
          clearInterval(timer)
          timer = undefined
          writeStatus({ ok: false, phase: 'timeout-waiting-registry', tries })
        }
      }, 45000)
      try { stop.unref?.() } catch { /* ignore */ }
    }
    return () => {
      closed = true
      if (timer) clearInterval(timer)
      if (stop) clearTimeout(stop)
      try { scheduleClearOwnedSelectedDefault({ ctx }) } catch { /* 清默认失败不挡停用 */ }
      void undeclare()
    }
  }, 'dsh-purge-redteam: declare agent preset')

  // Official Agent Teams owns the task board and mode projection. This only
  // enables it for redteam root Sessions, and never changes existing user
  // selections or tool permissions. Legacy/missing host services are skipped.
  try {
    installNativeRedteamTeams(ctx, config)
  } catch (error) {
    ctx.logger?.warn?.('redteam-mode: official Team integration unavailable: %s', error?.message || String(error))
  }

  ctx.provide('redteamMode', Object.freeze({ paths, preset: result, setup: setupResult }))
  ctx.logger?.info?.(
    'redteam-mode: 就绪（数据目录默认 $DSH_HOME/redteam；预设 %s；技能目录 %s）',
    result.dir, result.skillsDir,
  )
}

export default { name, inject, apply }
