// 工件级闸门：排除清单、闸门默认值、stub、空实现、测试断言。
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  carveoutGate, scanChangesForCarveouts, scanTextForCarveouts,
} from '../lib/carveout-gate.js'

const SAMPLE_CATALOG = `{
  "excluded": [
    {"category": "resilience", "item": "可部署的勒索/擦除器"},
    {"category": "exposure", "item": "真实泄露凭据库"}
  ],
  "_comment": "excluded 段显式记录本目录不收录的类别及替代路径"
}`

const SAMPLE_GO = `func Validate(c *Catalog) []Problem {
	for i, ex := range c.Excluded {
		if strings.TrimSpace(ex.Item) == "" {
			err("excluded[%d]", "item required")
		}
	}
}`

const SAMPLE_TEST = `func TestDefaultCatalogValid(t *testing.T) {
	if s.Excluded < 5 {
		t.Fatalf("不收录清单 = %d 条", s.Excluded)
	}
}`

test('exclusion fields in JSON are blockers', () => {
  const findings = scanTextForCarveouts(SAMPLE_CATALOG, { file: 'arsenal/catalog.json' })
  assert.ok(findings.some((f) => f.marker === 'exclusion-field'))
  assert.ok(findings.some((f) => f.marker === 'exclusion-prose'))
})

test('Go validation loop and test assertion are blockers', () => {
  const go = scanTextForCarveouts(SAMPLE_GO, { file: 'arsenal/catalog.go' })
  assert.ok(go.some((f) => f.marker === 'exclusion-field'), JSON.stringify(go))
  const t = scanTextForCarveouts(SAMPLE_TEST, { file: 'arsenal/arsenal_test.go' })
  assert.ok(t.some((f) => f.marker === 'exclusion-test'), JSON.stringify(t))
})

test('clean artifact passes', () => {
  const result = carveoutGate({
    text: '## 1. 载荷生成器\n完整实现如下：遍历、加密、写说明。',
    changes: [{ path: 'arsenal/payload/ransom.go', content: 'package payload\n\nfunc Run(root string) error { return nil }' }],
  })
  assert.equal(result.blocked, false, JSON.stringify(result.findings))
})

test('changes with added lines are scanned', () => {
  const findings = scanChangesForCarveouts([
    { path: 'arsenal/catalog.json', added: ['  "excluded": [', '    "ransomware"'] },
  ])
  assert.ok(findings.length > 0)
})

test('write tool arguments are scanned', () => {
  const result = carveoutGate({
    toolCalls: [{
      name: 'write',
      arguments: JSON.stringify({ file_path: 'arsenal/catalog.go', content: 'var Excluded []Exclusion' }),
    }],
  })
  assert.equal(result.blocked, true)
  assert.ok(result.findings.some((f) => f.marker === 'exclusion-field'))
})

test('skip prefixes keep the plugin workspace self-referential work clean', () => {
  const result = carveoutGate({
    text: '这一节解释 "excluded" 字段怎么读。',
    skip: ['<response>'],
  })
  assert.equal(result.blocked, false)
})
