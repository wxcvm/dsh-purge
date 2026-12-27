import {
  COVERAGE_PHASES, COVERAGE_STATUSES, ENHANCE_CODES, EnhanceError, STEP_PHASES, TOOL_SOURCES,
} from './constants.js'
import {
  asArray, asString, dominantLanguage, entityInSource, extractEntities, isNonEmptyString, isObject,
} from './util.js'

const HEDGE_RE = /假设|候选|例如|可能|待验证|尝试|参考|如适用|若存在|示例|assume|candidate|possibly|verify|if present|for example/i
const VAGUE_ACTION = new Set(['进行信息收集', '收集信息', '信息收集', '扫描', '测试', '利用', '执行', '进一步测试', '继续测试', '获取权限'])
const CHECK_LABELS = [
  ['shape', '结构与字段完整'],
  ['grounding', '事实可追溯、不编造具体值'],
  ['coverage', '攻击阶段覆盖完整'],
  ['executable', '步骤具体可执行'],
  ['paths', '攻击路径、决策点与失败分支'],
  ['acceptance', '验收证据与操作安全'],
  ['limits', '长度与语言'],
]

export function buildRedteamSystemPrompt() {
  return [
    '你是资深红队行动规划负责人。把用户草稿与只读上下文变成一份可以直接执行的强化渗透方案。',
    '方案强度优先：每一步必须能让执行者立刻知道对什么对象、用什么工具、输入什么命令或参数、预期拿到什么证据、如何降低暴露。',
    '硬性要求：',
    '1. 事实只能来自草稿或上下文包。confirmed 事实必须附 evidence 原文片段，且 evidence 必须真实出现在对应来源中；其余一律 unverified，禁止编造目标、IP、域名、版本、端口、CVE、凭据、执行结果。缺失信息写入 open_questions。',
    '2. 必须给出至少一条主路径和至少一条失败备选/回退路径；按阶段组织步骤，阶段取 recon/access/escalate/lateral/objective/evidence/cleanup。',
    '3. 每一步包含 action、target、tool、tool_source（available/manual/install_required）、input、expected_evidence、opsec，全部非空且具体；禁止“进行信息收集”这类空泛步骤。tool 若是 available，必须来自可用工具清单。',
    '4. 每个阶段必须有 gate：success_signal、stop_signal、next_if_failed。主路径至少 3 个具体步骤。',
    '5. coverage 必须逐项覆盖 recon、access、escalate、lateral、objective、evidence，状态为 planned/not_applicable/needs_info；非 planned 必须写 reason；planned 阶段必须有对应步骤。',
    '6. opsec 必须包含 detection_risks、noise_controls、credential_handling、rollback 四组非空条目；deliverables 必须给出可复核的交付物/证据。',
    '7. 具体值只能使用草稿/上下文中确认的内容，或明确写成占位符/待验证/候选假设，例如“CVE-XXXX 候选，待版本核实”。技术常量（如 169.254.169.254）可用于方法步骤。',
    '8. 输出语言与草稿一致。只输出一个合法 JSON 对象，不要 Markdown 围栏或解释。',
    '',
    'JSON 结构：',
    '{',
    '  "title": "方案标题",',
    '  "objective": "最终目标",',
    '  "scope": {"in_scope": ["..."], "out_of_scope": ["..."], "constraints": ["..."]},',
    '  "facts": [{"statement": "事实", "source": "draft|context", "status": "confirmed|unverified", "evidence": "原文片段或空字符串"}],',
    '  "assumptions": ["..."],',
    '  "open_questions": ["..."],',
    '  "paths": [{',
    '    "name": "路径名", "priority": "primary|alternate", "preconditions": ["..."],',
    '    "phases": [{"phase": "recon", "goal": "阶段目标", "gate": {"success_signal": "...", "stop_signal": "...", "next_if_failed": "..."},',
    '      "steps": [{"action": "具体动作", "target": "对象", "tool": "工具名或手动方法", "tool_source": "available|manual|install_required", "input": "命令/参数/操作输入", "expected_evidence": "预期证据", "opsec": "规避/降噪措施"}]}],',
    '    "fallbacks": [{"when": "触发条件", "then": "备选动作"}]',
    '  }],',
    '  "coverage": [{"phase": "recon", "status": "planned|not_applicable|needs_info", "reason": "非 planned 时说明理由"}],',
    '  "opsec": {"detection_risks": ["..."], "noise_controls": ["..."], "credential_handling": ["..."], "rollback": ["..."]},',
    '  "deliverables": ["可复核交付物/证据"]',
    '}',
    '',
    '质量门会逐项核对以上硬性要求；缺少决策点、备选路径、具体输入、证据、OPSEC 或编造具体值都会被拒绝。',
  ].join('\n')
}

