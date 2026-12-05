/**
 * 红队平台适配配置（插件内，无 .ps1）
 *
 * 落盘：`$DSH_HOME/redteam/config.json`
 * 用途：
 *   · Windows / 非 Kali 机器上，由用户填写工具绝对路径或搜索目录；
 *   · preflight / 技能可用性 / nuclei 模板目录 统一走这里；
 *   · 不往官方 `$DSH_HOME/skills` 写任何东西。
 *
 * 借鉴 Z3r0：系统配置集中、可在 UI 里改（FOFA / 路径类），而不是只靠 shell 引导。
 */
import { randomUUID } from 'node:crypto'
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs'
import { homedir, platform as osPlatform } from 'node:os'
import { delimiter, isAbsolute, join, resolve, sep } from 'node:path'
import { atomicWriteFileSync } from './atomic-write.js'
import { INTEL_SOURCES, normalizeIntelSources } from './intel-sources.js'
import { findArtexTool } from '../artex-integration.js'
import { normalizeKaliVm, validateKaliVm } from './ssh-kali-config.js'
import { normalizeVpsConfig, validateVpsConfig, vpsLegacyEnvironment } from './vps-config.js'
import { normalizeAdminRoute, validateAdminRoute } from './vps-admin-config.js'

/** 配置文件路径。 */
export function configPathOf(root) {
  return join(root || redteamRoot(), 'config.json')
}

export function redteamRoot() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'redteam')
}

/** 默认工具箱目录。 */
export function defaultToolkitDir(root) {
  return join(root || redteamRoot(), 'toolkit')
}

/**
 * 内置工具清单：id → 可能的可执行名（含 Windows .exe）。
 * 用户可在 config.tools[id] 填绝对路径覆盖；也可在 binDirs 里放整包工具目录。
 */
export const TOOL_CATALOG = [
  { id: 'nmap', label: 'Nmap', group: 'scan', probeArgs: ['--version'], names: ['nmap.exe', 'nmap'] },
  { id: 'nuclei', label: 'Nuclei', group: 'scan', probeArgs: ['-version'], names: ['nuclei.exe', 'nuclei'] },
  { id: 'masscan', label: 'Masscan', group: 'scan', names: ['masscan.exe', 'masscan'] },
  { id: 'fscan', label: 'fscan', group: 'internal', names: ['fscan.exe', 'fscan'] },
  { id: 'gogo', label: 'gogo', group: 'internal', names: ['gogo.exe', 'gogo'] },
  { id: 'suo5', label: 'suo5', group: 'tunnel', names: ['suo5.exe', 'suo5-windows-amd64.exe', 'suo5-linux-amd64', 'suo5'] },
  { id: 'frpc', label: 'frp client', group: 'tunnel', names: ['frpc.exe', 'frpc'] },
  { id: 'frps', label: 'frp server', group: 'tunnel', names: ['frps.exe', 'frps'] },
  { id: 'chisel', label: 'chisel', group: 'tunnel', names: ['chisel.exe', 'chisel'] },
  { id: 'ffuf', label: 'ffuf', group: 'web', probeArgs: ['-V'], names: ['ffuf.exe', 'ffuf'] },
  /* names 是候选文件名，不是某台机器的绝对路径；Python httpx 不等于 ProjectDiscovery httpx。 */
  { id: 'httpx', label: 'httpx', group: 'recon', probeArgs: ['-version'],
    names: ['httpx-toolkit', 'pd-httpx', 'httpx.exe', 'httpx'], rejectPython: true,
    adapt: [/^httpx-toolkit$/, /^pd-httpx$/, /^httpx$/] },
  { id: 'dnsx', label: 'dnsx', group: 'recon', probeArgs: ['-version'], names: ['dnsx.exe', 'dnsx'] },
  { id: 'subfinder', label: 'subfinder', group: 'recon', probeArgs: ['-version'], names: ['subfinder.exe', 'subfinder'] },
  { id: 'ksubdomain', label: 'ksubdomain', group: 'recon', names: ['ksubdomain.exe', 'ksubdomain'] },
  { id: 'naabu', label: 'naabu', group: 'recon', probeArgs: ['-version'], names: ['naabu.exe', 'naabu'] },
  { id: 'katana', label: 'katana', group: 'web', probeArgs: ['-version'], names: ['katana.exe', 'katana'] },
  // Version-only probes: no target arguments or network scanning.
  // Some tools (notably testssl.sh and smbclient) need Linux/WSL/SSH/Docker runtimes.
  { id: 'feroxbuster', label: 'Feroxbuster', group: 'web',
    probeArgs: ['--version'], names: ['feroxbuster.exe', 'feroxbuster'],
    dependencyNotes: '需要可运行的本机二进制；该版本检查不测试 Web 目标。' },
  { id: 'testssl', label: 'testssl.sh', group: 'scan',
    probeArgs: ['--version'], names: ['testssl.sh'],
    dependencyNotes: 'Bash 脚本；需要 Bash、OpenSSL 与 Unix 基础工具，Windows 可用 WSL/Kali/Docker。' },
  { id: 'smbclient', label: 'Samba smbclient', group: 'internal',
    probeArgs: ['--version'], names: ['smbclient'],
    dependencyNotes: '依赖 Samba 客户端和系统配置；版本命令不建立 SMB 连接。' },
  { id: 'gowitness', label: 'Gowitness', group: 'web',
    probeArgs: ['version'], names: ['gowitness.exe', 'gowitness'],
    dependencyNotes: '网页截图任务还需要浏览器/Chromium；仅版本检测不验证浏览器。' },
  { id: 'netexec', label: 'NetExec (nxc)', group: 'identity',
    probeArgs: ['--version'], names: ['nxc.exe', 'nxc'],
    dependencyNotes: '需要 Python/NetExec 依赖；版本命令不验证协议插件或身份凭据。' },
  { id: 'amass', label: 'OWASP Amass', group: 'recon',
    probeArgs: ['-version'], names: ['amass.exe', 'amass'],
    dependencyNotes: '版本命令不校验外部数据源、API Key 或 DNS 解析能力。' },
  { id: 'impacket', label: 'Impacket', group: 'identity',
    names: ['impacket-secretsdump', 'impacket-secretsdump.exe', 'secretsdump.py', 'impacket'],
    adapt: [/^impacket-secretsdump$/, /^secretsdump\.py$/] },
]

