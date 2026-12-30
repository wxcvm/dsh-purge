/**
 * RedTeam 控制台 —— Host 半侧
 *
 * 职责：为浏览器半侧提供一条 Package 私有的 HTTP 桥接 `POST /redteam/api`：
 *   · 资产库相关 op 转交 `ctx.redteam`（dsh-redteam-store 发布的进程级服务）；
 *   · 会话连通性 op（probeSessions）在 host 侧真实发起 TCP/HTTP 探测；
 *   · 技能目录 op（skillCatalog / skillRead）直接读 `ctx.skills`，按红队 preset
 *     的 standing scope 取目录——技能由 DSH 原生 skill 体系管理（$DSH_HOME/skills、
 *     项目 .dsh/skills、.agents/skills），控制台只做浏览。
 *
 * 为什么走 webServer 而不是 typert/@Remote：本包与 store 包都刻意保持零外部依赖
 * （profile 下解析不到 node_modules），具名路由是最小且稳定的接缝。
 * 跨源请求由 Origin/Host 校验挡住（同源 POST 才放行）。
 */
import { fileURLToPath } from 'node:url'
import { resolve, join } from 'node:path'
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { spawn, execFileSync } from 'node:child_process'
import { request as httpsRequest } from 'node:https'
import { compareInstalledSources, sourceReference } from './source-status.js'
import { allowedBridgeOrigin } from './bridge-origin.js'
import { authorizeBridgeRequest, bridgePrivacyPosture } from './bridge-auth.js'
import { authorizeAdminProbe, probeSavedAdminRoute } from './vps-admin-probe.js'
import { inspectStorageAcl } from './storage-audit.js'
import { collectNetworkPrivacy } from './network-privacy.js'
import { auditProxyProfile } from './proxy-profile-audit.js'
import { compareServiceConfig } from './service-config-review.js'
import { probeEnvironmentNetwork } from './environment-network.js'
import { versionLess } from './version-compare.js'
import { sendJson } from '../send-json.js'
import { dispatch, dispatchAsync } from './store-core.js'
import { kevStatus, refreshKev } from './kev-intel.js'
import { sessionBindingsView, targetBindingOptions } from './session-bindings.js'
import { knowledgeRequest } from './knowledge-center.js'
import { semanticKnowledgeRequest } from './knowledge-semantic.js'
import { unifiedKnowledgeRequest } from './knowledge-unified.js'
/* 技能可用性判定与 redteam_preflight 共用同一份实现（环境变量 / 本机路径 / 占位符） */
import { checkSkill, officialSkillSummaries, skillLibraryOf, summarizeSkills } from './skill-availability.js'
import { markLocalSkillCatalog, markNativeSkillCatalog, presetScopeApi } from './skill-registry-state.js'
import { listLocalSkills, readLocalSkill } from './skill-catalog.js'
import { aboutSecurityStatus, startAboutSecurity, removeAboutSecurity } from './aboutsecurity-manager.js'
import { communitySkillStatus, startCommunitySkillPack, removeCommunitySkillPack, previewCommunityUpdate } from './community-skills-manager.js'
import { connectNativeAboutSecurity, nativeAboutSecurityName } from './aboutsecurity-provider.js'
import { probeInstalledTool } from './tool-health.js'
import { listEnvironments } from './environment-registry.js'
import { diagnoseEnvironmentTopology, observeEnvironmentConfig } from './environment-diagnostics.js'
import { planObservedEnvironmentTask, rememberEnvironmentProbe } from './environment-planner.js'
import { probeWslTool } from './adapters/wsl.js'
import { inspectKaliVm, probeKaliVmTool } from './adapters/ssh-kali.js'
import { probeDockerTool } from './adapters/docker.js'
import { diagnoseLocalEnvironment, probeLocalCapability } from './capability-service.js'
import { environmentCapabilityMatrix } from './capability-matrix.js'
import { listTaskToolProfiles, planTaskTools } from './task-tool-plan.js'
import { saveMaxAgents, MAX_AGENTS_LIMIT } from './settings.js'
import { bindAgentStatus, collectAgentStatus, reconcileWorkItemRegistry } from './agent-status.js'
import { reservationBook, withReservationUsage } from './agent-reservations.js'
import {
  loadPlatformConfig, mergeConfigEnv, redteamRoot, envAdaptStatus, markEnvAdaptSkip,
  privacyDisplayStatus, resolveTool, toolkitDirOf, nucleiTemplatesDirOf,
} from './platform-config.js'
import { handlePlatformSettingsOp } from './platform-settings.js'
import { handleProxyOp } from './proxy-api.js'
import { handleAntiForensicsOp } from './anti-forensics-api.js'
import { disposeProxyPool, proxyPoolAutoConnect, requestWithProxyPool } from './proxy-pool.js'

function readBundledGuide(doc) {
  const names = { operations: 'OPERATIONS_GUIDE.zh-CN.md', cleaning: 'CLEANING_GUIDE.zh-CN.md', networkPrivacy: 'NETWORK_PRIVACY_GUIDE.zh-CN.md' }
  const name = names[String(doc || '')]
  if (!name) return { ok: false, error: 'unknown guide' }
  try {
    const file = fileURLToPath(new URL('../../docs/' + name, import.meta.url))
    return { ok: true, doc, content: readFileSync(file, 'utf8') }
  } catch (error) {
    return { ok: false, error: '无法读取随包指南：' + String((error && error.message) || error) }
  }
}

/** DSH_HOME：显式环境变量优先；Windows 上 HOME 常空，回退 homedir()。 */
function dshHomeOf() {
  if (process.env.DSH_HOME) return process.env.DSH_HOME
  return join(homedir(), '.dsh')
}

/**
 * 本包自带技能目录候选。
 * 桌面端经 profile/node_modules 符号链接加载时，单靠 import.meta.url 拼相对路径
 * 可能指到不存在的位置（空格路径、未解析的 junction）；所以多路探测并 realpath。
 * 不从 index.js 引 packagePaths，避免与 cordis 插件入口互相拖拽。
 */
/** `$DSH_HOME` 的两个可能来源（插件进程 env 与宿主 dshHomePath 用的 home 会分叉）。 */
function dshHomeCandidates() {
  const out = []
  const push = (p) => { if (p && !out.includes(p)) out.push(p) }
  push(process.env.DSH_HOME)
  push(join(homedir(), '.dsh'))
  return out
}

function resolvePluginSkillsDir() {
  const candidates = []
  try {
    const root = fileURLToPath(new URL('../..', import.meta.url))
    candidates.push(join(root, 'skills', 'redteam'))
  } catch { /* ignore */ }
  try {
    candidates.push(resolve(fileURLToPath(new URL('../../skills/redteam/', import.meta.url))))
  } catch { /* ignore */ }
  /* installBundledSkills 落盘位置：包内路径失效时仍能列出技能。两个候选 home 都探。 */
  for (const home of dshHomeCandidates()) {
    candidates.push(join(home, 'redteam', 'skills'))
    for (const profile of ['desktop', 'web', 'headless']) {
      candidates.push(join(home, 'profiles', profile, 'node_modules', 'dsh-purge', 'skills', 'redteam'))
    }
  }
  /* 不扫官方 $DSH_HOME/skills：技能只认本包 / 同步副本（与上游插件包内分发一致）。 */
  for (const raw of candidates) {
    if (!raw) continue
    try {
      if (!existsSync(raw)) continue
      const real = realpathSync(raw)
      const md = readdirSync(real).filter((f) => f.endsWith('.md'))
      if (md.length > 0 || /skills[/\\]redteam$/i.test(real) || /[/\\]skills$/i.test(real)) return real
    } catch { /* try next */ }
  }
  return null
}

const PLUGIN_SKILLS_DIR = resolvePluginSkillsDir()

function readOfficialSkill(name) {
  if (typeof name !== 'string' || name.length === 0) return { ok: false, error: 'name required' }
  const found = officialSkillSummaries().find((skill) => skill.name === name)
  if (!found) return { ok: false, error: 'skill not found: ' + name }
  return {
    ok: true,
    name: found.name,
    description: found.description,
    whenToUse: '',
    provider: 'dsh',
    source: 'official',
    path: found.path,
    content: found.content,
    library: 'official',
  }
}

function officialCatalogItems() {
  return officialSkillSummaries().map((skill) => ({
    name: skill.name,
    description: skill.description,
    whenToUse: '',
    provider: 'dsh',
    source: 'official',
    dir: skill.resourceBase && skill.resourceBase.path,
    path: skill.path,
    modelInvocable: true,
    userInvocable: true,
    fromPlugin: false,
    library: 'official',
    availability: 'listed',
    problems: [],
    needs_user: [],
  }))
}

function withBothLibraries(payload) {
  if (!payload || payload.ok === false || !Array.isArray(payload.items)) return payload
  const localEntries = listLocalSkills()
  const sourceByName = new Map(localEntries
    .filter((entry) => entry.source === 'redteam' && entry.sourceMeta && !entry.communitySource)
    .map((entry) => [entry.name, entry.sourceMeta]))
  const redteam = payload.items.map((item) => {
    const library = item.library === 'official' || item.library === 'aboutsecurity' ? item.library : 'redteam'
    const sourceMeta = library === 'redteam' ? sourceByName.get(item.name) : null
    return Object.assign({ library: 'redteam' }, item, sourceMeta ? { sourceMeta } : {}, { library })
  })
  // Optional external skill bodies are read from the same directory as model tools.
  const externalSeen = new Set(redteam.filter((item) => item.library === 'aboutsecurity').map((item) => item.name))
  const external = localEntries.filter((entry) => entry.source === 'aboutsecurity')
    .filter((entry) => !externalSeen.has(entry.key.slice('aboutsecurity:'.length))
      && !externalSeen.has(nativeAboutSecurityName(entry.key)))
    .map((entry) => ({
      name: entry.key.slice('aboutsecurity:'.length),
      description: entry.description,
      whenToUse: '',
      provider: 'AboutSecurity', source: 'wgpsec/AboutSecurity', dir: entry.file,
      library: 'aboutsecurity', fromPlugin: false,
      modelInvocable: true, userInvocable: true, hostListed: false,
      availability: 'available', problems: [], needs_user: [],
    }))
  // Keep community pack entries in the existing redteam library without claiming
  // native registration. Names are namespaced so they cannot shadow bundled skills.
  const nativeNames = new Set(redteam.filter((item) => item.library === 'redteam').map((item) => item.name))
  const community = localEntries.filter((entry) => entry.communitySource)
    .map((entry) => ({
      name: entry.key.slice('redteam:'.length),
      description: entry.description, whenToUse: '',
      provider: ['hack-skills', 'yak-skills'].includes(entry.communitySource) ? 'Yaklang' : 'Community',
      source: (['hack-skills', 'yak-skills'].includes(entry.communitySource) ? 'yaklang/' : 'community/') + entry.communitySource,
      dir: entry.file,
      library: 'redteam', fromPlugin: false,
      modelInvocable: true, userInvocable: true, hostListed: false,
      availability: 'available', problems: [], needs_user: [],
    }))
    .filter((entry) => !nativeNames.has(entry.name))
  const seen = new Set(redteam.filter((item) => item.library === 'official').map((item) => item.name))
  const official = officialCatalogItems().filter((item) => !seen.has(item.name))
  const items = redteam.concat(external, community, official)
  return Object.assign({}, payload, {
    items,
    total: items.length,
    libraries: {
      redteam: items.filter((item) => item.library === 'redteam').length,
      aboutsecurity: items.filter((item) => item.library === 'aboutsecurity').length,
      official: items.filter((item) => item.library === 'official').length,
    },
  })
}
/** 目录比较要规范化：注册表给的是 `/a/b/skills`，URL 拼出来可能带结尾斜杠。 */
const sameDir = (a, b) => {
  if (a === null || b === null) return false
  try {
    const left = existsSync(a) ? realpathSync(a) : resolve(a)
    const right = existsSync(b) ? realpathSync(b) : resolve(b)
    return left === right
  } catch {
    try { return resolve(a) === resolve(b) } catch { return false }
  }
}