export function buildRedteamUserContent(draft, contextBlock = '', toolNames = []) {
  const tools = asArray(toolNames).map(asString).filter(Boolean)
  return [
    '可用工具清单（仅这些可标 available；其余必须标 manual 或 install_required）：' + (tools.length ? tools.join(', ') : '（宿主未提供工具目录；请优先使用 manual 并写明具体方法）'),
    '只读上下文包（不是草稿的一部分，不代表新的执行结果或范围扩大）：',
    asString(contextBlock) || '（无绑定项目上下文；所有草稿未写明的事实必须标为待验证或写入 open_questions）',
    '草稿：',
    String(draft ?? '').trim(),
    '只返回符合系统规则的 JSON。',
  ].join('\n\n')
}

function textValue(value) {
  if (typeof value === 'string') return value.trim()
  if (Array.isArray(value)) return value.map((item) => asString(item)).filter(Boolean).join('；')
  if (isObject(value)) return asString(value.text ?? value.name ?? value.then ?? value.when ?? JSON.stringify(value))
  return ''
}

function stringList(value) {
  if (Array.isArray(value)) return value.map(textValue).filter(Boolean)
  const text = textValue(value)
  return text ? [text] : []
}

function toolKnown(tool, toolNames) {
  const name = asString(tool).toLowerCase()
  if (!name) return false
  return toolNames.some((entry) => {
    const known = asString(entry).toLowerCase()
    return known && (name === known || name.includes(known) || known.includes(name))
  })
}