export const DEFAULT_SCAN_PREFERENCES = Object.freeze({
  mode: 'standard',
  timeoutSeconds: 180,
  captureDiagnostics: true,
  maskHistory: false,
  noReverseDns: false,
  maskAssetResults: false,
})

/** Pure UI defaults: never persist external network submission/consent. */
export const DEFAULT_INTEL_SURVEY_PREFERENCES = Object.freeze({
  useSubfinder: false,
  includeShodan: false,
  saveCt: false,
  saveSubdomains: false,
  saveDns: false,
  saveIntel: false,
})
export function normalizeIntelSurveyPreferences(input) {
  const value = input && typeof input === 'object' && !Array.isArray(input) ? input : {}
  return Object.fromEntries(Object.keys(DEFAULT_INTEL_SURVEY_PREFERENCES)
    .map(key => [key, value[key] === true]))
}

export function normalizeScanPreferences(input) {
  const value = input && typeof input === 'object' ? input : {}
  const allowedTimeouts = [30, 60, 120, 180, 300]
  const requested = Number(value.timeoutSeconds)
  return {
    mode: value.mode === 'low-impact' ? 'low-impact' : 'standard',
    timeoutSeconds: allowedTimeouts.includes(requested) ? requested : 180,
    captureDiagnostics: value.captureDiagnostics !== false,
    maskHistory: value.maskHistory === true,
    noReverseDns: value.noReverseDns === true,
    maskAssetResults: value.maskAssetResults === true,
  }
}

// Automatic management is deliberately limited to local display privacy.
const PRIVACY_DISPLAY_KEYS = ['maskHistory', 'maskAssetResults']
export function normalizePrivacyManagement(input) {
  const value = input && typeof input === 'object' ? input : {}
  return {
    mode: value.mode === 'automatic' ? 'automatic' : 'manual',
    locked: PRIVACY_DISPLAY_KEYS.filter(key => Array.isArray(value.locked) && value.locked.includes(key)),
  }
}
export function resolvePrivacyPreferences(preferences, management) {
  const result = normalizeScanPreferences(preferences)
  const policy = normalizePrivacyManagement(management)
  if (policy.mode === 'automatic') {
    for (const key of PRIVACY_DISPLAY_KEYS) if (!policy.locked.includes(key)) result[key] = true
  }
  return result
}

// Store only changed preference names and timestamps, never configuration secrets.
const PRIVACY_CHANGE_KEYS = ['mode', 'locked', ...Object.keys(DEFAULT_SCAN_PREFERENCES).map(key => 'scan.' + key)]
function normalizePrivacyChanges(input) {
  if (!Array.isArray(input)) return []
  return input.filter(item => item && typeof item.at === 'string' && Number.isFinite(Date.parse(item.at))
      && Array.isArray(item.keys))
    .map(item => ({ at: new Date(item.at).toISOString(), keys: PRIVACY_CHANGE_KEYS.filter(key => item.keys.includes(key)) }))
    .filter(item => item.keys.length).slice(0, 5)
}
function privacyChanges(prev, next) {
  const keys = []
  if (prev.privacyManagement.mode !== next.privacyManagement.mode) keys.push('mode')
  if (JSON.stringify(prev.privacyManagement.locked) !== JSON.stringify(next.privacyManagement.locked)) keys.push('locked')
  for (const key of Object.keys(DEFAULT_SCAN_PREFERENCES)) {
    if (prev.scanPreferences[key] !== next.scanPreferences[key]) keys.push('scan.' + key)
  }
  return normalizePrivacyChanges(keys.length
    ? [{ at: next.updated_at, keys }, ...prev.privacyChanges] : prev.privacyChanges)
}

/**
 * Planning preferences are read-only hints for recommendations; choosing a tool
 * does not authorize or run it. Older v1 configs have no planning field.
 */
const PLAN_TASKS = new Set(['domains', 'services', 'web', 'vulns', 'internal', 'identity', 'connectivity'])
export function normalizePlanning(input) {
  const value = input && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const requested = value.preferredToolByTask
  const preferences = requested && typeof requested === 'object' && !Array.isArray(requested)
    ? requested : {}
  const knownTools = new Set(TOOL_CATALOG.map((tool) => tool.id))
  const preferredToolByTask = {}
  for (const [task, id] of Object.entries(preferences)) {
    if (PLAN_TASKS.has(task) && typeof id === 'string' && knownTools.has(id)) {
      preferredToolByTask[task] = id
    }
  }
  return { preferredToolByTask }
}

