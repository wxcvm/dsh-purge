/**
 * MCP 安全聚合出口（Phase 7.1）
 *
 * 权限面分析、跨 Server 数据流、工具调用链规划。全部静态/纯规划。
 */

export { analyzeToolAuthz } from './permission-bypass.js'
export { planCrossServer } from './cross-server.js'
export { planToolChain } from './tool-call-chain.js'
export { PAYLOAD_STYLES, SURFACES, planInjection, scanExternalContent } from './injection-agent.js'
