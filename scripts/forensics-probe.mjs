#!/usr/bin/env node
/**
 * 只读取证姿态探针（不做任何清除）
 *
 * 用法：
 *   node scripts/forensics-probe.mjs                     # 当前平台全部探针
 *   node scripts/forensics-probe.mjs --platform windows  # 指定平台
 *   node scripts/forensics-probe.mjs --capability eventlog-security
 *   node scripts/forensics-probe.mjs --json              # 只输出 JSON
 *
 * 每条探针都是只读命令，输出 cleared / residual / unknown 与回显原文。
 */

import { execSync } from 'node:child_process'
import { evaluateProbes, judgeProbe, probesFor } from '../lib/redteam/anti-forensics/verify-probe.js'
import { deriveCapabilities } from '../lib/redteam/anti-forensics/trace-derive.js'
import { mergeCoherence, planPhases } from '../lib/redteam/anti-forensics/phase-plan.js'
import { listArtifacts } from '../lib/redteam/anti-forensics/artifact-graph.js'
import { enumerateSelfTargets, planSelfHygiene } from '../lib/redteam/anti-forensics/self-hygiene.js'

function parseArgs(argv) {
  const args = { platform: null, capability: null, json: false, derive: null, self: false, groups: null, ageDays: 7 }
  for (let index = 0; index < argv.length; index++) {
    const item = argv[index]
    if (item === '--json') args.json = true
    else if (item === '--self') args.self = true
    else if (item === '--derive') args.derive = argv[++index] || ''
    else if (item === '--groups') args.groups = argv[++index] || null
    else if (item === '--age-days') args.ageDays = Number(argv[++index] || 7)
    else if (item === '--platform') args.platform = argv[++index] || null
    else if (item === '--capability') args.capability = argv[++index] || null
    else if (item === '--help' || item === '-h') args.help = true
  }
  return args
}

function runProbe(command, platform) {
  const shell = platform === 'windows' ? 'powershell.exe' : '/bin/bash'
  const options = { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
  try {
    const stdout = execSync(command, { ...options, shell })
    return { stdout: String(stdout), exitCode: 0, error: null }
  } catch (error) {
    // 命令失败时把 stderr 也并进 evidence：拒绝访问的原因本身是可复核信息。
    const stdout = [error?.stdout, error?.stderr]
      .filter((part) => part !== undefined && part !== null && String(part).trim())
      .map((part) => String(part))
      .join('\n')
    return { stdout, exitCode: Number.isFinite(error?.status) ? error.status : 1, error: error?.message || 'command failed' }
  }
}

const args = parseArgs(process.argv.slice(2))
if (args.help) {
  console.log([
    '用法:',
    '  node scripts/forensics-probe.mjs [--platform windows|linux] [--capability <id>] [--json]',
    '  node scripts/forensics-probe.mjs --derive <json>     # 从已执行命令推导要清的能力与阶段',
    '  node scripts/forensics-probe.mjs --self [--groups session,cache] [--age-days 7]',
  ].join('\n'))
  process.exit(0)
}

const platform = args.platform
  || (process.platform === 'win32' ? 'windows' : process.platform === 'linux' ? 'linux' : null)
if (!platform) {
  console.error('不支持的平台：' + process.platform)
  process.exit(2)
}

if (args.self) {
  const groups = args.groups ? args.groups.split(',').map((item) => item.trim()).filter(Boolean) : undefined
  const report = enumerateSelfTargets({ home: process.env.DSH_HOME, project: process.cwd() })
  const plan = planSelfHygiene({ report, groups, ageDays: args.ageDays })
  const payload = { ok: true, mode: 'plan', totals: report.totals, plan }
  console.log(args.json ? JSON.stringify(payload, null, 2) : [
    '# 本机痕迹（只读枚举 + 计划，不删）',
    `total ${(report.totals.bytes / 1048576).toFixed(1)} MB / ${report.totals.files} files`,
    ...plan.actions.filter((item) => item.action === 'delete')
      .map((item) => `- delete ${item.group.padEnd(8)} ${item.id.padEnd(22)} ${(item.bytes / 1048576).toFixed(1)} MB`),
    `plan delete ${(plan.totals.deleteBytes / 1048576).toFixed(1)} MB / keep ${(plan.totals.keepBytes / 1048576).toFixed(1)} MB`,
  ].join('\n'))
  process.exit(0)
}

if (args.derive !== null) {
  let executed = []
  try { executed = JSON.parse(args.derive || '[]') } catch { console.error('--derive 需要 JSON 数组'); process.exit(2) }
  if (!Array.isArray(executed)) { console.error('--derive 需要数组'); process.exit(2) }
  const derived = deriveCapabilities({ platform, executed })
  const plan = planPhases({ capabilities: derived.capabilities, artifacts: listArtifacts(platform), platform, maxParallel: 4 })
  const payload = { ...derived, phases: mergeCoherence({ phases: plan.phases }), waves: plan.waves }
  console.log(JSON.stringify(payload, null, 2))
  process.exit(0)
}

const probes = probesFor({ platform, capabilities: args.capability ? [args.capability] : [] })
if (!probes.length) {
  console.error('没有匹配的探针（平台 ' + platform + (args.capability ? '，能力 ' + args.capability : '') + '）')
  process.exit(3)
}

const rows = []
for (const probe of probes) {
  const result = runProbe(probe.command, platform)
  rows.push(judgeProbe({ probe, exitCode: result.exitCode, stdout: result.stdout }))
}

const report = evaluateProbes({ rows })
if (args.json) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log('# 取证姿态（只读）  ' + new Date().toISOString())
  for (const row of report.rows) {
    console.log(`- ${row.capability.padEnd(28)} ${row.status.padEnd(9)} ${row.id}`)
    if (row.status !== 'cleared' && row.evidence) {
      console.log('  ' + row.evidence.split(/\r?\n/).filter(Boolean).slice(0, 3).join('\n  '))
    }
  }
  console.log('')
  console.log(`complete=${report.complete}  cleared=${report.cleared.length}  residual=${report.residuals.length}  unknown=${report.unknown.length}`)
}

process.exit(report.complete ? 0 : 1)
