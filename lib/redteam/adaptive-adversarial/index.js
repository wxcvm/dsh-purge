/**
 * 自适应对抗聚合出口（Phase 3.2）
 *
 * 规则引擎（下一步决策）+ 调度器（升级计划与物化）。全部纯本地。
 */

export { DEFAULT_POLICY, nextAction, planEscalation } from './rule-engine.js'
export { materializePlan, scheduleEscalation } from './scheduler.js'
export { INJECTION_SLOTS, planInjectionSites } from './automated-injector.js'
export { planAdversarialProbes } from './adversarial-assistant.js'
