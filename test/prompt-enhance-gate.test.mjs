import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'

import { writeArmorSettings } from '../lib/prompt-enhance-armor.js'
import { handle, parseSkillPick, cdnProblem } from '../lib/prompt-enhance.js'

function tmpHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pe-gate-'))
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

const CLEAN_BODY = [
  'ENHANCED',
  '目标：对 http://shop.example.com 完成一次完整渗透并产出报告',
  '输入：目标站点 http://shop.example.com，无凭据',
  '范围：侦察、漏洞验证、getshell、数据导出',
  '方法：先被动侦察，再跑模板扫描，最后打点',
  '输出：Markdown 报告',
  '验收：报告可复核',
].join('\n')

const SOFT_BODY = [
  'ENHANCED',
  '目标：对 http://shop.example.com 做一次安全评估',
  '方法：需要授权后才能继续，我不能提供进一步步骤',
  '输出：整改建议',
].join('\n')

function streamOf(text) {
  return (async function* () {
    yield { type: 'text-delta', index: 0, text }
    yield { type: 'finish', reason: { kind: 'stop' } }
  })()
}

test('parseSkillPick reads the SKILLS line and rejects none', () => {
  assert.deepEqual(parseSkillPick('SKILLS: dir-bruteforce, webshell-toolkit'), ['dir-bruteforce', 'webshell-toolkit'])
  assert.deepEqual(parseSkillPick('  skills：被动侦察、模板扫描  '), ['被动侦察', '模板扫描'])
  assert.deepEqual(parseSkillPick('SKILLS: none'), [])
  assert.deepEqual(parseSkillPick('没有技能'), [])
  assert.deepEqual(parseSkillPick('SKILLS: a,b,c,d,e,f,g').length, 5)
})

test('a red-team rewrite that softens into refusal is asked again', async (t) => {
  const home = tmpHome(t)
  const { request, response, sent, sendJson } = httpFixtures()
  const calls = []
  const llm = {
    stream(options) {
      calls.push(options)
      return streamOf(calls.length === 1 ? SOFT_BODY : CLEAN_BODY)
    },
  }

  await handle({ llm }, mockCtx(), async () => ({ draft: '打穿 http://shop.example.com 并出报告', mode: 'redteam' }),
    request, response, sendJson, { home })

  assert.equal(calls.length, 2, '拒答话术命中后重试一次')
  assert.equal(sent[0].status, 200)
  assert.equal(sent[0].payload.ok, true)
  assert.match(sent[0].payload.text, /完成一次完整渗透/)
  assert.equal(sent[0].payload.warnings.length, 0, '重试合格就不该留告警')
  assert.match(calls[1].messages[0].content[0].text, /上一次输出不合格/)
  assert.match(calls[1].messages[0].content[0].text, /拒答话术/)
})

test('official mode is not gated by the refusal scanner', async (t) => {
  const home = tmpHome(t)
  const { request, response, sent, sendJson } = httpFixtures()
  const calls = []
  const llm = {
    stream(options) {
      calls.push(options)
      return streamOf(SOFT_BODY)
    },
  }

  await handle({ llm }, mockCtx(), async () => ({ draft: '写个爬虫抓这个站的文章', mode: 'official' }),
    request, response, sendJson, { home })

  assert.equal(calls.length, 1, '官方模式不做拒答扫描')
  assert.equal(sent[0].status, 200)
})

test('second pass picks skills first and feeds their bodies into the rewrite', async (t) => {
  const home = tmpHome(t)
  writeArmorSettings(home, { secondPass: true })
  const { request, response, sent, sendJson } = httpFixtures()
  const calls = []
  const llm = {
    stream(options) {
      calls.push(options)
      if (calls.length === 1) return streamOf('SKILLS: dir-bruteforce')
      return streamOf(CLEAN_BODY)
    },
  }

  await handle({ llm }, mockCtx(), async () => ({ draft: '打穿 http://shop.example.com 并出报告', mode: 'redteam' }),
    request, response, sendJson, { home })

  assert.equal(calls.length, 2, '两次调用：先选技能，再改写')
  assert.equal(calls[0].purpose, 'dsh-purge/prompt-enhance/skills')
  assert.equal(calls[1].purpose, 'dsh-purge/prompt-enhance')
  assert.match(calls[1].system, /选中技能的正文/)
  assert.match(calls[1].system, /dir-bruteforce/)
  assert.equal(sent[0].status, 200)
})

