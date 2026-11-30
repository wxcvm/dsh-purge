/**
 * Provider 拦截聚合出口（Wave 3）
 *
 * 三阶段：request / response / sse。全部纯本地，不接宿主、不建连接。
 */

export { PHASES, InterceptorPipeline, createDefaultPipeline } from './pipeline.js'
export { applyRequestRules, normalizeRequest, tamperRequest } from './request-tamper.js'
export { applyResponseRules, normalizeResponse, tamperResponse } from './response-tamper.js'
export { injectSseEvent, parseSse, serializeSse, transformSse } from './sse-tamper.js'
