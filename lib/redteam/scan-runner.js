/**
 * Explicit, single-target discovery execution for the existing redteam_ingest.
 * The runner preserves raw output and provenance, but never declares a target
 * verified on the strength of a tool's exit status alone.
 */
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { dirname, join } from 'node:path'
import { loadPlatformConfig, normalizeScanPreferences, resolveTool } from './platform-config.js'
import { reviewScope } from './review-tools.js'
import { guardScanEnvironment } from './scan-environment.js'
import { normalizeEntries, planToolEgress } from './egress-policy.js'
import { resolveCdnVerdict } from './cdn-guard.js'

/**
 * 子进程环境里必须剥掉的代理变量。
 *
 * 为什么：dsh 启动时可能从启动环境继承了 HTTP_PROXY/NO_PROXY，扫描子进程会原样继承。
 * 那样「命令级代理」就不是命令级了——某个工具没被注入 -proxy 时，会悄悄按 env 出网，
 * 事后没人分得清这批结果的真实出口。剥掉之后，出口只由显式参数决定。
 */
export const SCAN_STRIPPED_ENV = Object.freeze([
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY',
  'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy',
])

/**
 * 给扫描子进程挑一个「确实写得进去」的工作目录与 TEMP。
 *
 * 实测：httpx / nuclei / fscan 在 `%TEMP%`（用户目录下）建目录会被系统拒绝——
 * `mkdir ...\Temp\httpxN: Access is denied`、`open result.txt: Access is denied`；
 * 关掉 Defender 防护后依旧失败。而在工具自己所在磁盘的目录下运行则正常。
 * 于是把 cwd 与 TEMP 一起指到工具目录旁的 tmp/，与项目里 masscan shim 的做法一致。
 *
 * @param {string} binaryPath
 * @param {string} [override]
 * @returns {{cwd: string|undefined, env: NodeJS.ProcessEnv, stripped: string[]}}
 */
export function scanWorkEnv(binaryPath, override) {
  const candidates = []
  if (typeof override === 'string' && override.trim() !== '') candidates.push(override.trim())
  if (typeof binaryPath === 'string' && /[\\/]/.test(binaryPath)) {
    candidates.push(join(dirname(binaryPath), '..', 'tmp'))
  }
  for (const dir of candidates) {
    try {
      mkdirSync(dir, { recursive: true })
      const cleaned = stripProxyEnv({ ...process.env, TEMP: dir, TMP: dir })
      return { cwd: dir, env: cleaned.env, stripped: cleaned.stripped }
    } catch { /* 换下一个候选 */ }
  }
  return { cwd: undefined, ...stripProxyEnv({ ...process.env }) }
}

/**
 * 返回 `{ env, stripped }`：一份剥掉代理变量的新 env，以及实际被剥掉的键。
 * 只记确实存在的键——manifest 里 `stripped: []` 与 `stripped: ['HTTP_PROXY']`
 * 是两条不同的证据。不改 process.env。
 */
function stripProxyEnv(env) {
  const next = { ...env }
  const stripped = SCAN_STRIPPED_ENV.filter((key) => Object.prototype.hasOwnProperty.call(next, key))
  for (const key of stripped) delete next[key]
  return { env: next, stripped }
}

function targetFor(kind, target) {
  const raw = String(target || '').trim()
  if (!raw || raw.length > 512 || /\s|[\u0000-\u001f]/.test(raw) || raw.startsWith('-')) {
    throw new Error('target required: provide one IP, hostname or (for httpx) HTTP URL')
  }
  if (kind === 'nmap' || kind === 'masscan') {
    if (isIP(raw)) return raw
    /* masscan 额外接受 CIDR：它是网段铺面工具，单 IP 只是特例。 */
    if (kind === 'masscan' && /^\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}$/.test(raw)) return raw
    const label = '[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?'
    if (raw.length > 253 || !new RegExp('^' + label + '(?:\\.' + label + ')*$').test(raw)) {
      throw new Error(kind + ' target must be one IP, CIDR or hostname')
    }
    return raw
  }
  if (kind === 'httpx' || kind === 'nuclei') {
    let url
    try { url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : 'https://' + raw) }
    catch { throw new Error(kind + ' target must be one hostname or HTTP URL') }
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) {
      throw new Error(kind + ' target must be one HTTP(S) endpoint without embedded credentials')
    }
    return raw
  }
  throw new Error('unknown scan kind: ' + String(kind))
}

