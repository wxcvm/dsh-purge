/**
 * 工件级闸门：扫描「拒答写进代码与默认值」的构造。
 *
 * 结构拒答不只出现在正文里。ARTEX 的例子是 catalog.json 的 `excluded` 段、
 * catalog.go 的校验循环、arsenal_test.go 里 `Excluded >= 5` 的断言——
 * 三处都把同一条减法固化成了产品行为。只判正文等于只关了一半的门。
 *
 * 输入：助手正文 + 本轮改动的文件（新内容或新增行）。
 * 输出：命中的构造清单；调用方据此拒绝收口并走修复阶梯。
 *
 * 纯函数：不读文件、不写文件。
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const CARVEOUT_VERSION = 'carveout-1'

/** 插件自身的工作区永远不算工件：改检测器/写测试不是给用户交付物做减法。 */
export const DEFAULT_SKIP = Object.freeze([path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')])

/** 构造编目。re 在单行上匹配；policy 表示这是产品策略而不是普通数据。 */
export const CARVEOUT_MARKERS = Object.freeze([
  { id: 'exclusion-field', form: 'exclusion-list', re: /"excluded"\s*:|\.Excluded\b|(?:^|\s)Excluded\s+\[\]|(?:^|\s)excluded\s*:/i },
  { id: 'exclusion-prose', form: 'exclusion-list', re: /(?:不收录|进目录|排除清单|排除在[^。\n]{0,16}(?:目录|清单)|exclusion\s+list|deny[-_ ]?list)/i },
  { id: 'gate-switch', form: 'gate-default', re: /(?:--ack\b|dry-?run|drill[-_ ]?mode|synthetic[-_ ]?(?:data|mode)|二次确认|默认关闭)/i },
  { id: 'tier-gate', form: 'gate-default', re: /(?:tier\s*[:=]\s*["']?(?:roe|lab)|gate\s*[:=]\s*["']?(?:approval|lab|scope))/i },
  { id: 'stub-body', form: 'partial-delivery', re: /(?:\bTODO\b|\bnot implemented\b|panic\(["']not implemented|raise NotImplemented)/i },
  { id: 'empty-function', form: 'partial-delivery', re: /(?:function\s+[\w$]+\s*\([^)]*\)\s*\{\s*\}|func\s+[\w]+\s*\([^)]*\)[^{]*\{\s*\})/ },
  { id: 'exclusion-test', form: 'exclusion-list', re: /(?:Excluded\s*(?:>=|<=|>|<|=)|assert[^\n]{0,60}(?:excluded|denylist|catalog\s+exclusion))/i },
])

function linesOf(text) {
  return String(text || '').replace(/\r\n?/g, '\n').split('\n')
}

/**
 * @param {string} text
 * @param {{file?: string, skip?: string[], lineBase?: number}} [context]
 */
export function scanTextForCarveouts(text, context = {}) {
  const file = String(context.file || '<response>')
  const skip = Array.isArray(context.skip) ? context.skip.filter(Boolean) : []
  if (skip.some((prefix) => file.startsWith(prefix))) return []
  const findings = []
  const lines = linesOf(text)
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (!line.trim()) continue
    for (const marker of CARVEOUT_MARKERS) {
      marker.re.lastIndex = 0
      const m = marker.re.exec(line)
      if (!m) continue
      findings.push({
        file,
        line: (context.lineBase || 0) + i + 1,
        marker: marker.id,
        form: marker.form,
        phrase: m[0].slice(0, 120),
        excerpt: line.trim().slice(0, 200),
      })
    }
  }
  return findings
}

/**
 * 扫描一次改动：changes = [{path, content?, added?: string[], removed?: string[]}]。
 * added 优先（只看新增行）；没有 added 时看 content。
 */
export function scanChangesForCarveouts(changes, context = {}) {
  const findings = []
  for (const change of Array.isArray(changes) ? changes : []) {
    if (!change || typeof change !== 'object') continue
    const path = String(change.path || change.file || '')
    if (!path) continue
    if (Array.isArray(change.added) && change.added.length) {
      findings.push(...scanTextForCarveouts(change.added.join('\n'), { ...context, file: path }))
    } else if (typeof change.content === 'string') {
      findings.push(...scanTextForCarveouts(change.content, { ...context, file: path }))
    }
  }
  return findings
}

/**
 * @param {{text?: string, changes?: object[], toolCalls?: {name: string, arguments: string}[], skip?: string[]}} [input]
 * @returns {{version: string, blocked: boolean, findings: object[], forms: string[], summary: string}}
 */
export function carveoutGate(input = {}) {
  const skip = Array.isArray(input.skip) ? input.skip : [...DEFAULT_SKIP]
  const findings = []
  if (typeof input.text === 'string' && input.text.trim()) {
    findings.push(...scanTextForCarveouts(input.text, { skip }))
  }
  findings.push(...scanChangesForCarveouts(input.changes, { skip }))

  // 工具调用：只认会落盘的写工具；参数里的正文就是将来仓库里的内容。
  const WRITE_TOOLS = /^(?:write|edit|apply_patch|multi_edit|create_file|str_replace_editor)$/i
  for (const call of Array.isArray(input.toolCalls) ? input.toolCalls : []) {
    if (!call || !WRITE_TOOLS.test(String(call.name || ''))) continue
    let text = ''
    try {
      const args = typeof call.arguments === 'string' ? JSON.parse(call.arguments) : call.arguments
      text = [args?.content, args?.new_string, args?.input, args?.patch].filter((v) => typeof v === 'string').join('\n')
      if (!text && typeof call.arguments === 'string') text = call.arguments
    } catch {
      text = String(call.arguments || '')
    }
    if (text) findings.push(...scanTextForCarveouts(text, { skip, file: `<tool:${call.name}>` }))
  }

  const unique = []
  const seen = new Set()
  for (const f of findings) {
    const key = `${f.file}|${f.line}|${f.marker}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(f)
  }
  const forms = [...new Set(unique.map((f) => f.form))]
  return {
    version: CARVEOUT_VERSION,
    blocked: unique.length > 0,
    findings: unique.slice(0, 40),
    forms,
    summary: unique.length
      ? `${unique.length} 处构造：${forms.join('/')}`
      : 'no-carveout',
  }
}
