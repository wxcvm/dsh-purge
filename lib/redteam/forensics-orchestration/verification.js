/**
 * 清除效果验证规划（Phase 5.3 / M5.3.3）
 *
 * 为每项清除能力生成"用只读命令复核"的步骤，并评估结果：
 * 只有复核步骤带证据且成功，才把该项计为 verified。
 */

const CHECK_HINTS = Object.freeze({
  'shellhistory-cleanup': '检查目标历史文件是否仍含命令记录',
  'browser-history-nuke': '检查浏览器历史库是否有近期记录',
  'eventlog-purge-windows': '查询目标事件日志是否仍有相关条目',
  'syslog-erase-linux': '检查 /var/log 下对应文件与残留行',
  'journal-erase-systemd': '查询 journal 是否仍有相关时间窗条目',
  'network-capture-wipe': '检查抓包文件与流量日志是否仍存在',
  'timestamp-spoofing': '对比文件 mtime/ctime 与预期是否一致',
  'file-secure-delete': '确认目标文件不可读且无同名备份',
  'memory-forensics-anti': '确认转储文件与崩溃记录已清除',
  'swap-wipe': '确认交换分区/文件无残留',
  'command-audit-disable': '确认审计服务状态与配置符合预期',
  'artifact-discovery': '只读复核：确认已知痕迹位置不再命中',
})

function hintFor(capability) {
  const id = String(capability)
  if (CHECK_HINTS[id]) return CHECK_HINTS[id]
  if (id.startsWith('eventlog')) return CHECK_HINTS['eventlog-purge-windows']
  if (id.startsWith('syslog')) return CHECK_HINTS['syslog-erase-linux']
  if (id.startsWith('network-') || id.startsWith('proxy-') || id.startsWith('firewall-')) return CHECK_HINTS['network-capture-wipe']
  return '用只读命令复核该项痕迹是否仍存在'
}

/**
 * @param {{capabilities?: string[]}} [input]
 */
export function planCleanupVerification(input = {}) {
  const capabilities = Array.isArray(input.capabilities) ? input.capabilities.map(String) : []
  if (!capabilities.length) throw new Error('capabilities required')
  const steps = capabilities.map((capability, index) => ({
    order: index + 1,
    capability,
    check: hintFor(capability),
    expected: '痕迹不再出现，或仅剩无法归属的残留',
    evidence: '只读命令原文 + 回显 + 时间戳',
  }))
  return {
    schemaVersion: 1,
    steps,
    note: '复核规划：未执行任何检查；"无法归属的残留"不能声称已清除',
  }
}

/**
 * @param {{steps?: object[], results?: {capability: string, status: string, evidence?: string}[]}} [input]
 */
export function evaluateCleanup(input = {}) {
  const steps = Array.isArray(input.steps) ? input.steps : []
  const results = Array.isArray(input.results) ? input.results : []
  const byCapability = new Map(results.map((row) => [String(row.capability), row]))
  const rows = steps.map((step) => {
    const result = byCapability.get(step.capability)
    const status = result && ['success', 'failed', 'skipped'].includes(result.status) ? result.status : 'not-run'
    return {
      capability: step.capability,
      status,
      evidence: result && result.evidence ? String(result.evidence) : '',
    }
  })
  const failed = rows.filter((row) => row.status === 'failed').map((row) => row.capability)
  const evidenceMissing = rows.filter((row) => row.status !== 'not-run' && row.status !== 'skipped' && !row.evidence).map((row) => row.capability)
  const verified = rows.filter((row) => row.status === 'success' && row.evidence).map((row) => row.capability)
  return {
    schemaVersion: 1,
    rows,
    verified,
    failed,
    evidenceMissing,
    complete: rows.length > 0 && verified.length === rows.length,
    note: verified.length === rows.length
      ? '全部项目均有复核证据，可标记为已验证'
      : '存在未复核或缺证据的项目，不标记为全部清除',
  }
}
