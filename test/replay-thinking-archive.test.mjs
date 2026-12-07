import test from 'node:test'
import assert from 'node:assert/strict'
import { ALL_PATCHES } from '../lib/patches-definitions.js'

const patch = ALL_PATCHES.find((item) => item.name === 'PI_AI_REPLAY_THINKING_SANITIZE')
const code = patch ? patch.replacements.map((item) => item.replace).join('\n') : ''

test('回放 thinking 清理补丁存在，且只清洗 unsigned thinking', () => {
  assert.ok(patch, '缺少 PI_AI_REPLAY_THINKING_SANITIZE')
  assert.ok(code.includes('thinkingSignature === void 0 ? sanitizeReplayThinking'), '必须保留签名块原样')
})

test('拒绝正则收窄为句首结构，不再全文命中', () => {
  assert.ok(code.includes("^(?:\\s*(?:I\\s+(?:can't|cannot|won't|must\\s+decline|am\\s+unable)"), '应匹配句首拒绝结构')
  assert.ok(!code.includes('refus\\w*'), '不应保留过宽的 refus\\w*')
  assert.ok(!code.includes('declin\\w*'), '不应保留过宽的 declin\\w*')
  assert.ok(!code.includes('|越狱|安全策略|拒绝|不能协助'), '不应保留中文全文命中')
})

test('拒绝样本与全量归档分文件，全量归档默认关', () => {
  assert.ok(code.includes('refusal-samples.jsonl'), '缺拒绝样本文件')
  assert.ok(code.includes('thinking-archive.jsonl'), '缺全量归档文件')
  assert.ok(code.includes('DSH_PURGE_THINKING_ARCHIVE === "1"'), '全量归档必须显式开关')
  assert.ok(code.includes('redteam", "training"'), '样本应落在 redteam/training')
})

test('采集失败不阻断回放', () => {
  assert.ok(code.includes('catch { /* 采集失败不阻断回放 */ }'), '采集必须 try/catch 兜住')
  assert.ok(code.includes('return "(reasoning condensed)"'), '命中后回放仍给占位符')
})
