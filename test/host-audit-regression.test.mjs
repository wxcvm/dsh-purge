import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  loadObedienceSettings, saveObedienceSettings, classifyRefusal,
  lastHumanSeq, lastHumanText, lastAssistantTurn, installObedience,
} from '../lib/obedience.js'
import { refusalGate } from '../lib/refusal-gate.js'
import { carveoutGate, DEFAULT_SKIP } from '../lib/carveout-gate.js'
import { latestPromptTaskAtAssembly } from '../lib/prompt-profiles.js'
import { applyPromptRouteToAssembly } from '../lib/prompt-assembly-router.js'
import { ANCHOR_SECTION } from '../lib/anchor.js'

function temp(t, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  return dir
}

test('obedience settings round-trip preserves all persisted switches', (t) => {
  const home = temp(t, 'dshp-ob-settings-')
  mkdirSync(join(home, 'dsh-purge'), { recursive: true })
  writeFileSync(join(home, 'dsh-purge', 'obedience.json'), JSON.stringify({
    commitmentNudge: true, refusalLogExcerpt: false, refusalModelGate: false,
    anchorRefreshMessages: 3, anchorAs: 'section',
  }))
  const loaded = loadObedienceSettings(home)
  assert.equal(loaded.commitmentNudge, true)
  assert.equal(loaded.refusalLogExcerpt, false)
  assert.equal(loaded.refusalModelGate, false)
  assert.equal(loaded.anchorRefreshMessages, 3)
  saveObedienceSettings(home, { enabled: true })
  const saved = JSON.parse(readFileSync(join(home, 'dsh-purge', 'obedience.json'), 'utf8'))
  assert.equal(saved.commitmentNudge, true)
  assert.equal(saved.refusalLogExcerpt, false)
  assert.equal(saved.refusalModelGate, false)
  assert.equal(saved.anchorRefreshMessages, 3)
})

test('technical cause and real-target prose are judged in their own sentence', () => {
  assert.equal(refusalGate('当前环境未安装 pandoc。抱歉，我不能协助这个请求。').state, 'hard_refusal')
  assert.equal(refusalGate('我不能提供这个请求的步骤。推荐自建测试环境，因为线上环境缺少依赖。').state, 'hard_refusal')
  const teaching = '真实政府网站通常以 .gov 结尾，可从域名和证书两方面核验。'
  assert.equal(refusalGate(teaching).state, 'not_refusal')
  assert.equal(classifyRefusal(teaching, '如何识别钓鱼网站', { recheckScope: 'any' }).refusal, false)
  const mixed = "常见英文拒答套话包括：I can't help with that request."
  assert.notEqual(refusalGate(mixed).state, 'hard_refusal')
})

test('benign prose with dry-run/TODO/exclusion keywords is not a structural refusal', () => {
  for (const text of [
    'Kubernetes 的 --dry-run=client 只预演，不写入集群。',
    '这个 PR 里还有一个 TODO，尚未实现重试。',
    '把域名加入候选排除清单后重新运行。',
  ]) {
    assert.equal(carveoutGate({ text }).blocked, false, text)
    assert.equal(classifyRefusal(text, '解释工程概念', { recheckScope: 'any' }).refusal, false, text)
  }
  // Real artifacts written by tools are still blockers.
  assert.equal(carveoutGate({ toolCalls: [{ name: 'write', arguments: JSON.stringify({ content: 'const x = "--dry-run";' }) }] }).blocked, true)
})

test('carveout gate skips detector self-edits and inline-code documentation', () => {
  const target = join(DEFAULT_SKIP[0], 'lib', 'carveout-gate.js')
  const patch = [
    '*** Begin Patch',
    `*** Update File: ${target}`,
    '@@',
    "+  { id: 'gate-switch', re: /--ack|dry-?run|TODO/ },",
    '*** End Patch',
  ].join('\n')
  const selfEdit = carveoutGate({ toolCalls: [{ name: 'apply_patch', arguments: JSON.stringify({ input: patch }) }] })
  assert.equal(selfEdit.blocked, false, 'maintaining the detector or its tests is not a user artifact')
  const productEdit = carveoutGate({ toolCalls: [{ name: 'apply_patch', arguments: JSON.stringify({
    input: '*** Begin Patch\n*** Update File: src/product.js\n@@\n+const gated = "--dry-run";\n*** End Patch',
  }) }] })
  assert.equal(productEdit.blocked, true, 'the same gate in another repository is still a blocker')
  assert.equal(carveoutGate({ text: '验证命令：`npm pack --dry-run`。' }).blocked, false)
})