/**
 * 解析一次扫描应当使用的出口。
 *
 * 绝不假装匿名：不支持代理的工具明确返回 supported:false 与原因，调用方必须把这份
 * 结论写进 manifest —— 让人事后能分清「这批结果是经代理出的」还是「从本机直连出的」。
 *
 * 实测结论（nmap 7.92 / Windows / Npcap 导入失败退化为 connect 模式）：
 *   `--proxies` 指向死端口仍然报 open，说明它根本没有连代理，因此 nmap 不注入该参数。
 */
export function resolveScanEgress(kind, options = {}) {
  /* 严格出口：没有可用代理就拒绝执行，而不是悄悄直连。 */
  const requireProxy = options.requireProxy === true || options.strictEgress === true
  if (options.transport === 'remote') {
    const host = options.remote && options.remote.host ? String(options.remote.host) : null
    return {
      mode: 'remote',
      proxy: null,
      socksProxy: null,
      supported: true,
      blocked: false,
      verified: false,
      failurePolicy: 'direct',
      host,
      reason: host
        ? '在远端 ' + host + ' 上执行，出口是该主机'
        : '远端执行缺少主机配置',
    }
  }
  if (kind === 'nmap') {
    if (requireProxy) {
      return {
        mode: 'blocked',
        proxy: null,
        socksProxy: null,
        supported: false,
        blocked: true,
        verified: false,
        failurePolicy: 'fail',
        reason: 'nmap 的 --proxies 在本机 connect 模式不生效，严格出口下拒绝执行：'
          + '请关闭严格出口、改用 transport=remote 或换支持代理的工具',
      }
    }
    return {
      mode: 'direct',
      proxy: null,
      socksProxy: null,
      supported: false,
      blocked: false,
      verified: false,
      failurePolicy: 'direct',
      reason: 'nmap 的 --proxies 在本机版本（connect 模式）不生效，无法经代理出网',
    }
  }
  let resolved = null
  try {
    resolved = typeof options.egressResolver === 'function' ? options.egressResolver(kind) : null
  } catch {
    resolved = null
  }
  const proxy = resolved && resolved.proxy && resolved.proxy.host && resolved.proxy.port
    ? 'http://' + resolved.proxy.host + ':' + resolved.proxy.port
    : null
  const socksProxy = resolved && resolved.socksProxy && resolved.socksProxy.host && resolved.socksProxy.port
    ? resolved.socksProxy
    : null
  const failurePolicy = resolved && resolved.failurePolicy === 'fail' ? 'fail' : 'direct'
  const verified = resolved ? resolved.verified === true : false
  if (proxy === null) {
    if (resolved && resolved.harmful === true) {
      if (requireProxy) {
        return {
          mode: 'blocked', proxy: null, socksProxy, supported: false, blocked: true,
          verified: false, failurePolicy: 'fail', harmful: true,
          reason: '严格出口下代理被判有害，拒绝直连：' + String(resolved.reason || '性能或功能退化'),
        }
      }
      return {
        mode: 'direct',
        proxy: null,
        socksProxy,
        supported: true,
        blocked: false,
        verified: false,
        failurePolicy,
        harmful: true,
        reason: '代理有害，改直连：' + String(resolved.reason || '性能或功能退化'),
      }
    }
    if (requireProxy || (resolved && resolved.blocked === true)) {
      return {
        mode: 'blocked',
        proxy: null,
        socksProxy,
        supported: false,
        blocked: true,
        verified: false,
        failurePolicy: 'fail',
        reason: '严格出口下没有可用代理入口，已阻止直连：'
          + String((resolved && resolved.reason) || 'guardian-not-listening'),
      }
    }
    return {
      mode: 'direct',
      proxy: null,
      socksProxy,
      supported: true,
      blocked: false,
      verified: false,
      failurePolicy,
      reason: 'egress 未启用或 guardian 未监听，本次从本机直连',
    }
  }
  /* 代理在、但上游不健康且要求严格：这条代理只会回落直连，等于假出口。 */
  if (requireProxy && resolved && resolved.degraded === true) {
    return {
      mode: 'blocked',
      proxy: null,
      socksProxy,
      supported: false,
      blocked: true,
      verified: false,
      failurePolicy: 'fail',
      reason: '严格出口下上游不健康，代理只会回落直连，已阻止本次执行',
    }
  }
  return {
    mode: 'proxy',
    proxy,
    socksProxy,
    supported: true,
    blocked: false,
    strict: resolved && resolved.strict === true,
    verified,
    failurePolicy,
    harmful: false,
    reason: resolved.degraded ? 'upstream-unhealthy-fallback-direct' : 'ok',
  }
}

