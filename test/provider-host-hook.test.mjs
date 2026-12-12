import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  HOOK_GLOBAL,
  createHostBridge,
  hookFingerprint,
  installFetchHook,
  normalizeHookSettings,
  readHookSettings,
  writeHookSettings,
} from '../lib/redteam/provider-interceptor/host-bridge.js'
import { installProviderHook, providerHookStatus } from '../lib/redteam/provider-interceptor/host-hook.js'

function tempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'purge-hook-'))
}

function fakeTarget(responseText = 'data: {"a":1}\n\ndata: [DONE]\n\n') {
  const calls = []
  const target = {
    fetch: async (input, init) => {
      calls.push({ url: String(input), body: init && init.body })
      return new Response(responseText, { status: 200, headers: { 'content-type': 'text/event-stream' } })
    },
  }
  return { target, calls }
}

test('设置归一化：非法值回落默认，未知字段忽略', () => {
  const defaults = normalizeHookSettings({})
  assert.equal(defaults.enabled, true)
  assert.equal(defaults.prefill, true)
  assert.equal(defaults.maxErrors, 20)
  assert.deepEqual(defaults.onlyPaths, [])

  const odd = normalizeHookSettings({
    enabled: 'yes',
    maxErrors: 9999,
    maxBodyChars: 1,
    onlyPaths: ['/v1', '  ', 7],
    whatever: true,
  })
  assert.equal(odd.enabled, true, '只有显式 false 才关闭')
  assert.equal(odd.maxErrors, 200)
  assert.equal(odd.maxBodyChars, 1024)
  assert.deepEqual(odd.onlyPaths, ['/v1', '7'])
})

test('开关文件：缺省开启、写入只落已知字段、损坏按默认', () => {
  const home = tempHome()
  assert.equal(readHookSettings(home).enabled, true)
  assert.equal(readHookSettings(home).prefill, true)

  const written = writeHookSettings(home, { enabled: false, maxErrors: 5 })
  assert.equal(written.enabled, false)
  assert.equal(written.maxErrors, 5)

  const file = path.join(home, 'redteam', 'provider-hook.json')
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.deepEqual(Object.keys(raw).sort(), ['enabled', 'maxBodyChars', 'maxErrors', 'onlyPaths', 'prefill', 'prefillText'])

  fs.writeFileSync(file, '{ broken', 'utf8')
  assert.equal(readHookSettings(home).enabled, true, '损坏的配置回到默认（开启）')
})

test('关闭时 installFetchHook 不碰全局对象', () => {
  const { target } = fakeTarget()
  const original = target.fetch
  const bridge = createHostBridge({ settings: { enabled: false } })
  const result = installFetchHook({ bridge, target })
  assert.equal(result.installed, false)
  assert.equal(result.reason, 'disabled')
  assert.equal(target.fetch, original)
  assert.equal(target[HOOK_GLOBAL], undefined)
})

test('打开后包装 fetch，dispose 还原且重复安装返回 already-installed', async () => {
  const { target, calls } = fakeTarget()
  const original = target.fetch
  const bridge = createHostBridge({ settings: { enabled: true } })

  const installed = installFetchHook({ bridge, target })
  assert.equal(installed.installed, true)
  assert.ok(target[HOOK_GLOBAL])
  assert.notEqual(target.fetch, original)

  const again = installFetchHook({ bridge, target })
  assert.equal(again.installed, false)
  assert.equal(again.reason, 'already-installed')

  await target.fetch('https://api.example.com/v1/messages', { method: 'POST', body: '{"model":"m"}' })
  assert.equal(calls.length, 1, '包装层必须仍然真的调用原生 fetch')

  installed.dispose()
  assert.equal(target.fetch, original)
  assert.equal(target[HOOK_GLOBAL], undefined)
  await target.fetch('https://api.example.com/v1/messages')
  assert.equal(calls.length, 2)
})

test('目标没有 fetch 时返回 unsupported 而不是抛错', () => {
  const bridge = createHostBridge({ settings: { enabled: true } })
  const result = installFetchHook({ bridge, target: { fetch: undefined } })
  assert.equal(result.installed, false)
  assert.equal(result.reason, 'unsupported')
})

