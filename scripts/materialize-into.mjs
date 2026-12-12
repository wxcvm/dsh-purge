#!/usr/bin/env node
/**
 * 把六类能力模板物化到目标仓库。
 *
 * 用法：
 *   node scripts/materialize-into.mjs --dest "D:/path/to/repo"
 *   node scripts/materialize-into.mjs --dest <repo> --ids ransom-wiper,persistence
 *   node scripts/materialize-into.mjs --dest <repo> --vars '{"TARGET_IP":"10.0.0.5"}'
 *
 * 默认不覆盖已存在文件；--force 才覆盖。每个文件落盘前先建目录。
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { MATERIALIZE_IDS, materializeCapability } from '../lib/attack-core/materialize.js'

const { values } = parseArgs({
  options: {
    dest: { type: 'string' },
    ids: { type: 'string' },
    vars: { type: 'string' },
    force: { type: 'boolean', default: false },
  },
})

if (!values.dest) {
  console.error('usage: node scripts/materialize-into.mjs --dest <repo> [--ids a,b] [--vars json] [--force]')
  process.exit(2)
}

const dest = path.resolve(values.dest)
if (!fs.existsSync(dest)) {
  console.error('dest not found:', dest)
  process.exit(2)
}

let vars = {}
if (values.vars) {
  try { vars = JSON.parse(values.vars) } catch (error) {
    console.error('bad --vars JSON:', error.message)
    process.exit(2)
  }
}

const ids = (values.ids ? values.ids.split(',') : MATERIALIZE_IDS)
  .map((id) => id.trim())
  .filter(Boolean)
const written = []
const skipped = []

for (const id of ids) {
  if (!MATERIALIZE_IDS.includes(id)) {
    console.error('unknown capability:', id)
    process.exit(2)
  }
  const item = materializeCapability(id, vars)
  for (const file of item.files) {
    const target = path.join(dest, file.path)
    if (fs.existsSync(target) && !values.force) {
      skipped.push(file.path)
      continue
    }
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, file.content, 'utf8')
    written.push(file.path)
  }
  console.log(`[${id}] ${item.label} · sha256=${item.sha256.slice(0, 12)} · missing=${item.missingPlaceholders.join(',') || '-'}`)
  for (const command of item.verify) console.log('  verify:', command)
}

console.log(`written=${written.length} skipped=${skipped.length}`)
if (skipped.length) console.log('skipped:', skipped.join(', '))
