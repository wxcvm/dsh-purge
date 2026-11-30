import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildChains,
  nodesFromProxyPool,
  normalizeNode,
  normalizeNodes,
  planEgress,
  scoreChain,
} from '../lib/redteam/egress-plan.js'

const ENTRY = { id: 'entry-a', protocol: 'socks5', host: '10.0.0.1', port: 1080, region: 'jp', role: 'entry', healthy: true }
const EXIT = { id: 'exit-a', protocol: 'socks5', host: '10.0.0.2', port: 1080, region: 'sg', role: 'exit', healthy: true }
const RELAY = { id: 'relay-a', protocol: 'http', host: '10.0.0.3', port: 8080, region: 'hk', role: 'relay', healthy: true }

test('normalizeNode 校验协议、端口、角色、权重并补默认 id', () => {
  const node = normalizeNode({ protocol: 'socks5', host: '1.2.3.4', port: 1080 })
  assert.equal(node.id, 'socks5://1.2.3.4:1080')
  assert.equal(node.role, 'any')
  assert.equal(node.healthy, null)
  assert.equal(node.weight, 1)

  assert.throws(() => normalizeNode({ protocol: 'quic', host: 'h', port: 1 }), /unsupported protocol/)
  assert.throws(() => normalizeNode({ protocol: 'http', host: 'a b', port: 1 }), /invalid node host/)
  assert.throws(() => normalizeNode({ protocol: 'http', host: 'h', port: 0 }), /invalid node port/)
  assert.throws(() => normalizeNode({ protocol: 'http', host: 'h', port: 1, role: 'bogus' }), /invalid node role/)
  assert.throws(() => normalizeNode({ protocol: 'http', host: 'h', port: 1, weight: 2 }), /weight must be 0..1/)
  assert.throws(() => normalizeNodes('nope'), /nodes must be an array/)
})

test('scoreChain 对健康度、区域多样性与跳数敏感', () => {
  const verified = scoreChain([normalizeNode(ENTRY), normalizeNode(EXIT)])
  const unknown = scoreChain([normalizeNode({ ...ENTRY, healthy: undefined }), normalizeNode({ ...EXIT, healthy: undefined })])
  assert.equal(verified.score, 100)
  assert.ok(unknown.score < verified.score)
  assert.ok(unknown.reasons.includes('unverified-health:-20'))

  const threeHops = scoreChain([normalizeNode(ENTRY), normalizeNode(RELAY), normalizeNode(EXIT)])
  assert.equal(threeHops.hops, 3)
  assert.ok(threeHops.reasons.includes('hop-penalty:-10'))

  const sameRegion = scoreChain([
    normalizeNode({ ...ENTRY, region: 'jp' }),
    normalizeNode({ ...EXIT, region: 'jp' }),
  ])
  assert.ok(sameRegion.reasons.includes('no-region-diversity'))
  assert.ok(sameRegion.score < verified.score)
})

test('planEgress 生成 entry→exit 计划并带确定性 id', () => {
  const first = planEgress([ENTRY, EXIT])
  const second = planEgress([ENTRY, EXIT])
  assert.deepEqual(first, second)
  assert.equal(first.plans.length, 1)
  assert.equal(first.plans[0].hops, 2)
  assert.deepEqual(first.plans[0].nodes, ['entry-a', 'exit-a'])
  assert.match(first.plans[0].id, /^chain-[0-9a-f]{8}$/)
  assert.equal(first.summary.plans, 1)
  assert.equal(first.summary.bestScore, first.plans[0].score)
})

test('入口等于出口、重复端点与重复节点被拒绝', () => {
  const same = planEgress([{ ...ENTRY, id: 'dup' }, { ...EXIT, id: 'dup' }])
  assert.ok(same.rejections.some((item) => item.reason === 'entry-equals-exit'))

  const sameEndpoint = planEgress([
    { ...ENTRY, host: '10.0.0.9', port: 1080 },
    { ...EXIT, host: '10.0.0.9', port: 1080 },
  ])
  assert.ok(sameEndpoint.rejections.some((item) => item.reason === 'duplicate-endpoint'))

  const duplicateNode = planEgress([
    ENTRY,
    { ...RELAY, id: 'entry-a' },
    EXIT,
  ])
  assert.ok(duplicateNode.plans.every((plan) => new Set(plan.nodes).size === plan.nodes.length))
})

test('requireDistinctRegions 拒绝缺区域或区域重叠的链', () => {
  const result = planEgress([
    { ...ENTRY, region: '' },
    { ...EXIT, region: '' },
  ], { requireDistinctRegions: true })
  assert.equal(result.plans.length, 0)
  assert.ok(result.rejections.some((item) => item.reason === 'region-collision'))
})

test('不健康节点不进入候选，maxHops 受限，maxPlans 截断有标记', () => {
  const result = planEgress([
    { ...ENTRY, healthy: false },
    EXIT,
  ])
  assert.equal(result.plans.length, 0)
  assert.ok(result.rejections.some((item) => item.reason === 'no-entry'))

  const relays = Array.from({ length: 6 }, (_, index) => ({
    id: 'relay-' + index, protocol: 'http', host: '10.1.0.' + (index + 1), port: 8080, region: 'r' + index, role: 'relay',
  }))
  const capped = planEgress([ENTRY, ...relays, EXIT], { maxHops: 4, maxPlans: 2 })
  assert.ok(capped.plans.length <= 2)
  assert.ok(capped.plans.every((plan) => plan.hops <= 4))
  assert.equal(capped.truncated, true)
})

test('buildChains 返回拒绝原因与候选链', () => {
  const nodes = normalizeNodes([ENTRY, RELAY, EXIT])
  const { chains, rejections } = buildChains(nodes)
  assert.ok(chains.length >= 2)
  assert.ok(chains.every((chain) => chain.score.score >= 0 && chain.score.score <= 100))
  assert.equal(Array.isArray(rejections), true)
})

test('nodesFromProxyPool 接受直连 profile 并跳过 mihomo/不完整项', () => {
  const { nodes, skipped } = nodesFromProxyPool([
    { name: 'a', protocol: 'socks5', host: '1.1.1.1', port: 1080 },
    { name: 'b', kind: 'mihomo', protocol: 'socks5', host: '2.2.2.2', port: 1080 },
    { name: 'c', protocol: 'http' },
    null,
  ])
  assert.equal(nodes.length, 1)
  assert.equal(nodes[0].id, 'a')
  assert.equal(skipped.length, 3)
  assert.ok(skipped.some((item) => item.reason === 'mihomo-profile-not-direct'))
  assert.ok(skipped.some((item) => item.reason === 'incomplete-profile'))
  assert.ok(skipped.some((item) => item.reason === 'invalid-profile'))
})