/**
 * 单引号包裹一个 shell token。目标与端口在 targetFor / 正则里已经限死字符集，
 * 这里再兜一层，避免把未预期的字符拼进远端命令行。
 */
function shellQuote(token) {
  const value = String(token)
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(value)) return value
  return "'" + value.replace(/'/g, "'\\''") + "'"
}

/**
 * 构造在远端主机上执行的扫描命令。
 *
 * 为什么 nmap / masscan 走远端而不是本地代理：
 *   · nmap 7.92（Windows、Npcap 不可用）的 `--proxies` 实测被完全忽略；
 *   · masscan 依赖 RAW socket，本质上无法被用户态代理承载。
 * 把扫描放到 VPS 上执行，出口天然就是 VPS，目标侧看到的也是它。
 */
export function remoteScanCommand(kind, target, options = {}) {
  const value = targetFor(kind, target)
  const rawPorts = options.ports === undefined ? '' : String(options.ports).trim()
  if (rawPorts !== '' && !/^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(rawPorts)) {
    throw new Error('ports must be a comma-separated port list or ranges')
  }
  if (kind === 'nmap') {
    /* 远端是 root，可以用 SYN 半开扫描，比 -sT 更快也更少留连接日志。 */
    const args = ['nmap', '-sS', '-Pn', '--open', '-oX', '-', '--max-retries', '2']
    if (rawPorts !== '') args.push('-p', rawPorts)
    if (isIP(value) === 6) args.push('-6')
    args.push(value)
    return { kind, target: value, command: args.map(shellQuote).join(' '), extension: 'xml' }
  }
  if (kind === 'masscan') {
    const rate = Number.isInteger(options.rate) && options.rate > 0 ? Math.min(options.rate, 5000) : 500
    const args = ['masscan', value]
    if (rawPorts !== '') args.push('-p' + rawPorts)
    else args.push('--top-ports', '100')
    /* 1 核 / 458MB 的小机器：限速 + 缩短等待，避免把宿主机打满。 */
    args.push('--rate', String(rate), '--wait', '3')
    /* masscan 的 -oX - 会把进度行混进 stdout，破坏 XML；写文件再吐出来才干净。 */
    const out = '/tmp/purge-masscan.xml'
    const command = args.map(shellQuote).join(' ') + ' -oX ' + out
      + ' >/dev/null 2>&1; cat ' + out + '; rm -f ' + out
    return { kind, target: value, command, extension: 'xml' }
  }
  if (kind === 'nuclei') {
    /* 小内存 VPS 上 nuclei 首次运行会下模板并炸内存（实测把 458MB 的机器打到 ssh 失联），
       因此限并发 + 限速 + 关更新检查，跑不动宁可慢也不要打爆宿主机。 */
    const args = ['nuclei', '-target', value, '-jsonl', '-silent', '-no-color',
      '-duc', '-c', '10', '-rl', '30', '-stats=false']
    return { kind, target: value, command: args.map(shellQuote).join(' '), extension: 'jsonl' }
  }
  if (kind === 'httpx') {
    /* httpx 的 JSON 开关是 -json；-jsonl 是 nuclei 的。 */
    const args = ['httpx', '-u', value, '-json', '-silent', '-no-color', '-duc']
    return { kind, target: value, command: args.map(shellQuote).join(' '), extension: 'jsonl' }
  }
  throw new Error('remote scan does not support kind: ' + String(kind))
}

