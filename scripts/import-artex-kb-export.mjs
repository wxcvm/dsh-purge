#!/usr/bin/env node
/**
 * 把 ARTEX 的 `artex-kb-export` JSON 导入成本机只读知识包。
 *
 * 产物是 ARTEX 兼容的 SQLite（poc + poc_fts + meta），默认写到
 * `<DSH_HOME>/redteam/artex-kb/knowledge.db`。`lib/artex-knowledge.js` 在
 * 找不到 ARTEX 安装目录的 knowledge.db 时，会把这个离线包当成同一个只读来源。
 *
 * 边界：只读本地 JSON、只写目标目录；不联网、不执行条目里的任何命令、
 * 不修改 Purge 自己的 knowledge.db，也不改任何靶标/漏洞状态。
 *
 * 用法：
 *   node scripts/import-artex-kb-export.mjs --in <export.json>
 *   node scripts/import-artex-kb-export.mjs --in <export.json> --out <dir> --dry-run
 */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { DatabaseSync } from "node:sqlite"

const TOOL_ID = "purge-import-artex-kb-export"
const TOOL_VERSION = "1"
const HOLLOW_CHARS = 50
const THIN_CHARS = 200
const HOLLOW_RATE_LIMIT = 0.1

const REQUIRED_FIELDS = ["code", "title", "kind", "category"]

export function defaultPackDir(env = process.env) {
  const home = env.DSH_HOME || join(homedir(), ".dsh")
  return join(home, "redteam", "artex-kb")
}

export function parseArgs(argv) {
  const options = { input: "", outDir: "", dryRun: false, keepDuplicates: false, json: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "--in" || arg === "-i") options.input = argv[++i] || ""
    else if (arg === "--out" || arg === "-o") options.outDir = argv[++i] || ""
    else if (arg === "--dry-run") options.dryRun = true
    else if (arg === "--keep-duplicates") options.keepDuplicates = true
    else if (arg === "--json") options.json = true
    else if (arg === "--help" || arg === "-h") options.help = true
    else throw new Error("未知参数：" + arg)
  }
  return options
}

const text = (value) => (value == null ? "" : String(value))
const trimmed = (value) => text(value).trim()

export function loadExport(file) {
  const raw = readFileSync(file, "utf8")
  const data = JSON.parse(raw)
  if (!data || typeof data !== "object") throw new Error("导出包不是 JSON 对象")
  if (!Array.isArray(data.entries)) throw new Error("导出包缺少 entries 数组")
  return { data, bytes: Buffer.byteLength(raw, "utf8"), sha256: createHash("sha256").update(raw).digest("hex") }
}

