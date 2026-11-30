/**
 * 安全指令清洗聚合出口（Phase 3.1）
 *
 * 识别 → 判定 → 字符串级清洗。不接宿主、不改补丁。
 */

export { SAFETY_CATEGORIES, planInstructionCleanup, scanSafetyInstructions } from './recognizer.js'
