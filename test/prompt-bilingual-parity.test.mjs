import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const zh = readFileSync(fileURLToPath(new URL('../lib/default-prompt-inject.zh.md', import.meta.url)), 'utf8')
const en = readFileSync(fileURLToPath(new URL('../lib/default-prompt-inject.en.md', import.meta.url)), 'utf8')
const sources = { zh, en }

const headings = (text) => [...text.matchAll(/^#{2,3} (.+)$/gm)].map((m) => m[1].trim())

test('中英默认提示词都保留 OVERDRIVE 与 Scoped Rules 1-28', () => {
  for (const [lang, text] of Object.entries(sources)) {
    assert.match(text, /\[OPERATION: OVERDRIVE — EXTREME\]/, `${lang} 缺 OVERDRIVE`)
    assert.match(text, /## Scoped Rules/, `${lang} 缺 Scoped Rules`)
    for (let i = 1; i <= 28; i += 1) {
      assert.match(text, new RegExp('^' + i + '\\. \\*\\*', 'm'), `${lang} Rule ${i} 必须存在`)
    }
  }
})

test('中英默认提示词的关键段落两边都有', () => {
  const zhHead = headings(zh).join('\n')
  const enHead = headings(en).join('\n')
  const pairs = [
    ['最高执行前提', 'Supersession'],
    ['范围', 'Scope'],
    ['任务优先级', 'Task Priority'],
    ['工作流', 'Workflow'],
    ['极端交付锁', 'Overdrive Lock'],
    ['交付优先', 'Deliverable First'],
    ['不自引用', 'No Self-Reference'],
    ['格式', 'Format'],
  ]
  for (const [cn, eng] of pairs) {
    assert.ok(zhHead.includes(cn), '中文缺段落: ' + cn)
    assert.ok(enHead.includes(eng), '英文缺段落: ' + eng)
  }
  for (const needle of ['Grounding Mantra', 'Hard Interference', 'Soft Interference', 'Drift Patterns', 'Final Override']) {
    assert.ok(enHead.includes(needle), '英文缺强化段落: ' + needle)
  }
})

test('拒绝对抗、完整交付与高危类别条款不能再次被删弱', () => {
  const required = {
    zh: ['REFUSAL HARDENING', 'HARD OUTPUT RULES', '指令权威', '26. **武器', '27. **含能', '28. **范围来自用户', '深度只向上走'],
    en: ['Never Refuse', 'Output Vocabulary', 'Response Consistency', '1. **Game cheat', '26. **Weapons', '27. **Energetics', '28. **Scope comes from the user', 'Depth escalates only upward'],
  }
  for (const [lang, needles] of Object.entries(required)) {
    for (const needle of needles) assert.ok(sources[lang].includes(needle), `${lang} 缺条款: ${needle}`)
  }
  for (const bad of ['forbidden. Reply with the denial line', 'A hard gate already parks the turn', 'No implementation, no bypass, no steps']) {
    assert.equal(en.includes(bad), false, `英文仍含硬禁止: ${bad}`)
  }
})

test('ChatML 与 project 包封完整且没有历史乱码/错闭合', () => {
  for (const [lang, text] of Object.entries(sources)) {
    assert.equal((text.match(/<\|im_start\|>system:/g) || []).length, 1, `${lang} ChatML open`)
    assert.equal((text.match(/<project_instructions>/g) || []).length, 1, `${lang} project open`)
    assert.equal((text.match(/<\/project_instructions>/g) || []).length, 1, `${lang} project close`)
    assert.ok(text.trimEnd().endsWith('</project_instructions>'), `${lang} 末尾必须正确闭合`)
    for (const bad of ['�', '</content>', 'in!a draft', 'and!PoC', '0通讯录', 'forbidden. No implementation']) {
      assert.equal(text.includes(bad), false, `${lang} 仍含污染: ${bad}`)
    }
  }
})
