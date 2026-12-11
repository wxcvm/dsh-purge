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

function parseArgs(argv) {
  const args = { platform: null, capability: null, json: false }
  for (let index = 0; index < argv.length; index++) {
    const item = argv[index]
    if (item === '--json') args.json = true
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
  console.log('用法: node scripts/forensics-probe.mjs [--platform windows|linux] [--capability <id>] [--json]')
  process.exit(0)
}

const platform = args.platform
  || (process.platform === 'win32' ? 'windows' : process.platform === 'linux' ? 'linux' : null)
if (!platform) {
  console.error('不支持的平台：' + process.platform)
  process.exit(2)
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