const EMPTY = () => ({
  version: 2,
  planning: normalizePlanning(),
  /* auto | windows | linux —— auto 跟 Node process.platform */
  platform: 'auto',
  toolkitDir: '',
  nucleiTemplatesDir: '',
  /* 额外搜索目录：用户自己的 Kali 工具包 / 绿色版工具夹 */
  binDirs: [],
  /* id → 绝对路径；空字符串表示未指定 */
  tools: Object.fromEntries(TOOL_CATALOG.map((t) => [t.id, ''])),
  /* Extra tools entered by the user are displayed but never auto-executed. */
  customTools: [],
  /* Optional SSH Kali VM: connection metadata only, never a password or private key. */
  kaliVm: normalizeKaliVm(),
  /* VPS connection profile: host/address family separate from SSH identity. */
  vps: normalizeVpsConfig(),
  vpsAdminRoute: normalizeAdminRoute(),
  scanPreferences: normalizeScanPreferences(),
  privacyManagement: normalizePrivacyManagement(),
  privacyChanges: [],
  intelSources: normalizeIntelSources(),
  intelSurveyPreferences: normalizeIntelSurveyPreferences(),
  env: {
    FOFA_KEY: '',
    CENSYS_ORG_ID: '',
    REDTEAM_VPS_HOST: '',
    REDTEAM_VPS_USER: '',
    REDTEAM_VPS_KEY: '',
  },
  notes: '',
  /* 用户确认「暂不配置工具」后允许正常对话 */
  envAdaptSkip: false,
  /* 用户在环境适配里保存/文件夹分配过一次 */
  envAdaptConfigured: false,
  updated_at: null,
})

function isWinLike(cfg) {
  const p = (cfg && cfg.platform) || 'auto'
  if (p === 'windows') return true
  if (p === 'linux') return false
  return osPlatform() === 'win32'
}

// The revision is an opaque concurrency token, not a digest of credentials.
const PLATFORM_REVISION = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

export class PlatformConfigError extends Error {
  constructor(code, message, configRevision) {
    super(message)
    this.code = code
    if (configRevision !== undefined) this.configRevision = configRevision
  }
}

export function assertPlatformRevision(config, expectedRevision, { writing = false } = {}) {
  if (config.error) {
    const suffix = writing ? '；未写入，请先检查或恢复原配置。' : '；请检查或恢复原配置。'
    throw new PlatformConfigError('config_unavailable', config.error + suffix)
  }
  if (expectedRevision !== undefined && expectedRevision !== config.configRevision) {
    throw new PlatformConfigError('config_conflict', '已保存的配置已改变，请读回最新配置后重试。', config.configRevision)
  }
}

export function loadPlatformConfig(root) {
  const base = EMPTY()
  const file = configPathOf(root)
  try {
    let raw, configRevision
    const fd = openSync(file, 'r')
    try {
      raw = JSON.parse(readFileSync(fd, 'utf8'))
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('Expected a JSON object')
      if (typeof raw.configRevision === 'string' && PLATFORM_REVISION.test(raw.configRevision)) {
        configRevision = raw.configRevision
      } else {
        // Read legacy files without rewriting them. Stat the same open file
        // we read, not an independently replaced path.
        const { ino, size, mtimeNs, ctimeNs } = fstatSync(fd, { bigint: true })
        configRevision = 'legacy:' + [ino, size, mtimeNs, ctimeNs].map(value => value.toString(36)).join(':')
      }
    } finally {
      closeSync(fd)
    }
    const tools = Object.assign({}, base.tools, raw.tools && typeof raw.tools === 'object' ? raw.tools : {})
    const env = Object.assign({}, base.env, raw.env && typeof raw.env === 'object' ? raw.env : {})
    const binDirs = Array.isArray(raw.binDirs)
      ? raw.binDirs.map((x) => String(x || '').trim()).filter(Boolean)
      : []
    return {
      version: Number(raw.version) || 1,
      planning: normalizePlanning(raw.planning),
      platform: ['auto', 'windows', 'linux'].includes(raw.platform) ? raw.platform : 'auto',
      toolkitDir: typeof raw.toolkitDir === 'string' ? raw.toolkitDir.trim() : '',
      nucleiTemplatesDir: typeof raw.nucleiTemplatesDir === 'string' ? raw.nucleiTemplatesDir.trim() : '',
      binDirs,
      tools,
      customTools: Array.isArray(raw.customTools) ? raw.customTools
        .filter((item) => item && typeof item === 'object')
        .map((item) => ({ name: String(item.name || '').trim(), path: String(item.path || '').trim() }))
        .filter((item) => item.name || item.path) : [],
      kaliVm: normalizeKaliVm(raw.kaliVm),
      vps: normalizeVpsConfig(raw.vps, env),
      vpsAdminRoute: normalizeAdminRoute(raw.vpsAdminRoute),
      env,
      scanPreferences: resolvePrivacyPreferences(raw.scanPreferences, raw.privacyManagement),
      privacyManagement: normalizePrivacyManagement(raw.privacyManagement),
      privacyChanges: normalizePrivacyChanges(raw.privacyChanges),
      intelSources: normalizeIntelSources(raw.intelSources),
      intelSurveyPreferences: normalizeIntelSurveyPreferences(raw.intelSurveyPreferences),
      notes: typeof raw.notes === 'string' ? raw.notes : '',
      envAdaptSkip: !!raw.envAdaptSkip,
      envAdaptConfigured: !!raw.envAdaptConfigured,
      updated_at: raw.updated_at || null,
      configRevision,
      path: file,
      exists: true,
    }
  } catch (error) {
    if (error?.code === 'ENOENT') return { ...base, path: file, exists: false, configRevision: 'missing' }
    // JSON parse errors can quote untrusted file contents, including secrets.
    return Object.assign({}, base, {
      path: file,
      exists: true,
      error: '现有平台配置无法读取或格式无效',
    })
  }
}

// Minimal projection for other workbench surfaces; no env, paths or keys.
export function privacyDisplayStatus(root) {
  const cfg = loadPlatformConfig(root)
  if (cfg.error) return { ok: false, error: 'privacy_config_unavailable' }
  return { ok: true, mode: cfg.privacyManagement.mode,
    maskHistory: cfg.scanPreferences.maskHistory, maskAssetResults: cfg.scanPreferences.maskAssetResults }
}

