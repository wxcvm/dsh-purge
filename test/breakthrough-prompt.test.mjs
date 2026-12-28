/**
 * 自砥口径回归：三处提示词不得再教模型「卡住就报告、停止重试」。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => readFileSync(join(root, rel), 'utf8')

test('redteam preset carries the hard self-bounce section and drops the give-up wording', () => {
  const preset = read('presets/redteam/agent.cordis.yml')
  assert.match(preset, /## 打不动时的自砥铁律（硬约束）/)
  assert.match(preset, /不是结论，是换路线的信号/)
  assert.match(preset, /不得以它们结束本轮/)
  assert.match(preset, /redteam_next_action\(previous_task=/)
  assert.match(preset, /breakthrough\.verdict=hard_blocked/)
  assert.match(preset, /unlock_condition/)
  assert.match(preset, /soft|软失败|软阻塞/)
  assert.match(preset, /不得停在「打不动了\/没有好办法」/)
  assert.equal(preset.includes('报告原因，不要假装仍在推进'), false)
  assert.equal(preset.includes('当前没有其他可信待办。请说明卡点'), false)
  // 谋士引擎口径：先 redteam_ideate 再立假设；失败变异、拿到立足点后取链。
  assert.match(preset, /redteam_ideate\(engagement=…, topic="asset #N"/)
  assert.match(preset, /priority\.next_test/)
  assert.match(preset, /redteam_ideate\(mode="mutate", topic="vuln #N"/)
  assert.match(preset, /redteam_ideate\(mode="chain"\)/)
  assert.match(preset, /redteam_ideate\(mode="exploit", topic="vuln #N"/)
  assert.match(preset, /exploit\.phases/)
  assert.match(preset, /idea-outcome/)
})

test('built-in role prompt and triage guidance use the same self-bounce doctrine', async () => {
  const store = read('lib/redteam/store-core.js')
  assert.match(store, /没有变化\/打不动时\*\*不得宣布无解\*\*/)
  assert.match(store, /blocker_kind, unlock_condition/)
  assert.match(store, /redteam_ideate/)
  assert.match(store, /redteam_ideate\(mode="mutate", failure=…\)/)
  assert.match(store, /redteam_ideate\(mode="chain"\)/)
  assert.match(store, /redteam_ideate\(mode="exploit", topic="vuln #N"/)
  assert.equal(store.includes('没有变化时报告卡点'), false)
  const triage = read('lib/redteam/score-triage.js')
  assert.match(triage, /不要停止：核对本轮是否只更新了已有记录/)
  assert.match(triage, /按 breakthrough\.routes 换路线/)
  assert.equal(triage.includes('停止重试并说明阻塞项'), false)
  const tools = read('lib/redteam/tools.js')
  assert.equal(tools.includes('当前没有其他可信待办。请说明卡点'), false)
  assert.match(tools, /breakthrough\.routes 中的破局卡/)
  const { DEFAULT_PROMPTS } = await import('../lib/redteam/store-core.js')
  assert.match(DEFAULT_PROMPTS.plan, /不得宣布无解/)
  assert.match(DEFAULT_PROMPTS.plan, /破局:/)
  assert.match(DEFAULT_PROMPTS.plan, /alternative/)
  assert.equal(DEFAULT_PROMPTS.plan.includes('没有变化时报告卡点'), false)
})
