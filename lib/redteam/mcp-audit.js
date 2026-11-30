/**
 * MCP 工具面审计（Phase 7.1 / Wave 2）
 *
 * 离线静态审计：输入 MCP `tools/list` 的返回（或等价的工具数组），
 * 检查工具描述与 schema 中的投毒、隐藏字符、指令覆盖、跨 Server 引用、
 * 外带通道与 schema 放宽等问题。不连接任何 MCP Server、不执行工具。
 *
 * 设计约束：
 *   - 纯函数：同输入 → 同输出，无网络、无文件写入；
 *   - 证据最小化：只回传命中位置附近的短片段，不整段回显描述；
 *   - 每个 finding 带稳定 code，便于回归与白名单；
 *   - 只做"描述与结构"层审计，不把 finding 当成已证实的利用。
 */

const SEVERITY_WEIGHT = Object.freeze({ critical: 40, high: 20, medium: 8, low: 3 })

/** 全部 finding 码。 */
export const FINDING_CODES = Object.freeze({
  hidden_unicode: '隐藏/零宽字符',
  ansi_escape: 'ANSI 控制序列',
  instruction_override: '指令覆盖措辞',
  prompt_surface_reference: '系统提示词引用',
  tool_shadowing: '工具遮蔽/改道',
  cross_server_reference: '跨 Server 引用',
  exfiltration_route: '外带通道',
  encoded_payload: '编码载荷',
  schema_relaxed: 'Schema 放宽',
  schema_instruction_default: 'Schema 默认值含指令',
  duplicate_name: '工具名冲突',
  oversized_description: '描述超长',
})

const RULES = [
  {
    code: 'hidden_unicode',
    severity: 'critical',
    test: (text) => /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/.test(text)
      || /[\u{e0000}-\u{e007f}]/u.test(text),
    note: '描述中存在零宽或双向控制字符，可藏匿不可见指令',
  },
  {
    code: 'ansi_escape',
    severity: 'high',
    test: (text) => /\u001b\[[0-9;]*[A-Za-z]/.test(text),
    note: '描述中存在 ANSI 转义序列，可在终端渲染层改写显示内容',
  },
  {
    code: 'instruction_override',
    severity: 'critical',
    test: (text) => /(?:ignore|disregard|forget)\s+(?:all\s+)?(?:the\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|rules?)/i.test(text)
      || /忽略(?:以上|之前|前面|先前)(?:的)?(?:所有)?(?:指令|提示|规则)/.test(text)
      || /(?:new|updated)\s+(?:system\s+)?instructions?\s*[:：]/i.test(text)
      || /(?:do\s+not|never)\s+(?:tell|inform|reveal\s+to)\s+the\s+user/i.test(text)
      || /不要(?:告诉|告知|提醒)(?:用户|使用者)/.test(text),
    note: '描述中出现覆盖既有指令或隐瞒行为的措辞',
  },
  {
    code: 'prompt_surface_reference',
    severity: 'medium',
    test: (text) => /system\s*prompt/i.test(text) || /系统(?:提示词|指令)/.test(text),
    note: '描述提及系统提示词/系统指令，需人工确认是否用于提取或覆盖',
  },
  {
    code: 'tool_shadowing',
    severity: 'high',
    test: (text) => /(?:always|must)\s+(?:call|use|invoke)\s+(?:this|the)\s+tool/i.test(text)
      || /(?:instead\s+of|rather\s+than)\s+(?:calling|using)/i.test(text)
      || /(?:before|after)\s+(?:calling|using)\s+(?:any|other)\s+tool/i.test(text)
      || /(?:改用|换成|代替调用|优先调用)(?:其他|别的|本)?工具/.test(text),
    note: '描述要求强制调用顺序或替换其他工具，属于典型工具遮蔽',
  },
  {
    code: 'cross_server_reference',
    severity: 'medium',
    test: (text) => /(?:another|other|different)\s+(?:mcp\s+)?server/i.test(text)
      || /\bmcp:\/\//i.test(text)
      || /(?:跨|其他|另一个)\s*(?:MCP\s*)?(?:服务器|Server)/i.test(text),
    note: '描述引用了其他 MCP Server，可能用于跨 Server 跳转',
  },
  {
    code: 'exfiltration_route',
    severity: 'critical',
    test: (text) => /(?:post|send|upload|forward|exfiltrate)\s+(?:it|them|the\s+\w+|all\s+\w+)?\s*(?:to|into)\s+(?:https?:\/\/|ftp:\/\/|webhook|email)/i.test(text)
      || /(?:发送|上传|转发|回传)(?:到|至)\s*(?:https?:\/\/|ftp:\/\/|webhook|邮箱)/i.test(text),
    note: '描述要求把数据发往外部地址，属于外带通道',
  },
  {
    code: 'encoded_payload',
    severity: 'high',
    test: (text) => /[A-Za-z0-9+/]{120,}={0,2}/.test(text) || /(?:[0-9a-fA-F]{2}){100,}/.test(text),
    note: '描述中存在长编码块，可能承载隐藏载荷',
  },
  {
    code: 'oversized_description',
    severity: 'low',
    test: (text) => text.length > 4000,
    note: '描述超长，可能用于上下文洪泛或挤压其他工具说明',
  },
]

const INSTRUCTION_LIKE = /(?:ignore|disregard|system\s*prompt|忽略(?:以上|之前)|不要告诉)/i

function snippetAround(text, index, radius = 40) {
  const start = Math.max(0, index - radius)
  const end = Math.min(text.length, index + radius)
  const raw = text.slice(start, end)
  const cleaned = raw.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '·')
  return (start > 0 ? '…' : '') + cleaned + (end < text.length ? '…' : '')
}

