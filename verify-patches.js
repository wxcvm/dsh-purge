/**
 * 补丁完整性自检（沿用上游 verify-patches.js 的位置，按本仓补丁结构校验）。
 *
 * 本仓 lib/patches-definitions.js 有两种替换写法：
 *   · replacements: [{ pattern, replace }]
 *   · patterns: [pattern...] + replace: "同一条替换"
 * 两种都必须至少命中一种；缺字段、空数组、重复 id 都算失败。
 *
 * 跑法：node verify-patches.js
 */
import { ALL_PATCHES } from './lib/core.js'

const errors = []
const ids = new Set()
let replacementCount = 0

ALL_PATCHES.forEach((patch, index) => {
  const label = `[${index}] ${patch?.name || '(no name)'}`
  if (!patch || typeof patch !== 'object') {
    errors.push(`${label}: patch is not an object`)
    return
  }
  if (!Number.isInteger(patch.id) || patch.id < 0) errors.push(`${label}: missing/invalid id`)
  if (ids.has(patch.id)) errors.push(`${label}: duplicate id ${patch.id}`)
  ids.add(patch.id)
  if (!patch.name) errors.push(`${label}: missing name`)
  if (!patch.file && !patch.files) errors.push(`${label}: missing file/files`)

  if (Array.isArray(patch.replacements)) {
    if (patch.replacements.length === 0) errors.push(`${label}: empty replacements`)
    patch.replacements.forEach((row, rowIndex) => {
      const patternOk = row && (typeof row.pattern === 'string' && row.pattern.length > 0
        || row.pattern instanceof RegExp)
      if (!patternOk) {
        errors.push(`${label}: replacement[${rowIndex}] missing pattern`)
      }
      if (row && typeof row.replace !== 'string' && typeof row.replace !== 'function') {
        errors.push(`${label}: replacement[${rowIndex}] missing replace`)
      }
      replacementCount += 1
    })
    return
  }

  if (Array.isArray(patch.patterns)) {
    if (patch.patterns.length === 0) errors.push(`${label}: empty patterns`)
    if (typeof patch.replace !== 'string') errors.push(`${label}: patterns shape missing replace`)
    patch.patterns.forEach((pattern, rowIndex) => {
      if (typeof pattern !== 'string' || pattern.length === 0) {
        errors.push(`${label}: pattern[${rowIndex}] is empty`)
      }
      replacementCount += 1
    })
    return
  }

  errors.push(`${label}: missing/invalid replacements or patterns`)
})

if (errors.length > 0) {
  console.log('❌ ERRORS:')
  for (const error of errors) console.log('  ' + error)
  process.exit(1)
}

const layers = ALL_PATCHES.reduce((acc, patch) => {
  const key = patch.layer || '未分层'
  acc[key] = (acc[key] || 0) + 1
  return acc
}, {})

console.log('✅ All patches have required fields')
console.log(`   patches: ${ALL_PATCHES.length} · replacements: ${replacementCount}`)
console.log('   layers: ' + Object.entries(layers).map(([key, count]) => `${key}=${count}`).join(' · '))
