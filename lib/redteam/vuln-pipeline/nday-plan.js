/**
 * Nday 利用规划（Phase 4.3 / M4.3.1）
 *
 * 输入 CVE 候选（通常来自 `cve-knowledge.matchCveCandidates`）与目标画像，
 * 输出有序的尝试计划：PoC 检索 → 前置检查 → 执行 → 验证。
 * 纯规划：不检索漏洞库、不执行、不发包。
 */

const SEVERITY_ORDER = Object.freeze({ critical: 0, high: 1, medium: 2, low: 3, unknown: 4 })

function severityRank(value) {
  return SEVERITY_ORDER[String(value || 'unknown').toLowerCase()] ?? 4
}

/**
 * @param {{candidates?: object[], target?: object, maxSteps?: number}} [input]
 */
export function planNday(input = {}) {
  const candidates = Array.isArray(input.candidates) ? input.candidates : []
  if (!candidates.length) throw new Error('candidates required')
  const target = input.target && typeof input.target === 'object' ? input.target : {}
  const maxSteps = Number.isFinite(input.maxSteps) ? Math.max(1, Math.min(20, Math.trunc(input.maxSteps))) : 5

  const eligible = []
  const skipped = []
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') { skipped.push({ cve: '?', reason: 'invalid-candidate' }); continue }
    const cveId = Array.isArray(candidate.cve) ? candidate.cve[0] : candidate.cve
    const applicability = candidate.version_applicability && candidate.version_applicability.status
    if (applicability === 'not_affected') {
      skipped.push({ cve: String(cveId || '?'), reason: 'not-affected' })
      continue
    }
    eligible.push({
      cve: cveId ? String(cveId) : '[CVE]',
      severity: String(candidate.severity || 'unknown').toLowerCase(),
      product: candidate.product ? String(candidate.product) : '',
      status: 'candidate',
    })
  }

  eligible.sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || String(a.cve).localeCompare(String(b.cve)))

  const plans = eligible.slice(0, maxSteps).map((candidate, index) => ({
    order: index + 1,
    cve: candidate.cve,
    severity: candidate.severity,
    product: candidate.product,
    target: {
      host: target.host ? String(target.host) : '[TARGET_IP]',
      port: Number.isInteger(target.port) ? target.port : null,
      os: target.os ? String(target.os) : 'unknown',
    },
    steps: [
      { order: 1, action: 'poc-search', detail: 'searchsploit / MSF module 检索，记录命中的模块 id' },
      { order: 2, action: 'precheck', detail: '确认版本、端口与前置条件；不满足即跳过，不硬打' },
      { order: 3, action: 'execute', detail: '按模块参数执行（默认干运行，真实执行需显式确认）' },
      { order: 4, action: 'verify', detail: '用独立命令验证会话/凭据，未验证不计战果' },
    ],
    verifyRequired: true,
  }))

  return {
    schemaVersion: 1,
    plans,
    skipped,
    note: '规划输出：未检索漏洞库、未执行利用；CVE 命中只是候选，版本适用性需在目标上复核',
  }
}

/**
 * 汇总执行结果（只读评估，不补造）。
 * @param {{plans: object[], results: object[]}} input
 */
export function summarizeNday(input = {}) {
  const plans = Array.isArray(input.plans) ? input.plans : []
  const results = Array.isArray(input.results) ? input.results : []
  const byCve = new Map(results.map((row) => [String(row.cve), row]))
  const rows = plans.map((plan) => {
    const result = byCve.get(plan.cve)
    const status = result && ['success', 'failed', 'skipped'].includes(result.status) ? result.status : 'not-run'
    return {
      cve: plan.cve,
      status,
      verified: status === 'success' && result && result.verified === true,
      evidence: result && result.evidence ? String(result.evidence) : '',
    }
  })
  const verified = rows.filter((row) => row.verified).length
  return {
    schemaVersion: 1,
    rows,
    summary: { total: rows.length, verified, successUnverified: rows.filter((row) => row.status === 'success' && !row.verified).length },
    note: '只统计调用方提供的执行结果；未验证的成功不计入 verified',
  }
}
