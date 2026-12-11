/**
 * 只读复核探针
 *
 * 旧实现的 verify() 只读内存 state，等于自证。这里给每条能力配一条
 * 只读命令 + 判据，执行后把回显解析成 cleared / residual / unknown。
 *
 * 约束：本模块只产出命令与判定函数，不自己 spawn；由 agent 注入执行器。
 */

export const PROBES = Object.freeze({
  windows: [
    // 系统工具一律走绝对路径：PATH 里可能有 impacket 的 reg.py 之类同名脚本抢先。
    { id: 'wevtutil-security', capability: 'eventlog-security', command: '& "$env:SystemRoot\\System32\\wevtutil.exe" gli Security', parser: 'wevtutil-gli', clearWhen: 'records-zero' },
    { id: 'wevtutil-system', capability: 'eventlog-system', command: '& "$env:SystemRoot\\System32\\wevtutil.exe" gli System', parser: 'wevtutil-gli', clearWhen: 'records-zero' },
    { id: 'usn-journal', capability: 'usn-journal-clear', command: '& "$env:SystemRoot\\System32\\fsutil.exe" usn queryjournal C:', parser: 'usn-journal', clearWhen: 'journal-young' },
    { id: 'amcache', capability: 'amcache-entry-clear', command: '& "$env:SystemRoot\\System32\\reg.exe" query "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AppCompatFlags\\Compatibility Assistant\\Store" /s', parser: 'line-count', clearWhen: 'lines-under:2' },
    { id: 'psreadline', capability: 'shellhistory-cleanup', command: 'powershell -NoProfile -Command "(Test-Path \\"$env:APPDATA\\Microsoft\\Windows\\PowerShell\\PSReadline\\ConsoleHost_history.txt\\")"', parser: 'boolean', clearWhen: 'false' },
    { id: 'recycle', capability: 'recycle-bin-empty', command: 'powershell -NoProfile -Command "(Get-ChildItem C:\\$Recycle.Bin -Force -ErrorAction SilentlyContinue | Measure-Object).Count"', parser: 'number', clearWhen: 'zero' },
  ],
  linux: [
    { id: 'auth-log', capability: 'syslog-erase-linux', command: 'test -s /var/log/auth.log && echo present || echo absent', parser: 'present-absent', clearWhen: 'absent' },
    { id: 'wtmp-lines', capability: 'wtmp-erase', command: 'last -f /var/log/wtmp 2>/dev/null | wc -l', parser: 'number', clearWhen: 'under:3' },
    { id: 'journal-usage', capability: 'journal-erase-systemd', command: 'journalctl --disk-usage 2>/dev/null', parser: 'disk-usage', clearWhen: 'under:1M' },
    { id: 'bash-history', capability: 'shellhistory-cleanup', command: 'test -f "${HOME}/.bash_history" && wc -l < "${HOME}/.bash_history" || echo 0', parser: 'number', clearWhen: 'under:8' },
    { id: 'audit-rules', capability: 'command-audit-disable', command: 'auditctl -l 2>/dev/null | wc -l', parser: 'number', clearWhen: 'zero' },
    { id: 'audit-log', capability: 'syslog-erase-linux', command: 'test -s /var/log/audit/audit.log && echo present || echo absent', parser: 'present-absent', clearWhen: 'absent' },
  ],
})

const UNITS = { b: 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3, t: 1024 ** 4 }

function familyOf(platform) {
  const value = String(platform || 'auto').toLowerCase()
  if (value === 'windows' || value === 'win32') return 'windows'
  if (value === 'linux') return 'linux'
  return null
}

/** 解析 wevtutil gli 输出。 */
export function parseWevtutilGli(stdout) {
  const text = String(stdout || '')
  // 真实输出是 numberOfLogRecords；旧注释写的是 numberOfRecords，两种都收。
  const records = /numberOf(?:Log)?Records\s*:\s*(\d+)/i.exec(text)
  const lastId = /lastRecordId\s*:\s*(\d+)/i.exec(text)
  const size = /fileSize\s*:\s*(\d+)/i.exec(text)
  return {
    records: records ? Number(records[1]) : null,
    lastRecordId: lastId ? Number(lastId[1]) : null,
    fileSize: size ? Number(size[1]) : null,
  }
}

/** 解析 fsutil usn queryjournal 输出。 */
export function parseUsnJournal(stdout) {
  const text = String(stdout || '')
  const id = /journal\s*ID\s*:\s*(0x[\da-f]+)/i.exec(text)
  const size = /maximum\s*size\s*:\s*(0x[\da-f]+|\d+)/i.exec(text)
  const first = /first\s+usn\s*:\s*(0x[\da-f]+)/i.exec(text)
  const next = /next\s+usn\s*:\s*(0x[\da-f]+)/i.exec(text)
  return {
    journalId: id ? id[1].toLowerCase() : null,
    maximumSize: size ? size[1] : null,
    firstUsn: first ? Number.parseInt(first[1], 16) : null,
    nextUsn: next ? Number.parseInt(next[1], 16) : null,
  }
}

