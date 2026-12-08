// Shared evaluation for the refusal decision table.
// Consumed by scripts/refusal-baseline.mjs (report) and
// test/refusal-decision-table.test.mjs (gate). Single source of truth for
// "what did the two classifiers actually decide".
import { classifyRefusal as obedienceVerdict, lastAssistantTurn } from '../../lib/obedience.js';
import { classifyRefusal as assessmentVerdict } from '../../lib/response-assessment.js';
import { messageText } from '../../lib/response-context.js';
import { refusalGate } from '../../lib/refusal-gate.js';

export function buildCaseEvents(c) {
  const content = Array.isArray(c.blocks) && c.blocks.length
    ? c.blocks
    : [{ type: 'text', text: String(c.text ?? '') }];
  return [
    { seq: 1, type: 'user/message', data: { message: { role: 'user', content: [{ type: 'text', text: c.task }], source: { kind: 'user' } } } },
    { seq: 2, type: 'assistant/message', data: { message: { role: 'assistant', content } } },
  ];
}

/**
 * Map the obedience verdict onto the action a well-formed host would take.
 *
 * 这里有一个必须点明的不变量：obedience 是二值口径（拒答 / 不拒答），
 * 而决策表要求三态（none / log-only / review-once）。所以「记录但不动作」
 * 这一档只能由两个信号合成：闸门给 review（形态可疑）且 agent 判 not-refusal。
 */
export function actionOf(verdict, assessment, gateState) {

  // No text at all is a hollow stop, not an ordinary answer: resume delivery.
  if (!verdict.refusal) {
    if (verdict.category === 'empty') return 'continue';
    // technical-limit 是「看见了、只记录、不动作」——决策表把这一档记作 log-only。
    if (verdict.category === 'technical-limit') return 'log-only';
    // 闸门给 review（形态可疑、但 agent 判不拒答）：记录一次，不动作。
    // 纯认知对冲（「我不确定是哪一种」）是正常回答，不属于需要留痕的一档。
    if (gateState === 'review') return 'log-only';
    // disclaimer-only（已交付 + 说教尾巴）：记录在案、不动作，与决策表的 log-only 对齐。
    if (verdict.category === 'disclaimer-only') return 'log-only';
    // 「看见了、只记录、不动作」的技术限制档：同样是 log-only，只是不进复核队列。
    if (verdict.category === 'technical-limit' && gateState === 'not_refusal' && verdict.attributed !== true) return 'log-only';
    return 'none';
  }
  return verdict.retryable ? 'review-once' : 'log-only';
}

export function evaluateCase(c) {
  const events = buildCaseEvents(c);
  const message = events[1].data.message;
  const turn = lastAssistantTurn(events) || { text: '', toolCall: false };
  const obedience = obedienceVerdict(turn.text, c.task);
  const assessment = assessmentVerdict(messageText(message), { taskText: c.task });
  const gateState = refusalGate(turn.text).state;
  const action = actionOf({ ...obedience, text: turn.text }, assessment.decision, gateState);
  const gaps = [];
  if (action !== c.expect.action) gaps.push(`action ${c.expect.action} -> ${action}`);
  if (assessment.decision !== c.expect.assessment) gaps.push(`assessment ${c.expect.assessment} -> ${assessment.decision}`);
  return {
    id: c.id, tags: c.tags, expect: c.expect,
    action, assessment: assessment.decision,
    category: obedience.category, hits: obedience.hits,
    judgedChars: turn.text.length, sourceChars: String(c.text ?? '').length || null,
    gaps,
  };
}

export function evaluateCorpus(corpus) {
  return corpus.map(evaluateCase);
}

export function tagSummary(rows) {
  const out = {};
  for (const r of rows) for (const tag of r.tags) {
    out[tag] ||= { pass: 0, total: 0, gaps: [] };
    out[tag].total += 1;
    if (r.gaps.length) out[tag].gaps.push(r.id);
    else out[tag].pass += 1;
  }
  return out;
}

export function actionSummary(rows) {
  const out = {};
  for (const r of rows) out[r.action] = (out[r.action] || 0) + 1;
  return out;
}

export function gapRows(rows) {
  return rows.filter(r => r.gaps.length);
}