/** Cordis 插件名。 */
export const name = 'dsh-purge-redteam-ui'

/**
 * 硬依赖只留资产库 + HTTP。
 * skills / agentPresets 在桌面端时常序更晚或名称不同；写成硬依赖会导致整条
 * `/redteam/api` 挂不上，界面里技能库/知识库/SQLite 全部读不到。
 */
export const inject = ['redteam', 'webServer']

/** 请求体上限（资产导入可能较大）。 */
const MAX_BODY_BYTES = 8 * 1024 * 1024

/* ------------------------------------------------------------------ 版本与更新 */

/** 运行 shell 命令，带超时；返回 `{ code, stdout, stderr, timedOut }`。 */
function run(command, args, options = {}) {
  return new Promise((resolvePromise) => {
    let child
    try {
      /* ⚠️ 三个都踩过：
         · env 必须显式传 process.env —— spawn 默认给的是空环境，空 PATH 下
           npm/pnpm 会直接 `spawn npm ENOENT`（版本检查永远失败）；
         · cwd 必须是**真实存在**的目录 —— 传一个不存在的路径同样是 ENOENT
           （报错长得像"命令找不到"，很容易误判）；
         · Windows 上 npm/npx/pnpm/yarn 都是 .cmd 批处理，Node 的 spawn 不走
           shell 时直接找不到可执行文件 —— 必须 `shell: true`（或补 .cmd 后缀）
           才能解析 PATHEXT，不然红队面板「检测新版本」永远 code=-1。 */
      const cwd = typeof options.cwd === 'string' && options.cwd !== '' && existsSync(options.cwd) ? options.cwd : undefined
      const isWin = process.platform === 'win32'
      const needsShim = isWin && /^(npm|npx|pnpm|pnpx|yarn)$/i.test(command)
      child = spawn(needsShim ? `${command}.cmd` : command, args, {
        cwd,
        env: options.env || process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: needsShim,
        windowsHide: isWin,
      })
    } catch (error) {
      resolvePromise({ code: -1, stdout: '', stderr: error && error.message ? error.message : String(error) })
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const CHILD_IO_CAP = 1 << 20 // 子进程 stdout/stderr 各 1MB 上限,防失控子进程 OOM 宿主
    const done = (value) => { if (!settled) { settled = true; resolvePromise(value) } }
    const cleanupPipes = () => {
      try { child.stdout.removeAllListeners(); child.stderr.removeAllListeners() } catch { /* ignore */ }
      try { child.stdout.destroy(); child.stderr.destroy() } catch { /* ignore */ }
    }
    // kill 子孙:child.kill 只杀直接子,孙子(npm → node → tool)活着。Windows 用 taskkill /T 杀树,
    // POSIX 兜底 SIGKILL + 尝试 process group kill。
    const killTree = () => {
      try { child.kill('SIGKILL') } catch { /* ignore */ }
      try {
        if (process.platform === 'win32' && child.pid) {
          execFileSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], {
            stdio: 'ignore', windowsHide: true, timeout: 2000,
          })
        } else if (child.pid) {
          try { process.kill(-child.pid, 'SIGKILL') } catch { /* 不是 group leader,忽略 */ }
        }
      } catch { /* taskkill 失败也无所谓,child.kill 已先触发 */ }
    }
    const timer = setTimeout(() => {
      killTree()
      cleanupPipes()
      done({ code: -1, stdout: stdout, stderr: stderr, timedOut: true })
    }, Math.max(Number(options.timeoutMs) || 30000, 1000))
    child.stdout.on('data', (c) => {
      if (settled) return
      if (stdout.length + c.length > CHILD_IO_CAP) {
        killTree()
        clearTimeout(timer); cleanupPipes()
        done({ code: -1, stdout, stderr, oversize: 'stdout' }); return
      }
      stdout += c.toString('utf8')
    })
    child.stderr.on('data', (c) => {
      if (settled) return
      if (stderr.length + c.length > CHILD_IO_CAP) {
        killTree()
        clearTimeout(timer); cleanupPipes()
        done({ code: -1, stdout, stderr, oversize: 'stderr' }); return
      }
      stderr += c.toString('utf8')
    })
    child.on('error', (error) => {
      clearTimeout(timer); cleanupPipes()
      done({ code: -1, stdout: stdout, stderr: String((error && error.message) || error) })
    })
    child.on('close', (code) => {
      clearTimeout(timer); cleanupPipes()
      done({ code: code === null ? -1 : code, stdout: stdout, stderr: stderr })
    })
  })
}

/** 本插件包身份（由 store 壳读取 package.json 后挂上；读不到则报"未知版本"）。 */
function pluginIdentity(ctx) {
  const store = ctx.redteam
  const info = store && store.plugin ? store.plugin : null
  return {
    name: (info && info.name) || 'dsh-purge',
    version: (info && info.version) || null,
    description: (info && info.description) || '',
    homepage: (info && info.homepage) || null,
  }
}

/**
 * profile 目录：DSH 的 `ctx.baseUrl` 就是它（loader.internal.import(name, profileDir) 的 base）。
 * ⚠️ `ctx.baseUrl` 实际是 `file:///...` URL —— 直接当路径传给 join/existsSync 会把
 *    `node_modules` 拼到 URL 后面，`updatePreflight` 把 `devLinked` 永久判成 true，
 *    之后面板的「更新」按钮永远灰着。必须 fileURLToPath 转回系统路径。
 */
function profileDirOf(ctx) {
  try {
    const raw = ctx && typeof ctx.baseUrl === 'string' ? ctx.baseUrl : ''
    if (raw) return raw.startsWith('file://') ? fileURLToPath(raw) : raw
  } catch { /* 忽略：转换失败走兜底路径 */ }
  return join(dshHomeOf(), 'profiles', 'web')
}

/**
 * 环境适配 op：面板 EnvTab 读写 `$DSH_HOME/redteam/config.json`。
 * @returns JSON 结果，或 undefined 表示不是这个 op。
 */
async function handlePlatformOp(store, request) {
  const op = request && request.op
  const root = store?.root || redteamRoot()
  const settings = handlePlatformSettingsOp(root, request || {})
  if (settings !== undefined) {
    return settings.ok && settings.config ? { ...settings, taskProfiles: listTaskToolProfiles() } : settings
  }
  if (op !== 'platformEnvAdaptStatus' && op !== 'platformEnvAdaptSkip'
    && op !== 'platformToolProbe' && op !== 'platformTaskPlan' && op !== 'environmentTaskPlan'
    && op !== 'environmentList' && op !== 'environmentDiagnose' && op !== 'capabilityProbe'
    && op !== 'environmentDiscover' && op !== 'wslToolProbe'
    && op !== 'kaliVmInspect' && op !== 'kaliVmToolProbe'
    && op !== 'dockerToolProbe' && op !== 'environmentCapabilityMatrix' && op !== 'environmentNetworkProbe') {
    return undefined
  }
  // EnvAdaptSendGate 轮询就绪 / 「暂不配置」；缺分支时前端永远拿不到 ready。
  if (op === 'platformEnvAdaptStatus') return Object.assign({ ok: true }, envAdaptStatus(root))
  if (op === 'platformEnvAdaptSkip') {
    return Object.assign({ ok: true }, markEnvAdaptSkip(root, request.skip === undefined ? true : !!request.skip))
  }
  const observe = (run, onFresh) => observeEnvironmentConfig(root, request.expectedRevision, run, onFresh)
  const observedProbe = (run) => observe(run, (result) => rememberEnvironmentProbe(root, result))
  if (op === 'environmentList') return listEnvironments({ root })
  if (op === 'environmentDiscover') return observe(diagnoseEnvironmentTopology)
  if (op === 'environmentCapabilityMatrix') return observe(environmentCapabilityMatrix)
  if (op === 'environmentNetworkProbe') {
    const result = await probeEnvironmentNetwork(request.kind)
    return { ...result, scope: 'host_network', checkedAt: new Date().toISOString() }
  }
  if (op === 'kaliVmInspect') return observe(async scope => ({
    environmentId: 'ssh:kali-vm', ...await inspectKaliVm(scope),
  }))
  if (op === 'kaliVmToolProbe') return observedProbe(scope => probeKaliVmTool(request.id, scope))
  if (op === 'wslToolProbe') return observedProbe(scope => probeWslTool(request.distro, request.id, scope))
  if (op === 'dockerToolProbe') return observedProbe(scope => probeDockerTool(request.containerId, request.id, scope))
  if (op === 'environmentDiagnose') return observe(diagnoseLocalEnvironment)
  if (op === 'capabilityProbe') return observedProbe(scope => probeLocalCapability(request.id, scope))
  if (op === 'platformToolProbe') {
    return observe(async scope => ({ ...await probeInstalledTool(request.id, scope), environmentId: 'local' }),
      (result) => rememberEnvironmentProbe(root, {
        ...result, toolId: request.id, status: result.status === 'runnable' ? 'probe_verified' : result.status,
      }))
  }
  if (op === 'platformTaskPlan') return planTaskTools(String(request.task || ''), { root })
  if (op === 'environmentTaskPlan') return planObservedEnvironmentTask(String(request.task || ''), {
    root, preferredEnvironmentId: request.preferredEnvironmentId,
  })
}

/** 读 profile 的 package.json（依赖声明 + dsh.profile.bundles）。 */
function readProfilePackage(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  } catch { return null }
}