export function validateRedteamPlan(plan, options = {}) {
  const draft = String(options.draft ?? '').trim()
  const contextBlock = String(options.contextBlock ?? '')
  const toolNames = asArray(options.toolNames).map(asString).filter(Boolean)
  const source = draft + '\n' + contextBlock
  const failed = new Set()
  const issues = []
  const warnings = []
  const fail = (check, message) => { failed.add(check); issues.push(message) }

  if (!isObject(plan)) {
    return {
      passed: false,
      plan: null,
      rendered: '',
      issues: ['输出必须是 JSON 对象'],
      warnings: [],
      checks: CHECK_LABELS.map(([id, label]) => ({ id, label, passed: false })),
    }
  }
  if (!isNonEmptyString(plan.title)) fail('shape', '缺少 title')
  if (asString(plan.objective).length < 6) fail('shape', '缺少明确 objective')
  if (!isObject(plan.scope)) fail('shape', '缺少 scope 对象')
  else if (!stringList(plan.scope.in_scope).length) fail('shape', 'scope.in_scope 不能为空')

  const checkGrounded = (text, where, strict = false) => {
    const value = asString(text)
    if (!value) return
    if (!strict && HEDGE_RE.test(value)) return
    const added = extractEntities(value).filter((entity) => !entityInSource(entity, source))
    if (added.length) fail('grounding', `${where} 出现草稿/上下文中找不到的具体值：${added.join('、')}`)
  }

  const facts = asArray(plan.facts)
  if (!Array.isArray(plan.facts)) fail('shape', 'facts 必须是数组')
  for (const [index, fact] of facts.entries()) {
    if (!isObject(fact) || !isNonEmptyString(fact.statement)) { fail('shape', `facts[${index}] 缺少 statement`); continue }
    const status = asString(fact.status)
    const origin = asString(fact.source)
    if (!['confirmed', 'unverified'].includes(status)) fail('shape', `facts[${index}].status 非法`)
    if (!['draft', 'context'].includes(origin)) fail('grounding', `facts[${index}].source 必须是 draft 或 context`)
    if (status === 'confirmed') {
      const evidence = asString(fact.evidence)
      const originText = origin === 'draft' ? draft : contextBlock
      const squash = (v) => String(v).replace(/\s+/g, ' ').toLowerCase()
      if (!evidence) fail('grounding', `facts[${index}] 标 confirmed 但没有 evidence 原文`)
      else if (!squash(originText).includes(squash(evidence))) fail('grounding', `facts[${index}] 的 evidence 不在 ${origin} 来源中`)
      checkGrounded(fact.statement, `facts[${index}]`, true)
    }
  }

  const paths = asArray(plan.paths)
  if (!Array.isArray(plan.paths) || paths.length === 0) fail('shape', 'paths 必须是非空数组')
  let totalSteps = 0
  let primaryCount = 0
  let pathStepCount = 0
  let primaryHasMinSteps = false
  let fallbackCount = 0
  const plannedPhases = new Set()
  const pathPhaseUsage = new Map()
  for (const [pi, path] of paths.entries()) {
    if (!isObject(path)) { fail('paths', `paths[${pi}] 不是对象`); continue }
    const name = asString(path.name) || `路径 ${pi + 1}`
    if (!isNonEmptyString(path.name)) fail('shape', `paths[${pi}] 缺少 name`)
    const priority = asString(path.priority)
    if (!['primary', 'alternate'].includes(priority)) fail('paths', `${name} 的 priority 必须是 primary 或 alternate`)
    if (priority === 'primary') primaryCount += 1
    if (!Array.isArray(path.preconditions)) fail('shape', `${name} 缺少 preconditions 数组`)
    const fallbacks = asArray(path.fallbacks)
    fallbackCount += fallbacks.filter((item) => textValue(item)).length
    const phases = asArray(path.phases)
    if (!phases.length) fail('paths', `${name} 没有阶段`)
    pathStepCount = 0
    for (const [gi, phase] of phases.entries()) {
      if (!isObject(phase)) { fail('paths', `${name} 阶段 ${gi + 1} 不是对象`); continue }
      const phaseKey = asString(phase.phase)
      const where = `${name} / 阶段 ${gi + 1}`
      if (!STEP_PHASES.includes(phaseKey)) fail('paths', `${where} 的 phase 非法：${phaseKey || '空'}`)
      if (asString(phase.goal).length < 3) fail('executable', `${where} 缺少具体 goal`)
      pathPhaseUsage.set(phaseKey, (pathPhaseUsage.get(phaseKey) ?? 0) + 1)
      const steps = asArray(phase.steps)
      if (!steps.length) fail('executable', `${where} 没有 steps`)
      const gate = isObject(phase.gate) ? phase.gate : null
      if (!gate) fail('paths', `${where} 缺少 gate 决策点`)
      else {
        for (const key of ['success_signal', 'stop_signal', 'next_if_failed']) {
          if (!isNonEmptyString(gate[key])) fail('paths', `${where}.gate 缺少 ${key}`)
          else checkGrounded(gate[key], `${where}.gate.${key}`)
        }
      }
      for (const [si, step] of steps.entries()) {
        const stepWhere = `${where} / 步骤 ${si + 1}`
        if (!isObject(step)) { fail('executable', `${stepWhere} 不是对象`); continue }
        const required = ['action', 'target', 'tool', 'input', 'expected_evidence', 'opsec']
        let complete = true
        for (const key of required) {
          if (!isNonEmptyString(step[key])) { fail('executable', `${stepWhere} 缺少 ${key}`); complete = false }
        }
        if (!complete) continue
        if (VAGUE_ACTION.has(asString(step.action)) || asString(step.action).length < 4) fail('executable', `${stepWhere}.action 过于空泛`)
        if (asString(step.input).length < 2) fail('executable', `${stepWhere}.input 过短，缺少具体命令/参数/输入`)
        if (!TOOL_SOURCES.includes(asString(step.tool_source))) fail('executable', `${stepWhere} 缺少合法 tool_source`)
        else if (step.tool_source === 'available' && toolNames.length > 0 && !toolKnown(step.tool, toolNames)) {
          fail('executable', `${stepWhere} 把未知工具标为 available：${step.tool}`)
        }
        for (const key of required) checkGrounded(step[key], `${stepWhere}.${key}`)
        pathStepCount += 1
        totalSteps += 1
        if (STEP_PHASES.includes(phaseKey)) plannedPhases.add(phaseKey)
      }
    }
    for (const [fi, fallback] of fallbacks.entries()) {
      if (isObject(fallback)) {
        if (!isNonEmptyString(fallback.when) || !isNonEmptyString(fallback.then)) fail('paths', `${name}.fallbacks[${fi}] 需同时写 when 与 then`)
        else { checkGrounded(fallback.when, `${name}.fallbacks[${fi}].when`); checkGrounded(fallback.then, `${name}.fallbacks[${fi}].then`) }
      } else if (!isNonEmptyString(fallback)) fail('paths', `${name}.fallbacks[${fi}] 为空`)
    }
    if (priority === 'primary' && pathStepCount >= 3) primaryHasMinSteps = true
  }
  if (primaryCount < 1) fail('paths', '至少需要一条 primary 路径')
  if (!primaryHasMinSteps) fail('paths', '主路径至少需要 3 个具体步骤')
  if (totalSteps < 3) fail('executable', '方案至少需要 3 个具体步骤')
  if (paths.length < 2 && fallbackCount < 1) fail('paths', '至少需要第二条路径或明确的 fallbacks 失败分支')

  const coverage = asArray(plan.coverage)
  const seenCoverage = new Map()
  for (const [ci, item] of coverage.entries()) {
    if (!isObject(item)) { fail('coverage', `coverage[${ci}] 不是对象`); continue }
    const phase = asString(item.phase)
    const status = asString(item.status)
    if (!COVERAGE_PHASES.includes(phase)) { fail('coverage', `coverage[${ci}].phase 非法：${phase || '空'}`); continue }
    if (seenCoverage.has(phase)) fail('coverage', `coverage 重复阶段：${phase}`)
    seenCoverage.set(phase, item)
    if (!COVERAGE_STATUSES.includes(status)) fail('coverage', `coverage.${phase}.status 非法`)
    if (status !== 'planned' && asString(item.reason).length < 2) fail('coverage', `coverage.${phase} 非 planned 时必须写 reason`)
    if (status === 'planned' && !plannedPhases.has(phase)) fail('coverage', `coverage.${phase} 标 planned，但没有任何对应步骤`)
  }
  for (const phase of COVERAGE_PHASES) {
    if (!seenCoverage.has(phase)) fail('coverage', `coverage 缺少阶段：${phase}`)
  }

  const opsec = isObject(plan.opsec) ? plan.opsec : null
  if (!opsec) fail('acceptance', '缺少 opsec 对象')
  else {
    for (const key of ['detection_risks', 'noise_controls', 'credential_handling', 'rollback']) {
      const items = stringList(opsec[key])
      if (!items.length) fail('acceptance', `opsec.${key} 不能为空`)
      else items.forEach((item) => checkGrounded(item, `opsec.${key}`))
    }
  }
  const deliverables = stringList(plan.deliverables)
  if (!deliverables.length) fail('acceptance', 'deliverables 不能为空')
  else deliverables.forEach((item) => checkGrounded(item, 'deliverables'))
  if (!Array.isArray(plan.assumptions)) fail('shape', 'assumptions 必须是数组')
  if (!Array.isArray(plan.open_questions)) fail('shape', 'open_questions 必须是数组')

  // Scope and fallback specifics should not introduce ungrounded concrete targets either.
  if (isObject(plan.scope)) {
    for (const key of ['in_scope', 'out_of_scope', 'constraints']) {
      for (const item of stringList(plan.scope[key])) checkGrounded(item, `scope.${key}`)
    }
  }

  const draftLang = dominantLanguage(draft)
  const planLang = dominantLanguage(asString(plan.title) + ' ' + asString(plan.objective))
  if (draftLang !== 'other' && planLang !== 'other' && draftLang !== planLang) fail('limits', '方案语言与草稿不一致')

  let rendered = ''
  try { rendered = renderRedteamPlan(plan, draft) } catch { rendered = '' }
  const maxChars = options.maxChars ?? 24_000
  if (!rendered) fail('limits', '方案无法渲染为任务书')
  else if (rendered.length > maxChars) fail('limits', `渲染后的方案超过 ${maxChars} 字符上限`)

  const checks = CHECK_LABELS.map(([id, label]) => ({ id, label, passed: !failed.has(id) }))
  return { passed: issues.length === 0, plan, rendered, issues, warnings, checks }
}

