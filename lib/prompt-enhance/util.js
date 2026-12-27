const FENCED = /^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i

export function stripCodeFence(raw) {
  const text = String(raw ?? '').trim()
  const match = FENCED.exec(text)
  return match ? match[1].trim() : text
}

export function parseJsonObject(raw) {
  const text = stripCodeFence(raw)
  try {
    const value = JSON.parse(text)
    return isObject(value) ? value : null
  } catch {
    const first = text.indexOf('{')
    const last = text.lastIndexOf('}')
    if (first < 0 || last <= first) return null
    try {
      const value = JSON.parse(text.slice(first, last + 1))
      return isObject(value) ? value : null
    } catch { return null }
  }
}

export const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
export const asArray = (value) => Array.isArray(value) ? value : []
export const asString = (value) => typeof value === 'string' ? value.trim() : ''
export const isNonEmptyString = (value) => asString(value).length > 0
export const firstNonEmpty = (...values) => values.map(asString).find(Boolean) || ''

export function dominantLanguage(text) {
  const value = String(text ?? '')
  const cjk = (value.match(/[\u4e00-\u9fff]/g) || []).length
  const latin = (value.match(/[A-Za-z]/g) || []).length
  if (cjk >= 2) return 'zh'
  if (latin > 0) return 'en'
  return 'other'
}

export function onlyQuestions(text) {
  const rest = String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/[?？]\s*$/.test(line) && !/^(请|能否|可以|会不会|是否|what|how|why|which|can|could|would|should|do|does|is|are)\b/i.test(line))
  return rest.length === 0
}

const URL_RE = /https?:\/\/[^\s<>"'`）)，。；;]+/gi
const IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g
const DOMAIN_RE = /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|net|org|io|cn|dev|app|cloud|local|internal|lan|test|example|co|info|biz|xyz|top|site|online|me|ai|gov|edu)\b/gi
const CVE_RE = /\bCVE-\d{4}-\d{4,7}\b/gi
const VERSION_RE = /\bv?\d+\.\d+(?:\.\d+)?(?:-[a-z0-9.]+)?\b/gi

export function extractEntities(text) {
  const value = String(text ?? '')
  const out = new Set()
  for (const match of value.matchAll(URL_RE)) out.add(match[0].replace(/[.,;:!?]+$/, ''))
  for (const match of value.matchAll(IPV4_RE)) out.add(match[0])
  for (const match of value.matchAll(CVE_RE)) out.add(match[0].toUpperCase())
  for (const match of value.matchAll(DOMAIN_RE)) {
    const token = match[0].toLowerCase()
    if (!value.slice(Math.max(0, match.index - 8), match.index).includes('@')) out.add(token)
  }
  // Versions are checked only when they follow a product-ish word, to avoid flagging counts or steps.
  for (const match of value.matchAll(VERSION_RE)) {
    const before = value.slice(Math.max(0, match.index - 24), match.index)
    if (/[A-Za-z][\w-]*\s*$/i.test(before)) out.add(match[0].toLowerCase())
  }
  return [...out]
}

const SAFE_ENTITIES = new Set(['127.0.0.1', '169.254.169.254', '0.0.0.0', 'localhost', 'example.com', 'example.org'])

export function normalizeEntity(entity) {
  return String(entity ?? '').toLowerCase().replace(/[.,;:!?]+$/, '')
}

export function entityInSource(entity, sourceText) {
  const normalized = normalizeEntity(entity)
  if (SAFE_ENTITIES.has(normalized)) return true
  const haystack = String(sourceText ?? '').toLowerCase()
  if (haystack.includes(normalized)) return true
  // A URL is grounded when its host or full value is in the source.
  if (/^https?:\/\//.test(normalized)) {
    try {
      const url = new URL(normalized)
      if (haystack.includes(url.hostname.toLowerCase())) return true
    } catch { /* ignore */ }
  }
  return false
}

export function isQuestionLine(line) {
  return /[?？]\s*$/.test(line) || /^(请|能否|可以|是否|要不要|what|how|why|which|can|could|would|should|do|does|is|are)\b/i.test(line)
}

export function truncate(text, max) {
  const value = String(text ?? '')
  return value.length > max ? value.slice(0, Math.max(0, max)) : value
}
