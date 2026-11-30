/**
 * 远程控制通道规划（Phase 4.2 / M4.2.3）
 *
 * 按平台、出口形态、是否需要持久化与隐蔽级别，给出通道候选与步骤骨架。
 * 纯规划：不建立连接、不生成载荷、不写配置。
 */

export const REMOTE_CHANNELS = Object.freeze([
  {
    id: 'ssh',
    name: 'SSH 会话',
    platform: ['linux'],
    egress: ['direct', 'proxy', 'tunnel'],
    stealth: 'medium',
    persistence: false,
    tool: 'SessionTransport.ssh',
    cleanup: '退出会话并清理 authorized_keys 增项',
  },
  {
    id: 'winrm',
    name: 'WinRM 会话',
    platform: ['windows'],
    egress: ['direct', 'proxy'],
    stealth: 'medium',
    persistence: false,
    tool: 'SessionTransport.winrm',
    cleanup: '关闭会话并核对 WinRM 配置未变更',
  },
  {
    id: 'reverse-proxy',
    name: '反向代理隧道',
    platform: ['linux', 'windows'],
    egress: ['tunnel', 'proxy'],
    stealth: 'high',
    persistence: false,
    tool: 'chisel / frp / iox',
    cleanup: '停止隧道进程并确认端口已释放',
  },
  {
    id: 'webshell',
    name: 'WebShell 通道',
    platform: ['linux', 'windows'],
    egress: ['direct', 'proxy'],
    stealth: 'low',
    persistence: true,
    tool: 'webshell-management',
    cleanup: '删除落地文件并核对访问日志',
  },
  {
    id: 'c2',
    name: 'C2 会话',
    platform: ['linux', 'windows'],
    egress: ['tunnel', 'proxy'],
    stealth: 'high',
    persistence: true,
    tool: 'C2Manager（sliver / cobalt-strike 桥）',
    cleanup: '注销 beacon 并清理持久化项',
  },
])

/** 列出通道。 */
export function listRemoteChannels() {
  return REMOTE_CHANNELS.map((channel) => ({
    ...channel,
    platform: [...channel.platform],
    egress: [...channel.egress],
  }))
}

/**
 * @param {{platform?: 'linux'|'windows', egress?: 'direct'|'proxy'|'tunnel',
 *          stealth?: 'low'|'medium'|'high', persistence?: boolean, limit?: number}} [input]
 */
export function planRemoteControl(input = {}) {
  const platform = input.platform === undefined ? 'linux' : String(input.platform)
  if (platform !== 'linux' && platform !== 'windows') throw new Error('unsupported platform: ' + platform)
  const egress = input.egress === undefined ? 'direct' : String(input.egress)
  if (!['direct', 'proxy', 'tunnel'].includes(egress)) throw new Error('unsupported egress: ' + egress)
  const stealth = input.stealth === undefined ? 'medium' : String(input.stealth)
  if (!['low', 'medium', 'high'].includes(stealth)) throw new Error('unsupported stealth: ' + stealth)
  const persistence = input.persistence === true
  const limit = Number.isFinite(input.limit) ? Math.max(1, Math.min(10, Math.trunc(input.limit))) : 5

  const order = { low: 0, medium: 1, high: 2 }
  const candidates = []
  const skipped = []
  for (const channel of REMOTE_CHANNELS) {
    if (!channel.platform.includes(platform)) { skipped.push({ id: channel.id, reason: 'platform' }); continue }
    if (!channel.egress.includes(egress)) { skipped.push({ id: channel.id, reason: 'egress' }); continue }
    if (persistence && !channel.persistence) { skipped.push({ id: channel.id, reason: 'no-persistence' }); continue }
    // 隐蔽级别：候选的 stealth 不得低于要求
    if (order[channel.stealth] < order[stealth]) { skipped.push({ id: channel.id, reason: 'stealth' }); continue }
    candidates.push({
      id: channel.id,
      name: channel.name,
      egress,
      stealth: channel.stealth,
      persistence: channel.persistence,
      tool: channel.tool,
      steps: [
        { order: 1, action: 'establish', detail: '按通道建立会话，记录远端标识' },
        { order: 2, action: 'verify', detail: '执行只读命令确认权限与出口' },
        { order: 3, action: 'cleanup', detail: channel.cleanup },
      ],
    })
  }
  candidates.sort((a, b) => (order[b.stealth] ?? 9) - (order[a.stealth] ?? 9) || String(a.id).localeCompare(String(b.id)))

  return {
    schemaVersion: 1,
    platform,
    egress,
    stealth,
    persistence,
    candidates: candidates.slice(0, limit),
    skipped,
    note: '只读规划：未建立连接、未生成载荷、未写配置；establish/verify 由调用方在授权范围内执行',
  }
}