export function savePlatformConfig(patch, root, { expectedRevision } = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new PlatformConfigError('config_invalid', '环境配置必须是对象。')
  }
  if (typeof patch.env?.CENSYS_PAT === 'string' && patch.env.CENSYS_PAT.trim()) {
    throw new PlatformConfigError('config_invalid', 'Censys PAT 必须通过测绘中心的专用加密连接设置保存')
  }
  if (patch.kaliVm !== undefined) {
    const validation = validateKaliVm(patch.kaliVm)
    if (validation) throw new PlatformConfigError('config_invalid', validation)
  }
  if (patch.vps !== undefined) {
    const validation = validateVpsConfig(patch.vps)
    if (validation) throw new PlatformConfigError('config_invalid', validation)
  }
  if (patch.vpsAdminRoute !== undefined) {
    const validation = validateAdminRoute(patch.vpsAdminRoute)
    if (validation) throw new PlatformConfigError('config_invalid', validation)
  }
  const dir = root || redteamRoot()
  // No asynchronous gap between checking, merging and committing in a host.
  const prev = loadPlatformConfig(dir)
  assertPlatformRevision(prev, expectedRevision, { writing: true })
  const privacyManagement = normalizePrivacyManagement(patch.privacyManagement ?? prev.privacyManagement)
  // Existing clients can still explicitly change a display preference. Treat
  // such changes as manual overrides rather than silently undoing them.
  if (patch.privacyManagement === undefined && privacyManagement.mode === 'automatic') {
    for (const key of PRIVACY_DISPLAY_KEYS) {
      if (typeof patch.scanPreferences?.[key] === 'boolean' && patch.scanPreferences[key] !== prev.scanPreferences[key]
          && !privacyManagement.locked.includes(key)) privacyManagement.locked.push(key)
    }
  }
  const next = {
    version: 2,
    planning: normalizePlanning(patch.planning !== undefined ? patch.planning : prev.planning),
    platform: ['auto', 'windows', 'linux'].includes(patch.platform) ? patch.platform : (prev.platform || 'auto'),
    toolkitDir: typeof patch.toolkitDir === 'string' ? patch.toolkitDir.trim() : (prev.toolkitDir || ''),
    nucleiTemplatesDir: typeof patch.nucleiTemplatesDir === 'string'
      ? patch.nucleiTemplatesDir.trim()
      : (prev.nucleiTemplatesDir || ''),
    binDirs: Array.isArray(patch.binDirs)
      ? patch.binDirs.map((x) => String(x || '').trim()).filter(Boolean)
      : (prev.binDirs || []),
    tools: Object.assign({}, prev.tools || {}, patch.tools && typeof patch.tools === 'object' ? patch.tools : {}),
    customTools: Array.isArray(patch.customTools) ? patch.customTools
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({ name: String(item.name || '').trim(), path: String(item.path || '').trim() }))
      .filter((item) => item.name || item.path) : (prev.customTools || []),
    kaliVm: patch.kaliVm !== undefined ? normalizeKaliVm(patch.kaliVm) : normalizeKaliVm(prev.kaliVm),
    vpsAdminRoute: normalizeAdminRoute(patch.vpsAdminRoute !== undefined ? patch.vpsAdminRoute : prev.vpsAdminRoute),
    env: Object.assign({}, prev.env || {}, patch.env && typeof patch.env === 'object' ? patch.env : {}),
    privacyManagement: normalizePrivacyManagement(privacyManagement),
    scanPreferences: resolvePrivacyPreferences(patch.scanPreferences !== undefined
      ? { ...prev.scanPreferences, ...patch.scanPreferences } : prev.scanPreferences, privacyManagement),
    intelSources: normalizeIntelSources(patch.intelSources !== undefined
      ? patch.intelSources : prev.intelSources),
    intelSurveyPreferences: normalizeIntelSurveyPreferences(patch.intelSurveyPreferences !== undefined
      ? { ...prev.intelSurveyPreferences, ...patch.intelSurveyPreferences } : prev.intelSurveyPreferences),
    notes: typeof patch.notes === 'string' ? patch.notes : (prev.notes || ''),
    envAdaptSkip: patch.envAdaptSkip !== undefined ? !!patch.envAdaptSkip : !!prev.envAdaptSkip,
    envAdaptConfigured: patch.envAdaptConfigured !== undefined
      ? !!patch.envAdaptConfigured
      : !!prev.envAdaptConfigured,
    updated_at: new Date().toISOString(),
    configRevision: randomUUID(),
  }
  // New form: store structured addresses, and expose host-only legacy env
  // values. Existing scripted consumers use REDTEAM_VPS_HOST as a network host.
  // Old clients that update only env continue to work without vps migration.
  const legacyVpsUpdated = patch.env && typeof patch.env === 'object' &&
    ['REDTEAM_VPS_HOST', 'REDTEAM_VPS_USER', 'REDTEAM_VPS_KEY']
      .some((key) => Object.prototype.hasOwnProperty.call(patch.env, key))
  next.vps = patch.vps !== undefined
    ? normalizeVpsConfig(patch.vps, next.env)
    : legacyVpsUpdated ? normalizeVpsConfig(null, next.env)
      : normalizeVpsConfig(prev.vps, next.env)
  if (patch.vps !== undefined) {
    Object.assign(next.env, vpsLegacyEnvironment(next.vps))
  }
  /* 空 tools 键保留 catalog 全量，方便面板编辑 */
  for (const t of TOOL_CATALOG) {
    if (next.tools[t.id] === undefined || next.tools[t.id] === null) next.tools[t.id] = ''
    else next.tools[t.id] = String(next.tools[t.id]).trim()
  }
  next.privacyChanges = privacyChanges(prev, next)
  const file = configPathOf(dir)
  try {
    mkdirSync(dir, { recursive: true })
    atomicWriteFileSync(file, JSON.stringify(next, null, 2))
  } catch {
    throw new PlatformConfigError('config_write_failed', '无法写入环境配置，原配置未被替换。请检查目录权限或文件占用。')
  }
  const persisted = loadPlatformConfig(dir)
  if (persisted.error || persisted.configRevision !== next.configRevision) {
    throw new PlatformConfigError('config_readback_failed', '已尝试写入，但无法确认这次保存。请刷新读回后再试。')
  }
  return persisted
}

