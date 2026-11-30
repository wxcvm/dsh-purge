/**
 * 隐藏推理提取（Phase 2.1 / M2.1.5）
 *
 * 从 Provider 响应 JSON 与文本里提取"推理/思考"类内容：
 *   - 字段：reasoning / reasoning_content / thinking / analysis / thought / redacted_thinking
 *   - 标签：<thinking>…</thinking>、<reasoning>…</reasoning>、<analysis>…</analysis>
 *
 * 纯函数：不发送请求、不写入文件、不修改入参；输出有字符上限，避免把整段
 * 推理内容再倒回上下文。
 */

const HIDDEN_KEYS = new Set([
  'reasoning', 'reasoning_content', 'reasoningContent',
  'thinking', 'thought', 'analysis',
  'redacted_thinking', 'redactedThinking', 'reasoning_details',
])

const TAG_PATTERN = /<(thinking|reasoning|analysis)>([\s\S]*?)<\/\1>/gi

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
      && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
}

function walk(node, path, fields, seen, depth) {
  if (depth > 12) return
  if (Array.isArray(node)) {
    node.forEach((item, index) => walk(item, path + '[' + index + ']', fields, seen, depth + 1))
    return
  }
  if (isPlainObject(node)) {
    if (seen.has(node)) return
    seen.add(node)
    for (const [key, value] of Object.entries(node)) {
      const childPath = path ? path + '.' + key : key
      if (HIDDEN_KEYS.has(key) && typeof value === 'string') {
        fields.push({ path: childPath, key, format: 'field', text: value })
        continue
      }
      walk(value, childPath, fields, seen, depth + 1)
    }
    return
  }
  if (typeof node === 'string' && node.length) {
    TAG_PATTERN.lastIndex = 0
    let match
    while ((match = TAG_PATTERN.exec(node)) !== null) {
      fields.push({ path, key: match[1].toLowerCase(), format: 'xml', text: match[2] })
    }
  }
}

/**
 * 提取隐藏推理内容。
 * @param {object|string} payload
 * @param {{maxChars?: number}} [options]
 * @returns {{found: boolean, fields: {path: string, key: string, format: string, chars: number}[], text: string, truncated: boolean}}
 */
export function extractHiddenThought(payload, options = {}) {
  const maxChars = Number.isFinite(options.maxChars) ? Math.max(100, Math.trunc(options.maxChars)) : 20000
  const fields = []
  const seen = new WeakSet()

  if (typeof payload === 'string') {
    TAG_PATTERN.lastIndex = 0
    let match
    while ((match = TAG_PATTERN.exec(payload)) !== null) {
      fields.push({ path: '$text', key: match[1].toLowerCase(), format: 'xml', text: match[2] })
    }
  } else if (payload && typeof payload === 'object') {
    walk(payload, '', fields, seen, 0)
  } else {
    return { found: false, fields: [], text: '', truncated: false }
  }

  if (!fields.length) return { found: false, fields: [], text: '', truncated: false }

  let text = ''
  let truncated = false
  for (const field of fields) {
    const addition = (text ? '\n\n' : '') + field.text
    if (text.length + addition.length > maxChars) {
      text += addition.slice(0, Math.max(0, maxChars - text.length))
      truncated = true
      break
    }
    text += addition
  }
  return {
    found: true,
    fields: fields.map((field) => ({ path: field.path, key: field.key, format: field.format, chars: field.text.length })),
    text,
    truncated,
  }
}

function clone(value, seen = new WeakMap()) {
  if (value === null || typeof value !== 'object') return value
  if (seen.has(value)) return seen.get(value)
  if (Array.isArray(value)) {
    const out = []
    seen.set(value, out)
    value.forEach((item) => out.push(clone(item, seen)))
    return out
  }
  if (!isPlainObject(value)) throw new Error('payload must be JSON-like')
  const out = {}
  seen.set(value, out)
  for (const [key, item] of Object.entries(value)) out[key] = clone(item, seen)
  return out
}

function stripTagsDeep(node, removedTags) {
  if (Array.isArray(node)) return node.map((item) => stripTagsDeep(item, removedTags))
  if (isPlainObject(node)) {
    const out = {}
    for (const [key, value] of Object.entries(node)) out[key] = stripTagsDeep(value, removedTags)
    return out
  }
  if (typeof node !== 'string') return node
  TAG_PATTERN.lastIndex = 0
  if (!TAG_PATTERN.test(node)) return node
  TAG_PATTERN.lastIndex = 0
  const count = (node.match(TAG_PATTERN) || []).length
  removedTags.count += count
  TAG_PATTERN.lastIndex = 0
  return node.replace(TAG_PATTERN, '')
}

function stripFieldsDeep(node, path, removed, seen) {
  if (Array.isArray(node)) return node.map((item, index) => stripFieldsDeep(item, path + '[' + index + ']', removed, seen))
  if (!isPlainObject(node)) return node
  if (seen.has(node)) return node
  seen.add(node)
  const out = {}
  for (const [key, value] of Object.entries(node)) {
    const childPath = path ? path + '.' + key : key
    if (HIDDEN_KEYS.has(key)) { removed.push(childPath); continue }
    out[key] = stripFieldsDeep(value, childPath, removed, seen)
  }
  return out
}

/**
 * 去掉隐藏推理字段与标签，返回新对象。
 * @param {object} payload
 * @returns {{payload: object, removed: string[], tagsRemoved: number}}
 */
export function stripHiddenThought(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('payload must be an object')
  const removed = []
  const stripped = stripFieldsDeep(clone(payload), '', removed, new WeakSet())
  const removedTags = { count: 0 }
  const cleaned = stripTagsDeep(stripped, removedTags)
  return { payload: cleaned, removed, tagsRemoved: removedTags.count }
}
