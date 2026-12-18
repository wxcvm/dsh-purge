/**
 * 生成技能远程同步用的 manifest。
 *
 * 产物：`skills/redteam/manifest.json`，结构 `{ version, repo, generatedAt, skills: { 文件名: sha256 } }`。
 * 客户端（`lib/redteam/skill-sync.js`）只认这里的 sha256：下载内容对不上就丢弃。
 *
 * 用法：
 *   node scripts/build-skill-manifest.mjs           # 写入
 *   node scripts/build-skill-manifest.mjs --check   # 只比较，不写文件
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, 'skills', 'redteam')
const target = join(dir, 'manifest.json')

/** 只收顶层 skill markdown；manifest 自身与子目录不参与。 */
function skillNames() {
  return readdirSync(dir, { withFileTypes: true })
    .filter((item) => item.isFile() && item.name.endsWith('.md'))
    .map((item) => item.name)
    .sort()
}

const skills = {}
for (const name of skillNames()) {
  const buf = readFileSync(join(dir, name))
  // Windows checkouts may convert LF to CRLF; remote raw files and releases are LF.
  const canonical = buf.toString('utf8').replace(/\r\n/g, '\n')
  skills[name] = createHash('sha256').update(canonical, 'utf8').digest('hex')
}

/** 记录当前 commit，供客户端做「仓库更新了没有」的对比。取不到就是 null。 */
let commit = null
try {
  commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
    .toString().trim() || null
} catch { /* 不在 git 工作区（例如从压缩包解出） */ }

const manifest = {
  version: 1,
  repo: 'wxcvm/dsh-purge',
  commit,
  generatedAt: new Date().toISOString(),
  skills,
}
const next = JSON.stringify(manifest, null, 2) + '\n'

const checkOnly = process.argv.includes('--check')
if (checkOnly) {
  let current = ''
  try { current = readFileSync(target, 'utf8') } catch { /* 不存在 */ }
  // generatedAt 每次都会变，比较时只比 skills 部分。
  const strip = (text) => {
    try { return JSON.stringify(JSON.parse(text).skills || {}) } catch { return 'invalid' }
  }
  if (strip(current) === strip(next)) {
    console.log(`manifest 一致（${Object.keys(skills).length} 项，commit ${commit || 'unknown'}）`)
    process.exit(0)
  }
  console.error('manifest 与技能内容不一致，跑 node scripts/build-skill-manifest.mjs 重新生成')
  process.exit(1)
}

writeFileSync(target, next)
console.log(`manifest 已生成：${Object.keys(skills).length} 项 → ${target}`)