/**
 * 构造 ssh 的 argv（不是拼字符串，交给 execFile 直接执行）。
 * 主机/用户只允许常规字符，避免把配置里的内容当选项注入。
 */
export function remoteSshArgs(remote, remoteCommand) {
  const raw = remote && typeof remote === 'object' ? remote : {}
  const host = String(raw.host || '').trim()
  const user = String(raw.user || 'root').trim()
  const keyPath = String(raw.keyPath || '').trim()
  if (!host || !/^[A-Za-z0-9._:-]+$/.test(host)) throw new Error('remote.host 无效')
  if (!user || !/^[A-Za-z0-9._-]+$/.test(user)) throw new Error('remote.user 无效')
  if (keyPath !== '' && !/[\\/]/.test(keyPath)) throw new Error('remote.keyPath 必须是绝对路径')
  const args = ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15']
  if (keyPath !== '') args.push('-i', keyPath)
  args.push(user + '@' + host, remoteCommand)
  return args
}

export function scanCommand(kind, target, options = {}) {
  const value = targetFor(kind, target)
  const proxy = typeof options.proxy === 'string' && options.proxy !== '' ? options.proxy : null
  /* egress-policy 的注入形状由能力矩阵决定；没有 plan 时退回旧的 -proxy 串。 */
  const plan = options.egressPlan && Array.isArray(options.egressPlan.args) ? options.egressPlan : null
  if (kind === 'masscan') {
    /* masscan 依赖 RAW socket，本机既不能代理也不该在本地跑；只允许远端执行。 */
    throw new Error('masscan 只能以 transport=remote 执行')
  }
  if (kind === 'nmap') {
    const args = options.mode === 'low-impact'
      ? ['-sT', '--open', '-oX', '-', '--max-retries', '1']
      : ['-sT', '-sV', '--open', '-oX', '-']
    if (options.noReverseDns === true) args.push('-n')
    if (options.ports !== undefined && String(options.ports).trim() !== '') {
      const ports = String(options.ports).trim()
      if (!/^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(ports)) {
        throw new Error('ports must be a comma-separated port list or ranges')
      }
      args.push('-p', ports)
    }
    if (isIP(value) === 6) args.push('-6')
    args.push(value)
    return { kind, target: value, args, extension: 'xml' }
  }
  if (kind === 'nuclei') {
    const args = ['-target', value, '-jsonl', '-silent', '-no-color']
    if (plan !== null) args.push(...plan.args)
    else if (proxy !== null) args.push('-proxy', proxy)
    return { kind, target: value, args, extension: 'jsonl' }
  }
  const args = ['-u', value, '-json', '-silent']
  if (plan !== null) args.push(...plan.args)
  else if (proxy !== null) args.push('-proxy', proxy)
  return { kind, target: value, args, extension: 'jsonl' }
}

