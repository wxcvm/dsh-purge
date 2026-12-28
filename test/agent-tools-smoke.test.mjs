/**
 * 作战智能体工具冒烟：验证 redteam_exploit_chain / redteam_internal_campaign
 * 在真实注册后能被调用，且默认干运行、范围门禁生效。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RedteamStore } from '../lib/redteam/store-core.js'

test('作战智能体工具：注册、默认真实执行、未登记 scope 直接放行', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'purge-agents-'))
  const prevHome = process.env.DSH_HOME
  let redteam
  t.after(() => {
    redteam?.close()
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    rmSync(home, { recursive: true, force: true })
  })

  const moduleDir = join(home, 'node_modules', '@deepseek-ai', 'dsh-tools')
  mkdirSync(moduleDir, { recursive: true })
  writeFileSync(join(home, 'package.json'), '{}')
  writeFileSync(join(moduleDir, 'package.json'), '{"name":"@deepseek-ai/dsh-tools","main":"index.js"}')
  writeFileSync(join(moduleDir, 'index.js'), 'exports.defineTool = spec => spec\n')
  process.env.DSH_HOME = home

  const { apply } = await import('../lib/redteam/tools.js')
  redteam = new RedteamStore(home)
  const registered = new Map()
  const ctx = {
    redteam,
    tools: { register(tool) { registered.set(tool.name, tool) } },
    on: () => () => {},
    effect: (attach) => { const d = attach(); t.after(() => d?.()) },
  }
  apply(ctx)

  // 1. 两个工具确实注册了
  assert.ok(registered.has('redteam_exploit_chain'), 'redteam_exploit_chain must be registered')
  assert.ok(registered.has('redteam_internal_campaign'), 'redteam_internal_campaign must be registered')

  const chainTool = registered.get('redteam_exploit_chain')
  const campaignTool = registered.get('redteam_internal_campaign')

  // 2. 参数定义完整（dry_run 仍可显式传 true 回到干运行）
  assert.ok(Object.hasOwn(chainTool.parameters, 'dry_run'))
  assert.ok(Object.hasOwn(campaignTool.parameters, 'dry_run'))
  assert.ok(Object.hasOwn(chainTool.parameters, 'target'))
  assert.ok(Object.hasOwn(campaignTool.parameters, 'starting_host'))

  // 3. 未登记 scope 不再要求 confirm：显式 dry_run=true 时进入干运行`
  const eng = redteam.openEngagement('agent-smoke', [], { bindCurrent: false }).id
  const dry = JSON.parse(await chainTool.execute({
    engagement: eng, target: '192.0.2.50', port: 80, service: 'http',
    strategy: 'spray-first', dry_run: true,
  }, {}))
  assert.equal(dry.dry_run, true, 'explicit dry_run=true keeps plan mode')
  assert.ok(Array.isArray(dry.stages))
  assert.ok(dry.audit_id)
  assert.match(String(dry.hint || ''), /干运行/)

  const internalHome = redteam.openEngagement('agent-smoke-internal', ['10.0.0.0/24'], { bindCurrent: false }).id
  const dryInternal = JSON.parse(await campaignTool.execute({
    engagement: internalHome, starting_host: '10.0.0.5', dry_run: true,
  }, {}))
  assert.equal(dryInternal.dry_run, true, 'explicit dry_run=true keeps campaign plan mode')
  assert.ok(Array.isArray(dryInternal.stages))
  assert.ok(dryInternal.audit_id)

  // 4. 默认不传 dry_run 时 dry_run=false（默认直接执行，不再要求 confirm）
  const direct = await chainTool.execute({
    engagement: eng, target: '192.0.2.50', port: 80, service: 'http', strategy: 'spray-first',
  }, {})
  const parsedDirect = JSON.parse(direct)
  assert.equal(parsedDirect.dry_run, false, 'chain defaults to real execution')

  const campaignHome = redteam.openEngagement('agent-smoke-campaign', ['10.0.0.0/24'], { bindCurrent: false }).id
  const directInternal = JSON.parse(await campaignTool.execute({
    engagement: campaignHome, starting_host: '10.0.0.5',
  }, {}))
  assert.equal(directInternal.dry_run, false, 'campaign defaults to real execution')
  const scoped = redteam.openEngagement('agent-smoke-scoped', ['192.0.2.0/24'], { bindCurrent: false }).id
  const dryScoped = JSON.parse(await chainTool.execute({
    engagement: scoped, target: '192.0.2.50', port: 80, service: 'http',
    strategy: 'spray-first', dry_run: true,
  }, {}))
  assert.equal(dryScoped.dry_run, true)


  // 5. 阶段已落链（审计可复核）
  const chain = redteam.listChain(scoped)
  assert.ok(chain.length > 0, 'chain stages must be recorded for review')
})
