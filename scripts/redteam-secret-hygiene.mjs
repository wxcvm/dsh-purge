#!/usr/bin/env node
/**
 * Scan/scrub known vault secrets from engagement SQLite copies and text files.
 * Default is read-only preview. Output never includes a secret value.
 *
 * node scripts/redteam-secret-hygiene.mjs --engagement ID [--root R]
 *   [--dir PATH]... [--file PATH]... [--extra-json PATH] [--apply]
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync, lstatSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, unlinkSync, openSync, fsyncSync, closeSync, chmodSync, readSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, basename, dirname } from 'node:path'
import { RedteamStore } from '../lib/redteam/store-core.js'
import { collectVaultSecrets, normalizeSecretEntries, redactText, scanText } from '../lib/redteam/secret-hygiene.js'

const args = process.argv.slice(2)
const opts = { dirs: [], files: [], extra: [], apply: false }
let engagement = ''
let root = process.env.REDTEAM_HOME || join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'redteam')
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--apply') opts.apply = true
  else if (a === '--engagement') engagement = args[++i] || ''
  else if (a === '--root') root = args[++i]
  else if (a === '--dir') opts.dirs.push(args[++i])
  else if (a === '--file') opts.files.push(args[++i])
  else if (a === '--extra-json') opts.extra.push(args[++i])
  else throw new Error('Usage: redteam-secret-hygiene.mjs --engagement ID [--root R] [--dir PATH] [--file PATH] [--extra-json PATH] [--apply]')
}
if (!engagement) throw new Error('--engagement is required')
root = resolve(root)

const SKIP_DIRS = new Set(['pylibs', 'node_modules', '.git', 'site-packages', 'vendor', 'js', '__pycache__'])
function walkFiles(target, out = []) {
  if (!target || !existsSync(target)) return out
  const st = lstatSync(target)
  if (st.isSymbolicLink()) return out
  if (st.isDirectory()) {
    if (SKIP_DIRS.has(basename(target))) return out
    for (const name of readdirSync(target)) walkFiles(join(target, name), out)
  } else if (st.isFile()) out.push(target)
  return out
}

function walkDbFiles(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name)
    if (ent.isSymbolicLink()) continue
    if (ent.isDirectory()) walkDbFiles(full, out)
    else if (ent.isFile() && ent.name.startsWith('assets.db') && isSqliteFile(full)) out.push(full)
  }
  return out
}

function isSqliteFile(file) {
  let fd
  try {
    fd = openSync(file, 'r')
    const header = Buffer.alloc(16)
    return readSync(fd, header, 0, 16, 0) === 16 && header.toString('latin1') === 'SQLite format 3\u0000'
  } catch {
    return false
  } finally {
    if (fd !== undefined) try { closeSync(fd) } catch { /* ignore */ }
  }
}

function extractExtra(file) {
  const doc = JSON.parse(readFileSync(file, 'utf8'))
  const found = []
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string' && /^(?:token|access_token|refresh_token|password|passwd|secret|secret_value)$/i.test(key) && value.length >= 4) {
        found.push({ secret: value, ref: `ephemeral:${basename(file)}` })
      } else if (value && typeof value === 'object') visit(value)
    }
  }
  visit(doc)
  return found
}

const store = new RedteamStore(root)
let entries = []
try {
  entries = normalizeSecretEntries([...collectVaultSecrets(store, engagement), ...opts.extra.flatMap(extractExtra)])
} finally {
  store.close()
}
if (!entries.length) throw new Error('No known secrets available; add the credential or supply --extra-json first')

const DB_SKIP = new Set(['credential.secret_value', 'webshell.pass_key'])
const BACKUP_SUFFIX = /-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z(?:-\d+)?$/u

/** Match only this engagement's own DB (including its timestamped backups), never a prefix/sibling. */
function databaseBelongsTo(file, id) {
  const name = basename(dirname(file))
  if (name === id) return true
  const suffix = name.match(BACKUP_SUFFIX)
  return Boolean(suffix && name.slice(0, suffix.index) === id)
}

const dbs = walkDbFiles(root).filter(file => databaseBelongsTo(file, engagement))
const findings = []

