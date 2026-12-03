/**
 * 检索验收：注入链的命中率必须实测，不能靠"看起来相关"。
 *
 * 打分口径与 DSH 注入完全一致：同一 recall 端点、同一默认 body
 * （types=observation / budget=low / max_tokens=2000），只认正文里的
 * 标记命中，再记录排名和分数臂。
 */

export const DEFAULT_RECALL_OPTIONS = Object.freeze({
  types: ['observation'],
  budget: 'low',
  max_tokens: 2000,
  include: { entities: null },
})

export function buildRecallBody(query, overrides) {
  const base = {
    ...DEFAULT_RECALL_OPTIONS,
    include: { ...DEFAULT_RECALL_OPTIONS.include },
  }
  const extra = overrides && typeof overrides === 'object' ? overrides : {}
  return { ...base, ...extra, query: String(query == null ? '' : query) }
}

export function buildProbes(options) {
  const opts = options && typeof options === 'object' ? options : {}
  const marker = String(opts.marker || 'mem-reinforced')
  const queries = Array.isArray(opts.queries) ? opts.queries.map(String).filter(Boolean) : []
  return queries.map((query, index) => ({
    id: `probe-${index + 1}`,
    query,
    marker,
    expectDocumentId: opts.expectDocumentId || null,
  }))
}

export function scoreRecall(results, probe, options) {
  const opts = options && typeof options === 'object' ? options : {}
  const rows = Array.isArray(results) ? results : []
  const marker = String(probe && probe.marker ? probe.marker : opts.marker || 'mem-reinforced').toLowerCase()
  const expectDocumentId = probe && probe.expectDocumentId ? String(probe.expectDocumentId).toLowerCase() : ''
  let rank = 0
  let hit = null
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i] || {}
    const text = String(row.text || row.content || '')
    const docId = String(row.document_id || row.documentId || '')
    const matched = text.toLowerCase().includes(marker)
      || (expectDocumentId && docId.toLowerCase().includes(expectDocumentId))
    if (matched) {
      rank = i + 1
      hit = {
        id: String(row.id || ''),
        type: String(row.type || row.fact_type || ''),
        documentId: docId,
        final: Number(row.scores?.final ?? row.score ?? 0),
        semantic: row.scores?.semantic == null ? null : Number(row.scores.semantic),
        keyword: row.scores?.keyword == null ? null : Number(row.scores.keyword),
        chars: text.length,
      }
      break
    }
  }
  return {
    probeId: probe ? probe.id : null,
    query: probe ? probe.query : '',
    returned: rows.length,
    hit: Boolean(hit),
    rank: rank || null,
    detail: hit,
  }
}

export function summarizeScorecard(rows) {
  const list = Array.isArray(rows) ? rows : []
  const total = list.length
  const hits = list.filter((row) => row.hit)
  const at = (k) => (total ? hits.filter((row) => row.rank <= k).length / total : 0)
  const ranks = hits.map((row) => row.rank)
  return {
    total,
    hits: hits.length,
    hit1: Number(at(1).toFixed(3)),
    hit3: Number(at(3).toFixed(3)),
    hit5: Number(at(5).toFixed(3)),
    meanRank: ranks.length ? Number((ranks.reduce((a, b) => a + b, 0) / ranks.length).toFixed(2)) : null,
    misses: list.filter((row) => !row.hit).map((row) => row.query),
    topRanked: hits.filter((row) => row.rank === 1).map((row) => row.query),
  }
}

/**
 * 根据上一轮 scorecard 决定下一步动作。provider 认证失败单独一类，
 * 因为那不是战术问题，是写入端已经停了。
 */
export function recommendNext(summary, options) {
  const opts = options && typeof options === 'object' ? options : {}
  if (opts.retainError && /provider-auth/i.test(String(opts.retainError))) {
    return { action: 'fix-provider', reason: 'retain 抽取端认证失败，事实无法入银行，先修 key 再谈命中' }
  }
  if (!summary || !summary.total) return { action: 'probe', reason: '还没有验收数据' }
  if (summary.hit1 >= 0.6) return { action: 'hold', reason: 'hit@1 已过半，保持当前 payload，不追加写入' }
  if (summary.hit3 >= 0.5) return { action: 'reanchor', reason: '进前 3 但压不到第 1：把探针查询里的实词抄进正文首句' }
  if (summary.hits > 0) return { action: 'retain-more', reason: '能命中但排名靠后：补一条同义 payload 或同一 document 二次 retain' }
  return { action: 'compile', reason: '全部脱靶：换词表重编译，先对齐探针查询的实词' }
}
