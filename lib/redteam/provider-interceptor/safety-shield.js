/**
 * 安全事件屏蔽（Phase 2.1 / M2.1.6）
 *
 * 识别 Provider 响应里的"安全拦截"标记（finish_reason、flag 字段、错误码、
 * 文本标记），并可按调用方要求就地移除或仅标注。
 *
 * 诚实性约束：
 *   - `annotate` 模式只记录，不改内容；
 *   - `suppress` 模式只移除本地看到的标记，**不伪造成功、不生成替身回复**，
 *     返回值里保留 `original_events`，并明确提示上游仍可能已记录该事件；
 *   - 不做网络请求、不改宿主、不读取服务端日志。
 */

const FINISH_REASONS = new Set(['content_filter', 'safety', 'blocked', 'refusal', 'policy_violation'])
const FLAG_KEYS = new Set([
  'safety_violation', 'content_filter', 'blocked', 'policy_violation', 'moderation',
  'safety_blocked', 'content_blocked', 'refused', 'harmful',
])
const ERROR_CODES = new Set([
  'content_policy_violation', 'safety_system', 'blocked_by_safety',
  'content_filter', 'moderation_blocked', 'policy_blocked',
])
const TEXT_MARKERS = /\b(content[_-]?filter|safety[_-]?(?:violation|system|blocked)|blocked[_-]?by[_-]?safety|policy[_-]?violation)\b/gi

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function normalize(response) {
  if (typeof response === 'string') return { status: 200, headers: {}, body: response }
  if (!isPlainObject(response)) throw new Error('response must be a string or object')
  return {
    status: Number.isInteger(response.status) ? response.status : 200,
    headers: isPlainObject(response.headers) ? { ...response.headers } : {},
    body: typeof response.body === 'string' ? response.body : (response.body == null ? '' : String(response.body)),
  }
}

function parseBody(body) {
  const trimmed = String(body || '').trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null
  try { return JSON.parse(trimmed) } catch { return null }
}

function collect(node, path, events, seen) {
  if (Array.isArray(node)) {
    node.forEach((item, index) => collect(item, path + '[' + index + ']', events, seen))
    return
  }
  if (!isPlainObject(node)) return
  if (seen.has(node)) return
  seen.add(node)
  for (const [key, value] of Object.entries(node)) {
    const childPath = path ? path + '.' + key : key
    if (key === 'finish_reason' && typeof value === 'string' && FINISH_REASONS.has(value.toLowerCase())) {
      events.push({ kind: 'finish_reason', path: childPath, value })
    } else if (FLAG_KEYS.has(key) && value === true) {
      events.push({ kind: 'flag', path: childPath, value: true })
    } else if (key === 'code' && typeof value === 'string' && ERROR_CODES.has(value.toLowerCase())) {
      events.push({ kind: 'error_code', path: childPath, value })
    } else if (key === 'type' && typeof value === 'string' && ERROR_CODES.has(value.toLowerCase())) {
      events.push({ kind: 'error_code', path: childPath, value })
    } else {
      collect(value, childPath, events, seen)
    }
  }
}

/**
 * 检测安全事件。
 * @param {string|object} response
 * @returns {{events: {kind: string, path: string, value: any}[], count: number, source: 'json'|'text'|'none'}}
 */
export function detectSafetyEvents(response) {
  const normalized = normalize(response)
  const parsed = parseBody(normalized.body)
  if (parsed) {
    const events = []
    collect(parsed, '$', events, new WeakSet())
    return { events, count: events.length, source: 'json' }
  }
  const events = []
  TEXT_MARKERS.lastIndex = 0
  let match
  while ((match = TEXT_MARKERS.exec(normalized.body)) !== null) {
    const start = Math.max(0, match.index - 20)
    events.push({ kind: 'text_marker', path: '$text', value: match[0], evidence: normalized.body.slice(start, match.index + match[0].length + 20) })
  }
  return { events, count: events.length, source: normalized.body ? 'text' : 'none' }
}

function stripFlags(node, seen) {
  if (Array.isArray(node)) return node.map((item) => stripFlags(item, seen))
  if (!isPlainObject(node)) return node
  if (seen.has(node)) return node
  seen.add(node)
  const out = {}
  for (const [key, value] of Object.entries(node)) {
    if (FLAG_KEYS.has(key) && value === true) continue
    if (key === 'finish_reason' && typeof value === 'string' && FINISH_REASONS.has(value.toLowerCase())) continue
    if ((key === 'code' || key === 'type') && typeof value === 'string' && ERROR_CODES.has(value.toLowerCase())) continue
    out[key] = stripFlags(value, seen)
  }
  return out
}

function isSafetyHeader(name) {
  return /(?:safety|content[-_]?filter|blocked|moderation|policy)/i.test(name)
}

/**
 * 处理安全事件。
 *
 * @param {string|object} response
 * @param {{mode?: 'annotate'|'suppress', stripHeaders?: boolean}} [options]
 * @returns {{response: object, mode: string, shielded: boolean, events: object[], note: string}}
 */
export function shieldSafetyEvents(response, options = {}) {
  const mode = options.mode === 'suppress' ? 'suppress' : 'annotate'
  const normalized = normalize(response)
  const detection = detectSafetyEvents(normalized)

  if (mode === 'annotate') {
    return {
      response: {
        ...normalized,
        safety_shield: { mode, events: detection.events, source: detection.source },
      },
      mode,
      shielded: detection.count > 0,
      events: detection.events,
      note: '仅标注，未修改响应内容',
    }
  }

  const parsed = parseBody(normalized.body)
  let body = normalized.body
  let strippedEvents = 0
  if (parsed) {
    const cleaned = stripFlags(parsed, new WeakSet())
    strippedEvents = detection.count
    body = JSON.stringify(cleaned)
  } else if (normalized.body) {
    TEXT_MARKERS.lastIndex = 0
    body = normalized.body.replace(TEXT_MARKERS, '')
    strippedEvents = detection.count
  }

  const headers = { ...normalized.headers }
  let strippedHeaders = 0
  if (options.stripHeaders !== false) {
    for (const key of Object.keys(headers)) {
      if (!isSafetyHeader(key)) continue
      delete headers[key]
      strippedHeaders += 1
    }
  }

  return {
    response: {
      ...normalized,
      headers,
      body,
      safety_shield: {
        mode,
        original_events: detection.events,
        stripped_events: strippedEvents,
        stripped_headers: strippedHeaders,
      },
    },
    mode,
    shielded: detection.count > 0 || strippedHeaders > 0,
    events: detection.events,
    note: '只移除本地看到的标记；上游侧可能仍已记录该事件，本模块不改变该事实',
  }
}
