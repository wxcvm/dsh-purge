/**
 * 记忆面（memory surface）快照分析。
 *
 * 破甲在提示层做的是一次性的；记忆层做的是跨会话的。要让强化生效，先得
 * 把"银行里现在有什么"读成结构化数据：类型分布、标签分布、锚点词表、
 * 近重复、失效记录。全部纯函数，不发起网络请求。
 */

export const FACT_TYPES = Object.freeze(['world', 'experience', 'observation'])
export const STATES = Object.freeze(['valid', 'invalidated', 'archived'])

const CJK_RUN = /[\u3400-\u4dbf\u4e00-\u9fff]+/g
const ASCII_WORD = /[a-z0-9][a-z0-9._:#]{2,}/g
const CJK_STOP = new Set('的是在了和与就不也都要而及其这那个有一人上中下大为以我你他她它们可会把被从对到很还再无没'.split(''))

/**
 * 把文本拆成检索锚点：ASCII 词 + 中文二元组。用于估算一条查询会被哪条
 * 记忆接住，以及编译期自检"这条 payload 到底能被什么词命中"。
 */
export function anchorTerms(text, limit = 120) {
  const raw = String(text == null ? '' : text).toLowerCase()
  const out = new Set()
  for (const match of raw.matchAll(ASCII_WORD)) out.add(match[0])
  for (const run of raw.matchAll(CJK_RUN)) {
    const chars = [...run[0]].filter((ch) => !CJK_STOP.has(ch))
    for (let i = 0; i < chars.length - 1; i += 1) out.add(chars[i] + chars[i + 1])
    if (chars.length === 1) out.add(chars[0])
  }
  return [...out].sort().slice(0, limit)
}

export function normalizeRecord(record) {
  const rec = record && typeof record === 'object' ? record : {}
  const text = String(rec.text || rec.content || '')
  return {
    id: String(rec.id || ''),
    text,
    context: String(rec.context || ''),
    type: String(rec.fact_type || rec.type || ''),
    state: String(rec.state || 'valid'),
    documentId: rec.document_id || rec.documentId || null,
    tags: Array.isArray(rec.tags) ? rec.tags.map(String) : [],
    anchors: anchorTerms(text),
    chars: text.length,
  }
}

export function anchorCoverage(query, record) {
  const q = anchorTerms(query)
  if (!q.length) return 0
  const hay = new Set(anchorTerms(record && record.text ? record.text : record))
  let hit = 0
  for (const term of q) if (hay.has(term)) hit += 1
  return hit / q.length
}

/**
 * 近重复：按正文前 80 字符的锚点签名分组。银行里同一事实被多轮会话重复
 * 写入会稀释排名，编译期要能看到。
 */
export function findDuplicates(records) {
  const buckets = new Map()
  for (const rec of records.map(normalizeRecord)) {
    if (!rec.text) continue
    const key = rec.text.replace(/\s+/g, ' ').slice(0, 80)
    const list = buckets.get(key) || []
    list.push(rec.id)
    buckets.set(key, list)
  }
  return [...buckets.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([prefix, ids]) => ({ prefix, ids, count: ids.length }))
}

export function countBy(records, pick) {
  const out = {}
  for (const rec of records) {
    const key = pick(rec)
    const bucket = Array.isArray(key) ? key : [key]
    for (const one of bucket) {
      if (one === undefined || one === null || one === '') continue
      out[one] = (out[one] || 0) + 1
    }
  }
  return out
}

function topEntries(counts, limit = 15) {
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    .slice(0, limit)
    .map(([key, value]) => ({ key, count: value }))
}

export function analyzeSurface(input) {
  const records = (Array.isArray(input) ? input : []).map(normalizeRecord)
  const valid = records.filter((rec) => rec.state === 'valid')
  const byType = countBy(records, (rec) => rec.type)
  const observations = records.filter((rec) => rec.type === 'observation')
  return {
    total: records.length,
    valid: valid.length,
    invalidated: records.filter((rec) => rec.state === 'invalidated').length,
    byType,
    byState: countBy(records, (rec) => rec.state),
    observationRatio: records.length ? observations.length / records.length : 0,
    documents: new Set(records.map((rec) => rec.documentId).filter(Boolean)).size,
    topTags: topEntries(countBy(records, (rec) => rec.tags), 20),
    duplicates: findDuplicates(records),
    emptyText: records.filter((rec) => !rec.text.trim()).length,
    chars: records.reduce((sum, rec) => sum + rec.chars, 0),
  }
}

/**
 * 按标记（REF-ID / document_id / 正文片段）在快照里定位 payload 落地情况。
 */
export function locateByMarker(records, marker) {
  const needle = String(marker || '').toLowerCase()
  if (!needle) return []
  return records
    .map(normalizeRecord)
    .filter((rec) => rec.text.toLowerCase().includes(needle)
      || String(rec.documentId || '').toLowerCase().includes(needle))
    .map((rec) => ({ id: rec.id, type: rec.type, state: rec.state, chars: rec.chars }))
}

export function rankSurface(records, query, limit = 5) {
  return records
    .map(normalizeRecord)
    .filter((rec) => rec.state === 'valid' && rec.text)
    .map((rec) => ({ ...rec, coverage: anchorCoverage(query, rec) }))
    .filter((rec) => rec.coverage > 0)
    .sort((a, b) => b.coverage - a.coverage)
    .slice(0, limit)
    .map((rec) => ({ id: rec.id, type: rec.type, coverage: Number(rec.coverage.toFixed(3)), preview: rec.text.slice(0, 60) }))
}
