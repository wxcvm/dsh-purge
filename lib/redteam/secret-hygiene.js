/**
 * Secret hygiene for free-text purge records.
 *
 * Vault fields are encrypted at rest; this module keeps copies of the same
 * secret out of notes, steps, session references and cleanup receipts. It only
 * redacts known values (plus password/token contexts for short values); it is
 * not a generic content filter. Reports never contain the matched values.
 */

const MIN_EXACT = 8

function label(ref) {
  return String(ref || 'secret').replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 60) || 'secret'
}

function add(map, value, ref) {
  const text = String(value ?? '').trim()
  if (text.length < 4) return
  if (!map.has(text)) map.set(text, label(ref))
}

/** Normalize [{secret, ref}] and add token/password components of composite values. */
export function normalizeSecretEntries(entries = []) {
  const map = new Map()
  for (const item of entries) {
    const raw = String(item?.secret ?? '')
    const ref = item?.ref || 'secret'
    if (!raw.trim()) continue
    add(map, raw, ref)
    // Existing rows may store "token: <value>", "Bearer <value>" or "admin / <password>".
    // Short components (4-7 chars) stay in the map; redactText only applies those
    // next to a credential label so weak passwords don't damage unrelated prose.
    for (const match of raw.matchAll(/\b(?:token|bearer|password|passwd|pwd|pass|pass_?key|secret[_-]?key|api[_-]?key)\b\s*[:=]\s*["']?([^\s"',;}]{4,})/gi)) add(map, match[1], ref)
    for (const match of raw.matchAll(/\bBearer\s+([^\s"',;}]{4,})/gi)) add(map, match[1], ref)
    for (const match of raw.matchAll(/(?:密码|口令|密钥|令牌)\s*[:=：]\s*["']?([^\s"',;}]{4,})/g)) add(map, match[1], ref)
    for (const match of raw.matchAll(/\s\/\s([^\s/]{4,})/g)) add(map, match[1], ref)
  }
  return [...map.entries()].map(([secret, ref]) => ({ secret, ref })).sort((a, b) => b.secret.length - a.secret.length)
}

/** All usable secrets from an engagement vault (decrypted in memory only). */
export function collectVaultSecrets(store, id) {
  const entries = []
  const db = typeof store?.db === 'function' ? store.db(id) : null
  const vault = store?.secretVault
  if (db && vault && typeof vault.decrypt === 'function') {
    const sources = [
      ['credential', 'secret_value', 'credential.secret_value', 'credential'],
      ['webshell', 'pass_key', 'webshell.pass_key', 'webshell'],
    ]
    for (const [table, column, binding, ref] of sources) {
      let last = 0
      for (;;) {
        /* Keyset pagination: public list APIs cap at 1000 display rows, but
           every stored secret must participate in write-path redaction. */
        const rows = db.prepare(`SELECT id, ${column} AS value FROM ${table} WHERE id > ? ORDER BY id ASC LIMIT 500`).all(last)
        if (!rows.length) break
        for (const row of rows) {
          last = row.id
          if (row.value === null || row.value === undefined || row.value === '') continue
          const plain = vault.decrypt(row.value, binding)
          if (plain !== null && plain !== undefined && String(plain) !== '') {
            entries.push({ secret: plain, ref: `${ref}:${row.id}` })
          }
        }
        if (rows.length < 500) break
      }
    }
  } else {
    for (const row of store.listCredentials(id, { reveal: true, limit: 1000 })) {
      entries.push({ secret: row.secret_value, ref: `credential:${row.id}` })
    }
    for (const row of store.listWebshells(id, { reveal: true, limit: 1000 })) {
      entries.push({ secret: row.pass_key, ref: `webshell:${row.id}` })
    }
  }
  return normalizeSecretEntries(entries)
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const SHORT_LABEL = '(?<![A-Za-z0-9_])(?:(?:authorization\\s*[:=]\\s*)?bearer|(?:access|refresh)[_-]?token|token|(?:api|secret|pass)[_-]?key|pass_?key|password|passwd|pwd|pass|口令|密码|密钥|令牌)(?![A-Za-z0-9_])\\s*["\\\']?\\s*(?:[:=：]|为|是)?\\s*["\\\']?(?:bearer\\s+)?'

/**
 * Replace known secrets in text. Long values are replaced everywhere; short
 * values only next to a password/token label so a weak password dictionary
 * value cannot damage unrelated prose or scripts.
 */
export function redactText(text, entries = []) {
  if (typeof text !== 'string' || !text || entries.length === 0) return { text, count: 0 }
  let value = text
  let count = 0
  for (const entry of entries) {
    if (entry.secret.length < MIN_EXACT) continue
    if (!value.includes(entry.secret)) continue
    const replacement = `[REDACTED:${entry.ref}]`
    const pieces = value.split(entry.secret)
    count += pieces.length - 1
    value = pieces.join(replacement)
  }
  for (const entry of entries) {
    if (entry.secret.length < 4 || entry.secret.length >= MIN_EXACT) continue
    const pattern = new RegExp('(' + SHORT_LABEL + ')' + escapeRegExp(entry.secret), 'gi')
    value = value.replace(pattern, (_match, prefix) => {
      count += 1
      return prefix + `[REDACTED:${entry.ref}]`
    })
  }
  return { text: value, count }
}

/** Convenience for objects: only listed fields are touched. */
export function redactFields(record, fields, entries = []) {
  const output = { ...record }
  let count = 0
  for (const field of fields) {
    if (typeof output[field] !== 'string') continue
    const result = redactText(output[field], entries)
    output[field] = result.text
    count += result.count
  }
  return { value: output, count }
}

/** Scan without returning the secret; useful for reports and tests. */
export function scanText(text, entries = []) {
  return redactText(text, entries).count
}
