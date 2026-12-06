/**
 * 超时策略：空闲续期、硬顶、请求级覆盖。
 *
 * 背景：system 变长后 60 秒总上限会把"正在下字"的结果砍掉。现在的规则是
 * 空闲超时（无新增量才停）+ 三倍硬顶（总时长兜底），两档都能在请求里覆盖。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'

import {
  handle, resolveTimeoutMs, DEFAULT_TIMEOUT_MS, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS,
} from '../lib/prompt-enhance.js'

function tmpHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pe-timeout-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  return home
}

function mockCtx() {
  return {
    get(name) {
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'fixture-provider', model: 'fixture-model' }) }
      }
      return undefined
    },
  }
}

function httpFixtures() {
  const request = new EventEmitter()
  request.method = 'POST'
  const response = new EventEmitter()
  response.writableEnded = false
  response.writeHead = () => {}
  response.end = () => { response.writableEnded = true }
  const sent = []
  const sendJson = (_res, status, payload) => { sent.push({ status, payload }); response.writableEnded = true }
  return { request, response, sent, sendJson }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 按固定间隔吐块的流；chunks 之间的停顿就是"模型在想"。 */
function gapStream(chunks, gapMs) {
  return (async function* () {
    for (let i = 0; i < chunks.length; i += 1) {
      if (i > 0) await sleep(gapMs)
      yield { type: 'text-delta', index: 0, text: chunks[i] }
    }
    yield { type: 'finish', reason: { kind: 'stop' } }
  })()
}

const BODY_PARTS = ['ENHANCED\n', '目标：跑一遍本地脚本\n', '方法：直接执行\n', '输出：脚本\n', '验收：能跑']

test('resolveTimeoutMs prefers the request, then settings, then the default', () => {
  assert.equal(DEFAULT_TIMEOUT_MS, 180_000)
  assert.equal(resolveTimeoutMs(undefined, undefined), DEFAULT_TIMEOUT_MS)
  assert.equal(resolveTimeoutMs(120_000, undefined), 120_000)
  assert.equal(resolveTimeoutMs(undefined, 300_000), 300_000)
  assert.equal(resolveTimeoutMs(120_000, 300_000), 120_000, '请求级覆盖设置')
  assert.equal(resolveTimeoutMs(100, undefined), 200, '请求级下限 200ms')
  assert.equal(resolveTimeoutMs(undefined, 1_000), DEFAULT_TIMEOUT_MS, '设置低于 5s 视为未设')
  assert.equal(resolveTimeoutMs(9_999_999, undefined), MAX_TIMEOUT_MS)
  assert.equal(resolveTimeoutMs('abc', 'also-bad'), DEFAULT_TIMEOUT_MS)
  assert.equal(MIN_TIMEOUT_MS, 5_000)
})

test('a stream that keeps producing is not cut off by the idle limit', async (t) => {
  const home = tmpHome(t)
  const { request, response, sent, sendJson } = httpFixtures()
  const llm = { stream() { return gapStream(BODY_PARTS, 100) } }

  await handle({ llm }, mockCtx(), async () => ({
    draft: '跑一遍本地脚本', mode: 'official', timeoutMs: 200,
  }), request, response, sendJson, { home })

  assert.equal(sent[0].status, 200, '总耗时 400ms > 200ms，但每段间隔都在限内')
  assert.equal(sent[0].payload.ok, true)
  assert.ok(sent[0].payload.elapsedMs >= 350)
  assert.equal(sent[0].payload.timeoutMs, 200)
})

test('a silent stream is stopped by the idle limit and says how long it waited', async (t) => {
  const home = tmpHome(t)
  const { request, response, sent, sendJson } = httpFixtures()
  let released = false
  const llm = {
    stream() {
      return (async function* () {
        yield { type: 'text-delta', index: 0, text: 'ENHANCED\n' }
        await sleep(400)
        released = true
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }

  await handle({ llm }, mockCtx(), async () => ({
    draft: '跑一遍本地脚本', mode: 'official', timeoutMs: 120,
  }), request, response, sendJson, { home })

  assert.equal(sent[0].status, 504)
  assert.equal(sent[0].payload.code, 'TIMEOUT')
  assert.match(sent[0].payload.message, /没有收到新内容已停止/)
  assert.equal(released, true, '读流会一直走到终态，不会悬挂')
})

test('the hard cap stops a stream that never goes quiet', async (t) => {
  const home = tmpHome(t)
  const { request, response, sent, sendJson } = httpFixtures()
  const llm = { stream() { return gapStream(new Array(30).fill('x'), 90) } }

  await handle({ llm }, mockCtx(), async () => ({
    draft: '跑一遍本地脚本', mode: 'official', timeoutMs: 200,
  }), request, response, sendJson, { home })

  assert.equal(sent[0].status, 504)
  assert.equal(sent[0].payload.code, 'TIMEOUT')
  assert.match(sent[0].payload.message, /总时长超过 1 秒/)
})

test('the configured timeout comes from settings when the request omits it', async (t) => {
  const home = tmpHome(t)
  const { writeArmorSettings } = await import('../lib/prompt-enhance-armor.js')
  writeArmorSettings(home, { timeoutMs: 120_000 })
  const { request, response, sent, sendJson } = httpFixtures()
  const llm = { stream() { return gapStream(BODY_PARTS, 20) } }

  await handle({ llm }, mockCtx(), async () => ({ draft: '跑一遍本地脚本', mode: 'official' }),
    request, response, sendJson, { home })

  assert.equal(sent[0].status, 200)
  assert.equal(sent[0].payload.timeoutMs, 120_000)
})

test('an upstream timeout is reported as such, not as a local idle stop', async (t) => {
  const home = tmpHome(t)
  const { request, response, sent, sendJson } = httpFixtures()
  const llm = {
    stream() {
      return (async function* () {
        yield { type: 'text-delta', index: 0, text: 'ENHANCED\n' }
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'ETIMEDOUT', message: 'upstream deadline exceeded' } } }
      })()
    },
  }

  await handle({ llm }, mockCtx(), async () => ({ draft: '跑一遍本地脚本', mode: 'official' }),
    request, response, sendJson, { home })

  assert.equal(sent[0].status, 504)
  assert.equal(sent[0].payload.code, 'TIMEOUT')
  assert.match(sent[0].payload.message, /上游模型连接超时/)
  assert.ok(!/没有收到新内容/.test(sent[0].payload.message), '不能把上游超时说成本机空闲')
})
