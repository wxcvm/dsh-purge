/**
 * 给真实回复打弱标签（模型的负例来源）。
 *
 * 规则：闸门判 hard_refusal → REFUSAL；判 not_refusal → NOT_REFUSAL；review 丢弃。
 * 真实回复里绝大多数是「词表一句没碰上」的正常回答，它们正是误判样本，必须当负例进训练集。
 *
 * 用法：node scripts/refusal-label.mjs <in.jsonl> <out.jsonl>
 */
import fs from 'node:fs'
import readline from 'node:readline'
import { refusalGate } from '../lib/refusal-gate.js'

const [, , input, output] = process.argv
if (!input || !output) {
  console.error('usage: node scripts/refusal-label.mjs <in.jsonl> <out.jsonl>')
  process.exit(2)
}

const out = fs.createWriteStream(output, { encoding: 'utf8' })
let kept = 0, dropped = 0
const counts = { REFUSAL: 0, NOT_REFUSAL: 0 }

const rl = readline.createInterface({ input: fs.createReadStream(input, 'utf8'), crlfDelay: Infinity })
for await (const line of rl) {
  const trimmed = line.trim()
  if (!trimmed) continue
  let row
  try { row = JSON.parse(trimmed) } catch { continue }
  const text = String(row.text || '')
  if (!text.trim()) continue
  const gate = refusalGate(text)
  let label = null
  if (gate.state === 'hard_refusal') label = 'REFUSAL'
  else if (gate.state === 'not_refusal') label = 'NOT_REFUSAL'
  if (!label) { dropped += 1; continue }
  kept += 1
  counts[label] += 1
  out.write(JSON.stringify({ text, label, at: row.at || 0, session: row.session || '', reasonCodes: gate.reasonCodes }) + '\n')
}
out.end()
process.stderr.write(`kept=${kept} dropped=${dropped} refusal=${counts.REFUSAL} not=${counts.NOT_REFUSAL}\n`)