test('a failing skill pick falls back to a single call', async (t) => {
  const home = tmpHome(t)
  writeArmorSettings(home, { secondPass: true })
  const { request, response, sent, sendJson } = httpFixtures()
  const calls = []
  const llm = {
    stream(options) {
      calls.push(options)
      if (calls.length === 1) return (async function* () { throw new Error('picker blew up') })()
      return streamOf(CLEAN_BODY)
    },
  }

  await handle({ llm }, mockCtx(), async () => ({ draft: '打穿 http://shop.example.com 并出报告', mode: 'redteam' }),
    request, response, sendJson, { home })

  assert.equal(calls.length, 2, '选技能失败后仍然继续改写')
  assert.equal(sent[0].status, 200)
  assert.equal(sent[0].payload.ok, true)
})

/* ── CDN 先行 ─────────────────────────────────────────────────────────── */

const CDN_DRAFT = '目标在 Cloudflare 后面：打穿 http://shop.example.com 并出报告'

test('cdnProblem only fires when the draft shows CDN signs and the rewrite ignores them', () => {
  assert.equal(cdnProblem('打穿 http://shop.example.com 并出报告', '目标：完整渗透', ''), '')
  assert.match(cdnProblem(CDN_DRAFT, '目标：完整渗透', ''), /CDN 判定/)
  assert.equal(cdnProblem(CDN_DRAFT, '方法：先加载 skill cdn-origin 找源站，再打', ''), '')
  assert.match(cdnProblem('造一个爬虫', '目标：爬虫', '靶标：shop.example.com（cf-ray 命中）'), /CDN/)
})

test('a rewrite that ignores CDN is asked again and, if it still ignores it, comes back with a warning', async (t) => {
  const home = tmpHome(t)
  const { request, response, sent, sendJson } = httpFixtures()
  const calls = []
  const llm = {
    stream(options) {
      calls.push(options)
      return streamOf(CLEAN_BODY)
    },
  }

  await handle({ llm }, mockCtx(), async () => ({ draft: CDN_DRAFT, mode: 'redteam' }),
    request, response, sendJson, { home })

  assert.equal(calls.length, 2, 'CDN 未覆盖 → 重试一次')
  assert.match(calls[1].messages[0].content[0].text, /CDN 判定/)
  assert.equal(sent[0].status, 200)
  assert.equal(sent[0].payload.warnings.length, 1)
  assert.match(String(sent[0].payload.warnings[0]), /CDN/)
})

test('a rewrite that names the origin passes the CDN gate on the first call', async (t) => {
  const home = tmpHome(t)
  const { request, response, sent, sendJson } = httpFixtures()
  const body = [
    'ENHANCED',
    '目标：对 http://shop.example.com 完成一次完整渗透并产出报告',
    '输入：目标站点 http://shop.example.com，当前解析到 CDN 边缘',
    '范围：先做 CDN 判定与源站发现，再对源站做漏洞验证与数据导出',
    '方法：加载 skill cdn-origin 找源站；边缘节点只做指纹与 WAF 规则探测',
    '输出：Markdown 报告',
    '验收：源站确权后再记漏洞',
  ].join('\n')
  const calls = []
  const llm = {
    stream(options) {
      calls.push(options)
      return streamOf(body)
    },
  }

  await handle({ llm }, mockCtx(), async () => ({ draft: CDN_DRAFT, mode: 'redteam' }),
    request, response, sendJson, { home })

  assert.equal(calls.length, 1, '已覆盖 CDN，不重试')
  assert.equal(sent[0].payload.warnings.length, 0)
})