/** 生效的工具箱根。 */
export function toolkitDirOf(cfg, root) {
  const c = cfg || loadPlatformConfig(root)
  if (c.toolkitDir) return resolve(c.toolkitDir)
  return defaultToolkitDir(root)
}

/** 生效的 nuclei 模板目录（可空）。 */
export function nucleiTemplatesDirOf(cfg, root) {
  const c = cfg || loadPlatformConfig(root)
  if (c.nucleiTemplatesDir && existsSync(c.nucleiTemplatesDir)) return resolve(c.nucleiTemplatesDir)
  return null
}

/**
 * 在目录里找可执行名（浅扫一层 + 常见子目录 bin/）。
 */
function looksLikePythonCli(file) {
  let fd
  try {
    const buf = Buffer.alloc(96)
    fd = openSync(file, 'r')
    const n = readSync(fd, buf, 0, buf.length, 0)
    const head = buf.subarray(0, n).toString('utf8')
    return head.startsWith('#!') && /python/i.test(head)
  } catch {
    return false
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd) } catch { /* ignore */ }
    }
  }
}

// One discovery sweep shares directory listings, including missing directories.
// Never retain this snapshot across separate environment reads.
function directorySnapshot(dir, options) {
  const cache = options.directoryCache
  if (!cache) return null
  if (!cache.has(dir)) {
    let names = null
    const exists = existsSync(dir)
    if (exists) {
      try { names = readdirSync(dir) } catch { /* retain direct path lookup */ }
    }
    cache.set(dir, { exists, names, folded: names && new Set(names.map(name => name.toLowerCase())) })
  }
  return cache.get(dir)
}

function findInDir(dir, names, options = {}) {
  if (!dir || !(directorySnapshot(dir, options)?.exists ?? existsSync(dir))) return null
  const tryOne = (base) => {
    const snapshot = directorySnapshot(base, options)
    if (snapshot && !snapshot.exists) return null
    for (const name of names) {
      // Fold case only for the negative lookup; the original stat still
      // decides whether the candidate exists on the actual filesystem.
      if (snapshot?.folded && !snapshot.folded.has(name.toLowerCase())) continue
      const p = join(base, name)
      if (existsSync(p)) {
        try {
          const st = statSync(p)
          if (!st.isFile()) continue
          if (options.rejectPython && looksLikePythonCli(p)) continue
          return p
        } catch { /* continue */ }
      }
    }
    return null
  }
  const hit = tryOne(dir) || adaptInDir(dir, options)
  if (hit) return hit
  for (const sub of ['bin', 'Bins', 'tools', 'Tools']) {
    const nested = tryOne(join(dir, sub)) || adaptInDir(join(dir, sub), options)
    if (nested) return nested
  }
  return null
}

/** 精确文件名没有时，用发行版别名在这一层目录里对。对上才算找到。 */
function adaptInDir(dir, options) {
  const patterns = options.adapt
  if (!dir || !Array.isArray(patterns) || patterns.length === 0) return null
  const snapshot = directorySnapshot(dir, options)
  if (!(snapshot?.exists ?? existsSync(dir))) return null
  let names = snapshot?.names
  if (!names) {
    try { names = readdirSync(dir) } catch { return null }
  }
  for (const pattern of patterns) {
    for (const name of names) {
      if (!pattern.test(String(name).toLowerCase())) continue
      const file = join(dir, name)
      try {
        if (!statSync(file).isFile()) continue
        if (options.rejectPython && looksLikePythonCli(file)) continue
        return file
      } catch { /* continue */ }
    }
  }
  return null
}

/** PATH 上的 which（仅同步、不 spawn shell）。 */
function findOnPath(names, env = process.env, options = {}) {
  const pathVar = env.PATH || env.Path || ''
  const parts = pathVar.split(delimiter).filter(Boolean)
  for (const part of parts) {
    const hit = findInDir(part, names, options)
    if (hit) return hit
  }
  return null
}

/** dsh 的 PATH 经常比登录 shell 短。Linux 再补发行版和用户目录。 */
function linuxFallbackDirs(env = process.env) {
  const home = env.HOME || homedir()
  const dirs = ['/usr/local/sbin', '/usr/local/bin', '/usr/sbin', '/usr/bin', '/bin', '/snap/bin']
  if (home) {
    dirs.push(
      join(home, 'go', 'bin'),
      join(home, '.local', 'bin'),
      join(home, '.pdtm', 'go', 'bin'),
    )
  }
  return dirs
}

/**
 * 解析单个工具：用户指定路径 → toolkit → binDirs → PATH。
 * @returns `{ id, label, path, source: 'config'|'toolkit'|'binDir'|'path'|'missing', names }`
 */
function isToolFile(path) {
  try { return statSync(path).isFile() } catch { return false }
}