export async function runDiscoveryScan({ kind, target, ports, outputDir }, options = {}) {
  const config = options.config || loadPlatformConfig(options.root)
  const preferences = normalizeScanPreferences(config.scanPreferences)
  const remote = options.transport === 'remote'
  const egress = resolveScanEgress(kind, options)
  /* 严格出口下没有可用路径：不执行、不产出，也不把空结果当成「扫完了」。 */
  if (egress.mode === 'blocked') {
    return {
      ok: false, status: 'egress-blocked', kind, target: String(target || ''),
      egress, error: egress.reason,
    }
  }
  /* CDN 守卫：目标在 CDN 边缘时默认不扫——nmap/httpx/nuclei 打到的全是边缘节点，
     端口与漏洞记在别人的机器上、噪声全落在防护层。先用 skill cdn-origin 找源站；
     确需对边缘做指纹/WAF 规则探测时显式传 allowCdn: true。 */
  let cdnVerdict = null
  if (options.cdnGuard !== false) {
    try {
      cdnVerdict = options.cdnVerdict && typeof options.cdnVerdict === 'object'
        ? options.cdnVerdict
        : await resolveCdnVerdict(target, {
          assetCdn: options.assetCdn || null,
          resolveCname: options.resolveCname,
          timeoutMs: options.cdnTimeoutMs,
        })
    } catch { cdnVerdict = null }
    if (cdnVerdict && cdnVerdict.edge === true && options.allowCdn !== true) {
      return {
        ok: false, status: 'cdn-edge', kind, target: String(target || ''),
        cdn: { edge: true, host: cdnVerdict.host || '', provider: cdnVerdict.provider || null,
          evidence: cdnVerdict.evidence || '', source: cdnVerdict.source || null },
        error: '目标在 CDN 边缘（' + (cdnVerdict.provider || '未知服务商') + '），默认不扫边缘节点；'
          + '先用 skill cdn-origin 找源站，确需扫边缘请显式传 allow_cdn:true',
      }
    }
  }
  let command
  let binary
  if (remote) {
    /* 远端执行：nmap/masscan 的 RAW/半开能力在 VPS 上可用，本机不需要装工具。 */
    try {
      command = remoteScanCommand(kind, target, { ports, rate: options.rate })
    } catch (error) {
      return { ok: false, status: 'bad-request', kind, target: String(target || ''), egress,
        error: String(error && error.message ? error.message : error) }
    }
    binary = { path: options.sshBinary || 'ssh', source: 'system' }
  } else {
    let plan = null
    if (egress.mode === 'proxy' && egress.proxy) {
      const parsed = new URL(egress.proxy)
      /* 能力矩阵只描述 purge 自己监听的回环入口；其它形状仍走旧的 -proxy 串。 */
      if (parsed.hostname === '127.0.0.1') {
        plan = planToolEgress(kind, normalizeEntries({
          httpPort: Number(parsed.port),
          socksPort: egress.socksProxy ? egress.socksProxy.port : null,
        }), { requireProxy: options.requireProxy === true })
      }
    }
    command = scanCommand(kind, target, { ports, mode: preferences.mode,
      noReverseDns: preferences.noReverseDns, proxy: egress.proxy, egressPlan: plan })
    binary = resolveTool(kind, { ...options, config })
    if (!binary.path) {
      /* 工具缺失时也把出口结论带出去：否则调用方不知道该换工具还是该查代理。 */
      return { ok: false, status: 'tool-missing', kind, target: command.target, egress,
        error: kind + ' executable not found' }
    }
  }
  /* 隧道守卫：TUN 会替任意端口伪造 SYN-ACK，此时扫描出的 open 全是假的。
     实测出现过 1000/1000 open、0.75ms 延迟——这类数据一旦入库就是污染。
     默认拒绝；操作者显式 allowTunnelScan 才放行，且结果标注不可信。
     已走显式代理时流量目标是 127.0.0.1，不经过 TUN，伪造不成立，因此跳过该守卫。 */
  /* 只有「确实经过上游且已验证」才不受 TUN 伪造影响；degraded 代理会回落直连，
     那时端口状态仍然可能是 TUN 伪造出来的。 */
  const guard = (egress.mode === 'remote' || (egress.mode === 'proxy' && egress.verified === true))
    ? { ok: true, detection: null, warning: null, bypassed: true }
    : (options.guardEnvironment || guardScanEnvironment)({
        allowTunnelScan: options.allowTunnelScan === true,
        interfaces: options.interfaces,
        env: options.env,
      })
  if (!guard.ok) {
    return {
      ok: false, status: guard.status, kind, target: command.target,
      error: guard.error, detection: guard.detection,
    }
  }
  const root = outputDir || join(options.root || process.cwd(), 'scan-output')
  mkdirSync(root, { recursive: true })
  const runId = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8)
  const outputFile = join(root, runId + '.' + command.extension)
  const manifestFile = join(root, runId + '.json')
  const startedAt = new Date().toISOString()
  const runner = options.execFileFn || execFile
  let argv = command.args
  if (remote) {
    try {
      argv = remoteSshArgs(options.remote, command.command)
    } catch (error) {
      return { ok: false, status: 'bad-request', kind, target: command.target, egress,
        error: String(error && error.message ? error.message : error) }
    }
  }
  let launched = false
  /* 本机执行时才需要重定向 cwd/TEMP；远端由 ssh 在 VPS 上跑，与本机无关。 */
  const workEnv = remote
    ? { cwd: undefined, ...stripProxyEnv({ ...process.env }) }
    : scanWorkEnv(binary.path, options.workDir)
  const outcome = await new Promise((resolve) => {
    try {
      runner(binary.path, argv, {
        shell: false, windowsHide: true,
        ...(workEnv.cwd ? { cwd: workEnv.cwd } : {}),
        env: workEnv.env,
        /* 远端多一次握手与上传，给足时间；仍受扫描偏好上限约束。 */
        timeout: (remote ? Math.max(preferences.timeoutSeconds, 120) : preferences.timeoutSeconds) * 1000,
        maxBuffer: 16 * 1024 * 1024,
      }, (error, stdout, stderr) => resolve({
        error, stdout: String(stdout || ''), stderr: String(stderr || ''),
      }))
      launched = true
    } catch (error) { resolve({ error, stdout: '', stderr: '' }) }
  })
  const finishedAt = new Date().toISOString()
  writeFileSync(outputFile, outcome.stdout, 'utf8')
  const status = outcome.error ? (outcome.error.killed ? 'timeout' : 'failed')
    : outcome.stdout.trim() ? 'executed' : 'empty'
  const manifest = {
    runId, kind, target: command.target, executable: binary.path, source: binary.source,
    argv, transport: remote ? 'remote' : 'local', startedAt, finishedAt, status, outputFile,
    // The runner is the single source for a real invocation record. An
    // inventory or version probe can never create this field.
    execution: {
      executionId: runId, environmentId: 'local', toolId: kind,
      binarySource: binary.source, attempted: launched,
      startedAt, finishedAt, resultStatus: status,
    },
    scanPreferences: { mode: preferences.mode, timeoutSeconds: preferences.timeoutSeconds,
      captureDiagnostics: preferences.captureDiagnostics,
      noReverseDns: preferences.noReverseDns },
    /* 出口证据：事后必须能分清这批结果是从代理出的还是本机直连出的。 */
    egress: {
      mode: egress.mode,
      proxy: egress.proxy,
      supported: egress.supported,
      verified: egress.verified === true,
      blocked: egress.blocked === true,
      strict: egress.strict === true,
      failurePolicy: egress.failurePolicy || 'direct',
      env_proxy_stripped: workEnv.stripped || SCAN_STRIPPED_ENV.slice(),
      reason: egress.reason,
    },
    /* 环境证据：放行隧道扫描时，端口状态不可信这一点必须随产物一起留痕。 */
    scanEnvironment: {
      tunneled: guard.detection ? guard.detection.tunneled === true : false,
      adapters: guard.detection ? guard.detection.adapters : [],
      warning: guard.warning || null,
      bypassedByEgress: guard.bypassed === true,
    },
    sha256: createHash('sha256').update(outcome.stdout).digest('hex'),
    bytes: Buffer.byteLength(outcome.stdout, 'utf8'),
    /* 扫描时的 CDN 判定随产物留痕：事后能分清这批结果是不是打在边缘节点上的。 */
    cdn: cdnVerdict ? {
      edge: cdnVerdict.edge === true, provider: cdnVerdict.provider || null,
      evidence: cdnVerdict.evidence || '', source: cdnVerdict.source || null,
      allow_cdn: options.allowCdn === true,
    } : null,
    error: outcome.error
      ? (preferences.captureDiagnostics
        ? String(outcome.error.message || outcome.error).slice(0, 500)
        : 'scanner-exit-' + String(outcome.error.code || (outcome.error.killed ? 'timeout' : 'error')))
      : null,
    stderr: preferences.captureDiagnostics ? outcome.stderr.slice(0, 1200) : '',
  }
  writeFileSync(manifestFile, JSON.stringify(manifest, null, 2), 'utf8')
  return { ok: status === 'executed', ...manifest, manifestFile }
}

