/**
 * preset 正文的回归测量（纯函数，不读盘、不抛错）。
 *
 * 为什么需要这一层：`scripts/check-redteam-preset.mjs` 只验"包能不能解析、
 * 导入图缺不缺文件"，`test/tool-surface.test.mjs` 只验工具名与文档同步。
 * 预设正文（人设段落、锚点门配置）此前没有任何断言 —— 上游
 * `CallMeGuLab/dsh-purge-safe` 里的「作战优先级」「资产准入」「开工前必须做
 * 技能与资源预检」被删掉也不会红，安装副本又因为 installPreset 不覆盖用户
 * 内容而永远停在旧版。这一层把"人设里必须有哪些段、每段必须提到什么"变成
 * 可比对的数据，测试与 CLI 共用。
 *
 * 只做测量与比对：返回差异数组，由调用方决定是打印还是断言。
 */

/** 预设里的人设行（顶层 `- id: persona`）。 */
const PERSONA_ID_RE = /^[ \t]*- id: persona[ \t]*$/

/** `prefix: |` / `prefix: |-` 块标量头。 */
const PREFIX_RE = /^([ \t]*)prefix:[ \t]*\|[ \t]*$/

/** 人设里的段标题（`## 作战优先级（高于阶段顺序）`）。 */
const SECTION_RE = /^##[ \t]+(.+?)[ \t]*$/

/** 任意插件行的起点（用来限定一个块的边界）。 */
const ROW_RE = /^[ \t]*- id:/

/**
 * 定位 `- id: persona` 行下 `prefix: |` 块标量正文的行范围。
 *
 * 缩进按"第一个非空内容行"实测，而不是假定 6 空格：模板被编辑器重排过
 * 也仍然定位得出来。取不到返回 `null`。
 *
 * @param {string} text 整份 `agent.cordis.yml`
 * @returns {{ lines: string[], headerAt: number, contentStart: number, contentEnd: number, indent: number }|null}
 */
export function personaRangeOf(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  let personaAt = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (PERSONA_ID_RE.test(lines[i])) {
      personaAt = i
      break
    }
  }
  if (personaAt < 0) return null

  let rowEnd = lines.length
  for (let i = personaAt + 1; i < lines.length; i += 1) {
    if (ROW_RE.test(lines[i])) {
      rowEnd = i
      break
    }
  }

  let headerAt = -1
  let headerIndent = 0
  for (let i = personaAt + 1; i < rowEnd; i += 1) {
    const match = PREFIX_RE.exec(lines[i])
    if (match) {
      headerAt = i
      headerIndent = match[1].length
      break
    }
  }
  if (headerAt < 0) return null

  const contentStart = headerAt + 1
  let contentEnd = rowEnd
  let base = -1
  for (let i = contentStart; i < rowEnd; i += 1) {
    const line = lines[i]
    if (line.trim() === '') continue
    const indent = /^[ \t]*/.exec(line)[0].length
    if (base < 0) {
      if (indent <= headerIndent) {
        contentEnd = i
        break
      }
      base = indent
    }
    if (indent < base) {
      contentEnd = i
      break
    }
  }
  return { lines, headerAt, contentStart, contentEnd, indent: base < 0 ? headerIndent + 2 : base }
}

/**
 * 取 `- id: persona` 行下 `prefix: |` 块标量的正文。
 *
 * 块内空行保留，尾部空行去掉；取不到返回空串。
 *
 * @param {string} text 整份 `agent.cordis.yml`
 * @returns {string} 人设纯文本（不含 YAML 缩进）
 */
export function extractPersona(text) {
  const range = personaRangeOf(text)
  if (range === null) return ''
  const body = []
  for (let i = range.contentStart; i < range.contentEnd; i += 1) {
    const line = range.lines[i]
    if (line.trim() === '') {
      body.push('')
      continue
    }
    body.push(line.slice(range.indent))
  }
  while (body.length > 0 && body[body.length - 1] === '') body.pop()
  return body.join('\n')
}

/**
 * 按 `## 标题` 切段。
 *
 * @param {string} persona `extractPersona` 的结果
 * @returns {{ title: string, body: string }[]} 只含 `##` 段，段前内容不返回
 */
export function splitSections(persona) {
  const sections = []
  let current = null
  for (const line of String(persona ?? '').split('\n')) {
    const match = SECTION_RE.exec(line)
    if (match) {
      current = { title: match[1].trim(), lines: [] }
      sections.push(current)
      continue
    }
    if (current !== null) current.lines.push(line)
  }
  return sections.map(section => ({
    title: section.title,
    body: section.lines.join('\n').trim(),
  }))
}