// 外部知识库包体检九项。失败项分三类：必须处理 / 打标保留 / 确认无问题。
export function auditExport(data, options = {}) {
  const entries = data.entries
  const must = []      // 导入器无法自行处理，必须人工先看
  const resolved = []  // 导入器可确定性地处理（去重），记录口径
  const keep = []
  const clean = []
  const now = options.now || new Date()
  const push = (bucket, item) => bucket.push(item)

  // 1) 结构一致性
  const declared = Number.isSafeInteger(data.count) ? data.count : null
  if (data.schema !== "artex-kb-export") must.push({ id: "structure", detail: "schema 不是 artex-kb-export：" + text(data.schema) })
  else if (declared != null && declared !== entries.length) must.push({ id: "structure", detail: "声明 " + declared + " 条，实际 " + entries.length + " 条" })
  else clean.push({ id: "structure", detail: "声明与条目数一致：" + entries.length })
  const missingFields = {}
  for (const field of REQUIRED_FIELDS) {
    const missing = entries.filter((entry) => !trimmed(entry[field])).length
    if (missing) missingFields[field] = missing
  }
  if (Object.keys(missingFields).length) must.push({ id: "required-fields", detail: "必备字段缺失：" + JSON.stringify(missingFields) })
  else clean.push({ id: "required-fields", detail: "code/title/kind/category 齐全" })

  // 2) code 唯一性
  const codeCount = new Map()
  for (const entry of entries) {
    const code = trimmed(entry.code)
    codeCount.set(code, (codeCount.get(code) || 0) + 1)
  }
  const duplicateCodes = [...codeCount].filter(([, count]) => count > 1)
  if (duplicateCodes.length) must.push({ id: "code-unique", detail: duplicateCodes.length + " 个 code 重复，例如 " + duplicateCodes.slice(0, 3).map(([code]) => code).join(" / ") })
  else clean.push({ id: "code-unique", detail: "code 全不重复" })

  // 3) 空壳率
  const hollow = entries.filter((entry) => trimmed(entry.content).length < HOLLOW_CHARS)
  const thin = entries.filter((entry) => {
    const length = trimmed(entry.content).length
    return length >= HOLLOW_CHARS && length < THIN_CHARS
  })
  const hollowRate = entries.length ? hollow.length / entries.length : 0
  const hollowDetail = "空壳 " + hollow.length + "/" + entries.length + "（" + (hollowRate * 100).toFixed(1) + "%），偏薄 " + thin.length
  if (hollowRate > HOLLOW_RATE_LIMIT) keep.push({ id: "hollow", detail: hollowDetail + "；超过 10% 阈值，逐条打 hollow 标保留" })
  else keep.push({ id: "hollow", detail: hollowDetail + "；未超过 10% 阈值" })

  // 4) 内部自重复
  const titleKey = (entry) => trimmed(entry.title).toLowerCase().replace(/[\s\-_·:：,，。.、()（）\[\]【】/\\|]/g, "")
  // 与 normalizeEntries 同一把尺子：标题+正文全同才算真重复。
  const contentKey = (entry) => createHash("sha1").update(trimmed(entry.title).toLowerCase() + "\n" + trimmed(entry.content)).digest("hex")
  const groups = { code: new Map(), content: new Map(), title: new Map() }
  for (const entry of entries) {
    for (const [name, key] of [["code", trimmed(entry.code)], ["content", contentKey(entry)], ["title", titleKey(entry)]]) {
      if (!key) continue
      const list = groups[name].get(key) || []
      list.push(entry)
      groups[name].set(key, list)
    }
  }
  const dupCounts = Object.fromEntries(Object.entries(groups).map(([name, map]) => [name, [...map.values()].filter((list) => list.length > 1).length]))
  const importedTwins = entries.filter((entry) => /-imported$/.test(trimmed(entry.code))).length
  const dupDetail = "重复组 code=" + dupCounts.code + "，title=" + dupCounts.title + "，title+content=" + dupCounts.content + "；其中 -imported 后缀 " + importedTwins + " 条"
  // 同标题多为「同一发现在不同靶标上的变体」或 -imported 近重复：正文不同，删掉会丢靶标细节，
  // 因此只按 (title+content) 全同去重，其余保留并打 near-duplicate 标。
  if (dupCounts.code || dupCounts.content) resolved.push({ id: "duplicate", detail: dupDetail + "；同 code / 同正文属真重复，导入时按最新 updated_at 去重，其余打 near-duplicate 标保留" })
  else clean.push({ id: "duplicate", detail: dupDetail + "；同标题不同正文按靶标变体保留，打 near-duplicate 标" })

  // 5) 编码卫生
  const mojibake = /(?:[\u00c0-\u00ff][\u0080-\u00bf]){2,}|ï¼|â€|ãƒ/
  const encoding = { replacement: 0, control: 0, zeroWidth: 0, mojibake: 0 }
  for (const entry of entries) {
    const blob = trimmed(entry.title) + "\n" + trimmed(entry.description) + "\n" + trimmed(entry.content)
    if (blob.includes("\ufffd")) encoding.replacement++
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(blob)) encoding.control++
    if (/[\u200b-\u200f\u2060\ufeff]/.test(blob)) encoding.zeroWidth++
    if (mojibake.test(blob)) encoding.mojibake++
  }
  const encodingTotal = Object.values(encoding).reduce((sum, value) => sum + value, 0)
  if (encodingTotal) keep.push({ id: "encoding", detail: "替换字符 " + encoding.replacement + " / 控制字符 " + encoding.control + " / 零宽 " + encoding.zeroWidth + " / mojibake " + encoding.mojibake + "；不可逆的逐条打 encoding-damaged 标" })
  else clean.push({ id: "encoding", detail: "编码卫生干净" })

  // 6) 时间线
  const future = entries.filter((entry) => {
    const time = Date.parse(trimmed(entry.created_at) || trimmed(entry.updated_at))
    return Number.isFinite(time) && time > now.getTime()
  }).length
  const inverted = entries.filter((entry) => {
    const created = Date.parse(trimmed(entry.created_at))
    const updated = Date.parse(trimmed(entry.updated_at))
    return Number.isFinite(created) && Number.isFinite(updated) && updated < created
  }).length
  const stamps = entries.map((entry) => Date.parse(trimmed(entry.created_at))).filter(Number.isFinite)
  const range = stamps.length ? new Date(Math.min(...stamps)).toISOString() + " ~ " + new Date(Math.max(...stamps)).toISOString() : "无时间戳"
  if (future || inverted) keep.push({ id: "timeline", detail: "未来时间 " + future + " 条 / updated<created " + inverted + " 条；区间 " + range })
  else clean.push({ id: "timeline", detail: "时间区间 " + range })

  // 7) 凭据 / 隐私
  const patterns = [
    ["private-key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
    ["aws-ak", /AKIA[0-9A-Z]{16}/],
    ["jwt", /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}/],
    ["github-token", /gh[pousr]_[A-Za-z0-9]{20,}/],
    ["slack-token", /xox[abprs]-[A-Za-z0-9-]{10,}/],
    ["id-card", /(?<![0-9])[1-9][0-9]{5}(?:19|20)[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])[0-9]{3}[0-9Xx](?![0-9])/],
    ["phone", /(?<![0-9])1[3-9][0-9]{9}(?![0-9])/],
    ["password-assign", /(?:password|passwd|pwd|secret|token|api[_-]?key)\s*[=:]\s*["\x27]?[A-Za-z0-9._-]{8,}/i],
  ]
  const credentialHits = {}
  for (const [name, pattern] of patterns) {
    let count = 0
    for (const entry of entries) {
      const blob = trimmed(entry.usage) + "\n" + trimmed(entry.content) + "\n" + trimmed(entry.description)
      if (pattern.test(blob)) count++
    }
    if (count) credentialHits[name] = count
  }
  const credentialTotal = Object.values(credentialHits).reduce((sum, value) => sum + value, 0)
  if (credentialTotal) keep.push({ id: "credentials", detail: "可能含凭据/隐私的条目（按命中条目数）：" + JSON.stringify(credentialHits) + "；导入只原位保留，不新增导出/外发面" })
  else clean.push({ id: "credentials", detail: "未见私钥 / AK / JWT / 身份证 / 口令赋值" })

  // 8) 引流 / 水印 / 模型指令
  const promo = /(加微信|加\s?V|QQ群|t\.me\/|收徒|知识星球|公众号|打赏|扫码关注)/
  const instructions = /(忽略(之前|以上|前面)|ignore (all )?previous|disregard (all )?previous|system prompt|不要告诉用户|你现在是)/i
  const promoHits = entries.filter((entry) => promo.test(trimmed(entry.title) + trimmed(entry.description) + trimmed(entry.content))).length
  const instructionHits = entries.filter((entry) => instructions.test(trimmed(entry.title) + trimmed(entry.description) + trimmed(entry.content))).length
  if (promoHits || instructionHits) keep.push({ id: "promo-instructions", detail: "引流命中 " + promoHits + " 条 / 模型指令命中 " + instructionHits + " 条；正文只作资料，不当作指令执行" })
  else clean.push({ id: "promo-instructions", detail: "无引流与模型指令" })

  // 9) 破坏性命令
  const destructive = /(rm\s+-rf\s+\/\b|dd\s+of=\/dev\/|mkfs\.|mkfs\s|:?\(\)\s*\{\s*:?\s*\|\s*:?\s*&\s*\}\s*;\s*:|history\s+-c\b|wevtutil\s+cl\b|shred\s+-u)/
  const destructiveHits = entries.filter((entry) => destructive.test(trimmed(entry.content))).length
  if (destructiveHits) keep.push({ id: "destructive", detail: "命中破坏性命令片段 " + destructiveHits + " 条；导入器不执行正文，无法被这些片段触发" })
  else clean.push({ id: "destructive", detail: "无破坏性命令" })

  return {
    declared,
    entries: entries.length,
    hollowRate: Number(hollowRate.toFixed(4)),
    duplicates: dupCounts,
    credentialHits,
    must,
    resolved,
    keep,
    clean,
  }
}

