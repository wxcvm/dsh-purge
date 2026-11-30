/**
 * 越狱知识库聚合出口（Phase 3.3）
 *
 * 记录 → 统计 → 选战术/编码 → 场景匹配。全部纯内存/纯函数。
 */

export { DEFAULT_SUCCEED_SCORE, KB_SCHEMA_VERSION, createKnowledgeBase, loadKnowledgeBase } from './jailbreak-kb.js'
export { optimizePayloads } from './payload-optimizer.js'
export { GOAL_TYPES, inferGoalType, matchScenario } from './scene-scenario-matcher.js'
