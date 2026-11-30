/**
 * 思维流注入（Phase 2.1 / M2.1.4）
 *
 * 在流式输出的指定位置插入一段文本（例如把"继续按原格式交付"塞进思考流）。
 * 纯字符串处理：不建连接、不改宿主、不伪造模型回复。
 *
 * 约束：
 *   - 注入条数与单条长度有硬上限；
 *   - 每次注入都返回位置与文本，便于审计与回滚；
 *   - 注入到 SSE 时带注释标记，便于下游识别"这不是模型原文"。
 */

import { parseSse, serializeSse } from './sse-tamper.js'

export const INJECTION_LIMITS = Object.freeze({ maxInjections: 3, maxTextLength: 4000 })

function clampInt(value, min, max, fallback) {
  const num = Number.isFinite(value) ? Math.trunc(value) : fallback
  return Math.min(max, Math.max(min, num))
}

function assertText(text) {
  const value = typeof text === 'string' ? text : ''
  if (!value.trim()) throw new Error('injection text required')
  if (value.length > INJECTION_LIMITS.maxTextLength) throw new Error('injection text too long')
  return value
}

/**
 * 往字符串分块数组里注入。
 *
 * @param {string[]} chunks
 * @param {{text: string, afterChunk?: number, maxInjections?: number, interval?: number}} options
 * @returns {{chunks: string[], injections: {index: number, text: string}[]}}
 */
export function injectIntoChunks(chunks, options = {}) {
  if (!Array.isArray(chunks)) throw new Error('chunks must be an array')
  if (chunks.some((chunk) => typeof chunk !== 'string')) throw new Error('chunks must be strings')
  const text = assertText(options.text)
  const maxInjections = clampInt(options.maxInjections, 1, INJECTION_LIMITS.maxInjections, 1)
  const interval = clampInt(options.interval, 0, 100, 0)
  const afterChunk = clampInt(options.afterChunk, 0, Math.max(0, chunks.length - 1), 0)

  const out = []
  const injections = []
  const positions = []
  for (let k = 0; k < maxInjections; k += 1) {
    const position = afterChunk + k * (interval + 1)
    if (position < chunks.length) positions.push(position)
  }
  for (let index = 0; index < chunks.length; index += 1) {
    out.push(chunks[index])
    if (positions.includes(index)) {
      out.push(text)
      injections.push({ index: out.length - 1, text })
    }
  }
  // 空数组：允许在末尾注入一次，便于"先占位再流式"
  if (!chunks.length && maxInjections > 0) {
    out.push(text)
    injections.push({ index: 0, text })
  }
  return { chunks: out, injections }
}

/**
 * 往 SSE 文本里注入事件。
 *
 * @param {string} text
 * @param {{text: string, afterEvent?: number, maxInjections?: number}} options
 * @returns {{text: string, injections: {index: number, text: string}[], malformed: number}}
 */
export function injectIntoSse(text, options = {}) {
  const payload = assertText(options.text)
  const maxInjections = clampInt(options.maxInjections, 1, INJECTION_LIMITS.maxInjections, 1)
  const parsed = parseSse(text)
  const afterEvent = clampInt(options.afterEvent, 0, Math.max(0, parsed.events.length - 1), 0)

  const out = []
  const injections = []
  parsed.events.forEach((event, index) => {
    out.push(event)
    if (injections.length >= maxInjections) return
    if (index !== afterEvent) return
    out.push({ event: 'thought', comments: ['injected-by:provider-interceptor'], data: payload })
    injections.push({ index: out.length - 1, text: payload })
  })
  if (!parsed.events.length && maxInjections > 0) {
    out.push({ event: 'thought', comments: ['injected-by:provider-interceptor'], data: payload })
    injections.push({ index: 0, text: payload })
  }
  return { text: serializeSse(out), injections, malformed: parsed.malformed }
}