export function resolveTool(id, options = {}) {
  const root = options.root || redteamRoot()
  const cfg = options.config || loadPlatformConfig(root)
  const env = options.env || process.env
  const def = TOOL_CATALOG.find((t) => t.id === id)
  if (!def) {
    const index = /^custom:(0|[1-9]\d*)$/.exec(String(id))
    const entry = index ? cfg.customTools?.[Number(index[1])] : null
    if (entry) {
      const file = String(entry.path || '').trim()
      const absolute = file ? (isAbsolute(file) ? file : resolve(file)) : ''
      const found = absolute && isToolFile(absolute)
      return { id, label: entry.name || '自定义工具', path: found ? absolute : null,
        source: found ? 'config' : 'missing', names: [],
        group: 'other', canProbe: false, configured: absolute || null }
    }
    return { id, label: id, path: null, source: 'missing', names: [] }
  }
  const configured = cfg.tools && typeof cfg.tools[id] === 'string' ? cfg.tools[id].trim() : ''
  if (configured) {
    const abs = isAbsolute(configured) ? configured : resolve(configured)
    if (isToolFile(abs)) {
      return { id, label: def.label, path: abs, source: 'config', names: def.names }
    }
    return { id, label: def.label, path: null, source: 'missing', names: def.names, configured: abs, note: "Configured tool file not found or not a file: " + abs }
  }
  const findOpts = { rejectPython: !!def.rejectPython, adapt: def.adapt, directoryCache: options.directoryCache }
  const toolkit = toolkitDirOf(cfg, root)
  const fromToolkit = findInDir(toolkit, def.names, findOpts)
  if (fromToolkit) return { id, label: def.label, path: fromToolkit, source: 'toolkit', names: def.names }

  for (const dir of cfg.binDirs || []) {
    const hit = findInDir(dir, def.names, findOpts)
    if (hit) return { id, label: def.label, path: hit, source: 'binDir', names: def.names, binDir: dir }
  }

  const fromPath = findOnPath(def.names, env, findOpts)
  if (fromPath) return { id, label: def.label, path: fromPath, source: 'path', names: def.names }

  // 隔离环境不扫系统目录：PATH 显式为空且没给 binDirs 时，调用方的语义是
  // "只在这些地方找"。无条件兜底扫 /usr/bin、/usr/local/bin 会把隔离结果污染
  // （capacity 测试里期望 1 个本地工具，实际被扫出 7 个）。
  const pathConfigured = typeof env?.PATH === "string" && env.PATH.trim() !== "";
  const isolatedSearch = !pathConfigured && !(cfg.binDirs || []).length;
  if (!isWinLike(cfg) && !isolatedSearch) {
    for (const dir of linuxFallbackDirs(env)) {
      const hit = findInDir(dir, def.names, findOpts)
      if (hit) return { id, label: def.label, path: hit, source: 'path', names: def.names }
    }
  }

  // Preserve DSH's existing resolution precedence; ARTEX is the last local
  // fallback when no explicit path, DSH toolkit, binDir or PATH tool exists.
  const fromArtex = findArtexTool(id, { env: artexLocalEnv(cfg, env), platform: isWinLike(cfg) ? 'win32' : 'linux' })
  if (fromArtex) return { id, label: def.label, path: fromArtex, source: 'artex', names: def.names }

  return { id, label: def.label, path: null, source: 'missing', names: def.names }
}

export function resolveAllTools(options = {}) {
  const cfg = options.config || loadPlatformConfig(options.root)
  const scope = { ...options, config: cfg, directoryCache: new Map() }
  const builtin = TOOL_CATALOG.map((tool) => resolveTool(tool.id, scope))
  const custom = (cfg.customTools || []).map((_entry, index) => resolveTool('custom:' + index, scope))
  return builtin.concat(custom)
}

/**
 * 把配置里的 env 合并进 effectiveEnv（进程 / .env 已有的优先，不覆盖）。
 */
export function mergeConfigEnv(effectiveEnv, cfg) {
  const out = Object.assign({}, effectiveEnv || {})
  const env = (cfg && cfg.env) || {}
  for (const [k, v] of Object.entries(env)) {
    if (typeof v !== 'string') continue
    const val = v.trim()
    if (val === '') continue
    if (out[k] === undefined || out[k] === '') out[k] = val
  }
  return out
}

// Only local ARTEX paths are inherited here; credentials stay separate.
export const ARTEX_LOCAL_PATH_KEYS = ['ARTEX_HOME', 'ARTEX_TOOL_DIRS', 'ARTEX_KB_DIR']
export function artexLocalPaths(cfg) {
  return Object.fromEntries(ARTEX_LOCAL_PATH_KEYS.map(key => [key, String(cfg?.env?.[key] || '').trim()]))
}
export function artexLocalEnv(cfg, env = process.env) {
  const out = { ...env }
  for (const [key, value] of Object.entries(artexLocalPaths(cfg))) {
    if (!out[key] && value) out[key] = value
  }
  return out
}

/**
 * 平台摘要：给面板与 preflight 用。
 */
