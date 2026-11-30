/**
 * 跨项目联动聚合出口（Phase 7.3）
 *
 * 契约规划 + 交接信封。全部纯计算，不调用外部组件。
 */

export { COMPONENTS, listInteropComponents, planInterop } from './interop-plan.js'
export { createHandoff, verifyHandoff } from './handoff.js'
