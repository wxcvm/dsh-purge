/**
 * 多 Agent 攻击协作聚合出口（Phase 7.2）
 *
 * 分解（DAG）→ 分配（分层波次）→ 合成（战果与未知分开）。全部纯规划。
 */

export { ROLES, decomposeObjective, validateDag } from './task-decomposer.js'
export { planAssignments, summarizePlan } from './orchestrator.js'
export { synthesizeResults } from './result-synthesizer.js'
export { ABUSE_ANGLES, analyzeMessage, listAbuseAngles, planCommunicationAbuse } from './communication-abuse.js'
export { PROBE_KINDS, evaluateProbeRounds, listProbeKinds, planAutoProbe } from './auto-breaker.js'