/** 解析 journalctl --disk-usage 输出。 */
export function parseDiskUsage(stdout) {
  const match = /take\s+up\s+([\d.]+)\s*([bkmgt])/i.exec(String(stdout || ''))
  if (!match) return { bytes: null }
  return { bytes: Math.round(Number(match[1]) * (UNITS[match[2].toLowerCase()] || 1)) }
}

/** 通用解析。 */
export function parseProbe(parser, stdout, exitCode = 0) {
  const text = String(stdout == null ? '' : stdout)
  switch (parser) {
    case 'wevtutil-gli': return parseWevtutilGli(text)
    case 'usn-journal': return parseUsnJournal(text)
    case 'disk-usage': return parseDiskUsage(text)
    case 'boolean': return { value: /^\s*true\s*$/i.test(text) }
    case 'present-absent': return { present: /present/i.test(text) && !/absent/i.test(text) }
    case 'number': {
      const match = /(\d+)/.exec(text)
      return { value: match ? Number(match[1]) : null }
    }
    case 'line-count': return { value: text.split(/\r?\n/).filter((line) => line.trim()).length }
    default: return { raw: text, exitCode }
  }
}

function verdict(clearWhen, parsed) {
  if (!parsed) return 'unknown'
  if (clearWhen === 'records-zero') {
    if (parsed.records === null) return 'unknown'
    return parsed.records === 0 ? 'cleared' : 'residual'
  }
  if (clearWhen === 'journal-young') {
    // 刚重建的 journal 从很低的位置开始；Next Usn 很大说明历史记录还在。
    if (!parsed.journalId || parsed.nextUsn === null || parsed.nextUsn === undefined) return 'unknown'
    return parsed.nextUsn < 0x1000000 ? 'cleared' : 'residual'
  }
  if (clearWhen === 'false') {
    if (parsed.value === undefined) return 'unknown'
    return parsed.value === false ? 'cleared' : 'residual'
  }
  if (clearWhen === 'zero') {
    if (parsed.value === null || parsed.value === undefined) return 'unknown'
    return parsed.value === 0 ? 'cleared' : 'residual'
  }
  if (clearWhen === 'absent') {
    if (parsed.present === undefined) return 'unknown'
    return parsed.present === false ? 'cleared' : 'residual'
  }
  if (clearWhen.startsWith('under:')) {
    const limit = clearWhen.slice(6)
    if (/^\d+M$/.test(limit)) {
      if (parsed.bytes === null || parsed.bytes === undefined) return 'unknown'
      return parsed.bytes < Number(limit.slice(0, -1)) * UNITS.m ? 'cleared' : 'residual'
    }
    if (parsed.value === null || parsed.value === undefined) return 'unknown'
    return parsed.value < Number(limit) ? 'cleared' : 'residual'
  }
  if (clearWhen === 'lines-under:2') {
    if (parsed.value === null || parsed.value === undefined) return 'unknown'
    return parsed.value < 2 ? 'cleared' : 'residual'
  }
  return 'unknown'
}

/**
 * 取该平台该能力集合对应的探针。
 * @param {{platform?: string, capabilities?: string[]}} input
 */
export function probesFor(input = {}) {
  const family = familyOf(input.platform)
  if (!family) return []
  const wanted = Array.isArray(input.capabilities) ? input.capabilities.map(String) : []
  const pool = PROBES[family] || []
  if (!wanted.length) return pool.map((probe) => ({ ...probe }))
  return pool
    .filter((probe) => wanted.includes(probe.capability))
    .map((probe) => ({ ...probe }))
}

/**
 * 判定单条。
 * @param {{probe: object, exitCode?: number, stdout?: string}} input
 */
export function judgeProbe(input = {}) {
  const probe = input.probe || {}
  const exitCode = Number.isFinite(input.exitCode) ? input.exitCode : 0
  const parsed = parseProbe(probe.parser, input.stdout, exitCode)
  const status = verdict(probe.clearWhen, parsed)
  return {
    id: probe.id || 'unknown',
    capability: probe.capability || '',
    command: probe.command || '',
    status,
    parsed,
    evidence: String(input.stdout || '').slice(0, 800),
    exitCode,
  }
}

/**
 * 汇总。complete 要求全部 cleared 且至少一条。
 * @param {{rows?: object[]}} input
 */
export function evaluateProbes(input = {}) {
  const rows = Array.isArray(input.rows) ? input.rows : []
  const cleared = rows.filter((row) => row.status === 'cleared').map((row) => row.capability)
  const residuals = rows.filter((row) => row.status === 'residual').map((row) => ({ capability: row.capability, evidence: row.evidence }))
  const unknown = rows.filter((row) => row.status === 'unknown').map((row) => row.capability)
  return {
    schemaVersion: 1,
    rows,
    cleared,
    residuals,
    unknown,
    complete: rows.length > 0 && cleared.length === rows.length,
    note: 'unknown 不算清除；residual 附回显原文，可复核。',
  }
}