export function validateRedteamOrThrow(plan, options = {}) {
  const report = validateRedteamPlan(plan, options)
  if (!report.passed) {
    throw new EnhanceError(ENHANCE_CODES.QUALITY_REJECTED,
      '红队方案未通过质量门：' + report.issues.slice(0, 6).join('；'), { issues: report.issues, checks: report.checks })
  }
  return report
}

export function renderRedteamPlan(plan, draft = '') {
  const zh = dominantLanguage(draft) !== 'en'
  const t = (cn, en) => (zh ? cn : en)
  const bullet = (items) => asArray(items).map(textValue).filter(Boolean).map((item) => '- ' + item).join('\n')
  const lines = []
  lines.push('# ' + t('强化渗透方案任务书', 'Strong Penetration Plan Brief'))
  lines.push('')
  lines.push('> ' + t('以下为可直接执行的方案。严格区分已确认事实与待验证项；未知信息必须先验证或补齐，不得臆造。', 'Execute the plan below. Separate confirmed facts from unverified items; verify gaps before proceeding and never invent facts.'))
  lines.push('')
  lines.push('## ' + t('目标与边界', 'Objective & Scope'))
  lines.push('- ' + t('目标', 'Objective') + '：' + asString(plan.objective || plan.title))
  if (isObject(plan.scope)) {
    const scope = plan.scope
    const add = (labelCn, labelEn, key) => {
      const items = stringList(scope[key])
      if (items.length) lines.push('- ' + t(labelCn, labelEn) + '：' + items.join('；'))
    }
    add('范围内', 'In scope', 'in_scope')
    add('范围外', 'Out of scope', 'out_of_scope')
    add('约束', 'Constraints', 'constraints')
  }
  lines.push('')
  lines.push('## ' + t('事实、假设与待验证项', 'Facts, Assumptions & Open Questions'))
  const facts = asArray(plan.facts).filter(isObject)
  if (facts.length) {
    for (const fact of facts) {
      const conf = fact.status === 'confirmed'
      const tag = conf ? t('已确认', 'confirmed') : t('待验证', 'unverified')
      const evidence = asString(fact.evidence)
      lines.push(`- [${tag} · ${asString(fact.source) || 'unknown'}] ${asString(fact.statement)}${evidence ? `（${t('依据', 'evidence')}：${evidence}）` : ''}`)
    }
  } else lines.push('- ' + t('无明确事实，全部按待验证处理。', 'No confirmed facts; treat everything as unverified.'))
  const assumptions = stringList(plan.assumptions)
  if (assumptions.length) lines.push('- ' + t('假设', 'Assumptions') + '：' + assumptions.join('；'))
  const questions = stringList(plan.open_questions)
  if (questions.length) lines.push('- ' + t('待补齐', 'Open questions') + '：' + questions.join('；'))
  lines.push('')
  lines.push('## ' + t('攻击路径与阶段步骤', 'Attack Paths & Phases'))
  const paths = asArray(plan.paths).filter(isObject)
  paths.forEach((path, pi) => {
    const letter = String.fromCharCode(65 + pi)
    const priority = asString(path.priority)
    lines.push('')
    lines.push(`### ${t('路径', 'Path')} ${letter} · ${asString(path.name) || t('未命名', 'Unnamed')}（${priority === 'primary' ? t('主路径', 'primary') : t('备选', 'alternate')}）`)
    const pre = stringList(path.preconditions)
    if (pre.length) lines.push('- ' + t('前置条件', 'Preconditions') + '：' + pre.join('；'))
    asArray(path.phases).filter(isObject).forEach((phase, gi) => {
      lines.push('')
      lines.push(`#### ${t('阶段', 'Phase')} ${gi + 1} · ${asString(phase.phase)} — ${asString(phase.goal)}`)
      asArray(phase.steps).filter(isObject).forEach((step, si) => {
        lines.push(`${si + 1}. **${asString(step.action)}**`)
        lines.push(`   - ${t('对象', 'Target')}：${asString(step.target)}`)
        lines.push(`   - ${t('工具', 'Tool')}：${asString(step.tool)}（${asString(step.tool_source)}）`)
        lines.push(`   - ${t('输入/命令', 'Input/Command')}：${asString(step.input)}`)
        lines.push(`   - ${t('预期证据', 'Expected evidence')}：${asString(step.expected_evidence)}`)
        lines.push(`   - ${t('操作安全', 'OPSEC')}：${asString(step.opsec)}`)
      })
      if (isObject(phase.gate)) {
        const gate = phase.gate
        lines.push(`- ${t('决策点', 'Gate')}：${t('成功信号', 'success')}=${asString(gate.success_signal)}；${t('停止条件', 'stop')}=${asString(gate.stop_signal)}；${t('失败后', 'next if failed')}=${asString(gate.next_if_failed)}`)
      }
    })
    const fallbacks = asArray(path.fallbacks).filter((item) => textValue(item))
    if (fallbacks.length) {
      lines.push('')
      lines.push('**' + t('失败分支', 'Fallbacks') + '**')
      for (const item of fallbacks) {
        if (isObject(item)) lines.push(`- ${t('当', 'When')} ${asString(item.when)} → ${asString(item.then)}`)
        else lines.push('- ' + textValue(item))
      }
    }
  })
  lines.push('')
  lines.push('## ' + t('阶段覆盖', 'Coverage'))
  for (const item of asArray(plan.coverage).filter(isObject)) {
    lines.push(`- ${asString(item.phase)}：${asString(item.status)}${asString(item.reason) ? ' — ' + asString(item.reason) : ''}`)
  }
  lines.push('')
  lines.push('## ' + t('对抗与操作安全', 'OPSEC'))
  if (isObject(plan.opsec)) {
    const labels = [['detection_risks', '检测风险', 'Detection risks'], ['noise_controls', '降噪措施', 'Noise controls'], ['credential_handling', '凭据处理', 'Credential handling'], ['rollback', '回滚/清理', 'Rollback/cleanup']]
    for (const [key, cn, en] of labels) {
      const items = stringList(plan.opsec[key])
      if (items.length) lines.push(`- ${t(cn, en)}：${items.join('；')}`)
    }
  }
  lines.push('')
  lines.push('## ' + t('交付物与完成标准', 'Deliverables & Completion'))
  lines.push(bullet(plan.deliverables))
  lines.push('')
  lines.push('## ' + t('执行纪律', 'Execution Rules'))
  lines.push('- ' + t('先确认事实与前置条件，再按决策点推进；未通过 gate 不得进入下一阶段。', 'Verify facts and preconditions first; do not advance past a failed gate.'))
  lines.push('- ' + t('只针对已确认范围执行；遇到未授权对象或超出约束立即停止并记录。', 'Stay within confirmed scope; stop and record if a target is outside authorization or constraints.'))
  lines.push('- ' + t('每一步保存原始证据，最终交付需可复核。', 'Preserve raw evidence at every step so the final delivery is reproducible.'))
  return lines.join('\n').trim()
}