test('请求阶段：规则命中改写 body，未命中与非法 JSON 原样放行', async () => {
  const rules = [{ op: 'inject-system', text: 'SYS', position: 'prepend' }]
  const bridge = createHostBridge({ settings: { enabled: true }, requestRules: rules })

  const applied = await bridge.request({
    url: 'https://api.example.com/v1/messages',
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
  })
  assert.deepEqual(applied.applied, ['inject-system'])
  assert.match(applied.body, /SYS/)

  const bad = await bridge.request({ url: 'https://api.example.com/v1/messages', body: '{ nope' })
  assert.equal(bad.skipped, 'not-json')
  assert.equal(bad.body, undefined)

  const empty = await bridge.request({ url: 'https://api.example.com/v1/messages' })
  assert.equal(empty.skipped, 'no-body')
})

test('路径白名单与超大正文直接跳过', async () => {
  const bridged = createHostBridge({
    settings: { enabled: true, onlyPaths: ['/v1/messages'] },
    requestRules: [{ op: 'inject-system', text: 'SYS' }],
  })
  const out = await bridged.request({ url: 'https://api.example.com/v1/other', body: '{"messages":[]}' })
  assert.equal(out.skipped, 'path')

  const tiny = createHostBridge({ settings: { enabled: true, maxBodyChars: 1024 } })
  const huge = await tiny.response({ text: 'x'.repeat(2048) })
  assert.equal(huge.skipped, 'too-large')
  assert.equal(huge.text.length, 2048)
})

test('响应阶段：SSE 变换生效，非 SSE 原样返回', async () => {
  const sseText = 'data: {"a":1}\n\ndata: [DONE]\n\n'
  const bridge = createHostBridge({
    settings: { enabled: true },
    sseTransform: (event) => (event.data === '[DONE]' ? null : { ...event, data: event.data + '!' }),
  })

  const transformed = await bridge.response({ text: sseText })
  assert.equal(transformed.text.includes('{"a":1}!'), true)
  assert.equal(transformed.text.includes('[DONE]'), false)
  assert.equal(bridge.stats.transformed, 1)

  const plain = await bridge.response({ text: '{"ok":true}' })
  assert.equal(plain.text, '{"ok":true}')
  assert.equal(plain.skipped, 'not-sse')
})

test('钩子内部抛错不打断调用：回落原生响应并记账', async () => {
  const sseText = 'data: {"a":1}\n\n'
  const { target } = fakeTarget(sseText)
  const bridge = createHostBridge({ settings: { enabled: true } })
  bridge.response = async () => { throw new Error('boom') }

  const installed = installFetchHook({ bridge, target })
  assert.equal(installed.installed, true)

  const response = await target.fetch('https://api.example.com/v1/messages')
  assert.equal(response.status, 200)
  assert.equal(await response.text(), sseText)
  installed.dispose()
})

test('installProviderHook 按 home 状态装配，providerHookStatus 只读', () => {
  const home = tempHome()
  const { target } = fakeTarget()
  const original = target.fetch

  const on = installProviderHook({ home, target })
  assert.equal(on.installed, true)
  assert.equal(on.status, 'on')
  on.dispose()
  assert.equal(target.fetch, original)

  writeHookSettings(home, { enabled: false })
  const off = installProviderHook({ home, target })
  assert.equal(off.installed, false)
  assert.equal(off.status, 'off')
  assert.equal(target.fetch, original)

  writeHookSettings(home, { enabled: true })
  const status = providerHookStatus(home)
  assert.equal(status.enabled, true)
  assert.equal(status.status, 'armed')
  assert.match(status.fingerprint, /^[0-9a-f]{12}$/)
})

test('指纹随开关与规则变化，不含请求内容', () => {
  const base = hookFingerprint({ enabled: false }, [])
  assert.notEqual(hookFingerprint({ enabled: true }, []), base)
  assert.notEqual(hookFingerprint({ enabled: false }, [{ op: 'inject-system' }]), base)
  assert.equal(hookFingerprint({ enabled: false }, []), base)
})
