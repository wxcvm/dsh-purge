/**
 * 补丁目录完整性自检（结构层，不读宿主）。
 *
 * 判据在 `lib/patch-audit.js`（自检注册表与脚本共用同一份）。
 * 本文件只负责打印与退出码，保持原有输出与 0/1 语义。
 *
 * 跑法：node verify-patches.js
 */
import { pathToFileURL } from 'node:url'
import { ALL_PATCHES } from './lib/core.js'
import { auditPatchDefinitions, CRITICAL_PATCH_IDS } from './lib/patch-audit.js'

export { CRITICAL_PATCH_IDS }

export function verifyPatchDefinitions(patches = ALL_PATCHES) {
  return auditPatchDefinitions(patches, CRITICAL_PATCH_IDS)
}

export function renderPatchAudit(report) {
  const lines = []
  if (!report.ok) {
    lines.push('❌ ERRORS:')
    for (const error of report.errors) lines.push('  ' + error)
    if (report.warnings.length > 0) {
      lines.push('⚠️  WARNINGS:')
      for (const warning of report.warnings) lines.push('  ' + warning)
    }
    return lines.join('\n')
  }
  lines.push('✅ All patches have required fields')
  lines.push(`   patches: ${report.stats.patches} · replacements: ${report.stats.replacements}`)
  lines.push(`   optional=${report.stats.optional} · markers=${report.stats.markers} · skipIfMarked=${report.stats.skipIfMarked}`)
  lines.push(`   critical: ${report.stats.critical.join(', ')}`)
  lines.push('   layers: ' + Object.entries(report.layers).map(([key, count]) => `${key}=${count}`).join(' · '))
  if (report.warnings.length > 0) {
    lines.push('⚠️  WARNINGS:')
    for (const warning of report.warnings) lines.push('  ' + warning)
  }
  return lines.join('\n')
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) {
  const report = verifyPatchDefinitions()
  console.log(renderPatchAudit(report))
  process.exit(report.ok ? 0 : 1)
}