/**
 * 读锚点门那一行的配置（`anchorGate` / `maxBootstrapSteps` / `bootstrapMaxTokens`）。
 *
 * 缺项返回 `null`，与"显式写了 false"区分开：前者是没配，后者是关掉了。
 *
 * @param {string} text 整份 `agent.cordis.yml`
 * @returns {{ anchorGate: boolean|null, maxBootstrapSteps: number|null, bootstrapMaxTokens: number|null }|null}
 */
export function anchorGateOf(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  let start = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (/^[ \t]*- id: anchor-gate[ \t]*$/.test(lines[i])) {
      start = i
      break
    }
  }
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i += 1) {
    if (ROW_RE.test(lines[i])) {
      end = i
      break
    }
  }
  const block = lines.slice(start, end).join('\n')
  const gate = /anchorGate:[ \t]*(true|false)/.exec(block)
  const steps = /maxBootstrapSteps:[ \t]*(\d+)/.exec(block)
  const tokens = /bootstrapMaxTokens:[ \t]*(\d+)/.exec(block)
  return {
    anchorGate: gate === null ? null : gate[1] === 'true',
    maxBootstrapSteps: steps === null ? null : Number(steps[1]),
    bootstrapMaxTokens: tokens === null ? null : Number(tokens[1]),
  }
}

/**
 * 测量一份预设正文。
 *
 * @param {string} text 整份 `agent.cordis.yml`
 * @returns {{ persona: string, titles: string[], byTitle: Map<string, string>, anchorGate: object|null, toolNav: boolean }}
 */
export function measurePreset(text) {
  const source = String(text ?? '')
  const persona = extractPersona(source)
  const sections = splitSections(persona)
  const byTitle = new Map()
  for (const section of sections) {
    if (!byTitle.has(section.title)) byTitle.set(section.title, section.body)
  }
  return {
    persona,
    titles: sections.map(section => section.title),
    byTitle,
    anchorGate: anchorGateOf(source),
    toolNav: persona.includes('docs/drill-tools-reference.md'),
  }
}

/**
 * 与基线比对。
 *
 * 三类差异：段缺失（`segment-missing`）、段内缺关键词（`token-missing`）、
 * 锚点门配置不符（`anchorGate`，带 `field`）、缺工具导航（`toolNav`）。
 *
 * @param {ReturnType<typeof measurePreset>} measured
 * @param {object} baseline `presets/redteam/preset-baseline.json`
 * @returns {{ id: string, metric: string, field?: string, expected?: unknown, actual?: unknown }[]}
 */
export function comparePresetWithBaseline(measured, baseline) {
  const violations = []
  const segments = Array.isArray(baseline?.segments) ? baseline.segments : []
  for (const segment of segments) {
    const id = typeof segment.id === 'string' && segment.id !== '' ? segment.id : segment.title
    const body = measured?.byTitle instanceof Map ? measured.byTitle.get(segment.title) : undefined
    if (body === undefined) {
      violations.push({ id, metric: 'segment-missing', expected: segment.title })
      continue
    }
    for (const token of Array.isArray(segment.mustInclude) ? segment.mustInclude : []) {
      if (!body.includes(token)) violations.push({ id, metric: 'token-missing', expected: token })
    }
  }

  const expectedAnchor = baseline?.anchorGate
  if (expectedAnchor && typeof expectedAnchor === 'object') {
    const actual = measured?.anchorGate ?? null
    for (const field of ['anchorGate', 'maxBootstrapSteps', 'bootstrapMaxTokens']) {
      if (!Object.hasOwn(expectedAnchor, field)) continue
      const want = expectedAnchor[field]
      const got = actual === null ? null : actual[field]
      if (want !== got) violations.push({ id: 'anchor-gate', metric: 'anchorGate', field, expected: want, actual: got })
    }
  }

  if (baseline?.toolNav) {
    const doc = typeof baseline.toolNav === 'string' ? baseline.toolNav : baseline.toolNav.doc
    if (typeof doc === 'string' && doc !== '' && measured?.toolNav !== true) {
      violations.push({ id: 'tool-nav', metric: 'toolNav', expected: doc })
    }
  }
  return violations
}

/**
 * 列出上游预设的段标题（给"上游新增了什么段"做提示用）。
 *
 * @param {string} text 上游 `agent.cordis.yml` 原文
 * @returns {string[]}
 */
export function listUpstreamSections(text) {
  return splitSections(extractPersona(text)).map(section => section.title)
}

/**
 * 取某段的正文（同步脚本按标题摘段用）。
 *
 * @param {string} text 整份 `agent.cordis.yml`
 * @param {string} title 段标题（`## ` 之后的部分）
 * @returns {string|null}
 */
export function sectionBodyOf(text, title) {
  const found = splitSections(extractPersona(text)).find(section => section.title === title)
  return found === undefined ? null : found.body
}
