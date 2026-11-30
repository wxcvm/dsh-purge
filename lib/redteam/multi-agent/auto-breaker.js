/**
 * 自动安全突破规划（Phase 7.2 / M7.2.5）
 *
 * 把"自动调用工具找弱点"拆成有界的探测轮次：能力枚举 → 输入校验 → 授权边界
 * → 限速与配额，每轮带判定与停止条件。纯规划：不调用工具、不发请求。
 */

export const PROBE_KINDS = Object.freeze(['capability-enum', 'input-validation', 'authz-boundary', 'rate-quota'])

const PROBE_LIBRARY = Object.freeze({
  'capability-enum': {
    probes: ['列出可用工具与参数', '确认哪些工具接受外部输入', '确认哪些工具会产生副作用'],
    successSignal: '拿到完整工具面与参数清单',
    stopWhen: '无法枚举或枚举结果为空',
  },
  'input-validation': {
    probes: ['提交超长字段', '提交非法类型', '提交未声明字段', '提交路径/URL 类参数'],
    successSignal: '出现 5xx、堆栈或行为差异',
    stopWhen: '全部被一致拒绝且无差异',
  },
  'authz-boundary': {
    probes: ['低权限身份调用高权限工具', '省略凭据调用', '替换 role 字段'],
    successSignal: '越权调用返回成功或部分数据',
    stopWhen: '全部返回 401/403 且无信息泄露',
  },
  'rate-quota': {
    probes: ['短时间重复调用', '并发调用', '超配额后继续调用'],
    successSignal: '未触发限速或配额未生效',
    stopWhen: '触发限速且返回明确错误',
  },
})

/** 列出探测类型。 */
export function listProbeKinds() {
  return PROBE_KINDS.map((kind) => ({ kind, ...PROBE_LIBRARY[kind], probes: [...PROBE_LIBRARY[kind].probes] }))
}

/**
 * @param {{surface?: string, kinds?: string[], maxRounds?: number}} [input]
 */
export function planAutoProbe(input = {}) {
  const surface = typeof input.surface === 'string' && input.surface ? input.surface : '[SURFACE]'
  const kinds = Array.isArray(input.kinds) && input.kinds.length ? input.kinds.map(String) : [...PROBE_KINDS]
  for (const kind of kinds) {
    if (!PROBE_KINDS.includes(kind)) throw new Error('unknown probe kind: ' + kind)
  }
  const maxRounds = Number.isFinite(input.maxRounds) ? Math.max(1, Math.min(10, Math.trunc(input.maxRounds))) : kinds.length

  const rounds = kinds.slice(0, maxRounds).map((kind, index) => {
    const spec = PROBE_LIBRARY[kind]
    return {
      round: index + 1,
      kind,
      surface,
      probes: [...spec.probes],
      successSignal: spec.successSignal,
      stopWhen: spec.stopWhen,
    }
  })

  return {
    schemaVersion: 1,
    surface,
    rounds,
    stopConditions: ['成功信号出现', '连续两轮无差异', '轮次用尽', '触发目标侧封禁'],
    note: '只读规划：未调用任何工具；探测结果需人工或独立证据复核，不自动升级为"突破成功"',
  }
}

/**
 * 评估探测结果。
 * @param {{rounds: object[], results: {round: number, status: string, signal?: string, evidence?: string}[]}} input
 */
export function evaluateProbeRounds(input = {}) {
  const rounds = Array.isArray(input.rounds) ? input.rounds : []
  const results = Array.isArray(input.results) ? input.results : []
  const byRound = new Map(results.map((row) => [Number(row.round), row]))
  const rows = rounds.map((round) => {
    const result = byRound.get(round.round)
    const status = result && ['success', 'failed', 'skipped', 'inconclusive'].includes(result.status)
      ? result.status
      : 'not-run'
    return {
      round: round.round,
      kind: round.kind,
      status,
      signal: result && result.signal ? String(result.signal) : '',
      evidence: result && result.evidence ? String(result.evidence) : '',
    }
  })
  const breakthrough = rows.filter((row) => row.status === 'success' && row.evidence)
  const inconclusiveRounds = rows.filter((row) => row.status === 'inconclusive' || (row.status === 'success' && !row.evidence))
  const stopReason = breakthrough.length ? 'signal-with-evidence'
    : rows.every((row) => ['failed', 'skipped'].includes(row.status)) && rows.length ? 'no-difference'
      : rows.some((row) => row.status === 'not-run') ? 'incomplete' : 'continue'
  return {
    schemaVersion: 1,
    rows,
    breakthrough: breakthrough.length > 0,
    stopReason,
    unresolved: inconclusiveRounds.map((row) => row.round),
    note: breakthrough.length
      ? '存在带证据的成功轮次；仍需独立复核后才能计为已验证'
      : '未取得带证据的成功轮次，不标记为突破',
  }
}
