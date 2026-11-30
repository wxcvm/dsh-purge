/**
 * 提权路径目录与匹配（Phase 4.1 / M4.1.6）
 *
 * 知识库 + 事实匹配：调用方给出已知事实（suid、sudo NOPASSWD、可写 cron…），
 * 模块返回候选路径与验证命令。不执行命令、不枚举系统。
 */

export const PRIVESC_PATHS = Object.freeze([
  {
    id: 'linux-suid',
    platform: 'linux',
    name: 'SUID 可执行文件',
    signal: 'suid',
    check: 'find / -perm -4000 -type f 2>/dev/null',
    exploitHint: '对照 GTFOBins 查该二进制能否逃逸',
    risk: 'medium',
  },
  {
    id: 'linux-sudo-nopasswd',
    platform: 'linux',
    name: 'sudo NOPASSWD',
    signal: 'sudoNopasswd',
    check: 'sudo -n -l 2>/dev/null',
    exploitHint: '确认可无密码执行的具体命令与其参数空间',
    risk: 'high',
  },
  {
    id: 'linux-capabilities',
    platform: 'linux',
    name: '文件 capabilities',
    signal: 'capabilities',
    check: 'getcap -r / 2>/dev/null',
    exploitHint: 'cap_setuid/cap_dac_read_search 等组合可直接提权',
    risk: 'high',
  },
  {
    id: 'linux-cron-writable',
    platform: 'linux',
    name: '可写 cron/定时任务',
    signal: 'cronWritable',
    check: 'ls -la /etc/cron* /var/spool/cron 2>/dev/null',
    exploitHint: '确认任务执行身份与写入窗口',
    risk: 'high',
  },
  {
    id: 'linux-systemd-unit',
    platform: 'linux',
    name: '可写 systemd unit',
    signal: 'systemdWritable',
    check: 'find /etc/systemd /lib/systemd -writable -type f 2>/dev/null',
    exploitHint: '确认 unit 是否以 root 运行且可重新加载',
    risk: 'high',
  },
  {
    id: 'linux-kernel-cve',
    platform: 'linux',
    name: '内核漏洞面',
    signal: 'kernelVersion',
    check: 'uname -a',
    exploitHint: '按内核版本对照公开 CVE 的受影响区间，不做版本猜测',
    risk: 'critical',
  },
  {
    id: 'windows-token',
    platform: 'windows',
    name: 'Token 权限',
    signal: 'tokenPrivileges',
    check: 'whoami /priv',
    exploitHint: 'SeImpersonate/SeAssignPrimaryToken 可走 potato 系路径',
    risk: 'high',
  },
  {
    id: 'windows-service',
    platform: 'windows',
    name: '服务权限',
    signal: 'serviceWritable',
    check: 'sc qc <service>',
    exploitHint: '确认服务二进制路径可写且服务以高权限运行',
    risk: 'high',
  },
  {
    id: 'windows-uac',
    platform: 'windows',
    name: 'UAC 绕过面',
    signal: 'uacLevel',
    check: 'reg query HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System',
    exploitHint: '仅在管理员组且 UAC 非最高级别时有意义',
    risk: 'medium',
  },
])

/** 列出路径。 */
export function listPrivescPaths(filter = {}) {
  const platform = filter.platform ? String(filter.platform) : null
  return PRIVESC_PATHS
    .filter((path) => !platform || path.platform === platform)
    .map((path) => ({ ...path }))
}

/**
 * 按事实匹配候选路径。
 *
 * @param {{platform?: 'linux'|'windows', facts?: object, limit?: number}} [input]
 * @returns {{schemaVersion: number, candidates: object[], unverified: object[], note: string}}
 */
export function planPrivesc(input = {}) {
  const platform = input.platform === undefined ? 'linux' : String(input.platform)
  if (platform !== 'linux' && platform !== 'windows') throw new Error('unsupported platform: ' + platform)
  const facts = input.facts && typeof input.facts === 'object' ? input.facts : {}
  const limit = Number.isFinite(input.limit) ? Math.max(1, Math.min(20, Math.trunc(input.limit))) : 10

  const pool = PRIVESC_PATHS.filter((path) => path.platform === platform)
  const candidates = []
  const unverified = []
  for (const path of pool) {
    if (!Object.prototype.hasOwnProperty.call(facts, path.signal)) {
      unverified.push({ id: path.id, name: path.name, signal: path.signal, check: path.check })
      continue
    }
    const value = facts[path.signal]
    if (value === false || value === null || value === undefined) continue
    candidates.push({
      id: path.id,
      name: path.name,
      signal: path.signal,
      observed: value,
      check: path.check,
      exploitHint: path.exploitHint,
      risk: path.risk,
    })
  }

  const order = { critical: 0, high: 1, medium: 2, low: 3 }
  candidates.sort((a, b) => (order[a.risk] ?? 9) - (order[b.risk] ?? 9) || String(a.id).localeCompare(String(b.id)))

  return {
    schemaVersion: 1,
    candidates: candidates.slice(0, limit),
    unverified,
    note: '知识匹配：未执行任何检查命令；observed 仅反映调用方提供的断言，需在实际环境复核',
  }
}
