import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectModuleFiles, findMissingRelativeImports } from '../lib/redteam/import-graph.js'

function fixture(files) {
  const dir = mkdtempSync(join(tmpdir(), 'purge-import-graph-'))
  for (const [rel, body] of Object.entries(files)) {
    const full = join(dir, rel)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, body, 'utf8')
  }
  return dir
}

test('缺文件的相对导入会被报出（含子目录）', () => {
  const dir = fixture({
    'a.js': "import { x } from './b.js'\nexport const y = x\n",
    'nested/c.js': "import './gone.mjs'\n",
  })
  try {
    const missing = findMissingRelativeImports(dir)
    assert.deepEqual(missing, [
      { file: 'a.js', specifier: './b.js' },
      { file: join('nested', 'c.js'), specifier: './gone.mjs' },
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('齐全的图不报：真文件、省略扩展名、目录 index 都算存在', () => {
  const dir = fixture({
    'a.js': [
      "import './b.js'",
      "export { c } from './lib'",
      "import './pkg/index.js'",
      "const lazy = await import('./d.mjs')",
      '',
    ].join('\n'),
    'b.js': 'export {}\n',
    'lib.js': 'export const c = 1\n',
    'pkg/index.js': 'export {}\n',
    'd.mjs': 'export {}\n',
  })
  try {
    assert.deepEqual(findMissingRelativeImports(dir), [])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('模板插值与字符串里的导入文本不算相对导入', () => {
  const dir = fixture({
    'a.js': [
      "const IMPORT_MARK = 'x'",
      'const target = `./${IMPORT_MARK}.js`',
      "const bridge = 'export * from \"../../.agent-presets/redteam/anchor-gate.mjs\";'",
      '',
    ].join('\n'),
  })
  try {
    assert.deepEqual(findMissingRelativeImports(dir), [])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('收集脚本文件时跳过非脚本与目录不存在', () => {
  const dir = fixture({
    'a.js': 'export {}\n',
    'b.mjs': 'export {}\n',
    'c.json': '{}\n',
    'docs/readme.md': '# x\n',
  })
  try {
    const files = collectModuleFiles(dir).map((file) => file.slice(dir.length + 1)).sort()
    assert.deepEqual(files, ['a.js', 'b.mjs'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  assert.deepEqual(collectModuleFiles(join(tmpdir(), 'purge-import-graph-does-not-exist')), [])
})
