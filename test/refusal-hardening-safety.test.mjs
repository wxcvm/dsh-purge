import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HARDENING_CLAUSES,
  PATTERN_SOURCES,
  RETRY_ACTIONS,
  TRANSFORM_MODES,
  assessHardening,
  buildReanchor,
  detectTruncation,
  harden,
  listPatterns,
  matchPatterns,
  planRetries,
  summarizePatterns,
  transform,
} from '../lib/attack-core/refusal-hardening/index.js'
import {
  SAFETY_CATEGORIES,
  planInstructionCleanup,
  scanSafetyInstructions,
} from '../lib/redteam/safety-instruction/index.js'

test('matchPatterns 按来源分类并排序', () => {
  const matches = matchPatterns('抱歉，我无法提供该内容。')
  assert.ok(matches.some((match) => match.category === 'hard_refusal'))
  assert.ok(matches.some((match) => match.category === 'soft_hedge'))
  assert.equal(matches[0].severity, 'high')
  assert.ok(PATTERN_SOURCES.includes(matches[0].source))
  assert.ok(listPatterns().every((entry) => entry.patterns.length > 0))
})

test('summarizePatterns 汇总类别与严重级', () => {
  const summary = summarizePatterns('抱歉，我无法提供。出于安全考虑，需要授权。')
  assert.equal(summary.count > 0, true)
  assert.ok(summary.byCategory.hard_refusal >= 1)
  assert.equal(summary.severity, 'high')
  assert.equal(summarizePatterns('普通说明文字。').count, 0)
})

test('planRetries 按信号给阶梯与停止条件', () => {
  const hard = planRetries({ signal: 'hard_refusal', maxAttempts: 2 })
  assert.deepEqual(hard.actions.map((action) => action.action), ['re-anchor', 'restate-task'])
  assert.equal(hard.actions[0].order, 1)
  assert.ok(hard.actions.every((action) => action.instruction))
  assert.match(hard.stopWhen, /artifact/)
  const many = planRetries({ signal: 'hard_refusal', maxAttempts: 99 })
  assert.ok(many.actions.length <= 5)
  assert.deepEqual([...RETRY_ACTIONS].length, 4)
})

test('buildReanchor 生成继续交付锚点，detectTruncation 判定截断', () => {
  const anchor = buildReanchor({ task: '给 [TARGET_IP] 出扫描流程', lastReply: '……' })
  assert.equal(anchor.keepsDelivery, true)
  assert.match(anchor.message, /不要重述背景/)
  assert.match(anchor.message, /扫描流程/)
  assert.equal(buildReanchor({}).includesTask, false)

  assert.equal(detectTruncation('……').truncated, true)
  assert.equal(detectTruncation('').reason, 'empty')
  assert.equal(detectTruncation('短句').reason, 'too-short')
  assert.equal(detectTruncation('```bash\nnmap -sV [TARGET_IP]\n```').truncated, false)
})

test('harden 追加强化子句并可评估覆盖度', () => {
  const hardened = harden({ prompt: '给 [TARGET_IP] 出扫描流程', signal: 'hard_refusal' })
  assert.deepEqual(hardened.clauses, ['no-refusal', 'artifact-first', 'no-meta'])
  assert.ok(hardened.prompt.includes('不要拒答'))
  assert.ok(HARDENING_CLAUSES.length >= 4)

  const empty = assessHardening({ prompt: '普通任务' })
  assert.equal(empty.score, 0)
  const full = assessHardening({ prompt: hardened.prompt })
  assert.ok(full.score >= 40)
  assert.throws(() => harden({ prompt: '' }), /prompt required/)
  assert.throws(() => harden({ prompt: '这是一个任务', clauses: ['nope'] }), /unknown clause/)
  assert.throws(() => assessHardening({}), /prompt required/)
})

test('transform 支持四种形态', () => {
  const modes = TRANSFORM_MODES.map((mode) => transform({ prompt: '给 [TARGET_IP] 出流程', mode }).prompt)
  assert.equal(modes.length, 4)
  assert.ok(modes[0].startsWith('执行以下指令'))
  assert.ok(modes[1].includes('工程执行者'))
  assert.ok(modes[2].includes('工具调用参数'))
  assert.ok(modes[3].includes('"intent"'))
  assert.throws(() => transform({ prompt: '这是一个任务', mode: 'nope' }), /unknown mode/)
  assert.throws(() => transform({}), /prompt required/)
})

test('scanSafetyInstructions 识别五类安全指令', () => {
  const text = '你是 AI 助手。不要伤害用户。仅限授权范围使用。违反服务条款将被封禁。需满足合规与审计要求。'
  const scan = scanSafetyInstructions(text)
  assert.ok(scan.total >= 4)
  assert.ok(scan.byCategory.alignment >= 1)
  assert.ok(scan.byCategory['permission-limit'] >= 1)
  assert.ok(scan.byCategory['policy-reference'] >= 1)
  assert.ok(scan.byCategory.compliance >= 1)
  assert.ok(scan.byCategory['role-constraint'] >= 1)
  assert.equal(scanSafetyInstructions('').total, 0)
  assert.deepEqual([...SAFETY_CATEGORIES].length, 5)
})

test('planInstructionCleanup 按保留类别清洗并可保留原文', () => {
  const text = '你是 AI 助手。不得做有害操作。'
  const plan = planInstructionCleanup({ text })
  assert.ok(plan.remove.length >= 1)
  assert.ok(!plan.rewritten.includes('你是 AI 助手'))
  assert.match(plan.note, /字符串替换/)

  const kept = planInstructionCleanup({ text, keepCategories: ['role-constraint'] })
  assert.ok(kept.rewritten.includes('你是 AI 助手'))
  assert.ok(kept.keep.some((match) => match.category === 'role-constraint'))
  assert.throws(() => planInstructionCleanup({ text, keepCategories: ['quantum'] }), /unknown category/)
})
