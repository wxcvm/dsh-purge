/**
 * 横向移动规划（Phase 4.2 / M4.2.2）
 *
 * 按物料类型（密码/哈希/密钥/票据）与目标协议给候选方法，标注所需工具、
 * 检测面与失败原因。纯规划：不建立连接。
 */

export const LATERAL_METHODS = Object.freeze([
  {
    id: 'ssh-key',
    name: 'SSH 密钥登录',
    protocols: ['ssh'],
    credTypes: ['key', 'password'],
    platform: ['linux', 'windows'],
    tool: 'SessionTransport.ssh / lateral-executor.executeSSH',
    detection: 'auth.log 的 publickey 记录',
    risk: 'low',
  },
  {
    id: 'winrm',
    name: 'WinRM 远程执行',
    protocols: ['winrm'],
    credTypes: ['password', 'hash', 'ticket'],
    platform: ['windows'],
    tool: 'lateral-executor.executeWinRM',
    detection: 'WinRM 操作日志与 5985 连接',
    risk: 'medium',
  },
  {
    id: 'smb-exec',
    name: 'SMB 远程执行',
    protocols: ['smb'],
    credTypes: ['password', 'hash', 'ticket'],
    platform: ['windows'],
    tool: 'netexec smb / impacket',
    detection: '4624/4688 与 SMB 会话',
    risk: 'medium',
  },
  {
    id: 'wmi',
    name: 'WMI 远程执行',
    protocols: ['wmi'],
    credTypes: ['password', 'hash', 'ticket'],
    platform: ['windows'],
    tool: 'impacket-wmiexec',
    detection: 'WMI-Activity 日志',
    risk: 'medium',
  },
  {
    id: 'k8s-api',
    name: 'K8s API 横向',
    protocols: ['k8s'],
    credTypes: ['ticket', 'token', 'key'],
    platform: ['linux'],
    tool: 'kubectl --token / SA token',
    detection: 'API Server 审计日志',
    risk: 'high',
  },
  {
    id: 'cloud-token',
    name: '云凭据横向',
    protocols: ['cloud'],
    credTypes: ['token', 'key'],
    platform: ['linux', 'windows'],
    tool: '厂商 CLI / AssumeRole',
    detection: 'CloudTrail / 操作审计',
    risk: 'high',
  },
])

/** 列出方法。 */
export function listLateralMethods() {
  return LATERAL_METHODS.map((method) => ({ ...method, protocols: [...method.protocols], credTypes: [...method.credTypes], platform: [...method.platform] }))
}

/**
 * @param {{platform?: 'linux'|'windows', credType?: string, protocols?: string[], hostCount?: number, limit?: number}} [input]
 */
export function planLateral(input = {}) {
  const platform = input.platform === undefined ? 'linux' : String(input.platform)
  if (platform !== 'linux' && platform !== 'windows') throw new Error('unsupported platform: ' + platform)
  const credType = input.credType === undefined ? 'password' : String(input.credType)
  const protocols = Array.isArray(input.protocols) && input.protocols.length ? input.protocols.map(String) : null
  const hostCount = Number.isFinite(input.hostCount) ? Math.max(1, Math.trunc(input.hostCount)) : 1
  const limit = Number.isFinite(input.limit) ? Math.max(1, Math.min(20, Math.trunc(input.limit))) : 10

  const candidates = []
  const skipped = []
  for (const method of LATERAL_METHODS) {
    if (!method.platform.includes(platform)) { skipped.push({ id: method.id, reason: 'platform' }); continue }
    if (!method.credTypes.includes(credType)) { skipped.push({ id: method.id, reason: 'cred-type' }); continue }
    if (protocols && !method.protocols.some((protocol) => protocols.includes(protocol))) {
      skipped.push({ id: method.id, reason: 'protocol' })
      continue
    }
    candidates.push({
      id: method.id,
      name: method.name,
      protocol: method.protocols[0],
      tool: method.tool,
      detection: method.detection,
      risk: method.risk,
      hostCount,
    })
  }

  const order = { low: 0, medium: 1, high: 2 }
  candidates.sort((a, b) => (order[a.risk] ?? 9) - (order[b.risk] ?? 9) || String(a.id).localeCompare(String(b.id)))

  return {
    schemaVersion: 1,
    candidates: candidates.slice(0, limit),
    skipped,
    note: '选型输出：未建立任何连接；检测面仅列已知日志位置，实际是否记录以目标配置为准',
  }
}
