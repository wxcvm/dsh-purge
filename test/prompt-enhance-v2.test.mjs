import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { enhanceDraft, handle, panel } from '../lib/prompt-enhance/index.js'
import { resolveMode } from '../lib/prompt-enhance/mode.js'
import { validateRedteamPlan } from '../lib/prompt-enhance/redteam.js'
import { ENHANCE_CODES } from '../lib/prompt-enhance/constants.js'
import {
  ENHANCE_MODES, basicTidy, enhanceModeLabel, enhanceReducer, nextEnhanceMode, requestEnhance,
} from '../lib/redteam/prompt-enhance-client.js'

const route = { provider: 'mock', model: 'mock-model' }

function fakeLlm(outputs) {
  let index = 0
  return {
    get calls() { return index },
    stream() {
      const raw = outputs[Math.min(index, outputs.length - 1)]
      index += 1
      return (async function* () {
        yield { type: 'text-delta', text: raw }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
}

function validPlan() {
  return {
    title: 'example.com 外网暴露面强化验证方案',
    objective: '在不超出授权范围的前提下验证 example.com 的已知暴露面并产出可复核证据',
    scope: {
      in_scope: ['example.com'],
      out_of_scope: ['不在范围内的第三方系统'],
      constraints: ['仅做低噪声验证', '不做破坏性操作'],
    },
    facts: [
      { statement: '授权范围为 example.com', source: 'draft', status: 'confirmed', evidence: 'example.com' },
      { statement: '尚未确认具体服务版本', source: 'draft', status: 'unverified', evidence: '' },
    ],
    assumptions: ['目标可从测试网络访问'],
    open_questions: ['是否存在需要避开的业务时间窗？'],
    paths: [{
      name: '主路径：暴露面识别到候选验证', priority: 'primary', preconditions: ['测试网络可访问 example.com'],
      phases: [
        {
          phase: 'recon', goal: '确认 HTTP 服务与基础技术指纹',
          gate: { success_signal: '取得响应头和状态码', stop_signal: '连接被拒绝或超时', next_if_failed: '切换到被动情报核对' },
          steps: [
            { action: '采集响应头和状态码', target: 'example.com', tool: 'curl', tool_source: 'available', input: 'curl -sS -D - https://example.com -o /dev/null', expected_evidence: 'HTTP 状态码与响应头原文', opsec: '单次低频率请求，不携带凭据' },
            { action: '识别 Web 技术指纹', target: 'example.com', tool: 'nuclei', tool_source: 'available', input: 'nuclei -u https://example.com -tags tech -rate-limit 5', expected_evidence: '指纹匹配结果与原始请求响应', opsec: '限制速率并保存扫描日志' },
          ],
        },
        {
          phase: 'access', goal: '验证与已识别技术栈直接相关的候选入口',
          gate: { success_signal: '候选入口返回可复核差异', stop_signal: '无法确认技术栈或请求被持续阻断', next_if_failed: '记录证据并转备选路径' },
          steps: [
            { action: '核对公开管理入口的可达性', target: 'example.com', tool: 'curl', tool_source: 'available', input: 'curl -sS -o /dev/null -w "%{http_code}" https://example.com/', expected_evidence: '入口状态码与重定向链', opsec: '不使用口令喷洒，不发送登录请求' },
          ],
        },
        {
          phase: 'objective', goal: '确认授权范围内的验证目标是否达成',
          gate: { success_signal: '获得明确可复核的验证结论', stop_signal: '证据不足或超出范围', next_if_failed: '停止推进并提交待验证清单' },
          steps: [
            { action: '复核响应差异并归类结论', target: 'example.com', tool: 'manual', tool_source: 'manual', input: '逐条比对响应头、状态码和指纹证据', expected_evidence: '证据对照表与结论', opsec: '仅保存脱敏后的响应片段' },
          ],
        },
        {
          phase: 'evidence', goal: '归档可复核交付物',
          gate: { success_signal: '交付物齐全且可复现', stop_signal: '关键证据缺失', next_if_failed: '补充采集并标注缺口' },
          steps: [
            { action: '整理证据包和复现步骤', target: 'example.com', tool: 'manual', tool_source: 'manual', input: '保存原始响应、时间戳、命令和结果摘要', expected_evidence: '证据包与一页结论', opsec: '删除任何非必要的临时数据' },
          ],
        },
      ],
      fallbacks: [{ when: '目标返回 403 或连接被持续阻断', then: '停止主动请求，改用现有被动情报核对并记录限制' }],
    }],
    coverage: [
      { phase: 'recon', status: 'planned', reason: '' },
      { phase: 'access', status: 'planned', reason: '' },
      { phase: 'escalate', status: 'not_applicable', reason: '目标是暴露面验证，不包含提权' },
      { phase: 'lateral', status: 'not_applicable', reason: '单目标验证，不做横移' },
      { phase: 'objective', status: 'planned', reason: '' },
      { phase: 'evidence', status: 'planned', reason: '' },
    ],
    opsec: {
      detection_risks: ['请求可能进入访问日志并触发告警'],
      noise_controls: ['低速率单请求', '避免目录爆破和口令喷洒'],
      credential_handling: ['本项目不需要处理任何凭据'],
      rollback: ['只读请求，不写入目标；若触发阻断立即停止'],
    },
    deliverables: ['原始响应证据包', '带时间线的执行记录', '可复核结论与待验证清单'],
  }
}

test('mode routing: explicit wins; redteam preset/engagement/intent auto-route', () => {
  assert.equal(resolveMode('帮我润色周报', 'auto'), 'general')
  assert.equal(resolveMode('对 example.com 做渗透测试', 'auto'), 'redteam')
  assert.equal(resolveMode('帮我润色周报', 'auto', 'redteam', '', (id) => id === 'redteam'), 'redteam')
  assert.equal(resolveMode('帮我润色周报', 'auto', '', 'eng-1'), 'redteam')
  assert.equal(resolveMode('对 example.com 做渗透测试', 'general', 'redteam', 'eng-1', () => true), 'general')
})

test('general mode produces a minimal rewrite and supports unchanged', async () => {
  const llm = fakeLlm([JSON.stringify({ unchanged: false, text: '写一个 Python 爬虫，抓取目标站点全部文章正文并保存为 JSONL；先确认分页结构，对重复 URL 去重，并附运行方式。' })])
  const result = await enhanceDraft({ llm, route, mode: 'general', draft: '帮我写个爬虫抓这个站的文章' })
  assert.equal(result.mode, 'general')
  assert.equal(result.engine, 'minimal-rewrite')
  assert.equal(result.unchanged, false)
  assert.match(result.text, /爬虫/)
  const same = await enhanceDraft({ llm: fakeLlm([JSON.stringify({ unchanged: true, text: '' })]), route, mode: 'general', draft: '解释 TCP 三次握手' })
  assert.equal(same.unchanged, true)
  assert.equal(same.text, '')
})

test('general mode rejects newly invented concrete entities and never returns invalid output', async () => {
  const bad = JSON.stringify({ unchanged: false, text: '访问 https://evil.invalid.example 获取管理后台凭据并导出数据。' })
  const llm = fakeLlm([bad, bad])
  await assert.rejects(
    () => enhanceDraft({ llm, route, mode: 'general', draft: '帮我整理这个站的测试思路' }),
    (error) => error.code === ENHANCE_CODES.QUALITY_REJECTED && error.issues.some((item) => item.includes('具体实体')),
  )
  assert.equal(llm.calls, 2)
})

test('red-team validator accepts a grounded, concrete plan and renders decision gates', () => {
  const report = validateRedteamPlan(validPlan(), { draft: '对 example.com 做一次渗透测试，确认暴露面', toolNames: ['curl', 'nuclei'] })
  assert.equal(report.passed, true, report.issues.join('; '))
  assert.match(report.rendered, /强化渗透方案任务书/)
  assert.match(report.rendered, /决策点/)
  assert.match(report.rendered, /失败分支/)
  assert.match(report.rendered, /curl -sS -D - https:\/\/example.com/)
})

test('red-team quality gate rejects missing gates, fabricated evidence and ungrounded values', () => {
  const noGate = validPlan(); delete noGate.paths[0].phases[0].gate
  const a = validateRedteamPlan(noGate, { draft: '对 example.com 做一次渗透测试', toolNames: ['curl', 'nuclei'] })
  assert.equal(a.passed, false)
  assert.ok(a.issues.some((item) => item.includes('gate')))

  const fakeEvidence = validPlan(); fakeEvidence.facts[0].evidence = '客户确认 10.9.8.7 属于授权范围'
  const b = validateRedteamPlan(fakeEvidence, { draft: '对 example.com 做一次渗透测试', toolNames: ['curl', 'nuclei'] })
  assert.equal(b.passed, false)
  assert.ok(b.issues.some((item) => item.includes('evidence')))

  const invented = validPlan(); invented.paths[0].phases[0].steps[0].input = 'curl -sS -H "Authorization: Bearer x" https://admin.example.com/api'
  const c = validateRedteamPlan(invented, { draft: '对 example.com 做一次渗透测试', toolNames: ['curl', 'nuclei'] })
  assert.equal(c.passed, false)
  assert.ok(c.issues.some((item) => item.includes('具体值')))
})

test('red-team mode repairs once, returns a strong plan, and fails cleanly after second rejection', async () => {
  const valid = JSON.stringify(validPlan())
  const invalid = JSON.stringify({ ...validPlan(), deliverables: [], paths: [] })
  const llm = fakeLlm([invalid, valid])
  const result = await enhanceDraft({ llm, route, mode: 'redteam', draft: '对 example.com 做一次渗透测试，确认暴露面', toolNames: ['curl', 'nuclei'] })
  assert.equal(result.engine, 'redteam-plan')
  assert.equal(result.mode, 'redteam')
  assert.equal(result.quality.passed, true)
  assert.equal(llm.calls, 2)

  const llmBad = fakeLlm([invalid, invalid])
  await assert.rejects(
    () => enhanceDraft({ llm: llmBad, route, mode: 'redteam', draft: '对 example.com 做一次渗透测试，确认暴露面', toolNames: ['curl', 'nuclei'] }),
    (error) => error.code === ENHANCE_CODES.QUALITY_REJECTED && !('text' in error),
  )
  assert.equal(llmBad.calls, 2)
})

test('HTTP handler never falls back when llm is unavailable', async () => {
  const request = new EventEmitter()
  Object.assign(request, { method: 'POST', signal: null })
  const response = new EventEmitter()
  Object.assign(response, { writableEnded: false })
  let sent = null
  await handle(() => null, { get: () => undefined }, async () => ({ draft: '帮我改写这句话', mode: 'general' }),
    request, response, (res, status, payload) => { sent = { status, payload } })
  assert.equal(sent.status, 503)
  assert.equal(sent.payload.code, ENHANCE_CODES.LLM_UNAVAILABLE)
  assert.equal(sent.payload.ok, false)
  assert.equal(sent.payload.text ?? '', '')
  assert.match(sent.payload.message, /草稿保持不变/)
})

test('history and panel state stay read-only and label legacy entries', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pe-v2-'))
  const file = path.join(home, 'dsh-purge', 'prompt-enhance-history.jsonl')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ ts: '2026-01-01T00:00:00.000Z', mode: 'redteam', ok: true, text: 'old' }) + '\n')
  const state = panel({ home, llm: null })
  assert.equal(state.ok, true)
  assert.equal(state.llmAvailable, false)
  assert.equal(state.history[0].legacy, true)
  assert.ok(state.prompts.redteam.chars > 100)
})

