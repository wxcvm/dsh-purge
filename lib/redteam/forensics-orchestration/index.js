/**
 * 反溯源编排升级聚合出口（Phase 5.3）
 *
 * 并行清除、自适应策略、效果验证、dry-run 覆盖。全部纯规划/检查。
 */

export { planParallelCleanup } from './parallel-cleanup.js'
export { STRATEGIES, adaptStrategy } from './adaptive-strategy.js'
export { evaluateCleanup, planCleanupVerification } from './verification.js'
export { auditDryRunCoverage } from './dry-run-coverage.js'
