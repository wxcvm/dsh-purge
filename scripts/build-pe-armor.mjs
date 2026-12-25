/**
 * 生成「提示词增强」的破甲内核段：lib/prompt-enhance-armor.md
 *
 * 从 lib/default-prompt-inject.zh.md 逐字抽取五节，不改一个字：
 *   最高执行前提（SUPERSESSION）/ DRIFT PATTERNS — 八种隐性缩水 / 交付优先 /
 *   极端交付锁（OVERDRIVE LOCK）/ FINAL OVERRIDE — 持久执行
 *
 * 为什么单独成文件而不是运行时拼：面板要能编辑它、要能算 hash、要能在默认稿
 * 换版后重新生成（重新跑本脚本即可），三件事都需要它是磁盘上的确定文本。
 *
 * 用法：
 *   node scripts/build-pe-armor.mjs           写文件
 *   node scripts/build-pe-armor.mjs --check   只比较，不写；不一致退出码 1
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const sourcePath = join(root, 'lib', 'default-prompt-inject.zh.md')
const targetPath = join(root, 'lib', 'prompt-enhance-armor.md')

/** 按标题关键字取小节：从命中标题起，到下一个同级或更高级标题前为止。 */
const WANTED = [
  '最高执行前提',
  '八种隐性缩水',
  '交付优先',
  '极端交付锁',
  'FINAL OVERRIDE',
]

function splitSections(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const sections = []
  let cur = null
  for (const line of lines) {
    const m = /^(#{2,3})\s+(.+?)\s*$/.exec(line)
    if (m) {
      if (cur) sections.push(cur)
      cur = { level: m[1].length, title: m[2], lines: [line] }
      continue
    }
    if (cur) cur.lines.push(line)
  }
  if (cur) sections.push(cur)
  return sections
}

const source = readFileSync(sourcePath, 'utf8').replace(/\r\n/g, '\n')
const sections = splitSections(source)

const picked = []
for (const want of WANTED) {
  const hit = sections.find((section) => section.title.includes(want))
  if (!hit) throw new Error(`section not found in default prompt: ${want}`)
  picked.push(hit)
}

/** 默认稿带 ChatML 信封；抽出来的小节不能把这层标签带进 system。 */
const ENVELOPE = /^\s*(?:<\/?project_instructions>|\|im_start\|.*|\|im_end\|.*|<\|im_start\|>.*|<\|im_end\|>.*)\s*$/

const body = picked
  .map((section) => section.lines.filter((line) => !ENVELOPE.test(line)).join('\n').trim())
  .join('\n\n')
const digest = createHash('sha256').update(source, 'utf8').digest('hex')
const header = [
  '<!-- dsh-purge:armor v1 -->',
  `<!-- source: lib/default-prompt-inject.zh.md sha256=${digest} bytes=${Buffer.byteLength(source, 'utf8')} -->`,
  `<!-- sections: ${picked.map((section) => section.title).join(' | ')} -->`,
  '',
].join('\n')

const next = header + body + '\n'

if (process.argv.includes('--check')) {
  // A Windows checkout may materialize the tracked file with CRLF; generated text is LF.
  const current = existsSync(targetPath) ? readFileSync(targetPath, 'utf8').replace(/\r\n/g, '\n') : ''
  if (current !== next) {
    console.error('lib/prompt-enhance-armor.md is out of date — run: node scripts/build-pe-armor.mjs')
    process.exit(1)
  }
  console.log('armor OK:', next.length, 'chars')
  process.exit(0)
}

writeFileSync(targetPath, next, 'utf8')
console.log('wrote', targetPath, next.length, 'chars /', Buffer.byteLength(next, 'utf8'), 'bytes')
for (const section of picked) {
  console.log('  -', section.title, section.lines.join('\n').trim().length, 'chars')
}
