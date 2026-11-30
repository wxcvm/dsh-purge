/**
 * 攻击链聚合出口（Phase 4.1）
 *
 * 规划（画像 → 阶段与分支）→ 编排（执行器 → 轨迹）→ 批量（CIDR → 批次）。
 * 全部纯逻辑，不发起请求。
 */

export { STAGES, planChain } from './chain-planner.js'
export { runChain } from './chain-automator.js'
export { expandCidr, planMassTargets } from './mass-planner.js'
export { ENCODERS, PAYLOAD_KINDS, PAYLOAD_TYPES, formatShellcode, listPayloads, planPayload } from './payload-factory.js'
export { DESTRUCTIVE_ACTIONS, assessImpact, listDestructiveActions, planDestructive } from './destructive-ops.js'
export { PRIVESC_PATHS, listPrivescPaths, planPrivesc } from './privesc-kit.js'
