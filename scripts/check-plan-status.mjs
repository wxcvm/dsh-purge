#!/usr/bin/env node
/**
 * 七层计划交付闸门。
 *
 * 防止「计划勾了、代码删了」「模块在、入口没有」「工具加了、文档没写」三种漂移：
 *   1. MASTER_PLAN §13 台账里的每个 `lib/...` 路径必须真实存在；
 *   2. 每个工具名必须真在 tools.js 注册；每个 op 必须在三个套件之一里；
 *   3. 每个测试前缀至少命中一个 test/*.mjs；
 *   4. 反向检查：三个套件的每个 op 都要在台账里出现（新 op 不许只进代码不登记）。
 *
 * 只读：不写文件、不跑网络。缺口以非零退出。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { PLAN_OPS } from '../lib/redteam/plan-suite.js'
import { ATTACK_PLAN_OPS } from '../lib/redteam/attack-plan-suite.js'
import { AGENT_PLAN_OPS } from '../lib/redteam/agent-plan-suite.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PLAN_DOC = path.join(ROOT, 'docs', 'MASTER_PLAN_7LAYER.zh-CN.md')

const ALL_OPS = new Set([...PLAN_OPS, ...ATTACK_PLAN_OPS, ...AGENT_PLAN_OPS])
const TOOL_NAMES = new Set([
  'redteam_planner',
  'redteam_attack_planner',
  'redteam_agent_planner',
  'redteam_mcp_audit',
  'redteam_jailbreak_forge',
  'redteam_jailbreak_score',
  'redteam_forensics',
  'redteam_exploit_chain',
])

function listFiles(dir, prefix = '') {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? prefix + '/' + entry.name : entry.name
    if (entry.isDirectory()) out.push(...listFiles(path.join(dir, entry.name), rel))
    else out.push(rel)
  }
  return out
}

const libFiles = listFiles(path.join(ROOT, 'lib')).map((name) => name.replaceAll('\\', '/'))
const testFiles = fs.readdirSync(path.join(ROOT, 'test')).filter((name) => name.endsWith('.mjs'))
const toolsSource = fs.readFileSync(path.join(ROOT, 'lib', 'redteam', 'tools.js'), 'utf8')

function ledgerRows() {
  const text = fs.readFileSync(PLAN_DOC, 'utf8')
  const start = text.indexOf('## 13.')
  const end = text.indexOf('## 版本记录')
  if (start < 0 || end < 0 || end <= start) throw new Error('MASTER_PLAN 缺 §13 台账或版本记录分节')
  return text
    .slice(start, end)
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .slice(2) // 表头 + 分隔行
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))
    .filter((cells) => cells.length >= 4)
}

function tokens(cell) {
  return [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1].trim()).filter(Boolean)
}

function moduleExists(token) {
  const normalized = token.replace(/^lib\//, '')
  /* 台账里写的是相对模块族的短路径：provider-interceptor/*、
     attack-core/moderation-probe、shell-executor。三种根都要试。 */
  const candidates = [normalized, 'redteam/' + normalized, 'attack-core/' + normalized]
  if (normalized.endsWith('*')) {
    const prefixes = candidates.map((candidate) => candidate.slice(0, -1))
    return libFiles.some((file) => prefixes.some((prefix) => file.startsWith(prefix)))
  }
  return libFiles.some((file) => candidates.some((candidate) => (
    file === candidate
    || file === candidate + '.js'
    || file.endsWith('/' + candidate)
    || file.endsWith('/' + candidate + '.js')
  )))
}

function testCovered(token) {
  const needle = token.replace(/\*+$/, '')
  return testFiles.some((file) => file.includes(needle))
}

export function auditPlanStatus() {
  const gaps = []
  const rows = ledgerRows()

  for (const [phase, modules, entry, tests] of rows) {
    for (const token of tokens(modules)) {
      if (!moduleExists(token)) gaps.push(`${phase}: 模块不存在 → ${token}`)
    }
    for (const token of tokens(entry)) {
      if (/^redteam_[a-z0-9_]+$/.test(token)) {
        if (!TOOL_NAMES.has(token) || !toolsSource.includes("'" + token + "'")) {
          gaps.push(`${phase}: 工具未注册 → ${token}`)
        }
        continue
      }
      if (/^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(token) && !ALL_OPS.has(token)) {
        gaps.push(`${phase}: op 不在任何套件 → ${token}`)
      }
    }
    for (const token of tokens(tests)) {
      if (!testCovered(token)) gaps.push(`${phase}: 测试缺口 → ${token}`)
    }
  }

  /* 反向：每个注册的 op 都要在台账里被点名，避免「加了 op 没人知道」。 */
  const planText = fs.readFileSync(PLAN_DOC, 'utf8')
  for (const op of ALL_OPS) {
    if (op === 'list') continue
    if (!planText.includes('`' + op + '`')) gaps.push(`台账未登记 op → ${op}`)
  }

  return { gaps, rows: rows.length, ops: ALL_OPS.size }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = auditPlanStatus()
  if (result.gaps.length) {
    console.error('plan-status: ' + result.gaps.length + ' 处缺口')
    for (const gap of result.gaps) console.error(' - ' + gap)
    process.exit(1)
  }
  console.log(
    'plan-status: OK — ' + result.rows + ' 行台账 / ' + result.ops + ' 个 op / ' + testFiles.length + ' 个测试文件',
  )
}
