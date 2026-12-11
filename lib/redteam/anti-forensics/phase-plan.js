/**
 * 阶段化编排
 *
 * 旧实现按能力数组顺序 for 循环：先清日志、后停遥测，于是清完又被采集一遍。
 * 这里把 0–9 阶段固定下来，每阶段有门禁与并发标记，能力按阶段归位。
 *
 * 纯规划：只产出阶段队列，不执行。
 */

export const PHASES = Object.freeze([
  { id: 0, key: 'recon', name: '只读盘点', gate: 'none', parallel: true, goal: '确认哪些取证面存在、哪些遥测在跑' },
  { id: 1, key: 'silence', name: '静默遥测', gate: 'warn', parallel: false, goal: '先断审计策略 / PowerShell 日志 / Sysmon / WEF / 远程转发，否则后面的清除会被重新采集' },
  { id: 2, key: 'memory', name: '内存与页文件', gate: 'warn', parallel: false, goal: '页文件、休眠、交换分区、崩溃转储' },
  { id: 3, key: 'logs', name: '日志通道与 syslog', gate: 'block', parallel: true, goal: '只清通道不删文件；先 auditpol 再清 Security' },
  { id: 4, key: 'files', name: '文件与命令历史', gate: 'block', parallel: true, goal: '历史、临时文件、回收站、SSH 客户端痕迹' },
  { id: 5, key: 'fs', name: '文件系统与时间线一致性', gate: 'block', parallel: false, goal: 'USN、$MFT、ext4 journal、时间戳对齐' },
  { id: 6, key: 'indexes', name: '索引与数据库', gate: 'block', parallel: true, goal: 'Amcache、SRUM、ActivitiesCache、Search、浏览器、启动项' },
  { id: 7, key: 'network', name: '网络面', gate: 'block', parallel: true, goal: 'DNS/ARP、网络位置、WLAN、RDP、SMB 挂载' },
  { id: 8, key: 'restore', name: '恢复遥测', gate: 'warn', parallel: false, goal: '把 phase 1 改过的策略按需要恢复；不恢复则记残留' },
  { id: 9, key: 'verify', name: '只读复核', gate: 'warn', parallel: true, goal: '逐项 cleared/residual/unknown，residual 附证据' },
])

const PHASE_BY_ID = new Map(PHASES.map((phase) => [phase.id, phase]))

export function getPhase(id) {
  return PHASE_BY_ID.get(Number(id)) || null
}

/**
 * 把能力集合按阶段分组。
 *
 * @param {{capabilities?: string[], artifacts?: object[], platform?: string, skipPhases?: number[], maxParallel?: number}} input
 */
export function planPhases(input = {}) {
  const capabilities = Array.isArray(input.capabilities) ? input.capabilities.map(String) : []
  const artifacts = Array.isArray(input.artifacts) ? input.artifacts : []
  const skip = new Set((Array.isArray(input.skipPhases) ? input.skipPhases : []).map(Number))
  const maxParallel = Number.isInteger(input.maxParallel) ? Math.max(1, Math.min(16, input.maxParallel)) : 4

  // 能力没有显式阶段时，用图谱里最早出现的阶段。
  const phaseOfCapability = new Map()
  for (const artifact of artifacts) {
    if (!Number.isInteger(artifact.phase)) continue
    const current = phaseOfCapability.get(artifact.capability)
    if (current === undefined || artifact.phase < current) phaseOfCapability.set(artifact.capability, artifact.phase)
  }

  const buckets = new Map()
  const unmapped = []
  for (const capability of capabilities) {
    const phase = phaseOfCapability.get(capability)
    if (phase === undefined) { unmapped.push(capability); continue }
    if (!buckets.has(phase)) buckets.set(phase, [])
    buckets.get(phase).push(capability)
  }

  const plan = PHASES
    .filter((phase) => !skip.has(phase.id))
    .map((phase) => {
      const list = buckets.get(phase.id) || []
      return {
        id: phase.id,
        key: phase.key,
        name: phase.name,
        goal: phase.goal,
        gate: phase.gate,
        parallel: phase.parallel,
        capabilities: list,
        artifacts: artifacts.filter((artifact) => artifact.phase === phase.id).map((artifact) => artifact.id),
        empty: list.length === 0,
      }
    })

  const active = plan.filter((phase) => !phase.empty)
  const waves = []
  for (const phase of active) {
    const size = phase.parallel ? maxParallel : 1
    for (let index = 0; index < phase.capabilities.length; index += size) {
      waves.push({
        phase: phase.id,
        items: phase.capabilities.slice(index, index + size),
      })
    }
  }

  return {
    schemaVersion: 1,
    platform: input.platform ? String(input.platform) : 'auto',
    phases: plan,
    active: active.map((phase) => phase.id),
    waves,
    unmapped,
    maxParallel,
    note: 'phase 3 起 gate=block：前序失败即停，避免"清完又被采集"；phase 9 的 unknown 不计清除。',
  }
}

/**
 * 判定是否允许继续到下一阶段。
 * @param {{phase: object, failed?: boolean}} input
 */
export function phaseGate(input = {}) {
  const phase = input.phase || {}
  const failed = input.failed === true
  if (!failed) return { proceed: true, reason: null }
  if (phase.gate === 'block') {
    return { proceed: false, reason: `阶段 ${phase.id} ${phase.name} 失败；后续阶段依赖它的结果，停止而不是继续清` }
  }
  return { proceed: true, reason: `阶段 ${phase.id} ${phase.name} 失败；继续但把该项记入 residual` }
}

/**
 * 与一致性修复合并：phase 3 带 pre 命令，phase 5 带 post 命令。
 * @param {{phases?: object[], coherence?: object}} input
 */
export function mergeCoherence(input = {}) {
  const phases = Array.isArray(input.phases) ? input.phases : []
  const coherence = input.coherence || { phases: { pre: [], post: [] } }
  const pre = coherence.phases?.pre || []
  const post = coherence.phases?.post || []
  return phases.map((phase) => ({
    ...phase,
    preCommands: phase.id === 3 ? pre.flatMap((item) => item.commands) : [],
    postCommands: phase.id === 5 ? post.flatMap((item) => item.commands) : [],
  }))
}