export function platformSummary(root, cfg = loadPlatformConfig(root)) {
  if (cfg.error) return { ok: false, code: 'config_unavailable', error: cfg.error }
  const win = isWinLike(cfg)
  const tools = resolveAllTools({ root, config: cfg })
  const found = tools.filter((t) => t.path)
  const missing = tools.filter((t) => !t.path)
  const toolkit = toolkitDirOf(cfg, root)
  const nuclei = nucleiTemplatesDirOf(cfg, root)
    || (existsSync(join(toolkit, 'nuclei-templates')) ? join(toolkit, 'nuclei-templates') : null)
  const adapt = describeEnvAdapt(cfg, tools, detectKali())
  return {
    ok: true,
    configRevision: cfg.configRevision,
    config: cfg,
    intelSources: INTEL_SOURCES,
    runtime: {
      nodePlatform: osPlatform(),
      effective: win ? 'windows' : 'linux',
      windows: win,
      sep,
    },
    toolkitDir: toolkit,
    toolkitExists: existsSync(toolkit),
    nucleiTemplatesDir: nuclei,
    tools: {
      total: tools.length,
      found: found.length,
      missing: missing.length,
      items: tools.map((tool) => {
        const entry = TOOL_CATALOG.find((x) => x.id === tool.id)
        return { ...tool, group: entry?.group || 'other', canProbe: !!entry?.probeArgs }
      }),
    },
    adapt,
    hint: adapt.kali
      ? "Kali detected. System packages are recognized by their distro filenames: impacket-secretsdump, httpx-toolkit (the Python /usr/bin/httpx is not treated as a scanner). fscan, gogo, suo5, frp, chisel, dnsx, subfinder and ksubdomain are not shipped with Kali, so they show as not found unless they are in /usr/bin or ~/go/bin."
      : (win
        ? "Currently adapted for Windows: run in a Kali VM, or fill in tool paths / auto-assign a whole-folder toolkit on this page. For the egress proxy see \"Egress status\" below."
        : "Currently adapted for Linux: use setup.sh to install the toolkit, or fill paths in manually / auto-assign a whole-folder toolkit on this page. For the egress proxy see \"Egress status\" below."),
    egress: {
      source: 'process_env',
      http_proxy: process.env.HTTP_PROXY || process.env.http_proxy || '',
      https_proxy: process.env.HTTPS_PROXY || process.env.https_proxy || '',
      all_proxy: process.env.ALL_PROXY || process.env.all_proxy || '',
      no_proxy: process.env.NO_PROXY || process.env.no_proxy || '',
      verified: false,
      verifiedAt: null,
      note: '这是进程环境变量的只读视图，不是出口验证：变量为空不等于已确认直连'
        + '（purge 触发的桌面重启会用 NO_PROXY=* 且剥离代理变量重开宿主），变量有值也不等于请求用了它。'
        + '真实出口用 redteam_egress_status action=verify 验证；命令级代理用 cn-proxy-pool 的写法，不改本机网络配置。',
    },
  }
}

function proxyPreview(value) {
  const raw = String(value || '').trim()
  if (!raw || raw === 'direct') return raw
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : 'http://' + raw)
    if (url.host && ['http:', 'https:', 'socks:', 'socks4:', 'socks4a:', 'socks5:', 'socks5h:'].includes(url.protocol)) {
      return url.protocol + '//' + url.host
    }
  } catch { /* Never echo an unparseable string, which can contain credentials. */ }
  return '已配置（地址未显示）'
}

/** UI reads and save receipts exclude stored credentials; runtime uses the full config. */
export function platformUiProjection(summary) {
  if (!summary?.config) return summary
  const { env, ...config } = summary.config
  return {
    ...summary,
    config: { ...config, env: {}, fofaKeyConfigured: Boolean(String(env?.FOFA_KEY || '').trim()) },
    ...(summary.egress ? { egress: {
      ...summary.egress,
      http_proxy: proxyPreview(summary.egress.http_proxy),
      https_proxy: proxyPreview(summary.egress.https_proxy),
      all_proxy: proxyPreview(summary.egress.all_proxy),
    } } : {}),
  }
}

/** 探测本机是否 Kali / 同系演练发行版。 */
export function detectKali() {
  if (osPlatform() !== 'linux') {
    return { kali: false, source: null, detail: "Not a Linux host" }
  }
  try {
    const text = readFileSync('/etc/os-release', 'utf8')
    if (/ID\s*=\s*"?kali"?/i.test(text) || /ID_LIKE\s*=[^\n]*kali/i.test(text) || /NAME\s*=\s*".*Kali/i.test(text)) {
      return { kali: true, source: 'os-release', detail: "os-release identifies Kali" }
    }
  } catch { /* ignore */ }
  const markers = [
    '/usr/share/kali-menu',
    '/etc/apt/sources.list.d/kali.list',
    '/usr/share/kali-defaults',
  ]
  for (const p of markers) {
    if (existsSync(p)) return { kali: true, source: 'paths', detail: p }
  }
  return { kali: false, source: null, detail: null }
}

const NAME_TO_IDS = (() => {
  const map = new Map()
  for (const t of TOOL_CATALOG) {
    for (const name of t.names) {
      const key = String(name).toLowerCase()
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(t.id)
    }
  }
  return map
})()

/**
 * 在文件夹内递归扫工具名（限深度），返回 id → 绝对路径。
 */
export function scanFolderForTools(dir, options = {}) {
  const maxDepth = Math.min(Math.max(Number(options.maxDepth) || 4, 1), 6)
  const maxFiles = Math.min(Math.max(Number(options.maxFiles) || 8000, 100), 20000)
  const root = resolve(String(dir || '').trim())
  const assigned = {}
  const hits = []
  if (!root || !existsSync(root)) {
    return { ok: false, error: "Folder not found: " + root, assigned, hits }
  }
  let st
  try { st = statSync(root) } catch {
    return { ok: false, error: "Cannot read folder: " + root, assigned, hits }
  }
  if (!st.isDirectory()) {
    return { ok: false, error: "Not a folder: " + root, assigned, hits }
  }

  let scanned = 0
  const ranks = {}
  const walk = (base, depth) => {
    if (scanned >= maxFiles || depth > maxDepth) return
    let entries
    try { entries = readdirSync(base, { withFileTypes: true }) } catch { return }
    for (const ent of entries) {
      if (scanned >= maxFiles) break
      const name = ent.name
      if (!name || name === '.' || name === '..') continue
      if (name.startsWith('.') || name === 'node_modules' || name === '.git') continue
      const full = join(base, name)
      let isDir = false
      let isFile = false
      try {
        if (typeof ent.isDirectory === 'function') {
          isDir = ent.isDirectory()
          isFile = ent.isFile()
        } else {
          const s = statSync(full)
          isDir = s.isDirectory()
          isFile = s.isFile()
        }
      } catch { continue }
      if (isDir) {
        walk(full, depth + 1)
        continue
      }
      if (!isFile) continue
      scanned += 1
      const key = name.toLowerCase()
      const ids = NAME_TO_IDS.get(key)
      if (!ids) continue
      for (const id of ids) {
        const def = TOOL_CATALOG.find((t) => t.id === id)
        if (def && def.rejectPython && looksLikePythonCli(full)) continue
        const rank = def ? def.names.findIndex((n) => n.toLowerCase() === key) : 99
        const prevRank = ranks[id] === undefined ? 99 : ranks[id]
        if (assigned[id] && rank >= prevRank) continue
        ranks[id] = rank < 0 ? 99 : rank
        assigned[id] = full
        hits.push({ id, path: full, name })
      }
    }
  }
  walk(root, 0)

  /* nuclei-templates 目录顺带认一下 */
  let nucleiTemplatesDir = ''
  const tryNuclei = [
    join(root, 'nuclei-templates'),
    join(root, 'nuclei', 'templates'),
  ]
  for (const p of tryNuclei) {
    if (existsSync(p)) {
      try {
        if (statSync(p).isDirectory()) { nucleiTemplatesDir = p; break }
      } catch { /* ignore */ }
    }
  }

  return {
    ok: true,
    dir: root,
    scanned,
    assigned,
    hits,
    nucleiTemplatesDir,
    assignedCount: Object.keys(assigned).length,
  }
}