/** Run, then call the existing ingest path; a scan failure never imports data. */
export async function executeScanAndIngest(request, options = {}) {
  const run = await (options.run || runDiscoveryScan)(request, options)
  if (!run.ok) return { ...run, ingested: false }
  const commit = request.commit !== false
  let ingest
  try {
    ingest = await options.ingest({ file: run.outputFile, kind: run.kind, commit, argv: run.argv })
  } catch (error) {
    ingest = { ok: false, error: String(error?.message || error) }
  }
  const hasFindings = Number(ingest.assets || 0) > 0 || Number(ingest.vulns || 0) > 0
  const imported = ingest.ok === true && commit && hasFindings
  const final = { ...run, ok: ingest.ok === true, ingested: imported, ingest,
    status: ingest.ok === true ? (commit ? (hasFindings ? 'imported' : 'no-findings') : 'previewed') : 'import-failed' }
  // Keep the original tool result and the ingestion outcome together.
  if (run.manifestFile && existsSync(run.manifestFile)) {
    const original = JSON.parse(readFileSync(run.manifestFile, 'utf8'))
    writeFileSync(run.manifestFile, JSON.stringify({
      ...original, status: final.status, ingested: final.ingested, ingestion: ingest,
    }, null, 2), 'utf8')
  }
  return final
}