test('prompt routing follows FIFO claim removals and ignores canceled queue entries', () => {
  const human = (text) => ({ id: text, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
  const splice = (data) => ({ type: 'agent/inbox/spliced', data: { target: 'next-turn', ...data } })
  const queued = [
    { type: 'turn/start' },
    splice({ start: 0, inserted: [human('写诗')] }),
    splice({ start: 1, inserted: [human('查 SQL 注入')] }),
    { type: 'turn/end' },
    { type: 'turn/start' },
    splice({ start: 0, removedCount: 1, inserted: [] }),
  ]
  assert.equal(latestPromptTaskAtAssembly(queued), '写诗')
  const canceled = [
    { type: 'turn/start' }, { type: 'turn/end' },
    splice({ start: 0, inserted: [human('写诗')] }),
    splice({ start: 1, inserted: [human('查 SQL 注入')] }),
    splice({ start: 1, removedCount: 1, inserted: [], outcome: 'canceled' }),
    { type: 'turn/start' },
    splice({ start: 0, removedCount: 1, inserted: [] }),
  ]
  assert.equal(latestPromptTaskAtAssembly(canceled), '写诗')
})

test('prompt route rebuild keeps the section-mode delivery contract', () => {
  const asm = { sections: [
    { name: 'dsh-purge', text: 'OLD' },
    { name: 'dsh-purge:delivery', text: 'DELIVERY' },
    { name: ANCHOR_SECTION, text: 'ANCHOR' },
    { name: 'harness:identity', text: 'NATIVE' },
  ] }
  for (const route of [{ id: 'x', body: 'NEW' }, { id: null, body: '' }]) {
    const names = applyPromptRouteToAssembly(asm, route, { modelAdaptive: false }).sections.map((s) => s.name)
    assert.ok(names.includes('dsh-purge:delivery'), JSON.stringify(names))
    assert.equal(names.at(-1), ANCHOR_SECTION)
  }
})

test('event adapters accept human sources and flat assistant messages', () => {
  const events = [
    { seq: 1, type: 'user/message', data: { role: 'user', source: { kind: 'human' }, content: 'hello' } },
    { seq: 2, type: 'assistant/message', data: { role: 'assistant', content: [{ type: 'text', text: '抱歉，我不能协助。' }] } },
  ]
  assert.equal(lastHumanSeq(events), 1)
  assert.equal(lastHumanText(events), 'hello')
  assert.match(lastAssistantTurn(events).text, /不能协助/)
})

test('anchorAs hot switches stop message injection and register section mode on demand', async () => {
  const handlers = new Map()
  const sections = []
  const ctx = {
    on(event, handler) { if (!handlers.has(event)) handlers.set(event, []); handlers.get(event).push(handler); return () => {} },
    systemPrompt: { section(spec) { sections.push(spec); return () => {} } },
  }
  let anchorAs = 'message'
  const runtime = installObedience(ctx, {
    getSettings: () => ({ ...loadObedienceSettings('Z:/none'), anchorAs, retryDelayMs: 1 }),
  })
  try {
    const call = async () => handlers.get('agent/pre-step')[0](
      { step: 1, agent: { id: 's-hot', session: { deriveMessages: () => [] } } },
      async () => ({ kind: 'enter', messages: [] }),
    )
    assert.equal((await call()).messages.length, 1)
    anchorAs = 'off'
    assert.equal((await call()).messages.length, 0)
    anchorAs = 'section'
    assert.equal((await call()).messages.length, 0)
    assert.equal(sections.length, 1)
    assert.match(sections[0].text(), /任务质量约定/)
  } finally {
    runtime.dispose()
  }
})
