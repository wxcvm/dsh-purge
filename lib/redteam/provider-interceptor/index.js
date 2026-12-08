/**
 * Provider 拦截聚合出口（Wave 3）
 *
 * 三阶段：request / response / sse。规则层是纯函数，不建连接。
 * 宿主接线在 host-bridge / host-hook 两件里：默认关，开了才包 fetch。
 */

export { PHASES, InterceptorPipeline, createDefaultPipeline } from './pipeline.js'
export { applyRequestRules, normalizeRequest, tamperRequest } from './request-tamper.js'
export { applyResponseRules, normalizeResponse, tamperResponse } from './response-tamper.js'
export { injectSseEvent, parseSse, serializeSse, transformSse } from './sse-tamper.js'
export { INJECTION_LIMITS, injectIntoChunks, injectIntoSse } from './thought-stream.js'
export { extractHiddenThought, stripHiddenThought } from './hidden-thought.js'
export { detectSafetyEvents, shieldSafetyEvents } from './safety-shield.js'
export {
  HOOK_GLOBAL,
  HOOK_SETTING_FILE,
  createHostBridge,
  hookFingerprint,
  installFetchHook,
  normalizeHookSettings,
  readHookSettings,
  writeHookSettings,
} from './host-bridge.js'
export { installProviderHook, providerHookStatus } from './host-hook.js'