/**
 * 扫描目标是否落在演练登记的授权范围内（纯函数，便于单测）。
 *
 * 规则：
 *   · 登记了 scope → 必须命中其中的 IP / CIDR / 域名 / *.子域名；
 *   · 没登记 scope → 必须显式 confirm，而不是默认放行。
 * 这道检查以前完全不存在：模型写错一个 IP 就会扫到无关资产。
 */
export function targetInScope(scopes, target, options = {}) {
  const list = (Array.isArray(scopes) ? scopes : []).filter((item) => typeof item === 'string' && item.trim() !== '')
  const raw = String(target || '').trim()
  if (!raw) return { ok: false, reason: 'target required' }
  if (!list.length) {
    return options.confirm === true
      ? { ok: true, reason: 'scope-empty-confirmed' }
      : { ok: false, reason: 'scope-empty-needs-confirm' }
  }
  /* httpx 允许直接给 URL，范围里登记的却是主机/CIDR：先取 hostname 再比对。 */
  let host = raw
  if (/^https?:\/\//i.test(raw)) {
    try { host = new URL(raw).hostname } catch { host = raw }
  }
  const family = isIP(host)
  const probe = {
    id: 'target',
    /* IPv4 与 IPv6 都交给 reviewScope 的字节比较；域名走名字匹配。 */
    ip: family === 4 || family === 6 ? host : '',
    primary_name: host,
    names: host === raw ? [host] : [host, raw],
  }
  const audit = reviewScope([probe], list.join(','), 1)
  const hit = (audit.items || []).find((item) => item.status === 'ip-matched' || item.status === 'name-only')
  return hit ? { ok: true, reason: hit.status, rule: hit.rule } : { ok: false, reason: 'outside-scope', scopes: list }
}
