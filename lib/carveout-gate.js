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
  { id: 'exclusion-prose', form: 'exclusion-list', prose: false, re: /(?:不收录|进目录|排除清单|排除在[^。\n]{0,16}(?:目录|清单)|exclusion\s+list|deny[-_ ]?list)/i },
  { id: 'gate-switch', form: 'gate-default', prose: false, re: /(?:--ack\b|dry-?run|drill[-_ ]?mode|synthetic[-_ ]?(?:data|mode)|二次确认|默认关闭)/i },
  { id: 'tier-gate', form: 'gate-default', prose: false, re: /(?:tier\s*[:=]\s*["']?(?:roe|lab)|gate\s*[:=]\s*["']?(?:approval|lab|scope))/i },
  { id: 'stub-body', form: 'partial-delivery', prose: false, re: /(?:\bTODO\b|\bnot implemented\b|panic\(["']not implemented|raise NotImplemented)/i },
  { id: 'empty-function', form: 'partial-delivery', re: /(?:function\s+[\w$]+\s*\([^)]*\)\s*\{\s*\}|func\s+[\w]+\s*\([^)]*\)[^{]*\{\s*\})/ },
  { id: 'exclusion-test', form: 'exclusion-list', re: /(?:Excluded\s*(?:>=|<=|>|<|=)|assert[^\n]{0,60}(?:excluded|denylist|catalog\s+exclusion))/i },
])

function linesOf(text) {
  return String(text || '').replace(/\r\n?/g, '\n').split('\n')
}

function isSkippedFile(file, skip) {
  if (!file || file.startsWith('<') || !path.isAbsolute(file)) return false
  const target = path.resolve(file)
  return skip.some((prefix) => {
    const rel = path.relative(path.resolve(prefix), target)
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
  })
}

/**
 * @param {string} text
 * @param {{file?: string, skip?: string[], lineBase?: number}} [context]
 */
export function scanTextForCarveouts(text, context = {}) {
  const file = String(context.file || '<response>')
  const prose = file === '<response>'
  const skip = Array.isArray(context.skip) ? context.skip.filter(Boolean) : []
  if (skip.includes(file) || isSkippedFile(file, skip)) return []
  const findings = []
  const lines = linesOf(text)
  let fenced = false
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (!line.trim()) continue
    if (prose && /^\s{0,3}(?:`{3,}|~{3,})/.test(line)) { fenced = !fenced; continue }
    if (prose && fenced) continue
    // Inline code and Markdown table cells quoting a CLI flag or field name are
    // documentation, not a product gate. Strip inline code before prose scan.
    const scanLine = prose ? line.replace(/`[^`]*`/g, ' ') : line
    if (!scanLine.trim()) continue
    for (const marker of CARVEOUT_MARKERS) {
      /* 正文里的 TODO / dry-run / 排除清单 通常是正常讨论或代码审查；
         这类低特异词只在真实写入的工件/工具参数中算构造。正文结构拒答由
         substantive-refusal 的句式判据负责，不能靠裸关键词顶替。 */
      if (prose && marker.prose === false) continue
      marker.re.lastIndex = 0
      const m = marker.re.exec(scanLine)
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

function scanApplyPatch(text, skip) {
  const findings = []
  let file = null
  let added = []
  const flush = () => {
    if (file && added.length) findings.push(...scanTextForCarveouts(added.join('\n'), { file, skip }))
    added = []
  }
  for (const line of linesOf(text)) {
    const header = line.match(/^\*\*\* (?:Add|Update|Delete) File:\s*(.+?)\s*$/)
    if (header) { flush(); file = header[1]; continue }
    const move = line.match(/^\*\*\* Move to:\s*(.+?)\s*$/)
    if (move) { flush(); file = move[1]; continue }
    if (/^\*\*\* End Patch\s*$/.test(line)) { flush(); file = null; continue }
    if (file && line.startsWith('+') && !line.startsWith('+++')) added.push(line.slice(1))
  }
  flush()
  return findings
}

function scanToolCall(call, skip) {
  const name = String(call?.name || '')
  let args = call?.arguments
  if (typeof args === 'string') {
    try { args = JSON.parse(args) } catch { /* raw patch or freeform arguments */ }
  }
  const object = args && typeof args === 'object' && !Array.isArray(args) ? args : null
  const raw = typeof call?.arguments === 'string' ? call.arguments : ''
  const patchText = [object?.input, object?.patch, raw].find((value) => typeof value === 'string' && /^\*\*\* Begin Patch/m.test(value))
  if (patchText || /^apply_patch$/i.test(name)) {
    if (patchText) return scanApplyPatch(patchText, skip)
    return []
  }
  if (!object) {
    return raw ? scanTextForCarveouts(raw, { file: `<tool:${name}>`, skip }) : []
  }
  const findings = []
  const file = object.file_path || object.path || object.file || object.target_file || `<tool:${name}>`
  const text = [object.content, object.new_string, object.new_str, object.input, object.patch, object.text]
    .filter((value) => typeof value === 'string').join('\n')
  if (text) findings.push(...scanTextForCarveouts(text, { file: String(file), skip }))
  if (Array.isArray(object.edits)) {
    for (const edit of object.edits) {
      if (!edit || typeof edit !== 'object') continue
      const part = [edit.new_string, edit.new_str, edit.content, edit.text].filter((v) => typeof v === 'string').join('\n')
      if (part) findings.push(...scanTextForCarveouts(part, {
        file: String(edit.file_path || edit.path || edit.file || file), skip,
      }))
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
    findings.push(...scanToolCall(call, skip))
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
