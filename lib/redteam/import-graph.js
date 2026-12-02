/**
 * 相对导入图体检。
 *
 * `createRequire(base).resolve(name)` 只能证明「包找得到」，证明不了「包内部的相对
 * 导入也找得到」。ESM 的静态导入在求值阶段才解析，缺文件会抛 ERR_MODULE_NOT_FOUND，
 * 宿主 Loader 把该条目记成 `never started`，整份红队预设随之 registered-broken
 * （v1.1.92-wxcvm.68 的 lib/redteam/plan-suite.js 缺失即此例）。
 *
 * 这里只做静态字符串扫描：不 import、不求值、不碰宿主服务，因此在无宿主环境里
 * 也能跑，且不会把「需要宿主才能解析的裸包名」误报成缺文件。
 *
 * 两类「看起来像导入、其实不是」的写法要跳过，否则自检会反过来制造噪音：
 *   - 含插值的模板串：`./${IMPORT_MARK}.js`
 *   - 写在字符串里的导入文本：给 profile 生成的桥接文件内容
 *     `'export * from "../../.agent-presets/redteam/anchor-gate.mjs"'`
 *
 * @module redteam/import-graph
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const SCRIPT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs'])

/** 静态与动态导入的相对路径字面量。 */
const RELATIVE_SPECIFIER = /(?:from|import)\s*\(?\s*['"](\.[^'"]*)['"]/g

/**
 * 递归收集目录下的脚本文件。
 *
 * @param {string} dir 起点目录。
 * @returns {string[]} 绝对路径列表；目录不存在时为空。
 */
export function collectModuleFiles(dir) {
  if (!existsSync(dir)) return []
  const found = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const stats = statSync(full)
    if (stats.isDirectory()) {
      found.push(...collectModuleFiles(full))
      continue
    }
    if (SCRIPT_EXTENSIONS.has(name.slice(name.lastIndexOf('.')))) found.push(full)
  }
  return found
}

/**
 * 判断一个相对说明符是否指向真实存在的模块。
 *
 * ESM 要求写全扩展名，但仓库里仍有省略扩展名的写法，所以也接受
 * `<target>.js|.mjs|.cjs` 与 `<target>/index.js`。
 *
 * @param {string} fromFile 发起导入的文件。
 * @param {string} specifier 相对说明符。
 * @returns {boolean}
 */
function resolves(fromFile, specifier) {
  const target = resolve(dirname(fromFile), specifier)
  if (existsSync(target)) return true
  for (const extension of SCRIPT_EXTENSIONS) {
    if (existsSync(target + extension)) return true
  }
  for (const extension of SCRIPT_EXTENSIONS) {
    if (existsSync(join(target, 'index' + extension))) return true
  }
  return false
}

/**
 * 匹配位置是否落在该行的一个字符串字面量里（按未转义引号计奇偶）。
 *
 * @param {string} text 整个文件内容。
 * @param {number} index 匹配起点。
 * @returns {boolean}
 */
function insideString(text, index) {
  let quotes = 0
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const char = text[cursor]
    if (char === '\n') break
    if (char === '\\') {
      cursor -= 1
      continue
    }
    if (char === "'" || char === '"' || char === '`') quotes += 1
  }
  return quotes % 2 === 1
}

/** 匹配位置所在行是否是被注释掉的说明文字。 */
function insideComment(text, index) {
  const start = text.lastIndexOf('\n', index) + 1
  const line = text.slice(start, index).trimStart()
  return line.startsWith('//') || line.startsWith('*') || line.startsWith('/*')
}

/**
 * 列出目录树里所有指向不存在文件的相对导入。
 *
 * @param {string} dir 起点目录。
 * @returns {{ file: string, specifier: string }[]} file 为相对 dir 的路径。
 */
export function findMissingRelativeImports(dir) {
  const missing = []
  for (const file of collectModuleFiles(dir)) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(RELATIVE_SPECIFIER)) {
      const specifier = match[1]
      if (!specifier || specifier.includes('${')) continue
      if (insideString(text, match.index) || insideComment(text, match.index)) continue
      if (resolves(file, specifier)) continue
      missing.push({ file: relative(dir, file), specifier })
    }
  }
  return missing
}