/** 包管理器：profile 里有 pnpm-lock / pnpm-workspace 就用 pnpm，否则 npm。 */
function packageManagerOf(dir) {
  if (existsSync(join(dir, 'pnpm-lock.yaml')) || existsSync(join(dir, 'pnpm-workspace.yaml'))) return 'pnpm'
  return 'npm'
}

/**
 * 更新前置检查：装的是不是发布版（profile 里能不能解析到这个包名）、
 * 有没有智能体正在跑（更新要重启 dsh web，会把它们打断）。
 */
async function updatePreflight(ctx, readStatus) {
  const dir = profileDirOf(ctx)
  const pkg = pluginIdentity(ctx)
  const profilePkg = readProfilePackage(dir)
  const deps = (profilePkg && profilePkg.dependencies) || {}
  const declared = typeof deps[pkg.name] === 'string' ? deps[pkg.name] : null
  const installedDir = join(dir, 'node_modules', pkg.name)
  const blockers = []
  const notes = []

  /* ① 开发态（源码软链）：profile 里没有这个包名 → 不能用包管理器更新 */
  const devLinked = declared === null && !existsSync(join(installedDir, 'package.json'))
  if (devLinked) {
    blockers.push("This is a **development install** (the profile dependencies do not list " + pkg.name + " and it is source-symlinked or mounted manually), so package-manager updates do not apply.")
    notes.push("For a development install, upgrade in this repository: `git pull && npm run build:client`, then restart DeepSeek Harness.")
  }

  /* ② 与智能体页面共用只读状态；升级重启会打断已确认的运行任务。 */
  let running = []
  try {
    const status = await readStatus()
    running = status.running.map(row => ({ session: row.parent, label: row.label }))
    if (status.used > 0) {
      blockers.push("There are " + status.used + " agent(s) running (" + running.map(r => r.label).join(', ') + "): updating restarts the current host and will interrupt them. Wait for them to finish.")
    }
    if (!status.available) notes.push("Agent activity could not be fully verified; check active sessions before restarting.")
  } catch {
    notes.push("Agent activity could not be read; check active sessions before restarting.")
  }
  return { dir, declared, packageManager: packageManagerOf(dir), devLinked, running, blockers, notes }
}

/** 从 package.json 的 homepage/repository 里扒 `owner/repo`；没有就返回默认仓库。 */
function githubRepoOf(homepage) {
  const m = String(homepage || '').match(/github\.com[/:]+([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?(?:[/#?].*)?$/i)
  if (m) return `${m[1]}/${m[2]}`
  return 'YuJunZhiXue/dsh-purge'
}

/** 直连实现：简陋 JSON 抓取（10 秒超时，30xx 不自动跳转——api.github.com 不会跳）。 */
function fetchJsonDirect(url) {
  return new Promise((resolveP) => {
    try {
      const req = httpsRequest(url, {
        method: 'GET',
        headers: {
          'user-agent': 'dsh-purge-updater',
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
        },
      }, (res) => {
        if (res.statusCode !== 200) {
          res.resume()
          resolveP({ ok: false, error: `HTTP ${res.statusCode}` })
          return
        }
        let body = ''
        const BODY_CAP = 1 << 20 // 1MB:github tags/releases JSON 一般几 KB~几十 KB,1MB 够用也足够防 OOM
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          if (body.length + chunk.length > BODY_CAP) {
            try { res.destroy(new Error('body too large')) } catch { /* 忽略 */ }
            resolveP({ ok: false, error: 'response body too large' })
            return
          }
          body += chunk
        })
        res.on('end', () => {
          try { resolveP({ ok: true, data: JSON.parse(body) }) }
          catch { resolveP({ ok: false, error: 'JSON parse error' }) }
        })
      })
      // req.setTimeout 要 socket 分配后才生效,DNS 查询阶段卡死不触发。外加 setTimeout 兜底。
      const extTimer = setTimeout(() => {
        try { req.destroy(new Error('timeout')) } catch { /* 忽略 */ }
        resolveP({ ok: false, error: 'timeout' })
      }, 12000)
      req.setTimeout(10000, () => { try { req.destroy(new Error('timeout')) } catch { /* 忽略 */ } })
      req.on('error', (e) => { clearTimeout(extTimer); resolveP({ ok: false, error: String(e && e.message || e) }) })
      req.on('close', () => clearTimeout(extTimer))
      req.end()
    } catch (e) {
      resolveP({ ok: false, error: String(e && e.message || e) })
    }
  })
}

/** 走代理由的 JSON 抓取：池里没有可用出口时退回直连，行为与旧版一致。 */
async function fetchJsonFromGithub(url, proxyRoot = redteamRoot()) {
  try {
    const response = await requestWithProxyPool(proxyRoot, url, {
      method: 'GET',
      timeout: 10000,
      headers: {
        'user-agent': 'dsh-purge-updater',
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
      },
    })
    if (response && response.statusCode !== 200) return { ok: false, error: 'HTTP ' + response.statusCode }
    try { return { ok: true, data: JSON.parse(response && response.body ? response.body : '') } }
    catch { return { ok: false, error: 'JSON parse error' } }
  } catch {
    return fetchJsonDirect(url)
  }
}

/** Compare the running installation with its declared release tag, not moving master.
 * Untagged builds fall back to master only when the requested tag is absent (HTTP 404).
 * This checks selected key files, not every file in the package. */
async function installedSourceStatus(pkg, proxyRoot) {
  const repo = githubRepoOf(pkg.homepage)
  const installedAt = fileURLToPath(new URL('../../', import.meta.url))
  const getTree = (ref) => fetchJsonFromGithub(
    'https://api.github.com/repos/' + repo + '/git/trees/' + encodeURIComponent(ref) + '?recursive=1', proxyRoot)
  let reference = sourceReference(pkg.version)
  let response = await getTree(reference)
  let fallbackFrom = null
  if (reference !== 'master' && !response.ok && response.error === 'HTTP 404') {
    fallbackFrom = reference
    reference = 'master'
    response = await getTree(reference)
  }
  if (!response.ok || !Array.isArray(response.data?.tree)) {
    return { state: 'unknown', installedAt, repo, reference, ...(fallbackFrom ? { fallbackFrom } : {}),
      error: response.error || 'GitHub tree unavailable' }
  }
  return {
    ...compareInstalledSources(installedAt, response.data.tree),
    installedAt, repo, reference, ...(fallbackFrom ? { fallbackFrom } : {}),
  }
}

/** 预发布版本名识别：`-beta`/`-rc`/`-pre` 之类不算 stable。 */
function isPrereleaseName(name) {
  return /[-._](?:alpha|beta|rc|pre|preview|dev|snapshot|test)(?:[-._\d]|$)/i.test(String(name || ''))
}

/** GitHub Tags 兜底：dsh-purge 不发到 npm，`npm view` 必定 404。只回落稳定 tag。 */
async function checkLatestFromGithub(homepage, proxyRoot = redteamRoot()) {
  const repo = githubRepoOf(homepage)
  const r = await fetchJsonFromGithub(`https://api.github.com/repos/${repo}/tags?per_page=50`, proxyRoot)
  if (!r.ok || !Array.isArray(r.data)) return { ok: false, error: r.error || "GitHub tags unavailable" }
  let latest = null
  for (const row of r.data) {
    const name = String(row && row.name || '').trim()
    if (!/^v?\d+\.\d+\.\d+/.test(name)) continue
    const ver = name.replace(/^v/, '')
    /* 预发布 tag（1.2.0-beta.1、2.0.0-rc1）如果 core 号比 stable 大，直接取它会把
       没正式发出去的版本当「最新」—— 复用 update.js 的 latestStableVersion 口径，
       跳过。 */
    if (isPrereleaseName(ver)) continue
    if (!latest || versionLess(latest, ver)) latest = ver
  }
  if (!latest) return { ok: false, error: "No recognizable stable release tag on GitHub" }
  return { ok: true, latest, registry: 'github' }
}

/** 到 npm registry 查最新版本（走包管理器，避免自带网络栈）。dsh-purge 不在 npm → 直接走 GitHub。 */
async function checkLatest(ctx, dir, name, proxyRoot = redteamRoot()) {
  const pkg = pluginIdentity(ctx)
  const pm = packageManagerOf(dir)
  const args = ['view', name, 'version', '--json']
  const r = await run(pm, args, { cwd: dir, timeoutMs: 60000 })
  if (r.code === 0) {
    const raw = String(r.stdout || '').trim().replace(/^"|"$/g, '')
    const latest = raw.split('\n').map((x) => x.trim().replace(/^"|"$/g, '')).filter(Boolean).pop() || null
    if (latest) return { ok: true, latest, registry: pm }
  }
  /* npm 兜底失败（最常见是 404——dsh-purge 根本没发到 npmjs，上游 issue #93）或 Windows
     未配 PATH 的 ENOENT，都走 GitHub Tags：这是本仓库的权威版本源。 */
  const gh = await checkLatestFromGithub(pkg.homepage, proxyRoot)
  if (gh.ok) return gh
  const stderr = stripAnsiControls(String(r.stderr || r.stdout || '')).trim().slice(0, 400)
  return { ok: false, error: `Failed to query the latest version (${pm} view: ${stderr || 'code ' + r.code}; github: ${gh.error})` }
}


/**
 * 重启脚本：等旧进程退出 + 端口释放，再按同样的参数把 dsh web 拉起来。
 *
 * 生成的是一个**自包含的 node 脚本**（不是 shell 脚本），它做三件事：
 *   ① 等旧 pid 退出（最多 60 秒）；
 *   ② 等端口不再被监听（最多 30 秒，用 net 探测，不依赖 ss/lsof）；
 *   ③ spawn(command, ARGS_ARRAY) 以 argv 数组拉起新进程。
 *
 * 为什么不用 shell：原实现把命令与参数拼成 shell 串，需要一套手写引号转义
 * （单引号里套单引号、双引号再转义），任何一处漏掉就是命令注入 ——
 * 而这段脚本正是"由程序生成、以用户身份执行"的，最不该有注入面。
 * argv 数组交给 spawn 之后 shell 完全不参与，转义问题从根上消失。
 *
 * @param pid - 当前进程 pid（等它退出）。
 * @param port - dsh web 端口（等它释放）。
 * @param command - 可执行文件（通常是 process.argv[0]）。
 * @param args - 参数数组（process.argv.slice(1)）。
 * @param logPath - 日志文件路径（追加写）。
 * @param cwd - 新进程的工作目录。
 * @returns 脚本正文。
 */
function restartScript(pid, port, command, args, logPath, cwd) {
  const payload = {
    oldPid: Number(pid),
    port: Number(port) || 0,
    command: String(command),
    args: args.map((a) => String(a)),
    log: String(logPath),
    cwd: String(cwd),
  }
  return [
    '#!/usr/bin/env node',
    '/* 由 RedTeam 控制台的「自动更新」生成：等旧 dsh web 退出后，按原 argv 把它重新拉起。',
    '   参数以数组形式传给 spawn —— shell 不参与，因此不存在引号转义与命令注入问题。 */',
    "'use strict'",
    'const { spawn } = require("node:child_process")',
    'const { appendFileSync, mkdirSync } = require("node:fs")',
    'const { connect } = require("node:net")',
    'const { dirname } = require("node:path")',
    'const CFG = ' + JSON.stringify(payload, null, 2),
    '',
    'const log = (msg) => {',
    '  const line = "[" + new Date().toISOString() + "] " + msg + "\\n"',
    '  try { mkdirSync(dirname(CFG.log), { recursive: true }); appendFileSync(CFG.log, line) } catch (e) { /* 日志写不进去不该影响重启 */ }',
    '}',
    '',
    'const sleep = (ms) => new Promise((r) => setTimeout(r, ms))',
    '',
    '/** 旧进程还在吗（kill -0 的等价物）。 */',
    'const alive = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return false } }',
    '',
    '/** 端口还有人在听吗（不依赖 ss/lsof）。 */',
    'const portBusy = (port) => new Promise((resolve) => {',
    '  if (!port) { resolve(false); return }',
    '  const sock = connect({ host: "127.0.0.1", port: port })',
    '  let done = false',
    '  const finish = (busy) => { if (!done) { done = true; try { sock.destroy() } catch (e) {} resolve(busy) } }',
    '  sock.setTimeout(800)',
    '  sock.on("connect", () => finish(true))',
    '  sock.on("timeout", () => finish(false))',
    '  sock.on("error", () => finish(false))',
    '})',
    '',
    'async function main() {',
    '  log("等待旧进程 pid=" + CFG.oldPid + " 退出…")',
    '  for (let i = 0; i < 60; i += 1) {',
    '    if (!alive(CFG.oldPid)) break',
    '    await sleep(1000)',
    '  }',
    '  for (let i = 0; i < 30; i += 1) {',
    '    if (!(await portBusy(CFG.port))) break',
    '    await sleep(1000)',
    '  }',
    '  log("启动：" + CFG.command + " " + CFG.args.join(" "))',
    '  const child = spawn(CFG.command, CFG.args, {',
    '    cwd: CFG.cwd,',
    '    detached: true,',
    '    stdio: ["ignore", "ignore", "ignore"],',
    '    env: process.env,',
    '  })',
    '  child.unref()',
    '  log("已拉起新进程 pid=" + child.pid)',
    '}',
    '',
    'main().catch((error) => { log("重启失败：" + (error && error.message ? error.message : String(error))) })',
    '',
  ].join('\n')
}

/** 应用更新：装新版本 + 生成重启脚本 + 让当前进程退出。 */
async function applyUpdate(ctx, dir, name, targetVersion) {
  const pm = packageManagerOf(dir)
  const spec = targetVersion ? name + '@' + targetVersion : name
  const args = pm === 'pnpm' ? ['add', spec] : ['install', spec, '--save']
  const r = await run(pm, args, { cwd: dir, timeoutMs: 300000 })
  if (r.code !== 0) {
    return { ok: false, error: "Install failed (" + pm + ' ' + args.join(' ') + '): ' + String(r.stderr || r.stdout || '').trim().slice(0, 1200) }
  }
  /* 重启：拿当前进程的启动命令原样再来一遍 */
  const argv = process.argv.slice()
  const command = argv[0]
  const rest = argv.slice(1)
  const port = (() => {
    try { return String(ctx.webServer.port) } catch { return '3080' }
  })()
  const root = (() => {
    try { return ctx.redteam.root } catch { return join(process.env.DSH_HOME || '.', 'redteam') }
  })()
  mkdirSync(root, { recursive: true })
  const logPath = join(root, 'update.log')
  const scriptPath = join(root, 'restart-dsh-web.sh')
  writeFileSync(scriptPath, restartScript(process.pid, port, command, rest, logPath, process.cwd()), { encoding: 'utf8', mode: 0o755 })
  const child = spawn(process.execPath, [scriptPath], { detached: true, stdio: 'ignore' })
  child.unref()
  /* 给浏览器留出收到响应的窗口，然后退出 —— 新进程由脚本按原命令行拉起 */
  setTimeout(() => { process.exit(0) }, 1200).unref()
  return {
    ok: true, installed: spec, packageManager: pm,
    restart: { script: scriptPath, log: logPath, port, command: [command].concat(rest).join(' '), pid: process.pid },
  }
}


/** 读取完整请求体；超过上限即中断。 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const done = (fn, arg) => { if (!settled) { settled = true; fn(arg) } }
    req.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        // destroy 带 Error → socket 立即 RST,client 不会继续发,端对端收尾。
        const err = new Error('request body too large')
        done(reject, err)
        try { req.destroy(err) } catch { /* 忽略 */ }
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => done(resolve, Buffer.concat(chunks).toString('utf8')))
    req.on('error', (err) => done(reject, err))
  })
}

