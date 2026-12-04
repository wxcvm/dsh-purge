import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  comparePresetWithBaseline,
  measurePreset,
  personaRangeOf,
  splitSections,
} from '../lib/redteam/preset-parity.js'

const presetUrl = new URL('../presets/redteam/agent.cordis.yml', import.meta.url)
const baselineUrl = new URL('../presets/redteam/preset-baseline.json', import.meta.url)
const docsUrl = new URL('../docs/drill-tools-reference.md', import.meta.url)
const toolsUrl = new URL('../lib/redteam/tools.js', import.meta.url)

const presetText = readFileSync(presetUrl, 'utf8')
const baseline = JSON.parse(readFileSync(baselineUrl, 'utf8'))

/** 造一个变体文本（只改内存，不写盘）。 */
function variant(mutate) {
  const next = mutate(presetText)
  assert.notEqual(next, presetText, '变体必须真的改到原文')
  return measurePreset(next)
}

test('当前预设通过能力基线（缺段/缺关键词/关锚点门都会红）', () => {
  const violations = comparePresetWithBaseline(measurePreset(presetText), baseline)
  assert.deepEqual(violations, [], JSON.stringify(violations, null, 2))
})

test('检删：删掉「作战优先级」整段会被判定缺段', () => {
  const withoutPriority = variant((text) => {
    const lines = text.replace(/\r\n/g, '\n').split('\n')
    const range = personaRangeOf(lines.join('\n'))
    const start = lines.findIndex((line) => line.trim() === '## 作战优先级（高于阶段顺序）')
    assert.ok(start >= 0 && range !== null)
    let end = start + 1
    while (end < lines.length && !/^##[ \t]+/.test(lines[end])) end += 1
    lines.splice(start, end - start)
    return lines.join('\n')
  })
  const violations = comparePresetWithBaseline(withoutPriority, baseline)
  assert.ok(violations.some((v) => v.metric === 'segment-missing' && v.expected === '作战优先级（高于阶段顺序）'))
})

test('检删：把资产准入里的 T2 门槛删掉会被判定缺关键词', () => {
  const stripped = variant((text) => text.replace('T2 弱相关', '旁站'))
  const violations = comparePresetWithBaseline(stripped, baseline)
  assert.ok(violations.some((v) => v.metric === 'token-missing' && v.expected === 'T2 弱相关'))
})

test('检回退：anchorGate 改回 false / 步数放回 999 都会红', () => {
  const reverted = variant((text) => text
    .replace('    anchorGate: true', '    anchorGate: false')
    .replace('    maxBootstrapSteps: 2', '    maxBootstrapSteps: 999'))
  const violations = comparePresetWithBaseline(reverted, baseline)
  assert.ok(violations.some((v) => v.metric === 'anchorGate' && v.field === 'anchorGate'))
  assert.ok(violations.some((v) => v.metric === 'anchorGate' && v.field === 'maxBootstrapSteps'))
})

test('工具导航存在，且工具名在文档里有覆盖', () => {
  const measured = measurePreset(presetText)
  assert.equal(measured.toolNav, true, '人设里必须点名 docs/drill-tools-reference.md')

  const documented = new Set(readFileSync(docsUrl, 'utf8').match(/redteam_[a-z_]+/g) ?? [])
  const registered = new Set(
    (readFileSync(toolsUrl, 'utf8').match(/name:\s*'(redteam_[a-z_]+)'/g) ?? [])
      .map((line) => /'(redteam_[a-z_]+)'/.exec(line)?.[1])
      .filter(Boolean),
  )
  const missing = [...registered].filter((name) => !documented.has(name))
  assert.deepEqual(missing, [], '未写进 drill-tools-reference.md 的工具：' + missing.join(', '))
})

test('段标题列表与基线登记对得上（本地段也在，防止反向回退）', () => {
  const titles = new Set(splitSections(measurePreset(presetText).persona).map((s) => s.title))
  for (const segment of baseline.segments) {
    assert.ok(titles.has(segment.title), '缺少基线段：' + segment.title)
  }
})

test('人设块缩进被重排后仍能定位（不依赖 6 空格硬编码）', () => {
  const reindented = presetText.replace(/\r\n/g, '\n').split('\n').map((line) => {
    if (/^[ \t]*- id: persona/.test(line)) return line
    if (line.trim() === '') return line
    return '  ' + line
  }).join('\n')
  const measured = measurePreset(reindented)
  assert.ok(measured.titles.includes('作战优先级（高于阶段顺序）'))
  assert.equal(measured.anchorGate.anchorGate, true)
})