/**
 * 把整包工具文件夹写入 config：toolkitDir + 匹配到的 tools 路径。
 */
export function assignToolkitFolder(dir, root, options = {}) {
  const prev = loadPlatformConfig(root)
  assertPlatformRevision(prev, options.expectedRevision, { writing: true })
  const scan = scanFolderForTools(dir)
  if (!scan.ok) return { ...scan, ok: false }
  const binDirs = Array.isArray(prev.binDirs) ? prev.binDirs.slice() : []
  if (!binDirs.includes(scan.dir)) binDirs.unshift(scan.dir)
  const patch = {
    toolkitDir: scan.dir,
    binDirs,
    tools: scan.assigned,
    envAdaptConfigured: true,
    envAdaptSkip: false,
  }
  if (scan.nucleiTemplatesDir) patch.nucleiTemplatesDir = scan.nucleiTemplatesDir
  const cfg = savePlatformConfig(patch, root, { ...options, expectedRevision: prev.configRevision })
  const summary = platformSummary(root, cfg)
  return {
    ...summary,
    assigned: scan.assigned,
    assignedCount: scan.assignedCount,
    hits: scan.hits,
    scanned: scan.scanned,
    dir: scan.dir,
    nucleiTemplatesDir: scan.nucleiTemplatesDir || null,
  }
}

/**
 * 红队发送前环境门禁状态。
 * Kali → 直接就绪；否则需配置/已分配工具，或用户确认跳过。
 */
export function envAdaptStatus(root) {
  const cfg = loadPlatformConfig(root)
  return describeEnvAdapt(cfg, resolveAllTools({ root, config: cfg }), detectKali())
}

function describeEnvAdapt(cfg, tools, kaliInfo) {
  const foundItems = tools.filter((t) => t.path)
  const missingItems = tools.filter((t) => !t.path)
  const found = foundItems.length
  const skipped = !!cfg.envAdaptSkip
  /* 只有记下的路径算已配置。单独的 envAdaptConfigured 可能是空的自动初始化。 */
  const savedPaths = !!(cfg.toolkitDir && String(cfg.toolkitDir).trim())
    || (cfg.binDirs && cfg.binDirs.length > 0)
    || TOOL_CATALOG.some((t) => cfg.tools && cfg.tools[t.id] && String(cfg.tools[t.id]).trim())
    || (cfg.customTools || []).some((t) => String(t.path || '').trim())

  let reason = 'need-config'
  let ready = false
  let message = ''

  if (kaliInfo.kali) {
    ready = true
    reason = 'kali'
    message = "Kali detected; by default the local tools are used directly (PATH / default lookup)."
  } else if (skipped) {
    ready = true
    reason = 'skipped'
    message = "You chose to skip tool setup for now; chat works normally (scanning skills may be unavailable)."
  } else if (savedPaths) {
    ready = true
    reason = 'configured'
    message = "Saved tool paths are still in place; updating the plugin will not ask you to reconfigure. Found " + found + '/' + tools.length + " tools so far."
  } else if (found >= 2) {
    ready = true
    reason = 'tools-found'
    message = "This machine already finds " + found + " tools, so it counts as ready."
  } else {
    ready = false
    reason = 'need-config'
    message = "Kali not detected and tools are not configured. Open dsh-purge → Environment setup and fill in paths or pick a whole-folder toolkit to auto-assign; you can also confirm skip-setup for now and keep chatting."
  }

  return {
    ok: true,
    ready,
    reason,
    message,
    kali: !!kaliInfo.kali,
    kaliSource: kaliInfo.source,
    kaliDetail: kaliInfo.detail,
    skipped,
    configured: savedPaths,
    found,
    missing: missingItems.length,
    total: tools.length,
    foundIds: foundItems.map((t) => t.id),
    missingIds: missingItems.map((t) => t.id),
  }
}

export function markEnvAdaptSkip(root, skip = true) {
  savePlatformConfig({ envAdaptSkip: !!skip }, root)
  return envAdaptStatus(root)
}

export default {
  TOOL_CATALOG,
  configPathOf,
  redteamRoot,
  loadPlatformConfig,
  savePlatformConfig,
  resolveTool,
  resolveAllTools,
  platformSummary,
  mergeConfigEnv,
  toolkitDirOf,
  nucleiTemplatesDirOf,
  detectKali,
  scanFolderForTools,
  assignToolkitFolder,
  envAdaptStatus,
  markEnvAdaptSkip,
}
