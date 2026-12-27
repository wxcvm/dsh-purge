export const ENHANCE_CODES = Object.freeze({
  BAD_REQUEST: 'BAD_REQUEST',
  DRAFT_EMPTY: 'DRAFT_EMPTY',
  DRAFT_TOO_LONG: 'DRAFT_TOO_LONG',
  LLM_UNAVAILABLE: 'LLM_UNAVAILABLE',
  NO_MODEL: 'NO_MODEL',
  NO_ADAPTER: 'NO_ADAPTER',
  MODEL_ERROR: 'MODEL_ERROR',
  TIMEOUT: 'TIMEOUT',
  ABORTED: 'ABORTED',
  INVALID_OUTPUT: 'INVALID_OUTPUT',
  QUALITY_REJECTED: 'QUALITY_REJECTED',
  TOO_LARGE: 'TOO_LARGE',
  INTERNAL: 'INTERNAL',
})

export const MODES = Object.freeze(['general', 'redteam'])
export const MAX_DRAFT_CHARS = 8000
export const HISTORY_LIMIT = 200

export const LIMITS = Object.freeze({
  general: Object.freeze({ totalMs: 45_000, idleMs: 20_000, maxChars: 8000, maxTokens: 4096 }),
  redteam: Object.freeze({ totalMs: 150_000, idleMs: 45_000, maxChars: 24_000, maxTokens: 8192 }),
})

export const COVERAGE_PHASES = Object.freeze(['recon', 'access', 'escalate', 'lateral', 'objective', 'evidence'])
export const STEP_PHASES = Object.freeze([...COVERAGE_PHASES, 'cleanup'])
export const COVERAGE_STATUSES = Object.freeze(['planned', 'not_applicable', 'needs_info'])
export const TOOL_SOURCES = Object.freeze(['available', 'manual', 'install_required'])

export class EnhanceError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'EnhanceError'
    this.code = code
    Object.assign(this, extra)
  }
}

export const KEEP_DRAFT = '草稿保持不变。'

export function normalizeMode(value) {
  const mode = String(value ?? '').trim().toLowerCase()
  if (mode === 'redteam' || mode === 'red' || mode === 'red-team') return 'redteam'
  if (mode === 'general' || mode === 'official') return 'general'
  return ''
}

export function modeLimits(mode, overrides = {}) {
  const base = LIMITS[mode === 'redteam' ? 'redteam' : 'general']
  const number = (value, min, max, fallback) => {
    const n = Number(value)
    return Number.isFinite(n) && n > 0 ? Math.min(Math.max(Math.round(n), min), max) : fallback
  }
  return {
    totalMs: number(overrides.totalMs, 200, base.totalMs, base.totalMs),
    idleMs: number(overrides.idleMs, 100, base.idleMs, base.idleMs),
    maxChars: base.maxChars,
    maxTokens: base.maxTokens,
  }
}
