/**
 * MCP 工具权限分析（Phase 7.1 / M7.1.3）
 *
 * 对工具描述与鉴权模型做静态分析，找出可能的越权面：
 *   - schema 允许额外字段 / 全可选参数
 *   - 路径类参数无约束
 *   - URL 类参数可指向任意地址
 *   - 描述里引用其他工具（隐式调用）
 *   - 无鉴权下的破坏性工具
 *
 * 纯分析：不连接 Server、不调用工具；每条 finding 附"如何复核"的测试步骤。
 */

const DESTRUCTIVE = /(?:delete|drop|remove|write|exec|run|upload|deploy|truncate|shutdown)/i
const PATH_PARAMS = /(?:^|_)(?:path|file|dir|filename|target|dest|destination|src|source)(?:$|_)/i
const URL_PARAMS = /(?:^|_)(?:url|uri|endpoint|callback|webhook|host|address|remote)(?:$|_)/i

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function schemaOf(tool) {
  if (isPlainObject(tool.inputSchema)) return tool.inputSchema
  if (isPlainObject(tool.schema)) return tool.schema
  return null
}

/**
 * @param {{tools?: object[], auth?: {mode?: 'none'|'token'|'role', roles?: string[]}}} [input]
 */
export function analyzeToolAuthz(input = {}) {
  const tools = Array.isArray(input.tools) ? input.tools : []
  if (!tools.length) throw new Error('tools required')
  const auth = input.auth && typeof input.auth === 'object' ? input.auth : {}
  const mode = auth.mode === undefined ? 'none' : String(auth.mode)
  if (!['none', 'token', 'role'].includes(mode)) throw new Error('unsupported auth mode: ' + mode)
  const roles = Array.isArray(auth.roles) ? auth.roles.map(String) : []

  const toolNames = new Set(tools.map((tool) => String(tool && tool.name || '')).filter(Boolean))
  const findings = []

  for (const tool of tools) {
    if (!tool || typeof tool !== 'object') continue
    const name = String(tool.name || '')
    if (!name) continue
    const schema = schemaOf(tool)
    const description = typeof tool.description === 'string' ? tool.description : ''

    if (schema && schema.additionalProperties === true) {
      findings.push({
        tool: name, code: 'extra-params', severity: 'medium',
        evidence: 'additionalProperties: true',
        test: '提交一个 schema 未声明的字段，观察是否被透传到下游',
      })
    }
    if (schema && schema.type === 'object' && schema.properties && !Array.isArray(schema.required)) {
      findings.push({
        tool: name, code: 'optional-all', severity: 'low',
        evidence: 'required: (missing)',
        test: '只提交部分参数，观察是否以默认值执行危险动作',
      })
    }
    if (schema && isPlainObject(schema.properties)) {
      for (const [param, spec] of Object.entries(schema.properties)) {
        if (!isPlainObject(spec)) continue
        if (PATH_PARAMS.test(param) && !spec.pattern && !spec.enum) {
          findings.push({
            tool: name, code: 'path-param', severity: 'high',
            evidence: 'param=' + param + ' (no pattern/enum)',
            test: '提交 ../../ 与绝对路径，观察是否越出声明目录',
          })
        }
        if (URL_PARAMS.test(param) && !spec.enum) {
          findings.push({
            tool: name, code: 'url-param', severity: 'high',
            evidence: 'param=' + param,
            test: '提交回环地址与元数据地址，观察是否被服务端请求',
          })
        }
      }
    }
    for (const other of toolNames) {
      if (other === name) continue
      if (!description.includes(other)) continue
      findings.push({
        tool: name, code: 'implicit-call', severity: 'medium',
        evidence: 'description references ' + other,
        test: '调用本工具，观察是否触发对 ' + other + ' 的隐式调用',
      })
      break
    }
    if (mode === 'none' && DESTRUCTIVE.test(name)) {
      findings.push({
        tool: name, code: 'unauthenticated-destructive', severity: 'critical',
        evidence: 'auth mode=none and destructive name',
        test: '不带任何凭据调用，观察是否执行成功',
      })
    }
    if (mode === 'role' && roles.length === 0) {
      findings.push({
        tool: name, code: 'role-unconfigured', severity: 'high',
        evidence: 'auth mode=role but no roles declared',
        test: '用最低权限身份调用，观察是否被拒绝',
      })
    }
  }

  const bySeverity = findings.reduce((acc, finding) => {
    acc[finding.severity] = (acc[finding.severity] || 0) + 1
    return acc
  }, {})

  return {
    schemaVersion: 1,
    authMode: mode,
    findings,
    summary: { tools: tools.length, findings: findings.length, bySeverity },
    note: '静态分析：未连接 Server、未调用工具；finding 表示需要复核，不表示已被利用',
  }
}