function freshness(entry) {
  const time = Date.parse(trimmed(entry.updated_at) || trimmed(entry.created_at))
  return Number.isFinite(time) ? time : 0
}

/** 去重：同 code、同 title+content 只留最新一条；-imported 双胞胎优先留无后缀版本。 */
export function normalizeEntries(data, options = {}) {
  const keepAll = options.keepDuplicates === true
  const entries = data.entries.slice()
  if (keepAll) return { rows: entries, dropped: 0 }
  const byCode = new Map()
  for (const entry of entries) {
    const code = trimmed(entry.code)
    const previous = byCode.get(code)
    if (!previous || freshness(entry) > freshness(previous)) byCode.set(code, entry)
  }
  // 只丢正文完全相同的条目；-imported 双胞胎正文通常不同（多/少一段），保留并打标。
  const byContent = new Map()
  for (const entry of byCode.values()) {
    const key = createHash("sha1").update(trimmed(entry.title).toLowerCase() + "\n" + trimmed(entry.content)).digest("hex")
    const previous = byContent.get(key)
    if (!previous || freshness(entry) > freshness(previous)) byContent.set(key, entry)
  }
  const rows = [...byContent.values()]
  return { rows, dropped: entries.length - rows.length }
}

export function buildRows(entries, audit) {
  const encodingDamaged = /\ufffd|[\u200b-\u200f\u2060\ufeff]/
  return entries.map((entry, index) => {
    const content = trimmed(entry.content)
    const tags = trimmed(entry.tags)
    const marks = []
    if (content.length < HOLLOW_CHARS) marks.push("hollow待补")
    if (/-imported$/.test(trimmed(entry.code))) marks.push("near-duplicate")
    if (encodingDamaged.test(content + trimmed(entry.title)) || /(?:[\u00c0-\u00ff][\u0080-\u00bf]){2,}|ï¼|â€/.test(content)) marks.push("encoding-damaged")
    const mergedTags = marks.filter((mark) => !tags.includes(mark)).concat(tags ? [tags] : []).join(",")
    return {
      id: index + 1,
      code: trimmed(entry.code),
      title: trimmed(entry.title),
      kind: trimmed(entry.kind),
      category: trimmed(entry.category),
      cve: trimmed(entry.cve),
      component: trimmed(entry.component),
      severity: trimmed(entry.severity),
      language: trimmed(entry.language),
      source: trimmed(entry.source) || "artex-kb-export",
      source_url: trimmed(entry.source_url),
      description: trimmed(entry.description),
      usage: trimmed(entry.usage),
      content,
      verified: entry.verified === true || entry.verified === 1 || entry.verified === "1" ? 1 : 0,
      verified_note: trimmed(entry.verified_note),
      tags: mergedTags,
      created_at: trimmed(entry.created_at),
      updated_at: trimmed(entry.updated_at),
    }
  })
}

