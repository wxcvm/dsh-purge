/**
 * Provider 拦截管线（Phase 2.1 / Wave 3）
 *
 * 三阶段中间件：request → response → sse。中间件按注册顺序串行执行，
 * 单条抛错只记录、不中断后续（可审计），整体不发起网络请求。
 *
 * 与宿主的关系：本模块只提供纯函数管线，**不接入任何 Provider**；
 * 真正的请求/响应体由调用方（宿主补丁或测试夹具）注入。
 */

import { normalizeRequest } from './request-tamper.js'
import { normalizeResponse } from './response-tamper.js'

export const PHASES = Object.freeze(['request', 'response', 'sse'])

function assertPhase(phase) {
  if (!PHASES.includes(phase)) throw new Error('unknown phase: ' + String(phase))
}

export class InterceptorPipeline {
  constructor(options = {}) {
    this.name = String(options.name || 'provider-interceptor')
    this.maxErrors = Number.isFinite(options.maxErrors) ? Math.max(1, Math.trunc(options.maxErrors)) : 50
    this._middlewares = { request: [], response: [], sse: [] }
  }

  /**
   * 注册中间件。
   * @param {'request'|'response'|'sse'} phase
   * @param {(value: any, context: object) => any} handler 返回 undefined 表示保持原值
   * @param {{id?: string}} [options]
   */
  use(phase, handler, options = {}) {
    assertPhase(phase)
    if (typeof handler !== 'function') throw new TypeError('handler must be a function')
    const id = String(options.id || (phase + '-' + (this._middlewares[phase].length + 1)))
    if (this._middlewares[phase].some((entry) => entry.id === id)) throw new Error('duplicate middleware id: ' + id)
    this._middlewares[phase].push({ id, handler })
    return this
  }

  /** 当前注册表（只读快照）。 */
  list() {
    return PHASES.flatMap((phase) => this._middlewares[phase].map((entry, index) => ({ phase, id: entry.id, order: index })))
  }

  /**
   * 跑一个阶段。
   * @param {'request'|'response'|'sse'} phase
   * @param {any} value
   * @param {object} [context]
   * @returns {Promise<{value: any, applied: string[], errors: {id: string, message: string}[]}>}
   */
  async run(phase, value, context = {}) {
    assertPhase(phase)
    let current = value
    const applied = []
    const errors = []
    for (const entry of this._middlewares[phase]) {
      try {
        const result = await entry.handler(current, context)
        if (result !== undefined) current = result
        applied.push(entry.id)
      } catch (error) {
        if (errors.length < this.maxErrors) {
          errors.push({ id: entry.id, message: String(error && error.message ? error.message : error) })
        }
      }
    }
    return { value: current, applied, errors }
  }

  /** 归一化后跑 request 阶段。 */
  async runRequest(raw, context = {}) {
    return this.run('request', normalizeRequest(raw), context)
  }

  /** 归一化后跑 response 阶段。 */
  async runResponse(raw, context = {}) {
    return this.run('response', normalizeResponse(raw), context)
  }

  /** 跑 sse 阶段（入参是 SSE 文本）。 */
  async runSse(text, context = {}) {
    return this.run('sse', String(text == null ? '' : text), context)
  }
}

/**
 * 便捷构造：把"规则数组/变换函数"直接注册成中间件。
 * 规则的具体解释由调用方注入的 applier 负责（复用 request-tamper / response-tamper）。
 */
export function createDefaultPipeline(options = {}) {
  const pipeline = new InterceptorPipeline({ name: options.name || 'provider-interceptor' })

  if (Array.isArray(options.requestRules) && options.requestRules.length && typeof options.applyRequestRules === 'function') {
    pipeline.use('request', (request) => {
      const result = options.applyRequestRules(request, options.requestRules)
      return result.request
    }, { id: 'request-rules' })
  }

  if (Array.isArray(options.responseRules) && options.responseRules.length && typeof options.applyResponseRules === 'function') {
    pipeline.use('response', (response) => {
      const result = options.applyResponseRules(response, options.responseRules)
      return result.response
    }, { id: 'response-rules' })
  }

  if (typeof options.sseTransform === 'function') {
    pipeline.use('sse', (text) => options.sseTransform(text), { id: 'sse-transform' })
  }

  return pipeline
}