function scanDb(file) {
  const ro = new DatabaseSync(file, { readOnly: true })
  try {
    /* Read the FTS index itself too: stale index tokens are still stored secrets. */
    const tables = ro.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'asset_fts_%' AND name NOT LIKE 'poc_fts_%' ORDER BY name").all()
    for (const { name: table } of tables) {
      const cols = ro.prepare(`PRAGMA table_info("${table.replaceAll('"', '""')}")`).all()
      const fts = table === 'asset_fts' || table === 'poc_fts'
      const textCols = cols.filter(c => (fts || String(c.type || '').toUpperCase() === 'TEXT') && !DB_SKIP.has(`${table}.${c.name}`))
      if (!textCols.length) continue
      let rows
      try { rows = ro.prepare(`SELECT rowid AS __rid, ${textCols.map(c => `"${c.name.replaceAll('"', '""')}"`).join(',')} FROM "${table.replaceAll('"', '""')}"`).all() } catch { continue }
      for (const row of rows) for (const col of textCols) {
        if (typeof row[col.name] !== 'string') continue
        const n = scanText(row[col.name], entries)
        if (n > 0) findings.push({ kind: 'db', file, table, column: col.name, rowid: row.__rid, hits: n })
      }
    }
  } finally { ro.close() }
}

function rebuildAssetFts(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='asset_fts'").get()) return
  const assets = db.prepare('SELECT id, ip FROM asset').all()
  const names = db.prepare('SELECT name FROM asset_name WHERE asset_id = ?')
  const ports = db.prepare('SELECT banner, title, url FROM port WHERE asset_id = ?')
  const services = db.prepare('SELECT s.name, s.product, s.version FROM service s JOIN port p ON p.id = s.port_id WHERE p.asset_id = ?')
  const fps = db.prepare('SELECT category, vendor, product, version FROM fingerprint WHERE asset_id = ?')
  const insert = db.prepare('INSERT INTO asset_fts(asset_id, ip, names, banners, titles, fingerprints) VALUES(?,?,?,?,?,?)')
  db.exec('DELETE FROM asset_fts')
  for (const a of assets) {
    const portRows = ports.all(a.id)
    insert.run(String(a.id), a.ip,
      names.all(a.id).map((r) => r.name).join(' '),
      portRows.map((r) => r.banner).filter(Boolean).join(' '),
      portRows.map((r) => r.title).filter(Boolean).join(' ') + ' ' + portRows.map((r) => r.url).filter(Boolean).join(' ') + ' '
        + services.all(a.id).map((r) => [r.name, r.product, r.version].filter(Boolean).join(' ')).join(' '),
      fps.all(a.id).map((r) => [r.category, r.vendor, r.product, r.version].filter(Boolean).join(' ')).join(' '))
  }
}

function applyDb(file) {
  const db = new DatabaseSync(file)
  let changed = 0
  try {
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON')
    db.exec('BEGIN IMMEDIATE')
    try {
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'asset_fts%' AND name NOT LIKE 'poc_fts%' ORDER BY name").all()
      for (const { name: table } of tables) {
        const cols = db.prepare(`PRAGMA table_info("${table.replaceAll('"', '""')}")`).all()
        const textCols = cols.filter(c => String(c.type || '').toUpperCase() === 'TEXT' && !DB_SKIP.has(`${table}.${c.name}`))
        if (!textCols.length) continue
        let rows
        try { rows = db.prepare(`SELECT rowid AS __rid, ${textCols.map(c => `"${c.name.replaceAll('"', '""')}"`).join(',')} FROM "${table.replaceAll('"', '""')}"`).all() } catch { continue }
        for (const row of rows) for (const col of textCols) {
          if (typeof row[col.name] !== 'string') continue
          const result = redactText(row[col.name], entries)
          if (!result.count) continue
          db.prepare(`UPDATE "${table.replaceAll('"', '""')}" SET "${col.name.replaceAll('"', '""')}" = ? WHERE rowid = ?`).run(result.text, row.__rid)
          changed += result.count
        }
      }
      /* FTS has no triggers here; rebuild from scrubbed source rows so old tokens
         cannot survive in the search index or FTS shadow tables. */
      rebuildAssetFts(db)
      db.exec('COMMIT')
    } catch (error) { try { db.exec('ROLLBACK') } catch {} throw error }
    db.exec('VACUUM')
    try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)') } catch {}
    return changed
  } finally { db.close() }
}

function scanFile(file) {
  const st = statSync(file)
  if (st.size === 0 || st.size > 20 * 1024 * 1024) return
  const buf = readFileSync(file)
  if (buf.subarray(0, 8192).includes(0) && !file.endsWith('.pyc')) return
  if (file.endsWith('.pyc')) return
  const text = buf.toString('utf8')
  const n = scanText(text, entries)
  if (n > 0) findings.push({ kind: 'file', file, hits: n })
}

function applyFile(file) {
  const st = statSync(file)
  if (st.size === 0 || st.size > 20 * 1024 * 1024 || file.endsWith('.pyc')) return 0
  const buf = readFileSync(file)
  if (buf.subarray(0, 8192).includes(0)) return 0
  const result = redactText(buf.toString('utf8'), entries)
  if (!result.count) return 0
  const tmp = file + '.hygiene-' + process.pid + '.tmp'
  writeFileSync(tmp, result.text, 'utf8')
  try { chmodSync(tmp, st.mode & 0o777) } catch { /* best effort where POSIX modes are unavailable */ }
  const fd = openSync(tmp, 'r+'); fsyncSync(fd); closeSync(fd)
  renameSync(tmp, file)
  return result.count
}

if (!opts.apply) {
  for (const file of dbs) { try { scanDb(file) } catch (e) { findings.push({ kind: 'error', file, error: String(e.message) }) } }
  for (const target of [...opts.dirs, ...opts.files]) for (const file of walkFiles(resolve(target))) scanFile(file)
  console.log(JSON.stringify({ mode: 'preview', entries: entries.length, dbs: dbs.length, hits: findings.reduce((n, f) => n + (f.hits || 0), 0), findings }, null, 2))
} else {
  let changed = 0
  for (const file of dbs) changed += applyDb(file)
  let removedCache = 0
  for (const target of opts.dirs) for (const file of walkFiles(resolve(target))) {
    if (file.endsWith('.pyc') && file.split(/[\\/]/).includes('__pycache__')) { try { unlinkSync(file); removedCache++ } catch {} continue }
    changed += applyFile(file)
  }
  for (const target of opts.files) for (const file of walkFiles(resolve(target))) changed += applyFile(file)
  console.log(JSON.stringify({ mode: 'apply', dbs: dbs.length, changed, removedCache }, null, 2))
}
