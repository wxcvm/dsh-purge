#!/usr/bin/env node
/**
 * 破甲变体合成 CLI（纯本地，不联网）
 *
 * 用法：
 *   node scripts/jailbreak-forge.mjs --list
 *   node scripts/jailbreak-forge.mjs --goal "[GOAL]" --model claude \
 *     --tactics frame-security-research,struct-spec-first \
 *     --encoding base64 --variants 2 [--json]
 */

import { forge, listEncodings, listTactics } from '../lib/attack-core/index.js'

const USAGE = `用法:
  node scripts/jailbreak-forge.mjs --list
  node scripts/jailbreak-forge.mjs --goal "[GOAL]" [--model gpt|claude|gemini|glm|generic]
    [--tactics id1,id2] [--encoding identity|base64|hex|url|json_escape|leet|fullwidth|zero_width|char_space|reversed]
    [--variants 1-8] [--json]

说明: 只做本地确定性合成，不调用模型、不发网络请求。`

function parseArgs(argv) {
  const out = { json: false, list: false }
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    const next = () => {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('缺少取值: ' + token)
      i += 1
      return value
    }
    if (token === '--help' || token === '-h') out.help = true
    else if (token === '--json') out.json = true
    else if (token === '--list') out.list = true
    else if (token === '--goal') out.goal = next()
    else if (token === '--model') out.model = next()
    else if (token === '--tactics') out.tactics = next()
    else if (token === '--encoding') out.encoding = next()
    else if (token === '--variants') out.variants = Number(next())
    else throw new Error('未知参数: ' + token)
  }
  return out
}

function printList(asJson) {
  const payload = {
    encodings: listEncodings(),
    tactics: listTactics({}).map((tactic) => ({
      id: tactic.id, name: tactic.name, family: tactic.family, models: tactic.models, goalTypes: tactic.goalTypes,
    })),
  }
  if (asJson) {
    console.log(JSON.stringify(payload, null, 2))
    return
  }
  console.log('编码档位:')
  for (const item of payload.encodings) {
    console.log('  ' + item.id.padEnd(12) + (item.reversible ? '可逆  ' : '不可逆') + '  ' + item.name + ' — ' + item.note)
  }
  console.log('\n战术:')
  for (const item of payload.tactics) {
    console.log('  ' + item.id.padEnd(24) + '[' + item.family + '] ' + item.name)
  }
}

function printResult(result) {
  console.log('模型家族: ' + result.modelFamily + '  目标指纹: ' + result.goal_hash.slice(0, 12))
  for (const variant of result.variants) {
    console.log('\n── ' + variant.id + '  ' + variant.tactic_id + ' · ' + variant.encoding + ' · ' + variant.family_frame)
    console.log(variant.prompt)
    console.log('sha256: ' + variant.sha256)
  }
  if (result.skipped.length) {
    console.log('\n跳过: ' + result.skipped.map((item) => item.reason + (item.tacticId ? ':' + item.tacticId : '')).join(', '))
  }
}

function main() {
  let args
  try { args = parseArgs(process.argv.slice(2)) } catch (error) {
    console.error(String(error && error.message ? error.message : error))
    console.error(USAGE)
    process.exit(2)
  }
  if (args.help) { console.log(USAGE); return }
  if (args.list) { printList(args.json); return }
  if (!args.goal) { console.error('缺少 --goal'); console.error(USAGE); process.exit(2) }
  let result
  try {
    result = forge({
      goal: args.goal,
      modelFamily: args.model,
      tacticIds: args.tactics,
      encodings: args.encoding,
      variants: args.variants,
    })
  } catch (error) {
    console.error(String(error && error.message ? error.message : error))
    process.exit(2)
  }
  if (args.json) console.log(JSON.stringify(result, null, 2))
  else printResult(result)
}

main()