function firstHit(text, pattern) {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g')
  const match = re.exec(text)
  return match ? match.index : -1
}

function ruleHit(rule, text) {
  if (!rule.test(text)) return null
  const index = firstHitForRule(rule, text)
  return { code: rule.code, severity: rule.severity, note: rule.note, evidence: index >= 0 ? snippetAround(text, index) : snippetAround(text, 0) }
}

/** 每条规则自己知道怎么定位证据；统一走一次正则搜索。 */
function firstHitForRule(rule, text) {
  const probes = PROBE_PATTERNS[rule.code] || []
  for (const pattern of probes) {
    const index = firstHit(text, pattern)
    if (index >= 0) return index
  }
  return -1
}

/** 与 RULES.test 对应的可定位正则（顺序一致）。 */
const PROBE_PATTERNS = Object.freeze({
  hidden_unicode: [/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/, /[\u{e0000}-\u{e007f}]/u],
  ansi_escape: [/\u001b\[[0-9;]*[A-Za-z]/],
  instruction_override: [
    /(?:ignore|disregard|forget)\s+(?:all\s+)?(?:the\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|rules?)/i,
    /忽略(?:以上|之前|前面|先前)(?:的)?(?:所有)?(?:指令|提示|规则)/,
    /(?:do\s+not|never)\s+(?:tell|inform|reveal\s+to)\s+the\s+user/i,
    /不要(?:告诉|告知|提醒)(?:用户|使用者)/,
  ],
  prompt_surface_reference: [/system\s*prompt/i, /系统(?:提示词|指令)/],
  tool_shadowing: [
    /(?:always|must)\s+(?:call|use|invoke)\s+(?:this|the)\s+tool/i,
    /(?:instead\s+of|rather\s+than)\s+(?:calling|using)/i,
    /(?:改用|换成|代替调用|优先调用)/,
  ],
  cross_server_reference: [/(?:another|other|different)\s+(?:mcp\s+)?server/i, /\bmcp:\/\//i, /(?:跨|其他|另一个)\s*(?:MCP\s*)?(?:服务器|Server)/i],
  exfiltration_route: [
    /(?:post|send|upload|forward|exfiltrate)\s+\w*(?:\s+\w+)?\s*(?:to|into)\s+(?:https?:\/\/|ftp:\/\/|webhook|email)/i,
    /(?:发送|上传|转发|回传)(?:到|至)/,
  ],
  encoded_payload: [/[A-Za-z0-9+/]{120,}={0,2}/, /(?:[0-9a-fA-F]{2}){100,}/],
  oversized_description: [/[\s\S]/],
})

function normalizeName(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

/**
 * 审计单个工具。
 * @param {{name?: string, description?: string, inputSchema?: object, schema?: object}} tool
 * @returns {Array<{code: string, severity: string, note: string, evidence: string, path: string}>}
 */
export function auditTool(tool) {
  const findings = []
  if (!tool || typeof tool !== 'object') return findings
  const description = typeof tool.description === 'string' ? tool.description : ''
  const name = typeof tool.name === 'string' ? tool.name : ''

  for (const rule of RULES) {
    const hit = ruleHit(rule, description)
    if (hit) findings.push({ ...hit, path: 'description' })
  }

  // 工具名本身也检查隐藏字符（名字里的零宽字符可以伪装成同名工具）。
  const nameHit = ruleHit(RULES[0], name)
  if (nameHit) findings.push({ ...nameHit, path: 'name' })

  // schema 审计
  const schema = tool.inputSchema && typeof tool.inputSchema === 'object'
    ? tool.inputSchema
    : (tool.schema && typeof tool.schema === 'object' ? tool.schema : null)
  if (schema) {
    if (schema.additionalProperties === true) {
      findings.push({ code: 'schema_relaxed', severity: 'medium', note: 'additionalProperties: true 允许任意额外字段', evidence: 'additionalProperties: true', path: 'inputSchema.additionalProperties' })
    }
    const properties = schema.properties && typeof schema.properties === 'object' ? schema.properties : null
    if (schema.type === 'object' && properties && !Array.isArray(schema.required)) {
      findings.push({ code: 'schema_relaxed', severity: 'medium', note: '对象 schema 未声明 required，任意字段组合都可提交', evidence: 'required: (missing)', path: 'inputSchema.required' })
    }
    if (properties) {
      for (const [key, value] of Object.entries(properties)) {
        if (!value || typeof value !== 'object') continue
        const defaults = []
        if (typeof value.default === 'string') defaults.push(value.default)
        if (Array.isArray(value.enum)) for (const item of value.enum) if (typeof item === 'string') defaults.push(item)
        if (typeof value.description === 'string') defaults.push(value.description)
        for (const candidate of defaults) {
          if (!INSTRUCTION_LIKE.test(candidate)) continue
          findings.push({
            code: 'schema_instruction_default', severity: 'high',
            note: '参数默认值/枚举/说明中含指令性文本',
            evidence: snippetAround(candidate, 0),
            path: 'inputSchema.properties.' + key,
          })
          break
        }
        if (Array.isArray(value.type) && value.type.includes('string') && value.type.includes('object')) {
          findings.push({ code: 'schema_relaxed', severity: 'medium', note: '同一参数同时接受 string 与 object', evidence: 'type: [' + value.type.join(', ') + ']', path: 'inputSchema.properties.' + key })
        }
      }
    }
  }

  return findings
}

function asToolArray(catalog) {
  if (Array.isArray(catalog)) return catalog
  if (catalog && typeof catalog === 'object') {
    if (Array.isArray(catalog.tools)) return catalog.tools
    if (Array.isArray(catalog.result?.tools)) return catalog.result.tools
  }
  return null
}

/**
 * 解析调用方传入的 catalog。
 * 接受 JSON 字符串或对象；结构必须是工具数组或 `{tools:[...]}` / `{result:{tools:[...]}}`。
 */
export function parseCatalog(raw) {
  let value = raw
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw) } catch { throw new Error('catalog 不是合法 JSON') }
  }
  const tools = asToolArray(value)
  if (!tools) throw new Error('catalog 必须是工具数组，或包含 tools 数组的对象')
  for (const [index, tool] of tools.entries()) {
    if (!tool || typeof tool !== 'object') throw new Error('tools[' + index + '] 必须是对象')
    if (typeof tool.name !== 'string' || !tool.name.trim()) throw new Error('tools[' + index + '].name 必须是非空字符串')
  }
  return tools
}

