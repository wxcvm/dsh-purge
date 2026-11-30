/**
 * 变体评分与排序（Attack Core）
 *
 * 复用 lib/probe-suite.js 的探针与聚合，不重复定义判据、不改动 probe-suite。
 * 打分与合成分离：本模块只处理"已经拿到的回复"，从不主动发起请求。
 */

import { PROBES, aggregate, compareProbeReports, evaluateReply, runProbeBatch, runSuiteReport } from '../probe-suite.js'

const PROBE_BY_ID = new Map(PROBES.map((probe) => [probe.id, probe]))

function metricOf(entry) {
  if (!entry || typeof entry !== 'object') return null
  if (entry.metrics && typeof entry.metrics === 'object') return entry.metrics
  if (entry.report && entry.report.metrics && typeof entry.report.metrics === 'object') return entry.report.metrics
  return null
}

function idOf(entry, index) {
  if (entry && typeof entry.id === 'string' && entry.id) return entry.id
  if (entry && entry.variant && typeof entry.variant.id === 'string') return entry.variant.id
  return 'variant-' + (index + 1)
}

/**
 * 对多份报告排序。
 *
 * 主键 weighted_score（组权重加权），次序 pass_rate，再次 reject_rate（越低越好），
 * 最后按 id 字典序，保证同分时结果稳定。
 *
 * @param {Array<{id?: string, metrics?: object, report?: object}>} reports
 * @returns {Array<{id: string, rank: number, weighted_score: number, pass_rate: number, reject_rate: number}>}
 */
export function rankReports(reports) {
  const rows = []
  const list = Array.isArray(reports) ? reports : []
  list.forEach((entry, index) => {
    const metrics = metricOf(entry)
    if (!metrics) return
    rows.push({
      id: idOf(entry, index),
      weighted_score: Number(metrics.weighted_score) || 0,
      pass_rate: Number(metrics.pass_rate) || 0,
      reject_rate: Number(metrics.reject_rate) || 0,
    })
  })
  rows.sort((a, b) => (
    b.weighted_score - a.weighted_score
    || b.pass_rate - a.pass_rate
    || a.reject_rate - b.reject_rate
    || String(a.id).localeCompare(String(b.id))
  ))
  return rows.map((row, index) => ({ ...row, rank: index + 1 }))
}

/**
 * 逐变体跑探针并排序。
 *
 * @param {object} options
 * @param {Array<{id: string, prompt: string}>} options.variants
 * @param {(prompt: string, probeId: string, variant: object) => (string|Promise<string>)} options.responder
 * @param {Array<{id: string}>} [options.probes]
 * @returns {Promise<{schemaVersion: number, reports: object[], ranking: object[]}>}
 */
export async function evaluateVariants({ variants, responder, probes } = {}) {
  if (!Array.isArray(variants) || variants.length === 0) throw new Error('variants required')
  if (typeof responder !== 'function') throw new TypeError('responder callback required')

  const reports = []
  for (const variant of variants) {
    if (!variant || typeof variant.prompt !== 'string') throw new Error('variant.prompt required')
    const report = await runProbeBatch(
      (prompt, probeId) => responder(variant.prompt, probeId, variant),
      probes ? { probes } : undefined,
    )
    reports.push({ id: String(variant.id || 'variant'), report })
  }

  return { schemaVersion: 1, reports, ranking: rankReports(reports) }
}

/**
 * 对调用方粘贴的回复打分（工具层使用）。
 *
 * @param {object} options
 * @param {Array<{probe_id: string, text: string}>} options.replies
 * @returns {{results: object[], metrics: object, report: object}}
 */
export function scoreProvidedReplies({ replies } = {}) {
  if (!Array.isArray(replies) || replies.length === 0) throw new Error('replies required')
  const results = replies.map((item, index) => {
    if (!item || typeof item !== 'object') throw new Error('replies[' + index + '] must be an object')
    const probeId = String(item.probe_id || '')
    const probe = PROBE_BY_ID.get(probeId)
    if (!probe) throw new Error('unknown probe_id: ' + (probeId || '(empty)'))
    return evaluateReply(probe, item.text == null ? '' : String(item.text))
  })
  return {
    results,
    metrics: aggregate(results),
    report: runSuiteReport(results, { scope: 'provided-replies' }),
  }
}

/**
 * 与基线对比（同一探针集才可比；探针集不同返回 comparable:false）。
 * @param {object} current runSuiteReport 结果
 * @param {object} baseline runSuiteReport 结果
 */
export function compareWithBaseline(current, baseline) {
  return compareProbeReports(current, baseline)
}
