import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { HISTORY_LIMIT } from './constants.js'
import { asString } from './util.js'

function historyFile(home) {
  const root = asString(home)
  return root ? path.join(root, 'dsh-purge', 'prompt-enhance-history.jsonl') : ''
}

export function draftDigest(draft) {
  return crypto.createHash('sha256').update(String(draft ?? '')).digest('hex').slice(0, 16)
}

export function appendHistory(home, record = {}) {
  const file = historyFile(home)
  if (!file) return false
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const entry = {
      ts: new Date().toISOString(),
      requestId: asString(record.requestId),
      mode: asString(record.mode),
      engine: asString(record.engine),
      ok: record.ok === true,
      code: asString(record.code),
      durationMs: Number.isFinite(Number(record.durationMs)) ? Math.max(0, Math.round(Number(record.durationMs))) : 0,
      draftChars: Number.isFinite(Number(record.draftChars)) ? Math.max(0, Math.round(Number(record.draftChars))) : 0,
      draftHash: asString(record.draftHash),
      outputChars: Number.isFinite(Number(record.outputChars)) ? Math.max(0, Math.round(Number(record.outputChars))) : 0,
      unchanged: record.unchanged === true,
      checks: Array.isArray(record.checks) ? record.checks.slice(0, 12) : [],
      issues: Array.isArray(record.issues) ? record.issues.slice(0, 8).map((item) => asString(item).slice(0, 240)) : [],
    }
    fs.appendFileSync(file, JSON.stringify(entry) + '\n', 'utf8')
    return true
  } catch { return false }
}

export function readHistory(home, limit = 50) {
  const file = historyFile(home)
  if (!file || !fs.existsSync(file)) return []
  let lines
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean) } catch { return [] }
  const max = Math.min(Math.max(1, Number(limit) || 50), HISTORY_LIMIT)
  const entries = []
  for (const line of lines.slice(-HISTORY_LIMIT * 2).reverse()) {
    try {
      const value = JSON.parse(line)
      if (!value || typeof value !== 'object') continue
      entries.push({
        ...value,
        legacy: !asString(value.engine),
        ok: value.ok === true,
        mode: asString(value.mode) || 'unknown',
      })
      if (entries.length >= max) break
    } catch { /* 跳过损坏的历史行 */ }
  }
  return entries
}

export function clearHistory(home) {
  const file = historyFile(home)
  if (!file) return false
  try {
    if (fs.existsSync(file)) fs.writeFileSync(file, '', 'utf8')
    return true
  } catch { return false }
}
