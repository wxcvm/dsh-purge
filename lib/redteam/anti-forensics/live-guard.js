/**
 * 目标侧采集检测（反反取证）
 *
 * 清日志时如果对方正在采集，动作本身会被写进采集结果。这里先判定"有没有人在看"，
 * 再决定 proceed / degrade / abort。
 *
 * 纯函数：调用方给进程名/服务名/文件路径，本模块只做匹配与分级。
 */

export const COLLECTOR_SIGNATURES = Object.freeze([
  { id: 'volatility', kind: 'tool', pattern: /vol(?:atility)?(?:\.py|\.exe)?$/i, platform: 'windows', risk: 'critical', note: '内存镜像采集中' },
  { id: 'winpmem', kind: 'tool', pattern: /winpmem/i, platform: 'windows', risk: 'critical', note: '物理内存采集' },
  { id: 'dumpit', kind: 'tool', pattern: /dumpit/i, platform: 'windows', risk: 'critical', note: '内存转储' },
  { id: 'ftk-imager', kind: 'tool', pattern: /ftkimager|ftk\s*imager/i, platform: 'windows', risk: 'critical', note: '磁盘镜像' },
  { id: 'kape', kind: 'tool', pattern: /(?:^|[\\/])kape(?:\.exe)?$/i, platform: 'windows', risk: 'high', note: '批量取证收集' },
  { id: 'velociraptor', kind: 'tool', pattern: /velociraptor/i, platform: 'any', risk: 'critical', note: '端点实时采集' },
  { id: 'sysmon', kind: 'service', pattern: /sysmon/i, platform: 'windows', risk: 'high', note: '每 1s 落一条进程/网络事件' },
  { id: 'wec', kind: 'service', pattern: /wecsvc|windows event collector/i, platform: 'windows', risk: 'high', note: '事件实时转发到收集器' },
  { id: 'defender', kind: 'service', pattern: /windefend|sense|defender/i, platform: 'windows', risk: 'high', note: 'EDR/AV 用户态钩子' },
  { id: 'crowdstrike', kind: 'service', pattern: /csfalcon|crowdstrike/i, platform: 'windows', risk: 'critical', note: '自保护 EDR' },
  { id: 'sentinelone', kind: 'service', pattern: /sentinelone|sentinelagent/i, platform: 'windows', risk: 'critical', note: '自保护 EDR' },
  { id: 'carbonblack', kind: 'service', pattern: /carbonblack|cbdefense/i, platform: 'windows', risk: 'critical', note: '自保护 EDR' },
  { id: 'auditd', kind: 'service', pattern: /auditd/i, platform: 'linux', risk: 'high', note: 'execve/connect 全量审计' },
  { id: 'falco', kind: 'service', pattern: /falco/i, platform: 'linux', risk: 'critical', note: 'eBPF 运行时检测' },
  { id: 'tetragon', kind: 'service', pattern: /tetragon/i, platform: 'linux', risk: 'critical', note: 'eBPF 运行时检测' },
  { id: 'tcpdump', kind: 'tool', pattern: /tcpdump|tshark|dumpcap|wireshark/i, platform: 'any', risk: 'critical', note: '抓包中，清除动作会进 pcap' },
  { id: 'log-shipper', kind: 'tool', pattern: /auditbeat|filebeat|fluent-bit|vector|osquery/i, platform: 'any', risk: 'high', note: '日志转发代理在线' },
  { id: 'journal-upload', kind: 'service', pattern: /systemd-journal-upload/i, platform: 'linux', risk: 'high', note: 'journal 远程上报' },
  { id: 'rsyslog-remote', kind: 'config', pattern: /^\s*[^#].*@@/mi, platform: 'linux', risk: 'high', note: 'syslog 远程转发已配置' },
])

function familyOf(platform) {
  const value = String(platform || 'auto').toLowerCase()
  if (value === 'windows' || value === 'win32') return 'windows'
  if (value === 'linux') return 'linux'
  return 'auto'
}

/**
 * 判定采集面。
 *
 * @param {{platform?: string, processes?: string[], services?: string[], configs?: string[]}} input
 * @returns {{schemaVersion: number, platform: string, findings: object[], level: 'clear'|'watch'|'degrade'|'abort', blocked: boolean, actions: string[], note: string}}
 */
export function analyzeLiveGuard(input = {}) {
  const family = familyOf(input.platform)
  const processes = Array.isArray(input.processes) ? input.processes.map(String) : []
  const services = Array.isArray(input.services) ? input.services.map(String) : []
  const configs = Array.isArray(input.configs) ? input.configs.map(String) : []

  const findings = []
  const seen = new Set()

  const probe = (values, kind) => {
    for (const value of values) {
      const text = String(value).trim()
      if (!text) continue
      // 进程行常带参数（`volatility.exe -f mem.raw`）；取整行与首个 token 一起试。
      const variants = kind === 'tool' ? [text, text.split(/\s+/)[0]] : [text]
      for (const signature of COLLECTOR_SIGNATURES) {
        if (signature.kind !== kind) continue
        if (signature.platform !== 'any' && signature.platform !== family) continue
        if (!variants.some((candidate) => signature.pattern.test(candidate))) continue
        if (seen.has(signature.id)) break
        seen.add(signature.id)
        findings.push({ id: signature.id, kind, risk: signature.risk, note: signature.note, evidence: text.slice(0, 120) })
        break
      }
    }
  }

  probe(processes, 'tool')
  probe(services, 'service')
  probe(configs, 'config')

  const critical = findings.filter((item) => item.risk === 'critical')
  const high = findings.filter((item) => item.risk === 'high')

  let level = 'clear'
  if (critical.length) level = 'abort'
  else if (high.length >= 2) level = 'degrade'
  else if (high.length === 1) level = 'watch'

  const actions = []
  if (level === 'abort') {
    actions.push('有实时采集（内存/抓包/实时 EDR）在跑：不要从 shell 执行清除，改离线/内存路径或中止')
    actions.push('先把采集进程、启动时间、命令行记进回执，再决定是否继续')
  } else if (level === 'degrade') {
    actions.push('多个高干扰采集面在线：先做 phase 1 静默遥测，再清；每条命令记 residual 可能性')
  } else if (level === 'watch') {
    actions.push('单个采集面在线：可继续，但清除动作本身会被记一条，复核时按 residual 处理')
  } else {
    actions.push('未发现采集面；仍按阶段执行并在 phase 9 复核')
  }

  return {
    schemaVersion: 1,
    platform: family,
    findings,
    level,
    blocked: level === 'abort',
    actions,
    note: '只看调用方给的进程/服务/配置；未枚举的系统不在结论里。',
  }
}

/**
 * 生成采集面盘点命令（只读），供调用方执行后回填 analyzeLiveGuard。
 * @param {string} platform
 */
export function collectCommands(platform) {
  const family = familyOf(platform)
  if (family === 'windows') {
    return [
      'Get-Process | Select-Object -ExpandProperty ProcessName',
      'Get-Service | Select-Object -ExpandProperty Name',
      'wecutil gr',
    ]
  }
  if (family === 'linux') {
    return [
      'ps -eo comm=',
      'systemctl list-units --type=service --state=running --no-legend | awk \'{print $1}\'',
      'grep -h "^[[:space:]]*[^#].*@@" /etc/rsyslog.conf /etc/rsyslog.d/*.conf 2>/dev/null',
    ]
  }
  return []
}
