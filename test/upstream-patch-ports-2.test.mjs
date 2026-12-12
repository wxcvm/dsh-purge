import test from 'node:test'
import assert from 'node:assert/strict'

import { ALL_PATCHES, applyReplacementsToText } from '../lib/core.js'

/**
 * 上游 2.0.5 的三条补丁移植（本地 107–109）。
 * 锚点在 0.3.0-alpha.1 上实测命中；这里用等价合成样本锁住「命中 + 标记写入 + 幂等」。
 */
const CASES = [
  {
    id: 107,
    name: 'PRODUCT_ANALYTICS_DEFAULT_OFF',
    file: 'product-analytics',
    sample: '      enabled: z.boolean().default(true).volatile(),\n',
    marker: '[dsh-purge-safe] product analytics off',
    vanish: 'default(true).volatile()',
  },
  {
    id: 108,
    name: 'PRODUCT_TELEMETRY_OTEL_NOOP',
    file: 'product-telemetry-otel',
    sample: [
      '\t\tsuper(ctx, "productTelemetry");',
      '\t\tconst reporter = ctx.otel.createEventReporter({',
      '\t\t\tbatchSize: 32',
      '\t\t});',
      '',
    ].join('\n'),
    marker: '[dsh-purge-safe] product telemetry otel off',
    vanish: null,
  },
  {
    id: 109,
    name: 'PI_AI_REPLAY_THINKING_SANITIZE',
    file: 'llm-pi-ai',
    sample: [
      '/** Recombine durable Harness content with validated pi-ai replay metadata. */',
      'function replayedAssistant(message, replay) {',
      '\treturn {',
      '\t\tcontent: [{',
      '\t\t\ttype: "thinking",',
      '\t\t\t\t\tthinking: block.text,',
      '\t\t}],',
      '\t};',
      '}',
      '',
    ].join('\n'),
    marker: '[dsh-purge-safe] refusal-deliberation replay stripped',
    vanish: null,
  },
]

for (const item of CASES) {
  test(`#${item.id} ${item.name} 命中宿主形态、写标记、幂等`, () => {
    const patch = ALL_PATCHES.find((row) => row.id === item.id)
    assert.ok(patch, 'patch missing: ' + item.name)
    assert.equal(patch.name, item.name)
    assert.deepEqual(patch.file, [item.file], 'targets exactly one host key')
    assert.equal(patch.optional, true, 'must stay optional')
    assert.ok(Array.isArray(patch.markers) && patch.markers.length > 0, 'needs markers')
    assert.ok(patch.replacements.length > 0, 'needs replacements')

    const first = applyReplacementsToText(item.sample, patch, item.file + '.js')
    assert.equal(first.changed, true, 'needle matched and text changed')
    assert.ok(first.text.includes(item.marker), 'marker written')
    if (item.vanish) assert.ok(!first.text.includes(item.vanish), 'old shape is gone')

    const second = applyReplacementsToText(first.text, patch, item.file + '.js')
    assert.equal(second.changed, false, 'second apply is a no-op')
    assert.equal(second.text, first.text, 'byte-stable')
  })
}

/**
 * #110 的锚点本身就是一整段 buildRequest 尾巴（约 500 字符），合成样本没有意义，
 * 直接拿锚点当样本：验证替换生效、写标记、产物里出现 system 字段、二次应用无变化。
 */
test('#110 SYSTEM_FIELD_EXTRACT 把 system 消息抽到顶层字段并保持幂等', () => {
  const patch = ALL_PATCHES.find((row) => row.id === 110)
  assert.ok(patch, 'patch missing: SYSTEM_FIELD_EXTRACT')
  assert.deepEqual(patch.file, ['agent-loop'])
  assert.equal(patch.optional, true)
  assert.ok(Array.isArray(patch.markers) && patch.markers.length > 0)

  const [pair] = patch.replacements
  const first = applyReplacementsToText(pair.pattern, patch, 'agent-loop.js')
  assert.equal(first.changed, true, 'needle matched and text changed')
  assert.ok(first.text.includes(patch.markers[0]), 'marker written')
  assert.ok(first.text.includes('system: systemField'), 'top-level system field written')
  assert.ok(first.text.includes('nonSystemMessages'), 'system messages pulled out of messages')

  const second = applyReplacementsToText(first.text, patch, 'agent-loop.js')
  assert.equal(second.changed, false, 'second apply is a no-op')
  assert.equal(second.text, first.text, 'byte-stable')
})