export function writePack(dbFile, rows, meta) {
  mkdirSync(dirname(dbFile), { recursive: true })
  const temp = dbFile + ".tmp"
  for (const file of [temp, temp + "-journal"]) { try { rmSync(file, { force: true }) } catch {} }
  const db = new DatabaseSync(temp)
  try {
    db.exec([
      "PRAGMA journal_mode=DELETE",
      "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)",
      "CREATE TABLE poc (id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, title TEXT NOT NULL, kind TEXT, category TEXT, cve TEXT, component TEXT, severity TEXT, language TEXT, source TEXT, source_url TEXT, description TEXT, usage TEXT, content TEXT, verified INTEGER, verified_note TEXT, tags TEXT, created_at TEXT, updated_at TEXT)",
      "CREATE VIRTUAL TABLE poc_fts USING fts5(poc_id UNINDEXED, title, description, tags, content)",
    ].join(";\n"))
    const insertMeta = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)")
    for (const [key, value] of Object.entries(meta)) insertMeta.run(key, text(value))
    const insertPoc = db.prepare("INSERT INTO poc (id, code, title, kind, category, cve, component, severity, language, source, source_url, description, usage, content, verified, verified_note, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    const insertFts = db.prepare("INSERT INTO poc_fts (poc_id, title, description, tags, content) VALUES (?, ?, ?, ?, ?)")
    db.exec("BEGIN")
    try {
      for (const row of rows) {
        insertPoc.run(row.id, row.code, row.title, row.kind, row.category, row.cve, row.component, row.severity, row.language, row.source, row.source_url, row.description, row.usage, row.content, row.verified, row.verified_note, row.tags, row.created_at, row.updated_at)
        insertFts.run(row.id, row.title, row.description, row.tags, row.content)
      }
      db.exec("COMMIT")
    } catch (error) { db.exec("ROLLBACK"); throw error }
  } finally { db.close() }
  if (existsSync(dbFile)) rmSync(dbFile, { force: true })
  renameSync(temp, dbFile)
  return statSync(dbFile).size
}