/** 技能可用性缓存：`{ at, scope, byName: Map }`；30 秒内复用。 */
let skillAvailabilityCache = null
const SKILL_AVAILABILITY_TTL_MS = 30000

/**
 * 安全取 Cordis 服务：未 inject 时 ctx.get / 点属性都会抛，不能让它冒泡成 400。
 */
function softService(ctx, name) {
  if (!ctx) return undefined
  try {
    if (typeof ctx.get === 'function') return ctx.get(name)
  } catch { /* not injected */ }
  try {
    return ctx[name]
  } catch { /* proxy throw */ }
  return undefined
}

/* Inject optional Cordis services separately: they may come up after UI. */
const injectedSkillServices = new WeakMap()
function connectSkillServices(ctx) {
  if (!ctx || typeof ctx.inject !== 'function') return
  for (const name of ['skills', 'agentPresets']) {
    try {
      ctx.inject([name], (scope) => {
        const service = scope && scope[name]
        if (!service) return
        let state = injectedSkillServices.get(ctx)
        if (!state) { state = {}; injectedSkillServices.set(ctx, state) }
        state[name] = service
        if (typeof scope.effect === 'function') scope.effect(() => () => {
          if (state[name] === service) delete state[name]
        })
      })
    } catch (error) {
      ctx.logger?.debug?.('Skill service %s unavailable: %s', name, error?.message || String(error))
    }
  }
}
function hostSkillService(ctx, name) {
  return injectedSkillServices.get(ctx)?.[name] || softService(ctx, name)
}

/**
 * 逐个技能的可用性（读正文 → 共享判定模块）。
 * @param skillsSvc - 已取得的 skills 服务（可为 null）。
 * @param list - `skills.list()` 的返回（SkillSummary[]）。
 * @param scope - 当前作用域。
 * @param force - true 时跳过快取缓存。
 */
async function skillAvailabilityOf(skillsSvc, list, scope, force) {
  const now = Date.now()
  // scope 签名加入 cache key:切预设时 scope 变,老 cache 可能对应错误的技能可用性快照。
  const scopeSig = scope == null ? '' : String(scope)
  if (!force && skillAvailabilityCache !== null
    && now - skillAvailabilityCache.at < SKILL_AVAILABILITY_TTL_MS
    && skillAvailabilityCache.size === list.length
    && skillAvailabilityCache.scope === scopeSig) {
    return { at: skillAvailabilityCache.at, cached: true, byName: skillAvailabilityCache.byName }
  }
  const rootsWith = new Map()
  for (const x of list) {
    const dir = x.resourceBase && x.resourceBase.kind === 'directory' ? x.resourceBase.path : null
    if (dir === null) continue
    if (!rootsWith.has(x.name)) rootsWith.set(x.name, [])
    if (!rootsWith.get(x.name).includes(dir)) rootsWith.get(x.name).push(dir)
  }
  const byName = new Map()
  for (const summary of list) {
    let def
    try {
      def = skillsSvc && typeof skillsSvc.get === 'function'
        ? await skillsSvc.get(summary.name, { scope })
        : undefined
    } catch { def = undefined }
    const path = def && typeof def.path === 'string'
      ? def.path
      : (summary.resourceBase && summary.resourceBase.kind === 'directory' ? summary.resourceBase.path : null)
    const root = summary.resourceBase && summary.resourceBase.kind === 'directory' ? summary.resourceBase.path : null
    const verdict = checkSkill({ name: summary.name, content: def && def.content, path, root },
      { env: mergeConfigEnv(process.env, loadPlatformConfig(redteamRoot())), sameNameIn: rootsWith.get(summary.name) || [] })
    byName.set(summary.name, verdict)
  }
  skillAvailabilityCache = { at: now, scope: scope == null ? '' : String(scope), size: list.length, byName }
  return { at: now, cached: false, byName }
}

/**
 * 技能目录：桌面端默认读本包 `skills/redteam/*.md`；
 * 仅当 skills + agentPresets 都可用时才走原生注册表。
 */
