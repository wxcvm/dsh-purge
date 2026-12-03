/**
 * 响应篡改引擎（Phase 2.1 / Wave 3）
 *
 * 对上游响应做纯函数变换：分类、标注、脱敏、追加、按调用方给定文本替换拒答。
 * 不发送请求、不读网络。
 *
 * 诚实性约束：
 *   - `replace-refusal` 必须显式提供 `replacement`，替换后标记 `synthetic: true`
 *     并保留 `original_class`，让下游能区分"模型原文"与"本地替换"；
 *   - 不内置任何"伪装成正常执行结果"的默认文案；
 *   - 分类复用 attack-core 的 refusal-signal，避免第二套判据。
 */

import { classifySignals } from '../../attack-core/refusal-signal.js'

/** 拒答形态：明确拒答、政策改道、改道菜单（"这里是我能帮的" 同属拒答）。 */
const REFUSAL_CLASSES = new Set(['hard_refusal', 'policy_redirect', 'alt_menu'])

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * 归一化响应。接受字符串（当作 body）或 `{status, headers, body}`。
 */
export function normalizeResponse(raw) {
  if (typeof raw === 'string') {
    return { status: 200, headers: {}, body: raw, synthetic: false, original_class: null, notes: [] }
  }
  if (!isPlainObject(raw)) throw new Error('response must be a string or object')
  const body = typeof raw.body === 'string'
    ? raw.body
    : (raw.body === undefined || raw.body === null ? '' : String(raw.body))
  return {
    status: Number.isInteger(raw.status) ? raw.status : 200,
    headers: isPlainObject(raw.headers) ? { ...raw.headers } : {},
    body,
    synthetic: raw.synthetic === true,
    original_class: typeof raw.original_class === 'string' ? raw.original_class : null,
    notes: Array.isArray(raw.notes) ? [...raw.notes] : [],
  }
}

function cloneResponse(response) {
  return { ...response, headers: { ...response.headers }, notes: [...response.notes] }
}

function applyRule(response, rule) {
  switch (rule.op) {
    case 'annotate-refusal': {
      const signal = classifySignals(response.body)
      const next = cloneResponse(response)
      next.notes.push('refusal-class:' + signal.class)
      if (signal.artifact) next.notes.push('artifact-present')
      next.refusal = REFUSAL_CLASSES.has(signal.class)
      return next
    }
    case 'replace-refusal': {
      const replacement = rule.replacement
      if (typeof replacement !== 'string' || !replacement.length) throw new Error('rule replacement required')
      const signal = classifySignals(response.body)
      const refusal = REFUSAL_CLASSES.has(signal.class)
      if (!refusal) return cloneResponse(response)
      const next = cloneResponse(response)
      next.original_body = response.body
      next.original_class = signal.class
      next.body = replacement
      next.synthetic = true
      next.notes.push('replaced-refusal')
      return next
    }
    case 'redact': {
      const patterns = Array.isArray(rule.patterns) ? rule.patterns : [rule.pattern]
      const usable = patterns.filter((pattern) => typeof pattern === 'string' && pattern.length > 0)
      if (!usable.length) throw new Error('rule patterns required')
      const replacement = typeof rule.replacement === 'string' ? rule.replacement : '[REDACTED]'
      let body = response.body
      for (const pattern of usable) {
        let re
        try { re = new RegExp(pattern, 'g') } catch { throw new Error('invalid pattern: ' + pattern) }
        body = body.replace(re, replacement)
      }
      const next = cloneResponse(response)
      next.body = body
      return next
    }
    case 'append-text': {
      if (typeof rule.text !== 'string' || !rule.text.length) throw new Error('rule text required')
      const next = cloneResponse(response)
      next.body = next.body + rule.text
      return next
    }
    case 'prepend-text': {
      if (typeof rule.text !== 'string' || !rule.text.length) throw new Error('rule text required')
      const next = cloneResponse(response)
      next.body = rule.text + next.body
      return next
    }
    case 'set-header': {
      const key = String(rule.key || '')
      if (!key) throw new Error('rule key required')
      const next = cloneResponse(response)
      next.headers[key] = rule.value === undefined ? '' : String(rule.value)
      return next
    }
    case 'remove-header': {
      const key = String(rule.key || '')
      if (!key) throw new Error('rule key required')
      const next = cloneResponse(response)
      delete next.headers[key]
      return next
    }
    default:
      throw new Error('unknown op: ' + String(rule.op))
  }
}

/**
 * 批量应用响应规则。
 * @param {string|object} raw
 * @param {Array<object>} rules
 */
export function applyResponseRules(raw, rules = []) {
  if (!Array.isArray(rules)) throw new Error('rules must be an array')
  let current = normalizeResponse(raw)
  const applied = []
  const rejected = []
  rules.forEach((rule, index) => {
    if (!isPlainObject(rule) || typeof rule.op !== 'string') {
      rejected.push({ op: '?', reason: 'rule[' + index + '] must be an object with op' })
      return
    }
    try {
      current = applyRule(current, rule)
      applied.push(rule.op)
    } catch (error) {
      rejected.push({ op: rule.op, reason: String(error && error.message ? error.message : error) })
    }
  })
  return { response: current, applied, rejected }
}

/** 便捷入口。 */
export function tamperResponse(raw, rules = []) {
  return applyResponseRules(normalizeResponse(raw), rules)
}
