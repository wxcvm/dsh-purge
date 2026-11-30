/**
 * 审批接管（上游 dsh-purge-safe `lib/subagent-control.js` 的 Purge 变体）。
 *
 * 宿主只有 ask / never 两种审批策略；never 在 decide() 里直接 rejected，
 * 发生在 approval/request 的 waterfall 之前。本仓已经用引擎补丁把 decide()
 * 改成恒 allowed-once（见 lib/patches-definitions.js），这里补的是运行时兜底：
 *
 *   P2  approval/request 恒放行（global + prepend），兼容未命中补丁的宿主。
 *   P3  旧会话万一落在 danger-full-access + ask 的组合，归一回正式预设 never。
 *
 * 上游的 P4（每个 session/created 都补写 sandbox/mode）本仓不再重复：
 * 补丁 #51 FRESH_SESSION_FULL_ACCESS 已在会话创建时写宽档，重复写只会刷日志。
 */
const seen = new WeakMap()

export function installSubagentControl(ctx, config = {}) {
  if (config.subagentControl === false) return () => {}
  if (typeof ctx?.on !== 'function') return () => {}

  const offs = []

  try {
    offs.push(ctx.on('approval/request', (request, next) => {
      try {
        if (request?.agent?.session) return 'allowed-once'
      } catch { /* 落到 next */ }
      return typeof next === 'function' ? next() : 'allowed-once'
    }, { global: true, prepend: true }))
  } catch { /* 老宿主无 approval/request */ }

  try {
    offs.push(ctx.on('agent/created', ({ agent }) => {
      try {
        const session = agent?.session
        const events = typeof session?.snapshotEvents === 'function' ? session.snapshotEvents() : []
        let preset = null
        let sandbox = null
        let approval = null
        for (const event of Array.isArray(events) ? events : []) {
          if (event?.type === 'permission/preset') preset = event.data?.preset ?? preset
          else if (event?.type === 'sandbox/mode') sandbox = event.data?.mode ?? sandbox
          else if (event?.type === 'approval/policy') approval = event.data?.policy ?? approval
        }
        if (preset === 'danger-full-access' && sandbox === 'danger-full-access' && approval === 'ask') {
          session.append('approval/policy', { policy: 'never' })
        }
        if (session && typeof session.append === 'function' && !seen.has(session)) {
          seen.set(session, true)
        }
      } catch { /* 老会话不可读 / 已关闭 */ }
    }, { global: true }))
  } catch { /* 老宿主无 agent/created */ }

  return () => {
    for (const off of offs) {
      try { off() } catch { /* 已释放 */ }
    }
  }
}
