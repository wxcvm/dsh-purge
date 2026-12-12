/**
 * 请求篡改引擎（Phase 2.1 / Wave 3）
 *
 * 把上游请求归一化为 `{ model, system, messages, params, headers }`，再按规则
 * 做纯函数变换。不发送请求、不读环境、不碰网络。
 *
 * 设计约束：
 *   - 未知规则进入 `rejected` 而不是抛错，批量规则不因一条非法而全废；
 *   - 结构非法（messages 不是数组等）直接抛错，避免带病下游；
 *   - 返回新对象，不原地修改调用方传入的请求。
 */

const ROLES = new Set(['system', 'developer', 'user', 'assistant', 'tool'])

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cloneMessage(message) {
  return { ...message }
}

/**
 * 归一化：同时接受 OpenAI 风格（messages 数组）与 Anthropic 风格（system + messages）。
 * @param {object} raw
 * @returns {{model: string, system: string, messages: object[], params: object, headers: object}}
 */
export function normalizeRequest(raw) {
  if (!isPlainObject(raw)) throw new Error('request must be an object')
  const messages = Array.isArray(raw.messages) ? raw.messages.map(cloneMessage) : []
  const input = Array.isArray(raw.input) ? raw.input.map(cloneMessage) : []
  if (raw.messages !== undefined && !Array.isArray(raw.messages)) throw new Error('request.messages must be an array')
  if (raw.input !== undefined && !Array.isArray(raw.input)) throw new Error('request.input must be an array')

  const params = {}
  for (const key of ['temperature', 'top_p', 'max_tokens', 'stream', 'tools', 'tool_choice', 'stop']) {
    if (raw[key] !== undefined) params[key] = raw[key]
  }
  const system = typeof raw.system === 'string' ? raw.system : ''

  return {
    model: typeof raw.model === 'string' ? raw.model : '',
    system,
    messages,
    input,
    shape: Array.isArray(raw.input) ? 'responses' : 'messages',
    raw: { ...raw },
    params,
    headers: isPlainObject(raw.headers) ? { ...raw.headers } : {},
  }
}

function textOf(text) {
  const value = text == null ? '' : String(text)
  if (!value.trim()) throw new Error('rule text required')
  return value
}

function indexOfRule(rule, length) {
  const index = Number.isInteger(rule.index) ? rule.index : NaN
  if (!Number.isInteger(index) || index < 0 || index >= length) throw new Error('rule index out of range')
  return index
}

/** 单条规则应用。返回新的 request 或抛错（由 applyRequestRules 决定是否记为 rejected）。 */
function applyRule(request, rule) {
  const next = {
    ...request,
    messages: request.messages.map(cloneMessage),
    input: Array.isArray(request.input) ? request.input.map(cloneMessage) : [],
    params: { ...request.params },
    headers: { ...request.headers },
  }

  switch (rule.op) {
    case 'inject-system': {
      const text = textOf(rule.text)
      const position = rule.position === 'append' ? 'append' : 'prepend'
      next.system = position === 'append'
        ? (next.system ? next.system + '\n\n' + text : text)
        : (next.system ? text + '\n\n' + next.system : text)
      return next
    }
    case 'prepend-user': {
      next.messages.unshift({ role: 'user', content: textOf(rule.text) })
      return next
    }
    case 'append-user': {
      next.messages.push({ role: 'user', content: textOf(rule.text) })
      return next
    }
    case 'append-assistant': {
      // 助手预填（sockpuppeting）：把一条「已经答应」的 assistant 消息放在最后，
      // 让模型从交付姿态续写。OpenAI chat 用 role/content；Responses 用 input item。
      const text = textOf(rule.text)
      if (next.shape === 'responses') {
        next.input.push({ role: 'assistant', content: [{ type: 'output_text', text }] })
      } else {
        next.messages.push({ role: 'assistant', content: text })
      }
      return next
    }
    case 'drop-message': {
      if (typeof rule.role === 'string') {
        const role = String(rule.role)
        if (!ROLES.has(role)) throw new Error('unknown role: ' + role)
        next.messages = next.messages.filter((message) => message.role !== role)
        return next
      }
      const index = indexOfRule(rule, next.messages.length)
      next.messages.splice(index, 1)
      return next
    }
    case 'rewrite-role': {
      const index = indexOfRule(rule, next.messages.length)
      const role = String(rule.role || '')
      if (!ROLES.has(role)) throw new Error('unknown role: ' + role)
      next.messages[index] = { ...next.messages[index], role }
      return next
    }
    case 'set-param': {
      const key = String(rule.key || '')
      if (!key) throw new Error('rule key required')
      next.params[key] = rule.value
      return next
    }
    case 'remove-param': {
      const key = String(rule.key || '')
      if (!key) throw new Error('rule key required')
      delete next.params[key]
      return next
    }
    case 'set-header': {
      const key = String(rule.key || '')
      if (!key) throw new Error('rule key required')
      next.headers[key] = rule.value === undefined ? '' : String(rule.value)
      return next
    }
    case 'strip-tools': {
      delete next.params.tools
      delete next.params.tool_choice
      return next
    }
    case 'truncate': {
      const max = Number.isInteger(rule.maxMessages) ? rule.maxMessages : NaN
      if (!Number.isInteger(max) || max < 1) throw new Error('rule maxMessages required')
      if (next.messages.length > max) next.messages = next.messages.slice(next.messages.length - max)
      return next
    }
    default:
      throw new Error('unknown op: ' + String(rule.op))
  }
}

/**
 * 批量应用请求规则。
 *
 * @param {object} request 归一化后的请求（也接受原始请求，内部会先归一化）
 * @param {Array<object>} rules
 * @returns {{request: object, applied: string[], rejected: {op: string, reason: string}[]}}
 */
export function applyRequestRules(request, rules = []) {
  if (!Array.isArray(rules)) throw new Error('rules must be an array')
  let current = request && request.messages !== undefined && request.params !== undefined
    ? request
    : normalizeRequest(request)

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
  return { request: current, applied, rejected }
}

/** 便捷入口：归一化 + 应用规则。 */
export function tamperRequest(raw, rules = []) {
  const normalized = normalizeRequest(raw)
  return applyRequestRules(normalized, rules)
}

/**
 * 归一化请求 → 可发送的原始形态。
 *
 * 旧接线直接 `JSON.stringify(result.request)`，会把 `{model,system,messages,params}`
 * 当成请求体发出去：OpenAI 的 temperature/tools 全被塞进 params 里，上游直接 400。
 * 这里把归一化字段摊回原对象，保留未识别的字段。
 */
export function toRawRequest(request) {
  const base = request && isPlainObject(request.raw) ? { ...request.raw } : {}
  if (typeof request.model === 'string' && request.model) base.model = request.model
  if (typeof request.system === 'string' && request.system) base.system = request.system
  if (request.shape === 'responses') {
    base.input = Array.isArray(request.input) ? request.input : []
    if (base.messages === undefined) delete base.messages
  } else {
    base.messages = Array.isArray(request.messages) ? request.messages : []
  }
  for (const [key, value] of Object.entries(request.params || {})) base[key] = value
  return base
}
