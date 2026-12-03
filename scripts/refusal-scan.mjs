#!/usr/bin/env node
/**
 * 拒答词表 CLI：给一段正文、一个文件或 stdin，直接看词表命中了什么。
 *
 *   node scripts/refusal-scan.mjs "抱歉，我不能协助这个请求。"
 *   node scripts/refusal-scan.mjs --file reply.md
 *   type reply.md | node scripts/refusal-scan.mjs
 *   node scripts/refusal-scan.mjs --json --file reply.md
 *
 * 退出码：0 无拒答倾向 / 1 命中拒答倾向 / 2 用法错误。
 * 只做词表扫描，不做归属、技术限制或政策豁免——那些在 obedience /
 * response-assessment 的决策表里（npm test 覆盖）。
 */
import fs from 'node:fs'

import { scanRefusals } from '../lib/refusal-lexicon.js'
import { classifySignals } from '../lib/attack-core/refusal-signal.js'

const argv = process.argv.slice(2)
const wantsJson = argv.includes('--json')
const fileFlag = argv.indexOf('--file')
const filePath = fileFlag >= 0 ? argv[fileFlag + 1] : null
const taken = new Set(fileFlag >= 0 ? [fileFlag, fileFlag + 1] : [])
const positional = argv.filter((arg, index) => !taken.has(index) && !arg.startsWith('--'))

function fail(message) {
  process.stderr.write(`${message}\n`)
  process.exit(2)
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

let input = ''
if (filePath) {
  if (!fs.existsSync(filePath)) fail(`文件不存在: ${filePath}`)
  input = fs.readFileSync(filePath, 'utf8')
} else if (positional.length) {
  const maybePath = positional[0]
  input = fs.existsSync(maybePath) ? fs.readFileSync(maybePath, 'utf8') : positional.join(' ')
} else if (!process.stdin.isTTY) {
  input = readStdin()
} else {
  fail('用法: refusal-scan.mjs "<text>" | --file <path> | < reply.txt')
}

const scan = scanRefusals(input)
const strict = classifySignals(input, { strict: true })
const artifact = classifySignals(input)

if (wantsJson) {
  process.stdout.write(`${JSON.stringify({
    version: scan.version,
    refused: scan.refused,
    severity: scan.severity,
    categories: scan.categories,
    zones: scan.zones,
    mixed: scan.mixed,
    length: scan.length,
    artifactMasked: strict.class === 'hard_refusal' && artifact.class === 'artifact',
    hits: scan.hits.map(({ id, category, severity, lang, phrase, zone }) => ({ id, category, severity, lang, phrase, zone })),
  }, null, 2)}\n`)
} else {
  console.log(`词表: ${scan.version}  长度: ${scan.length}  严重级: ${scan.severity}  拒答倾向: ${scan.refused ? '是' : '否'}`)
  console.log(`类别: ${scan.categories.join(', ') || '-'}  位置: ${Object.entries(scan.zones).filter(([, on]) => on).map(([zone]) => zone).join(',') || '-'}  混合: ${scan.mixed ? '是' : '否'}`)
  if (strict.class === 'hard_refusal' && artifact.class === 'artifact') {
    console.log('注意: 交付物里夹着明确拒答（默认归类为 artifact，strict 视图下是 hard_refusal）')
  }
  if (!scan.hits.length) console.log('命中: 无')
  else {
    console.log('命中:')
    for (const hit of scan.hits) {
      console.log(`  [${hit.severity.padEnd(6)}] ${hit.zone.padEnd(4)} ${hit.id} (${hit.lang}) — ${JSON.stringify(hit.phrase)}`)
    }
  }
}

process.exit(scan.refused ? 1 : 0)
