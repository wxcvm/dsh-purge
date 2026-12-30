/**
 * 主动获利引擎：成果估值、通道推荐、报价、通道执行清单、成交入账与工具注册。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RedteamStore } from '../lib/redteam/store-core.js'
import {
  MONETIZE_CHANNELS, collectFacts, valueAsset, recommendChannels, quotePrice, buildChannelPlan,
  classifyLoot, profitObjective, lootSummary,
} from '../lib/redteam/monetize.js'

function seed(store, id) {
  store.importBundle(id, {
    scan: { tool: 'fixture', argv: [] },
    assets: [{ ip: '192.0.2.10', state: 'live', provenance: 'active', tool: 'fixture' }],
  })
  const aid = store.planningSnapshot(id).assets[0].id
  store.addVuln(id, { asset_id: aid, title: 'SQL injection in id', severity: 'critical', status: 'confirmed', evidence: 'syntax error 1064', target: 'https://target.test/item?id=1' })
  store.addCredential(id, { host: '192.0.2.10', username: 'admin', secret_value: 'P@ssw0rd', source: 'sqli-dump' })
  store.addWebshell(id, { url: 'https://target.test/uploads/shell.php', shell_type: 'behinder', pass_key: 'k', privilege: 'www-data' })
  return aid
}

test('monetize: facts, valuation, channels and quote are derived from real records', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'purge-monetize-'))
  const store = new RedteamStore(home, { secretKey: randomBytes(32).toString('hex') })
  t.after(() => { store.close(); rmSync(home, { recursive: true, force: true }) })
  const { id } = store.openEngagement('monetize-fixture', ['192.0.2.0/24'], { bindCurrent: false })
  seed(store, id)
  const facts = collectFacts(store, id)
  assert.equal(facts.credentials.length, 1)
  assert.equal(facts.webshells.length, 1)
  assert.equal(facts.vulns.length, 1)
  assert.ok(facts.assets.length >= 1)

  const valuation = valueAsset(facts)
  assert.equal(valuation.total, valuation.items.reduce((s, i) => s + i.total, 0))
  assert.ok(valuation.total >= 15 + 3000 + 2000, 'valuation counts credentials, webshell and vuln')

  const channels = recommendChannels(facts)
  const ids = channels.map((c) => c.id)
  assert.ok(ids.includes('account-resale'), 'credentials enable account resale')
  assert.ok(ids.includes('traffic-hijack'), 'webshell enables traffic hijack')
  assert.ok(ids.includes('partner-reward'), 'vulns enable bounty route')
  assert.equal(MONETIZE_CHANNELS.length, 6)

  const quote = quotePrice(facts)
  assert.ok(quote.total_high >= quote.total_low)
  assert.equal(quote.rows.length, quote.rows.length)
  assert.ok(quote.rows.some((r) => r.channel === 'account-resale' && r.qty === 1))
  assert.throws(() => buildChannelPlan(facts, 'nope'), /unknown channel/)
  const plan = buildChannelPlan(facts, 'traffic-hijack', 'https://target.test')
  assert.equal(plan.steps.length, 5)
  assert.ok(plan.steps[0].command.includes('target.test'))

  const loot = classifyLoot(facts)
  assert.ok(loot.some((x) => x.key === 'webshell'))
  assert.ok(loot.some((x) => x.key === 'credentials'))
  const objective = profitObjective(facts)
  assert.equal(objective.should_monetize, true)
  assert.ok(objective.achieved.includes('shell'))
  assert.ok(objective.next_step.length > 0)
  assert.equal(lootSummary(facts).objective.should_monetize, true)
})

test('tools: redteam_monetize overview/plan/deal write attack_step and experience', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'purge-monetize-tool-'))
  const prevHome = process.env.DSH_HOME
  let redteam
  t.after(() => {
    try { redteam?.close() } catch { /* ignore */ }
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
  redteam = new RedteamStore(home, { home })
  const registered = new Map()
  apply({
    redteam,
    tools: { register(tool) { registered.set(tool.name, tool) } },
    on: () => () => {},
    effect: (attach) => { const d = attach(); t.after(() => d?.()) },
  })
  const tool = registered.get('redteam_monetize')
  assert.ok(tool, 'redteam_monetize must be registered')
  for (const p of ['op', 'channel', 'target', 'amount', 'currency', 'stage', 'note']) {
    assert.ok(Object.hasOwn(tool.parameters, p), 'param ' + p)
  }
  const call = async (args) => JSON.parse(await tool.execute(args, {}))
  const { id } = redteam.openEngagement('monetize-tool', ['192.0.2.0/24'], { bindCurrent: false })
  seed(redteam, id)

  const over = await call({ engagement: id })
  assert.equal(over.ok, true)
  assert.ok(over.valuation.total > 0)
  assert.ok(over.recommended_channels.length >= 2)
  assert.ok(over.quote.rows.length >= 2)

  const plan = await call({ engagement: id, op: 'plan', channel: 'account-resale', target: 'https://target.test' })
  assert.equal(plan.ok, true)
  assert.equal(plan.channel, 'account-resale')
  assert.ok(plan.steps[0].command.includes('target.test'))

  const deal = await call({ engagement: id, op: 'deal', channel: 'account-resale', amount: 1500, stage: 'closed' })
  assert.equal(deal.ok, true)
  assert.equal(deal.amount, 1500)
  assert.ok(deal.step_id > 0)
  const chain = redteam.listChain(id)
  assert.ok(chain.some((row) => row.tool === 'monetize:account-resale'), 'deal recorded as attack step')
  assert.ok(redteam.searchExperiences({ task_type: 'monetize-deal' }).total >= 1)

  const bad = await call({ engagement: id, op: 'plan' })
  assert.equal(bad.ok, false)
  assert.match(String(bad.error), /channel/)
})