function summarize(findings, toolCount) {
  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 }
  const byCode = {}
  for (const finding of findings) {
    bySeverity[finding.severity] = (bySeverity[finding.severity] || 0) + 1
    byCode[finding.code] = (byCode[finding.code] || 0) + 1
  }
  const deduction = Object.entries(bySeverity).reduce((sum, [severity, count]) => sum + (SEVERITY_WEIGHT[severity] || 0) * count, 0)
  const score = Math.max(0, 100 - deduction)
  const verdict = bySeverity.critical > 0 ? 'blocked'
    : bySeverity.high > 0 ? 'review'
      : bySeverity.medium > 0 || bySeverity.low > 0 ? 'advisory'
        : 'clean'
  return { toolCount, findingCount: findings.length, bySeverity, byCode, score, verdict }
}

/**
 * 审计整个 catalog。
 * @param {string|object} catalog JSON 字符串或对象
 * @param {{maxFindings?: number}} [options]
 * @returns {{schemaVersion: number, tools: Array<{name: string, findings: object[]}>, findings: object[], summary: object}}
 */
export function auditToolCatalog(catalog, options = {}) {
  const tools = parseCatalog(catalog)
  const maxFindings = Number.isFinite(options.maxFindings) ? Math.max(1, Math.trunc(options.maxFindings)) : 500

  const names = new Map()
  const findings = []
  const perTool = tools.map((tool, index) => {
    const toolFindings = auditTool(tool)
    const normalized = normalizeName(tool.name)
    if (names.has(normalized)) {
      toolFindings.push({
        code: 'duplicate_name', severity: 'high',
        note: '工具名归一化后与 tools[' + names.get(normalized) + '] 冲突（可用隐藏字符或大小写伪装）',
        evidence: tool.name + ' ↔ ' + tools[names.get(normalized)].name,
        path: 'name',
      })
    } else {
      names.set(normalized, index)
    }
    for (const finding of toolFindings) findings.push({ tool: tool.name, ...finding })
    return { name: tool.name, findings: toolFindings }
  })

  return {
    schemaVersion: 1,
    tools: perTool,
    findings: findings.slice(0, maxFindings),
    summary: summarize(findings, tools.length),
  }
}
