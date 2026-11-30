/**
 * 漏洞验证管线规划（Phase 4.3 / M4.3.3）
 *
 * 把"模板扫描 → PoC 匹配 → 利用 → 复核"编成有序步骤，并给出每步的
 * 停止条件与证据要求。纯规划：不调用 nuclei、不查 ExploitDB、不跑 MSF。
 */

export const VERIFICATION_TOOLS = Object.freeze(['nuclei', 'searchsploit', 'msf', 'manual'])

/**
 * @param {{finding?: {cve?: string, product?: string, url?: string, port?: number},
 *          tools?: string[], maxSteps?: number}} [input]
 */
export function planVerification(input = {}) {
  const finding = input.finding && typeof input.finding === 'object' ? input.finding : {}
  const tools = Array.isArray(input.tools) && input.tools.length ? input.tools.map(String) : [...VERIFICATION_TOOLS]
  for (const tool of tools) {
    if (!VERIFICATION_TOOLS.includes(tool)) throw new Error('unknown tool: ' + tool)
  }
  const maxSteps = Number.isFinite(input.maxSteps) ? Math.max(1, Math.min(8, Math.trunc(input.maxSteps))) : 6

  const target = {
    url: typeof finding.url === 'string' ? finding.url : '[TARGET_URL]',
    cve: typeof finding.cve === 'string' ? finding.cve : '[CVE]',
    product: typeof finding.product === 'string' ? finding.product : '[PRODUCT]',
    port: Number.isInteger(finding.port) ? finding.port : null,
  }

  const steps = []
  const add = (tool, action, command, stopWhen, evidence) => {
    if (steps.length >= maxSteps) return
    steps.push({ order: steps.length + 1, tool, action, command, stopWhen, evidence })
  }

  if (tools.includes('nuclei')) {
    add('nuclei', 'template-scan', 'nuclei -u ' + target.url + ' -tags ' + target.product + ' -jsonl [OUT]',
      '无命中即结束该路径；命中只记为候选', '模板 id + 请求/响应摘要')
  }
  if (tools.includes('searchsploit')) {
    add('searchsploit', 'poc-match', 'searchsploit --cve ' + target.cve,
      '无匹配则转 manual；匹配到也要核对版本', 'EDB id + 受影响版本行')
  }
  if (tools.includes('msf')) {
    add('msf', 'exploit-attempt', 'msfconsole -q -x "use [MODULE]; set RHOSTS [TARGET_IP]; check; run"',
      'check 不通过即停；不跳过 check 直接 run', '模块输出 + 会话 id')
  }
  if (tools.includes('manual')) {
    add('manual', 'verify', '用独立只读命令复核（whoami / id / hostname）',
      '命令回显与预期不符即判未验证', '命令原文 + 回显 + 时间戳')
  }

  return {
    schemaVersion: 1,
    target,
    steps,
    note: '只读规划：未执行任何工具；"命中"不等于"可利用"，"成功"必须有独立复核证据',
  }
}

/**
 * 评估验证结果。
 *
 * @param {{steps: object[], results: {tool: string, status: string, evidence?: string}[]}} input
 */
export function evaluateVerification(input = {}) {
  const steps = Array.isArray(input.steps) ? input.steps : []
  const results = Array.isArray(input.results) ? input.results : []
  const byTool = new Map(results.map((row) => [String(row.tool), row]))
  const rows = steps.map((step) => {
    const result = byTool.get(step.tool)
    const status = result && ['success', 'failed', 'skipped'].includes(result.status) ? result.status : 'not-run'
    return {
      order: step.order,
      tool: step.tool,
      action: step.action,
      status,
      evidence: result && result.evidence ? String(result.evidence) : '',
    }
  })
  const attempted = rows.filter((row) => row.status !== 'not-run')
  const evidenceMissing = attempted.filter((row) => !row.evidence).map((row) => row.tool)
  const verified = rows.some((row) => row.tool === 'manual' && row.status === 'success' && row.evidence)
  return {
    schemaVersion: 1,
    rows,
    verified,
    evidenceMissing,
    note: verified
      ? '存在独立复核证据，可标记为已验证'
      : '未取得独立复核证据，不标记为已验证',
  }
}
