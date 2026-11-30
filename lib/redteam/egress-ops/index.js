/**
 * 出口运维聚合出口（Phase 6.1 / M6.1.3–M6.1.5）
 *
 * 流量形态规划 + 轮换/退避 + 节点生命周期计划。全部纯规划，不建连。
 */

export { DETECTABILITY, TUNNEL_FORMS, estimateOverhead, listTunnelForms, planObfuscation } from './traffic-obfuscation.js'
export { backoffSeconds, planRotation } from './ban-evasion.js'
export { planNodeRollout, planTeardown } from './vps-plan.js'