export async function handleSkillOp(ctx, request) {
  if (request.op !== 'skillCatalog' && request.op !== 'skillRead') return undefined
  if (request.op === 'skillRead' && request.library === 'redteam' && String(request.name || '').startsWith('community/')) {
    const key = 'redteam:' + request.name
    const entry = listLocalSkills().find((skill) => skill.key === key && skill.communitySource)
    if (!entry) return { ok: false, error: 'Community skill not found: ' + String(request.name || '') }
    const item = readLocalSkill(entry.key, { maxChars: 100000 })
    return { ok: true, ...item, name: request.name, description: entry.description, whenToUse: '',
      provider: ['hack-skills', 'yak-skills'].includes(entry.communitySource) ? 'Yaklang' : 'Community',
      source: (['hack-skills', 'yak-skills'].includes(entry.communitySource) ? 'yaklang/' : 'community/') + entry.communitySource,
      library: 'redteam', path: null }
  }
  if (request.op === 'skillRead' && request.library === 'aboutsecurity') {
    const name = String(request.name || '')
    const entry = listLocalSkills().find((skill) => skill.source === 'aboutsecurity'
      && (skill.key === 'aboutsecurity:' + name || nativeAboutSecurityName(skill.key) === name))
    if (!entry) return { ok: false, error: 'AboutSecurity skill not found: ' + name }
    const item = readLocalSkill(entry.key, { maxChars: 100000 })
    return { ok: true, ...item, description: '', whenToUse: '', provider: 'AboutSecurity',
      source: 'wgpsec/AboutSecurity', library: 'aboutsecurity', path: null }
  }

  /* 桌面端绝不能让 "without inject" 冒泡：一律 softService + 文件兜底。 */
  const skillsSvc = hostSkillService(ctx, 'skills')
  const presetsSvc = hostSkillService(ctx, 'agentPresets')

  let scope = null
  let registryReady = false
  if (skillsSvc && typeof skillsSvc.list === 'function' && presetsSvc) {
    const standing = presetsSvc.standingKeyFor
    if (typeof standing === 'function') {
      try {
        scope = await standing.call(presetsSvc, 'redteam')
        registryReady = scope != null
      } catch {
        registryReady = false
      }
    }
  }

  if (!registryReady) {
    /* 分清"服务没来"和"服务来了但不提供 standingKeyFor"：DSH 0.2.2 的 agentPresets 属于后者，
       以前一律报成"尚未获取服务"，把面板误导成配置问题。 */
    const api = presetScopeApi(presetsSvc)
    const state = !skillsSvc || typeof skillsSvc.list !== 'function' ? 'service-unavailable'
      : api === 'missing' ? 'preset-unavailable'
        : api === 'agent-scope' ? 'panel-no-agent'
          : api === 'unknown-api' ? 'preset-scope-api-missing'
            : 'scope-unavailable'
    return markLocalSkillCatalog(withBothLibraries(handleSkillOpFromPluginDir(request)), state)
  }

  if (request.op === 'skillCatalog') {
    let list = []
    try {
      list = await skillsSvc.list({ scope })
    } catch {
      return markLocalSkillCatalog(withBothLibraries(handleSkillOpFromPluginDir(request)), 'list-failed')
    }
    if (!Array.isArray(list) || list.length === 0) {
      return markLocalSkillCatalog(withBothLibraries(handleSkillOpFromPluginDir(request)), 'empty')
    }
    const redteamList = list.filter((s) => skillLibraryOf(s) !== 'official')
    if (redteamList.length === 0) {
      const local = handleSkillOpFromPluginDir(request)
      if (!local || local.ok === false) return local
      const official = list.map((s) => ({
        name: s.name, description: s.description, whenToUse: s.whenToUse || '',
        provider: s.provider, source: s.source,
        dir: s.resourceBase?.kind === 'directory' ? s.resourceBase.path : null,
        modelInvocable: s.invocation ? s.invocation.modelInvocable !== false : true,
        userInvocable: s.invocation ? s.invocation.userInvocable !== false : true,
        fromPlugin: false, library: 'official', hostListed: true, availability: 'listed',
        problems: [], needs_user: [],
      }))
      return markLocalSkillCatalog(withBothLibraries({ ...local, items: local.items.concat(official) }), 'no-redteam')
    }
    const availability = await skillAvailabilityOf(skillsSvc, redteamList, scope, request.refresh === true)
    const pluginDir = resolvePluginSkillsDir()
    const bySource = new Map()
    const byDir = new Map()
    const items = list.map((s) => {
      const dir = s.resourceBase && s.resourceBase.kind === 'directory' ? s.resourceBase.path : null
      const name = dir === null ? "(not filesystem-sourced)" : dir
      byDir.set(name, (byDir.get(name) || 0) + 1)
      bySource.set(s.source, (bySource.get(s.source) || 0) + 1)
      const library = skillLibraryOf(s) || 'redteam'
      const avail = availability.byName.get(s.name)
      return {
        name: s.name,
        description: s.description,
        whenToUse: s.whenToUse || '',
        provider: s.provider,
        source: s.source,
        dir: dir,
        modelInvocable: s.invocation ? s.invocation.modelInvocable !== false : true,
        userInvocable: s.invocation ? s.invocation.userInvocable !== false : true,
        fromPlugin: sameDir(dir, pluginDir),
        library,
        availability: library === 'official' ? 'listed' : (avail ? avail.status : 'unknown'),
        problems: library === 'official' ? [] : (avail ? avail.problems : ["Not checked"]),
        needs_user: library === 'official' ? [] : (avail ? avail.needs_user : []),
      }
    })
    // Keep bundled skills visible if only an external native provider is listed.
    const local = handleSkillOpFromPluginDir({ op: 'skillCatalog' })
    if (local && local.ok && Array.isArray(local.items)) {
      const known = new Set(items.filter((x) => x.library === 'redteam').map((x) => x.name))
      for (const item of local.items) {
        if (item.library !== 'redteam' || known.has(item.name)) continue
        items.push(item)
        known.add(item.name)
      }
    }
    const availSummary = summarizeSkills(Array.from(availability.byName.values()))
    return markNativeSkillCatalog(withBothLibraries({
      ok: true,
      total: items.length,
      fromPlugin: items.filter((x) => x.fromPlugin).length,
      availability: {
        summary: availSummary,
        checked_at: availability.at,
        cached: availability.cached,
        broken: Array.from(availability.byName.values()).filter((x) => x.status === 'broken')
          .map((x) => ({ name: x.name, problems: x.problems, needs_user: x.needs_user })),
        note: "Availability = the skill file exists and its body can be loaded. Missing tools, keys, and VPS placeholders are recorded as gaps and do not mark the whole skill unavailable.",
      },
      bySource: Array.from(bySource, ([k, n]) => ({ key: k, n })).sort((a, b) => b.n - a.n),
      byDir: Array.from(byDir, ([k, n]) => ({ key: k, n })).sort((a, b) => b.n - a.n),
      note: "Red team skills and official skills are separate. Tool-path checks apply only to red team skills; official skills live in $DSH_HOME/skills and are invoked by the host per task.",
      items,
    }), list.map((s) => ({ name: s.name, library: skillLibraryOf(s) || 'redteam' })))
  }
  if (request.library === 'official') return readOfficialSkill(request.name)
  if (typeof request.name !== 'string' || request.name.length === 0) {
    return { ok: false, error: 'name required' }
  }
  try {
    const skill = await skillsSvc.get(request.name, { scope })
    if (skill !== undefined) {
      const localSource = listLocalSkills().find((entry) => entry.source === 'redteam'
        && entry.name === skill.name && entry.sourceMeta)
      return {
        ok: true,
        name: skill.name,
        description: skill.description,
        whenToUse: skill.whenToUse || '',
        provider: skill.provider,
        source: skill.source,
        ...(localSource ? { sourceMeta: localSource.sourceMeta } : {}),
        path: skill.path || null,
        content: skill.content || '',
      }
    }
  } catch { /* fall through */ }
  return handleSkillOpFromPluginDir(request)
}

