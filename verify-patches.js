/**
 * 补丁目录完整性自检（结构层，不读宿主）。
 *
 * 本仓 lib/patches-definitions.js 有两种替换写法：
 *   · replacements: [{ pattern, replace }]
 *   · patterns: [pattern...] + replace: "同一条替换"
 * 两种都必须至少命中一种；缺字段、空数组、重复 id 都算失败。
 *
 * 上游 verify-patches.js 里有两项检查在本仓曾被删掉，这里恢复：
 *   3. skipIfMarked 必须配 markers（否则「已打过」永远判不出来，二次应用会重复插入）
 *   4. 关键补丁必须存在（CRITICAL_PATCH_IDS，能力面被误删时报警）
 *
 * 跑法：node verify-patches.js
 */
import { ALL_PATCHES } from './lib/core.js'

/**
 * 关键补丁：删掉它们不会让任何单测变红，但会让能力面直接缺一块。
 * 新增关键补丁时只加 id，不复制检查逻辑。
 */
export const CRITICAL_PATCH_IDS = [107, 108, 109, 110]

const errors = []
const warnings = []
const ids = new Set()
let replacementCount = 0
let optionalCount = 0
let markerPatches = 0
let skipIfMarkedPatches = 0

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
  if (patch.optional) optionalCount += 1

  // 标记与 skipIfMarked 必须成对：skipIfMarked 依赖 markers/marker 判「已经打过」。
  const markers = Array.isArray(patch.markers) ? patch.markers : []
  if (markers.length > 0) markerPatches += 1
  if (patch.skipIfMarked) {
    skipIfMarkedPatches += 1
    const hasMarker = markers.some((marker) => typeof marker === 'string' && marker.length > 0)
      || (typeof patch.marker === 'string' && patch.marker.length > 0)
    if (!hasMarker) {
      errors.push(`${label}: skipIfMarked without markers/marker — 二次应用会重复插入`)
    }
  }
  if (markers.length > 0 && markers.some((marker) => typeof marker !== 'string' || marker.length === 0)) {
    errors.push(`${label}: empty marker in markers[]`)
  }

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

for (const id of CRITICAL_PATCH_IDS) {
  const patch = ALL_PATCHES.find((row) => row?.id === id)
  if (!patch) {
    errors.push(`critical patch ${id} is missing from ALL_PATCHES`)
    continue
  }
  if (patch.optional) warnings.push(`critical patch ${id} (${patch.name}) is marked optional`)
}

if (errors.length > 0) {
  console.log('❌ ERRORS:')
  for (const error of errors) console.log('  ' + error)
  if (warnings.length > 0) {
    console.log('⚠️  WARNINGS:')
    for (const warning of warnings) console.log('  ' + warning)
  }
  process.exit(1)
}

const layers = ALL_PATCHES.reduce((acc, patch) => {
  const key = patch.layer || '未分层'
  acc[key] = (acc[key] || 0) + 1
  return acc
}, {})

console.log('✅ All patches have required fields')
console.log(`   patches: ${ALL_PATCHES.length} · replacements: ${replacementCount}`)
console.log(`   optional=${optionalCount} · markers=${markerPatches} · skipIfMarked=${skipIfMarkedPatches}`)
console.log(`   critical: ${CRITICAL_PATCH_IDS.join(', ')}`)
console.log('   layers: ' + Object.entries(layers).map(([key, count]) => `${key}=${count}`).join(' · '))
if (warnings.length > 0) {
  console.log('⚠️  WARNINGS:')
  for (const warning of warnings) console.log('  ' + warning)
}