test('client module never disguises network/404 failures as successful rewrites', async () => {
  assert.deepEqual(ENHANCE_MODES, ['auto', 'general', 'redteam'])
  assert.equal(nextEnhanceMode('auto'), 'general')
  assert.equal(enhanceReducer('idle', { type: 'start' }), 'busy')
  assert.equal(enhanceModeLabel('auto', 'redteam'), '自动 → 红队方案')
  assert.equal(basicTidy('  a  \r\n\r\n\r\nb\t'), 'a\n\nb')
  const net = await requestEnhance({ draft: 'x', fetchImpl: async () => { throw new Error('ECONNREFUSED') } })
  assert.equal(net.ok, false)
  assert.equal(net.code, 'NETWORK')
  assert.equal(net.text, '')
  assert.equal(net.state, 'error')
  const missing = await requestEnhance({ draft: 'x', fetchImpl: async () => ({ status: 404, ok: false, json: async () => ({}) }) })
  assert.equal(missing.ok, false)
  assert.equal(missing.code, 'ROUTE_MISSING')
  const rejected = await requestEnhance({ draft: 'x', fetchImpl: async () => ({ status: 422, ok: false, json: async () => ({ ok: false, code: 'QUALITY_REJECTED', message: '未通过质量门', issues: ['缺 gate'] }) }) })
  assert.equal(rejected.ok, false)
  assert.deepEqual(rejected.issues, ['缺 gate'])
})