/** 从本包 skills/redteam 目录拼一份技能目录，并做真实可用性检查（不依赖宿主 skills 注入）。 */
function handleSkillOpFromPluginDir(request) {
  const dir = resolvePluginSkillsDir() || PLUGIN_SKILLS_DIR
  if (!dir || !existsSync(dir)) {
    return { ok: false, error: "The bundled skills/redteam directory does not exist, and the host skills service is unavailable" }
  }
  const files = readdirSync(dir).filter((f) => f.endsWith('.md'))
  const parseMeta = (text) => {
    const out = { description: '', whenToUse: '' }
    const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
    if (!m) {
      const first = String(text || '').split(/\r?\n/).find((l) => l.trim()) || ''
      out.description = first.replace(/^#\s*/, '').trim()
      return out
    }
    for (const line of m[1].split(/\r?\n/)) {
      const kv = /^(\w+)\s*:\s*(.*)$/.exec(line)
      if (!kv) continue
      if (kv[1] === 'description') out.description = kv[2].trim().replace(/^['"]|['"]$/g, '')
      if (kv[1] === 'when_to_use' || kv[1] === 'whenToUse') out.whenToUse = kv[2].trim().replace(/^['"]|['"]$/g, '')
    }
    return out
  }
  /* 环境变量：进程 + 平台 config.json（空字段不覆盖） */
  const cfg = loadPlatformConfig(redteamRoot())
  const checkEnv = mergeConfigEnv(process.env, cfg)

  if (request.op === 'skillCatalog') {
    const byName = new Map()
    const items = files.map((file) => {
      const name = file.replace(/\.md$/i, '')
      const path = join(dir, file)
      let description = ''
      let whenToUse = ''
      let content = ''
      try {
        content = readFileSync(path, 'utf8')
        const meta = parseMeta(content)
        description = meta.description
        whenToUse = meta.whenToUse
      } catch { /* ignore */ }
      const verdict = checkSkill(
        { name, content, path, root: dir },
        { env: checkEnv },
      )
      byName.set(name, verdict)
      return {
        name,
        description,
        whenToUse,
        provider: 'dsh-purge',
        source: 'plugin',
        dir,
        modelInvocable: true,
        userInvocable: true,
        fromPlugin: true,
        library: 'redteam',
        availability: verdict.status,
        problems: verdict.problems,
        needs_user: verdict.needs_user,
      }
    }).sort((a, b) => a.name.localeCompare(b.name))
    const availSummary = summarizeSkills(Array.from(byName.values()))
    return withBothLibraries({
      ok: true,
      total: items.length,
      fromPlugin: items.length,
      availability: {
        summary: availSummary,
        checked_at: Date.now(),
        cached: false,
        broken: Array.from(byName.values()).filter((x) => x.status === 'broken')
          .map((x) => ({ name: x.name, problems: x.problems, needs_user: x.needs_user })),
        note: "Self-check against this package's skill files (including the Env adapt config.json). Tool paths, keys, and VPS placeholders are recorded only as gaps and do not mark the whole skill unavailable.",
      },
      bySource: [{ key: 'plugin', n: items.length }],
      byDir: [{ key: dir, n: items.length }],
      note: "The bundled skills/redteam has " + items.length + " skill(s); availability was checked against their bodies and this machine's config.",
      items,
    })
  }
  if (request.library === 'official') return readOfficialSkill(request.name)
  if (typeof request.name !== 'string' || request.name.length === 0) {
    return { ok: false, error: 'name required' }
  }
  const file = join(dir, request.name.endsWith('.md') ? request.name : (request.name + '.md'))
  if (!existsSync(file)) return { ok: false, error: 'skill not found: ' + request.name }
  let content = ''
  try { content = readFileSync(file, 'utf8') } catch (error) {
    return { ok: false, error: error && error.message ? error.message : String(error) }
  }
  const meta = parseMeta(content)
  return {
    ok: true,
    name: request.name.replace(/\.md$/i, ''),
    description: meta.description,
    whenToUse: meta.whenToUse,
    provider: 'dsh-purge',
    source: 'plugin',
    path: file,
    content,
  }
}

/** Explicit user-initiated AboutSecurity install/update/remove; status is always read-only. */
export function handleAboutSecurityOp(request) {
  if (!['aboutSecurityStatus', 'aboutSecurityInstall', 'aboutSecurityUpdate', 'aboutSecurityRemove'].includes(request.op)) return undefined
  if (request.op === 'aboutSecurityStatus') return aboutSecurityStatus()
  if (request.op === 'aboutSecurityRemove') {
    /* 卸载不可撤销：面板要二次确认后带 confirm:true 才放行。 */
    const status = aboutSecurityStatus()
    if (request.confirm !== true) return { ...status, ok: false, error: '卸载需要显式确认（confirm:true）' }
    return { ...status, ...removeAboutSecurity() }
  }
  return startAboutSecurity({ update: request.op === 'aboutSecurityUpdate' })
}

/** Community skill pack operations share the same local bridge and checkout policy as CLI. */
export function handleCommunitySkillOp(request) {
  if (!['communitySkillStatus', 'communitySkillInstall', 'communitySkillUpdate', 'communitySkillRemove', 'communitySkillPreview'].includes(request.op)) return undefined
  if (request.op === 'communitySkillStatus') return communitySkillStatus()
  if (request.op === 'communitySkillPreview') return previewCommunityUpdate({ pack: request.pack })
  if (request.op === 'communitySkillRemove') {
    if (request.confirm !== true) return { ok: false, error: '卸载需要二次确认' }
    return removeCommunitySkillPack({ pack: request.pack })
  }
  return startCommunitySkillPack({ pack: request.pack, update: request.op === 'communitySkillUpdate' })
}

/**
 * 智能体并发状态（「智能体」页签用）：直接读 subagents 注册表里"真正在跑"的子会话。
 * 与工具层的 `redteam_agent_slot` 同一套口径，但这里只读不占位。
 * @param ctx - 插件上下文。
 * @param request - `{ op: 'agentsStatus' }`。
 * @returns JSON 结果，或 undefined 表示不是这个 op。
 */
export async function handleAgentsOp(ctx, request, readStatus = () => collectAgentStatus(ctx)) {
  if (request.op !== 'agentsStatus' && request.op !== 'setAgentsMax') return undefined
  if (request.op === 'setAgentsMax') {
    const root = (() => { try { return ctx.redteam?.root } catch { return undefined } })()
    if (typeof root !== 'string' || !root.trim()) {
      return { ok: false, error: '缺少资产库根目录，无法保存并发设置' }
    }
    if (!Number.isSafeInteger(request.max) || request.max < 1) {
      return { ok: false, error: '并发数量必须是正整数' }
    }
    const next = saveMaxAgents(root, request.max)
    return {
      ok: true, max: next, source: 'settings', limit: MAX_AGENTS_LIMIT,
      note: '已保存并发数量设置，新任务立即使用该数值；无需重启宿主。',
    }
  }
  const status = await readStatus()
  const root = ctx.redteam?.root
  if (typeof root === 'string' && root) {
    for (const row of status.per_root ?? []) {
      if (typeof row.owner === 'string') reservationBook.useHandoffDirectory(row.owner, root)
    }
  }
  return withReservationUsage(status)
}

/** The durable task board reads the real registry without changing task state. */
export async function handleWorkItemReview(store, request, readStatus) {
  if (request.op === 'workItemGet' && request.include_registry === true) {
    const initial = dispatch(store, request)
    if (!initial?.ok || initial.item?.status !== 'running') return initial
    let status
    if (!initial.item.assignment?.host_end_at) {
      try { status = await readStatus() } catch { /* Keep the activity unknown. */ }
    }
    // The host read can yield while a report or rebind changes the task. Never
    // apply that read to a newer run. An exact end may have arrived meanwhile.
    const current = dispatch(store, request)
    if (!current?.ok || current.item?.status !== 'running') return current
    const a = initial.item.assignment
    const b = current.item.assignment
    const matches = a && b && a.id === b.id && a.session_id === b.session_id && a.run_id === b.run_id
      && initial.item.revision === current.item.revision
    const reviewed = reconcileWorkItemRegistry({ items: [current.item] }, matches ? status : undefined)
    return { ...current, item: reviewed.items[0] }
  }
  if (request.op !== 'workItemReview') return undefined
  const listing = dispatch(store, { ...request, op: 'workItemList' })
  if (!listing?.ok) return listing
  if (!listing.items.some(item => item.status === 'running')) {
    return { ...listing, registry: { available: false, partial: false, source: 'not-needed',
      note: 'No running assignments on this page require a live registry comparison.' } }
  }
  let status
  try { status = await readStatus() } catch (error) {
    status = { ok: false, available: false, error: error?.message || String(error) }
  }
  return reconcileWorkItemRegistry(listing, status)
}

/**
 * 版本与更新类 op（面板右上角的「版本 + 自动更新」用）。
 * 不碰资产库，直接操作 profile 与 npm/pnpm；全部在 host 侧执行。
 * @param ctx - 插件上下文。
 * @param request - `{ op: 'version' | 'updateCheck' | 'updateApply', target? }`。
 * @returns JSON 结果，或 undefined 表示不是更新类 op。
 */
async function handleUpdateOp(ctx, request, readStatus = () => collectAgentStatus(ctx)) {
  if (!['version', 'updateCheck', 'updateApply', 'sourceStatus'].includes(request.op)) return undefined
  const pkg = pluginIdentity(ctx)
  const proxyRoot = (() => { try { return ctx.redteam.root } catch { return redteamRoot() } })()
  if (request.op === 'sourceStatus') return { ok: true, source: await installedSourceStatus(pkg, proxyRoot) }
  const pre = await updatePreflight(ctx, readStatus)
  const source = request.op === 'updateApply' ? null : await installedSourceStatus(pkg, proxyRoot)
  if (request.op === 'version') {
    const check = pre.devLinked ? null : await checkLatest(ctx, pre.dir, pkg.name, proxyRoot)
    return {
      ok: true,
      plugin: pkg,
      install: {
        mode: pre.devLinked ? 'dev' : 'package',
        dir: pre.dir,
        declared: pre.declared,
        packageManager: pre.packageManager,
      },
      latest: check && check.ok ? check.latest : null,
      source,
      updateAvailable: check && check.ok && pkg.version ? versionLess(pkg.version, check.latest) : false,
      /* 本地版本比 registry 还新：本机跑的是尚未发布的开发版本。
         不区分这一种，"检查更新"会一直显示"已是最新"，把"这个版本根本没发出去"藏起来。 */
      localAhead: check && check.ok && pkg.version ? versionLess(check.latest, pkg.version) : false,
      check_error: check && check.ok === false ? check.error : undefined,
      blockers: pre.blockers,
      notes: pre.notes,
      running_agents: pre.running,
    }
  }
  if (request.op === 'updateCheck') {
    const check = await checkLatest(ctx, pre.dir, pkg.name, proxyRoot)
    if (check.ok !== true) return {
      ok: true, current: pkg.version, latest: null, source, check_error: check.error,
      updateAvailable: false, install: { mode: pre.devLinked ? 'dev' : 'package', dir: pre.dir },
      blockers: pre.blockers, notes: pre.notes,
    }
    const localAhead = pkg.version ? versionLess(check.latest, pkg.version) : false
    return {
      ok: true, current: pkg.version, latest: check.latest, source,
      updateAvailable: pkg.version ? versionLess(pkg.version, check.latest) : true,
      localAhead,
      install: { mode: pre.devLinked ? 'dev' : 'package', dir: pre.dir, packageManager: pre.packageManager },
      blockers: pre.blockers,
      notes: pre.notes.concat(localAhead
        ? ["The local version (" + pkg.version + ") is newer than the latest on npm (" + check.latest + "): "
           + "this is an unreleased development build, so package-manager updates do not apply (to roll back, specify a version explicitly)."]
        : []),
      running_agents: pre.running,
    }
  }
  /* updateApply */
  /* 私有构建：整包覆盖会把本地补丁（obedience / target-scrub / 空 net-scope / maintenance / 代理池接线）全抹掉，
     而且装完还会自动重启宿主。这里直接拒绝，改法写进提示里，由人决定怎么合。 */
  if (/-wxcvm(?:[.+-]|$)/i.test(String(pkg.version || ''))) {
    return {
      ok: false,
      privateBuild: true,
      current: pkg.version,
      error: 'This install is a private build (' + pkg.version + '): a wholesale update would overwrite the local patches.'
        + ' Update by cherry-picking upstream commits instead: git -C ' + pre.dir
        + ' log --oneline v1.1.92..origin/master  then git cherry-pick <sha>.',
    }
  }
  if (pre.blockers.length > 0) {
    return { ok: false, error: "Cannot update now: " + pre.blockers.join(' '), blockers: pre.blockers, notes: pre.notes }
  }
  /* target 会被原样拼进 `npm install <target>`：不校验就等于把"装任意包并重启进程"
     暴露给浏览器侧输入。只接受纯 semver（可带 v 前缀），其余一律拒绝并说清原因。 */
  const rawTarget = typeof request.target === 'string' ? request.target.trim() : ''
  if (rawTarget !== '' && !/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(rawTarget)) {
    return {
      ok: false,
      current: pkg.version,
      error: "updateApply target must be a plain version number (e.g. 0.11.0); got " + JSON.stringify(rawTarget)
        + ". Package names, paths, URLs, and npm flags are not accepted — the value is passed to the package manager verbatim, which would let a remote page choose what gets installed.",
    }
  }
  const result = await applyUpdate(ctx, pre.dir, pkg.name, rawTarget || null)
  if (result.ok !== true) return Object.assign({ current: pkg.version }, result)
  return Object.assign({ current: pkg.version, latest: request.target || null }, result, {
    note: "Installed. Restarting the current host (the page disconnects for a few seconds; refresh after the restart to see the new version). Restart log: " + result.restart.log,
  })
}

/**
 * @param ctx - 插件上下文（已保证 redteam / webServer / skills / agentPresets 可用）。
 */
/** 模板库保鲜窗口（小时）：超过就标 stale，只提示，不阻断开工。 */
const INTEL_TEMPLATE_TTL_HOURS = 168
const TEMPLATE_MANUAL_HINT = '本插件不代下 nuclei 模板；请用 nuclei 自己的更新方式'

/**
 * nuclei 模板库状态：目录、yaml 个数、最近一次更新时间与年龄。
 * 只读，不下载——本插件不代下模板，刷新时如实说「跳过」。
 */
function resolveIntelTemplatesDir(config, root) {
  const raw = config && typeof config.nucleiTemplatesDir === 'string' ? config.nucleiTemplatesDir.trim() : ''
  if (raw) return resolve(raw)
  const found = nucleiTemplatesDirOf(config || {}, root)
  if (found) return found
  for (const candidate of [join(toolkitDirOf(config || {}, root), 'nuclei-templates'), join(homedir(), 'nuclei-templates')]) {
    if (candidate && existsSync(candidate)) return resolve(candidate)
  }
  return ''
}

function intelTemplatesStatus(config, root = redteamRoot()) {
  const dir = resolveIntelTemplatesDir(config, root)
  const out = { dir: dir || null, count: 0, age_hours: null, stale: true, owned: Boolean(config && config.nucleiTemplatesDir) }
  if (!dir) { out.last_error = '未配置模板目录'; return out }
  if (!existsSync(dir)) { out.last_error = '目录不存在'; return out }
  const files = []
  const walk = (at, depth) => {
    for (const name of readdirSync(at)) {
      const full = join(at, name)
      let stat = null
      try { stat = statSync(full) } catch { continue }
      if (stat.isDirectory()) { if (depth > 0) walk(full, depth - 1); continue }
      if (/\.ya?ml$/i.test(name)) files.push(stat.mtimeMs)
    }
  }
  try { walk(dir, 2) } catch (error) { out.last_error = String((error && error.message) || error); return out }
  out.count = files.length
  if (files.length) {
    out.age_hours = Math.round(((Date.now() - Math.max(...files)) / 3600000) * 10) / 10
    out.stale = out.age_hours > INTEL_TEMPLATE_TTL_HOURS
  }
  return out
}

/** 去掉 Go/nuclei 日志里的 ANSI 颜色控制符，界面不该出现 [1;31mFTL[0m 这类转义。 */
function stripAnsiControls(text) {
  return String(text == null ? '' : text).replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\u001b\][^\u0007]*(\u0007|\u001b\\)/g, '')
}

/** 从 nuclei 日志里挑出可读的一行：优先最后一条 FTL/ERR/WRN/FATAL，去掉级别前缀与颜色码。 */
function readableUpdaterError(log, fallback) {
  const lines = stripAnsiControls(log).split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  // nuclei 的彩色日志形如 ESC[1;31mFTL ESC[0m 文本（有时带方括号），去掉颜色码后级别前缀没有括号。
  const level = /^(?:\[(FTL|ERR|WRN|FATAL)\]|(FTL|ERR|WRN|FATAL)\b)\s*:?\s*/i
  const picked = [...lines].reverse().find((line) => level.test(line)) || lines[lines.length - 1] || fallback || ''
  return picked.replace(level, '').trim()
}

/** 本地 nuclei 的 -update-templates 在部分 Windows 主机上会死在初始化阶段（临时目录 mkdir Access denied）。
 *  模板目录本身是 git 检出时，退回 `git pull --ff-only`（同样是本机已装工具，不代下模板）；
 *  两条路都失败时把两条原因如实带回去，前端只显示可读文本。 */
function gitPullTemplates(templateDir, env, timeoutMs) {
  return new Promise((resolve) => {
    if (!templateDir || !existsSync(join(templateDir, '.git'))) { resolve(null); return }
    let child
    try {
      child = spawn('git', ['-C', templateDir, 'pull', '--ff-only'], {
        shell: false, windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) { resolve({ ok: false, reason: String(error?.message || error).slice(0, 160) }); return }
    let done = false
    let log = ''
    const finish = (result) => { if (!done) { done = true; clearTimeout(timer); resolve(result) } }
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* already exited */ }
      finish({ ok: false, reason: 'git pull 超时（' + Math.round(timeoutMs / 1000) + ' 秒）' })
    }, timeoutMs)
    if (typeof timer.unref === 'function') timer.unref()
    const append = (chunk) => { log = (log + String(chunk)).slice(-800) }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    child.on('error', (error) => finish({ ok: false, reason: String(error?.message || error).slice(0, 160) }))
    child.on('close', (code) => {
      if (code === 0) finish({ ok: true })
      else finish({ ok: false, reason: readableUpdaterError(log, 'git exit ' + code).slice(0, 200) })
    })
  })
}

/** Run the locally installed nuclei updater; never download templates ourselves. */
function updateNucleiTemplates(config, root, templateDir, timeoutMs = 120000) {
  return new Promise((resolve) => {
    const tool = resolveTool('nuclei', { root, config: config || {} })
    const env = mergeConfigEnv(process.env, config || {})
    const fallbackToGit = async (primaryReason) => {
      const git = await gitPullTemplates(templateDir, env, timeoutMs)
      if (git && git.ok) { resolve({ action: 'refreshed', via: 'git' }); return }
      const reasons = [primaryReason, git && git.reason ? 'git pull 也失败：' + git.reason : ''].filter(Boolean)
      resolve({ action: 'failed', reason: reasons.join('；').slice(0, 320) })
    }
    if (!tool.path) {
      fallbackToGit(TEMPLATE_MANUAL_HINT + '（未找到 nuclei 可执行文件）')
      return
    }
    const args = ['-update-templates', '-silent']
    if (templateDir) {
      try { mkdirSync(templateDir, { recursive: true }) } catch { /* updater reports the real error */ }
      args.push('-update-template-dir', templateDir)
    }
    let child
    try {
      child = spawn(tool.path, args, {
        shell: false, windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      fallbackToGit(error?.code === 'ENOENT' ? TEMPLATE_MANUAL_HINT
        : String(error?.message || error).slice(0, 160))
      return
    }
    let done = false
    let log = ''
    const finish = (result) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(result)
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* already exited */ }
      finish({ action: 'failed', reason: 'nuclei 模板更新超时（' + Math.round(timeoutMs / 1000) + ' 秒）' })
    }, timeoutMs)
    if (typeof timer.unref === 'function') timer.unref()
    const append = (chunk) => { log = (log + String(chunk)).slice(-800) }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    child.on('error', (error) => finish(error?.code === 'ENOENT'
      ? { action: 'skipped', reason: TEMPLATE_MANUAL_HINT }
      : { action: 'failed', reason: String(error?.message || error).slice(0, 160) }))
    child.on('close', (code) => {
      if (code === 0) { finish({ action: 'refreshed' }); return }
      if (done) return
      const reason = readableUpdaterError(log, 'nuclei exit ' + code).slice(0, 200)
      done = true
      clearTimeout(timer)
      fallbackToGit(reason)
    })
  })
}

const templateRefreshes = new Map()

/** `intelStatus` 只读、`intelRefresh` 才动；两者都返回同一形状，前端不用分叉。 */
async function intelReport(store, request, refresh) {
  const root = (store && store.root) || redteamRoot()
  let config = {}
  try { config = loadPlatformConfig(root) || {} } catch { config = {} }
  let templates = intelTemplatesStatus(config, root)
  let kev = { available: false }
  try {
    const status = await handleKevCatalog(root, { op: 'kevCatalogStatus' })
    kev = {
      available: Boolean(status && status.available),
      count: (status && status.count) || 0,
      stale: Boolean(status && status.stale),
      age_hours: status && status.age_hours !== undefined ? status.age_hours : null,
      note: (status && status.note) || '',
    }
  } catch (error) { kev = { available: false, last_error: String((error && error.message) || error) } }
  if (!refresh) return { ok: true, templates, kev }
  const force = request && request.force === true
  const actions = { templates: { action: 'fresh' }, kev: { action: 'skipped', reason: '未请求' } }
  try {
    if (!force && templates.stale === false) actions.templates = { action: 'fresh' }
    else {
      const key = resolve(root)
      let pending = templateRefreshes.get(key)
      if (!pending) {
        pending = updateNucleiTemplates(config, root, templates.dir)
          .finally(() => { templateRefreshes.delete(key) })
        templateRefreshes.set(key, pending)
      }
      actions.templates = await pending
    }
  } catch (error) { actions.templates = { action: 'failed', reason: String((error && error.message) || error) } }
  try {
    const result = await handleKevCatalog(root, { op: 'kevCatalogRefresh', force }, refreshKev)
    actions.kev = { action: (result && result.action) || 'refreshed', count: (result && result.count) || 0, reason: (result && result.reason) || '' }
  } catch (error) { actions.kev = { action: 'failed', reason: String((error && error.message) || error) } }
  /* Re-read both statuses after actions so the panel shows fresh counts and ages. */
  try { templates = intelTemplatesStatus(loadPlatformConfig(root) || {}, root) } catch { /* keep previous */ }
  try {
    const latest = await handleKevCatalog(root, { op: 'kevCatalogStatus' })
    kev = {
      available: Boolean(latest && latest.available), count: (latest && latest.count) || 0,
      stale: Boolean(latest && latest.stale),
      age_hours: latest && latest.age_hours !== undefined ? latest.age_hours : null,
      note: (latest && latest.note) || '',
    }
  } catch { /* keep previous */ }
  return { ok: true, templates, kev, actions }
}

const kevCatalogRefreshes = new Map()

export async function handleKevCatalog(root, request, refresh = refreshKev) {
  const status = kevStatus(root)
  if (request.op === 'kevCatalogStatus') return status
  if (request.force !== true && status.available && !status.stale) return { ...status, action: 'fresh' }
  const existing = kevCatalogRefreshes.get(root)
  if (existing) return existing
  const pending = refresh(root).finally(() => { kevCatalogRefreshes.delete(root) })
  kevCatalogRefreshes.set(root, pending)
  return pending
}

export function apply(ctx) {
  const store = ctx.redteam

  /* DSH 原生 Skills 服务是可选的；旧宿主继续通过红队工具检索技能。 */
  try { connectNativeAboutSecurity(ctx) }
  catch (error) { ctx.logger?.warn?.('AboutSecurity native provider unavailable: %s', error?.message || String(error)) }
  connectSkillServices(ctx)
  const readAgentStatus = bindAgentStatus(ctx)

  /* 把可选的池启动连接挂上，但不装全局代理拦截器：池自己限周期，进度写面板可轮询。 */
  try {
    const proxyRoot = store && store.root ? store.root : redteamRoot()
    if (!ctx.__dshpProxyPoolAutoConnectStarted) {
      ctx.__dshpProxyPoolAutoConnectStarted = true
      void proxyPoolAutoConnect(proxyRoot).catch(() => {})
    }
    if (!ctx.__dshpProxyPoolDisposeRegistered) {
      ctx.effect(() => () => {
        try { void disposeProxyPool(proxyRoot) } catch { /* 卸载清理不得阻塞 */ }
        delete ctx.__dshpProxyPoolAutoConnectStarted
        delete ctx.__dshpProxyPoolDisposeRegistered
      })
      ctx.__dshpProxyPoolDisposeRegistered = true
    }
  } catch { /* 启动连通性不得阻塞插件注册 */ }

  /* 红队会话发送后的硬兜底：环境未就绪则 reject 首步，避免直接开干 */
  try {
    if (!ctx.__dshpEnvAdaptPreStep) {
      ctx.__dshpEnvAdaptPreStep = true
      const root = store && store.root ? store.root : redteamRoot()
      const hook = async (payload, next) => {
        try {
          const agent = payload && payload.agent
          const header = agent && agent.session && agent.session.header
          const preset = header && header.agentPreset
          if (preset === 'redteam') {
            const turn = Number(payload && payload.turn) || 0
            const step = Number(payload && payload.step) || 0
            if (turn <= 1 && step <= 1) {
              const status = envAdaptStatus(root)
              if (!status.ready) {
                return {
                  kind: 'reject',
                  reason: status.message
                    || "Environment not adapted: open dsh-purge → Env adapt to configure the tools, or confirm Skip for now before sending.",
                  messages: [],
                }
              }
            }
          }
        } catch { /* 门禁异常不阻断 */ }
        return next()
      }
      // ctx.effect 包起来 → plugin dispose 时自动解绑 hook,avoids 事件处理器残留触发已卸载代码。
      // installed flag 防重复注册(cordis 允许同一 handler 重复注册,会多次触发)。
      ctx.effect(() => {
        let installed = false
        let disposer = null
        const install = () => {
          if (installed) return
          try {
            disposer = ctx.on('agent/pre-step', hook, { global: true, prepend: true })
            installed = true
          } catch { /* ignore */ }
        }
        install()
        queueMicrotask(install)
        const timer = setTimeout(install, 800)
        return () => {
          clearTimeout(timer)
          try { if (typeof disposer === 'function') disposer() } catch { /* ignore */ }
          delete ctx.__dshpEnvAdaptPreStep
        }
      })
    }
  } catch { /* ignore */ }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/redteam/api',
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'POST only' })
        return
      }
      const bridgeAuth = authorizeBridgeRequest(req)
      if (!bridgeAuth.ok) {
        sendJson(res, bridgeAuth.status, { ok: false, error: bridgeAuth.error })
        return
      }
      // A native CLI with a valid remote token need not send a browser Origin.
      // Browser cross-origin requests still fail the Origin/Host check.
      const originOk = allowedBridgeOrigin(req)
        || (bridgeAuth.tokenAuthenticated === true && req.headers.origin === undefined)
      if (!originOk) {
        sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' })
        return
      }
      try {
        const raw = await readBody(req)
        const request = raw.trim() ? JSON.parse(raw) : {}
        if (request.op === 'kevCatalogStatus' || request.op === 'kevCatalogRefresh') {
          sendJson(res, 200, await handleKevCatalog(store?.root || redteamRoot(), request))
          return
        }
        /* 情报保鲜：模板库年龄 + KEV 状态；刷新只动我们自己能刷的那一半。 */
        if (request.op === 'intelStatus' || request.op === 'intelRefresh') {
          sendJson(res, 200, await intelReport(store, request, request.op === 'intelRefresh'))
          return
        }
        if (request.op === 'sessionBindingOptions') {
          sendJson(res, 200, targetBindingOptions(store, request.sessionId))
          return
        }
        /* 会话关系图只读绑定表：整张表一次给出，前端自己按靶标过滤。 */
        if (request.op === 'sessionBindings') {
          sendJson(res, 200, sessionBindingsView(store))
          return
        }
        if (['knowledgeSemanticStatus', 'knowledgeSemanticIndex', 'knowledgeSemanticSearch'].includes(request.op)) {
          sendJson(res, 200, await semanticKnowledgeRequest((store && store.root) || redteamRoot(), request))
          return
        }
        if (request.op === 'knowledgeUnifiedSearch' || request.op === 'knowledgeUnifiedGet') {
          sendJson(res, 200, unifiedKnowledgeRequest((store && store.root) || redteamRoot(), request, { home: dshHomeOf() }))
          return
        }
        if (['knowledgeInspect', 'knowledgeInspectStored', 'knowledgeCredentialAudit'].includes(request.op)) {
          sendJson(res, 200, knowledgeRequest((store && store.root) || redteamRoot(), request))
          return
        }
        if (['knowledgeList', 'knowledgeGet', 'knowledgeSave', 'knowledgeDelete', 'knowledgeHistory', 'knowledgeHistoryGet', 'knowledgeRestore', 'knowledgeExport', 'knowledgeImport'].includes(request.op)) {
          sendJson(res, 200, knowledgeRequest((store && store.root) || redteamRoot(), request))
          return
        }
        if (request.op === 'vpsAdminProbe') {
          const access = authorizeAdminProbe(req)
          if (!access.ok) {
            sendJson(res, access.status, { ok: false, error: access.error })
            return
          }
          // The request supplies no route or remote command. Only saved local
          // management preferences are used, and the probe command is fixed.
          sendJson(res, 200, await probeSavedAdminRoute((store && store.root) || redteamRoot()))
          return
        }
        if (request.op === 'guideDoc') {
          sendJson(res, 200, readBundledGuide(request.doc))
          return
        }
        if (request.op === 'serviceConfigReview') {
          sendJson(res, 200, compareServiceConfig(request.expected, request.observed, request.format))
          return
        }
        if (request.op === 'proxyProfileAudit') {
          sendJson(res, 200, auditProxyProfile(request.text))
          return
        }
        if (request.op === 'privacyDisplayStatus') {
          sendJson(res, 200, privacyDisplayStatus((store && store.root) || redteamRoot()))
          return
        }
        if (request.op === 'networkPrivacySnapshot') {
          sendJson(res, 200, collectNetworkPrivacy())
          return
        }
        if (request.op === 'storageAclAudit') {
          // Only inspect the host-selected Purge workspace, not a path supplied
          // by the browser. No apply or detail flags cross this bridge.
          sendJson(res, 200, await inspectStorageAcl((store && store.root) || redteamRoot()))
          return
        }
        if (request.op === 'privacyPosture') {
          const state = await dispatchAsync(store, request)
          if (state && state.ok !== false) {
            const bridge = bridgePrivacyPosture(req, process.env, ctx.webServer?.port)
            state.bridge = bridge
            state.storageAudit = { available: process.platform === 'win32' }
            const active = store.activeEngagementId()
            // Report only aggregate counts and authentication results. No
            // decrypted value, ciphertext or key is returned to the client.
            state.vault = active
              ? { engagement: active, ...store.secretVaultStatus(active, { verify: true }) }
              : { engagement: null, enabled: store.secretVault.enabled, credential: null, webshell: null }
            state.protected = [...(state.protected || []), {
              id: 'bridge-remote-auth',
              label: bridge.remoteTokenConfigured ? '远程桥接已配置访问令牌' : '远程桥接在未配置令牌时默认拒绝',
              detail: '此状态只适用于 Purge 的 /redteam/api，不等于整个 DSH Web 服务已认证。',
            }, {
              id: 'bridge-local-auth',
              label: bridge.localTokenRequired ? '本机接口也要求访问令牌' : '本机桌面接口保留兼容访问',
              detail: '由 DSH_PURGE_REQUIRE_LOCAL_TOKEN 控制；同源校验仍独立生效。',
            }]
            // A listener's real bind can be read from the owning Node HTTP
            // server. It does not establish public reachability or proxy scope.
            if (bridge.listenerScope !== 'not_inspected') {
              const bind = bridge.boundAddress.includes(':')
                ? `[${bridge.boundAddress}]:${bridge.boundPort}`
                : `${bridge.boundAddress}:${bridge.boundPort}`
              const observation = {
                id: 'bridge-listener-bind',
                label: bridge.listenerScope === 'loopback_bound' ? 'DSH HTTP 服务绑定本机回环接口'
                  : bridge.listenerScope === 'all_interfaces' ? 'DSH HTTP 服务绑定所有网络接口'
                    : 'DSH HTTP 服务绑定指定网络接口',
                detail: `本进程实际监听：${bind}。仅代表当前 HTTP 服务的绑定地址；不代表反向代理、Docker 或公网可达性。`,
              }
              if (bridge.listenerScope === 'loopback_bound') state.protected.push(observation)
              else state.limitations = [...(state.limitations || []), observation]
            }
            state.limitations = [...(state.limitations || []), {
              id: 'bridge-public-reachability',
              label: bridge.listenerScope === 'not_inspected'
                ? 'DSH 监听与公网可达性未测试' : 'DSH 公网可达性未测试',
              detail: '本页不扫描外部网络；Docker 端口发布、反向代理、IPv6、防火墙和 VPS 安全组仍需检查。当前请求来源可能经过代理。',
            }]
          }
          sendJson(res, 200, state)
          return
        }
        const proxyResult = await handleProxyOp((store && store.root) || redteamRoot(), request)
        if (proxyResult !== undefined) {
          sendJson(res, 200, await proxyResult)
          return
        }
        const antiForensicsResult = await handleAntiForensicsOp(request)
        if (antiForensicsResult !== undefined) {
          sendJson(res, 200, antiForensicsResult)
          return
        }
        const platformResult = await handlePlatformOp(store, request)
        if (platformResult !== undefined) {
          sendJson(res, 200, platformResult)
          return
        }
        const agentsResult = await handleAgentsOp(ctx, request, readAgentStatus)
        if (agentsResult !== undefined) {
          sendJson(res, 200, agentsResult)
          return
        }
        const workReview = await handleWorkItemReview(store, request, readAgentStatus)
        if (workReview !== undefined) {
          sendJson(res, 200, workReview)
          return
        }
        const updateResult = await handleUpdateOp(ctx, request, readAgentStatus)
        if (updateResult !== undefined) {
          sendJson(res, 200, updateResult)
          return
        }
        const externalResult = handleAboutSecurityOp(request)
        if (externalResult !== undefined) {
          sendJson(res, 200, externalResult)
          return
        }
        const communityResult = handleCommunitySkillOp(request)
        if (communityResult !== undefined) {
          sendJson(res, 200, communityResult)
          return
        }
        let skillResult
        try {
          skillResult = await handleSkillOp(ctx, request)
        } catch (skillErr) {
          /* 桌面端 inject 缺失时绝不 400：直接文件兜底 */
          if (request && (request.op === 'skillCatalog' || request.op === 'skillRead')) {
            skillResult = request.op === 'skillCatalog'
              ? markLocalSkillCatalog(withBothLibraries(handleSkillOpFromPluginDir(request)), 'unavailable')
              : handleSkillOpFromPluginDir(request)
            if (!skillResult || skillResult.ok === false) {
              skillResult = {
                ok: false,
                error: "Skill read failed: " + (skillErr && skillErr.message ? skillErr.message : String(skillErr)),
              }
            }
          } else {
            throw skillErr
          }
        }
        sendJson(res, 200, skillResult === undefined ? await dispatchAsync(store, request) : skillResult)
      } catch (error) {
        sendJson(res, 400, { ok: false, error: error && error.message ? error.message : String(error) })
      }
    },
  }))
}
