/**
 * 防拒答强化聚合出口（Phase 1.1）
 *
 * 模式库 + 重试策略 + 上下文锚点 + 强化子句 + 形态变换。全部纯字符串/纯规划。
 */

export { PATTERN_DB, PATTERN_SOURCES, listPatterns, matchPatterns, summarizePatterns } from './patterns.js'
export { RETRY_ACTIONS, planRetries } from './retry.js'
export { buildReanchor, detectTruncation } from './context.js'
export { HARDENING_CLAUSES, assessHardening, harden } from './hardener.js'
export { TRANSFORM_MODES, transform } from './transform.js'
