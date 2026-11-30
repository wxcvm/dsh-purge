/**
 * 自适应清除策略（Phase 5.3 / M5.3.2）
 *
 * 依据已发现的取证痕迹（通常来自 `anti-forensics-ext/forensics-counter` 的
 * findings）调整策略级别与能力集合。纯映射：不执行清除。
 */

export const STRATEGIES = Object.freeze(['safe', 'balanced', 'aggressive'])

const CAPABILITY_LADDER = Object.freeze({
  safe: ['shellhistory-cleanup', 'browser-history-nuke', 'artifact-discovery'],
  balanced: [
    'shellhistory-cleanup', 'browser-history-nuke', 'artifact-discovery',
    'eventlog-purge-windows', 'syslog-erase-linux', 'network-capture-wipe', 'timestamp-spoofing',
  ],
  aggressive: [
    'file-secure-delete', 'file-metadata-spoof', 'eventlog-purge-windows', 'syslog-erase-linux',
    'journal-erase-systemd', 'network-capture-wipe', 'proxy-log-cleanup', 'firewall-log-erase',
    'memory-forensics-anti', 'swap-wipe', 'hibernation-file-delete', 'shellhistory-cleanup',
    'command-audit-disable', 'browser-history-nuke', 'timestamp-spoofing',
    'anti-forensics-timeline-desync',
  ],
})

/** 依据发现推算策略。 */
export function adaptStrategy(input = {}) {
  const findings = Array.isArray(input.findings) ? input.findings.filter((item) => item && typeof item === 'object') : []
  const base = input.base === undefined ? 'balanced' : String(input.base)
  if (!STRATEGIES.includes(base)) throw new Error('unknown base strategy: ' + base)

  const kinds = new Set(findings.map((finding) => String(finding.kind || '')))
  const tools = findings.filter((finding) => finding.kind === 'tool-process').map((finding) => String(finding.tool || ''))
  const reasons = []
  let strategy = base

  if (kinds.has('tool-process')) {
    strategy = 'aggressive'
    reasons.push('检测到取证工具进程：' + (tools.join(',') || 'unknown'))
  } else if (kinds.has('image-or-dump')) {
    if (strategy === 'safe') strategy = 'balanced'
    reasons.push('检测到镜像/转储文件')
  } else {
    reasons.push('未发现取证痕迹，保持 ' + strategy)
  }
  if (findings.length === 0) reasons.push('无输入发现')

  const order = { safe: 0, balanced: 1, aggressive: 2 }
  // 不允许降到 base 以下
  if (order[strategy] < order[base]) { strategy = base; reasons.push('不得低于基础策略') }

  return {
    schemaVersion: 1,
    strategy,
    capabilities: [...CAPABILITY_LADDER[strategy]],
    reasons,
    note: '策略映射：不执行清除；能力集合只是候选，实际执行仍需逐项确认',
  }
}
