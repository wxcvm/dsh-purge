/**
 * 把本地唯一的补丁数据源 lib/patches-definitions.js 导出为 lib/patches.json 镜像。
 *
 * 上游 dsh-purge-safe 3.0.0 把补丁表外置成 lib/patches.json（79 条，面向宿主
 * 0.3.0-rc.4）；本仓的补丁表仍由 lib/patches-definitions.js 维护（95 条，已适配本机
 * 插件目标 0.4.0-alpha.1，含 5 条正则 pattern 与本地新增补丁）。两者 id 与内容冲突，
 * 所以不能直接合并。这里把本地表原样导出为同构 JSON（RegExp → {$regex,$flags}），
 * 让上游口径的工具/测试也能读取同一份数据。
 *
 * 用法：node scripts/export-patches-json.mjs [--check]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const mod = await import('../lib/patches-definitions.js')

function encode(value) {
  if (value instanceof RegExp) return { $regex: value.source, $flags: value.flags }
  if (Array.isArray(value)) return value.map(encode)
  if (value && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value)) out[key] = encode(value[key])
    return out
  }
  return value
}

const target = join(root, 'lib', 'patches.json')
const next = JSON.stringify(encode(mod.ALL_PATCHES), null, 2) + '\n'
if (process.argv.includes('--check')) {
  let current = ''
  try { current = readFileSync(target, 'utf8').replace(/\r\n/g, '\n') } catch { /* absent → stale */ }
  if (current !== next) {
    console.error('lib/patches.json 与 lib/patches-definitions.js 不同步，请运行 node scripts/export-patches-json.mjs')
    process.exitCode = 1
  } else {
    console.log(`lib/patches.json 与补丁表一致（${mod.ALL_PATCHES.length} 条）`)
  }
} else {
  writeFileSync(target, next)
  console.log(`已生成 lib/patches.json（${mod.ALL_PATCHES.length} 条）`)
}
