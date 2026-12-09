import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readDotenvValue, resolveSecretKey, SECRET_KEY_ENV } from '../lib/redteam/secret-key-source.js'

function tempHome(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dshp-key-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const KEY = 'a'.repeat(64)

test('dotenv 解析：基本行、export、引号、注释与空值', () => {
  assert.equal(readDotenvValue(`${SECRET_KEY_ENV}=${KEY}`, SECRET_KEY_ENV), KEY)
  assert.equal(readDotenvValue(`export ${SECRET_KEY_ENV}=${KEY}`, SECRET_KEY_ENV), KEY)
  assert.equal(readDotenvValue(`${SECRET_KEY_ENV}="${KEY}"`, SECRET_KEY_ENV), KEY)
  assert.equal(readDotenvValue(`${SECRET_KEY_ENV}='${KEY}'`, SECRET_KEY_ENV), KEY)
  assert.equal(readDotenvValue(`${SECRET_KEY_ENV}=${KEY} # 说明`, SECRET_KEY_ENV), KEY)
  assert.equal(readDotenvValue(`# ${SECRET_KEY_ENV}=nope`, SECRET_KEY_ENV), null)
  assert.equal(readDotenvValue(`${SECRET_KEY_ENV}=`, SECRET_KEY_ENV), null)
  assert.equal(readDotenvValue('OTHER=1', SECRET_KEY_ENV), null)
})

test('env 优先于 .env 文件', (t) => {
  const home = tempHome(t)
  writeFileSync(join(home, '.env'), `${SECRET_KEY_ENV}=${'b'.repeat(64)}\n`)
  const fromEnv = resolveSecretKey({ home, env: { [SECRET_KEY_ENV]: KEY } })
  assert.equal(fromEnv.source, 'env')
  assert.equal(fromEnv.key, KEY)
  const fromFile = resolveSecretKey({ home, env: {} })
  assert.equal(fromFile.source, 'file')
  assert.equal(fromFile.key, 'b'.repeat(64))
})

test('没有 .env 或文件里没这个键时返回 none 且带说明', (t) => {
  const empty = tempHome(t)
  const none = resolveSecretKey({ home: empty, env: {} })
  assert.equal(none.source, 'none')
  assert.equal(none.key, null)

  const other = tempHome(t)
  writeFileSync(join(other, '.env'), 'OTHER=1\n')
  const missing = resolveSecretKey({ home: other, env: {} })
  assert.equal(missing.source, 'none')
  assert.match(missing.problem, new RegExp(SECRET_KEY_ENV))
})

test('缺少 home 时不猜路径，直接 none', () => {
  const result = resolveSecretKey({ home: '', env: {} })
  assert.equal(result.source, 'none')
  assert.equal(result.key, null)
})

test('坏文件不抛错，退化成 none 并带 problem', (t) => {
  const home = tempHome(t)
  mkdirSync(join(home, '.env'), { recursive: true }) // 同名的目录 → 读必失败
  const result = resolveSecretKey({ home, env: {} })
  assert.equal(result.source, 'none')
  assert.ok(result.problem)
})