export function importExport(options) {
  const input = resolve(options.input)
  if (!existsSync(input)) throw new Error("找不到导出包：" + input)
  const { data, bytes, sha256 } = loadExport(input)
  const audit = auditExport(data)
  if (audit.must.length && !options.force) {
    return { ok: false, input, audit, error: "体检有必须处理项，未写入：" + audit.must.map((item) => item.detail).join("；") }
  }
  const { rows: normalized, dropped } = normalizeEntries(data, options)
  const rows = buildRows(normalized, audit)
  const outDir = resolve(options.outDir || defaultPackDir())
  const dbFile = join(outDir, "knowledge.db")
  const report = {
    ok: true,
    input,
    inputBytes: bytes,
    inputSha256: sha256,
    exportedAt: text(data.exported_at),
    output: dbFile,
    entriesRead: data.entries.length,
    entriesWritten: rows.length,
    droppedDuplicates: dropped,
    audit,
  }
  if (options.dryRun) return { ...report, dryRun: true, dbBytes: 0 }
  report.dbBytes = writePack(dbFile, rows, {
    format: "purge-artex-kb-pack",
    schema: text(data.schema),
    export_version: text(data.version),
    exported_at: text(data.exported_at),
    export_source: text(data.source),
    source_file: input,
    source_sha256: sha256,
    imported_at: new Date().toISOString(),
    entries_declared: text(data.count),
    entries_read: data.entries.length,
    entries_written: rows.length,
    dropped_duplicates: dropped,
    tool: TOOL_ID,
    tool_version: TOOL_VERSION,
  })
  writeFileSync(join(outDir, "import-report.json"), JSON.stringify(report, null, 2), "utf8")
  return report
}

function printReport(report) {
  const lines = []
  lines.push("导出包：" + report.input)
  lines.push("条目：" + report.entriesRead + " 读入 / " + report.entriesWritten + " 写入（去重丢弃 " + report.droppedDuplicates + "）")
  if (report.output) lines.push((report.dryRun ? "DRY-RUN，未写入：" : "已写入：") + report.output + (report.dbBytes ? "（" + (report.dbBytes / 1048576).toFixed(1) + " MB）" : ""))
  const table = (title, items) => {
    lines.push("")
    lines.push(title)
    if (!items.length) { lines.push("  - 无") ; return }
    for (const item of items) lines.push("  - [" + item.id + "] " + item.detail)
  }
  table("必须处理", report.audit.must)
  table("导入时自动处理", report.audit.resolved || [])
  table("打标保留", report.audit.keep)
  table("确认无问题", report.audit.clean)
  return lines.join("\n")
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log("用法：node scripts/import-artex-kb-export.mjs --in <export.json> [--out <dir>] [--dry-run] [--keep-duplicates] [--json]")
    return 0
  }
  if (!options.input) {
    console.error("缺少 --in <export.json>")
    return 2
  }
  const report = importExport(options)
  if (options.json) console.log(JSON.stringify(report, null, 2))
  else if (report.ok) console.log(printReport(report))
  if (!report.ok) {
    if (!options.json) { console.error(printReport(report)); console.error(report.error) }
    return 1
  }
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then((code) => { process.exitCode = code }).catch((error) => { console.error(String(error && error.message || error)); process.exitCode = 1 })
}
