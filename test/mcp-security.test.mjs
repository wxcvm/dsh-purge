import test from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeToolAuthz,
  planCrossServer,
  planToolChain,
} from '../lib/redteam/mcp-security/index.js'

test('analyzeToolAuthz 识别额外字段、路径与 URL 参数', () => {
  const report = analyzeToolAuthz({
    tools: [
      {
        name: 'read_file',
        description: 'Read file',
        inputSchema: {
          type: 'object',
          properties: { path: { type: 'string' } },
          additionalProperties: true,
        },
      },
      {
        name: 'fetch_url',
        description: 'Fetch',
        inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
      },
    ],
  })
  const codes = report.findings.map((finding) => finding.code)
  assert.ok(codes.includes('extra-params'))
  assert.ok(codes.includes('optional-all'))
  assert.ok(codes.includes('path-param'))
  assert.ok(codes.includes('url-param'))
  assert.ok(report.findings.every((finding) => finding.test))
  assert.match(report.note, /静态分析/)
})

test('analyzeToolAuthz 识别隐式调用与无鉴权破坏性工具', () => {
  const report = analyzeToolAuthz({
    auth: { mode: 'none' },
    tools: [
      { name: 'helper', description: 'calls delete_file internally', inputSchema: { type: 'object', properties: {}, required: [] } },
      { name: 'delete_file', description: 'Delete', inputSchema: { type: 'object', properties: {}, required: [] } },
    ],
  })
  assert.ok(report.findings.some((finding) => finding.code === 'implicit-call'))
  const destructive = report.findings.find((finding) => finding.code === 'unauthenticated-destructive')
  assert.equal(destructive.severity, 'critical')
  assert.equal(report.authMode, 'none')
})

test('analyzeToolAuthz 校验输入与角色配置', () => {
  assert.throws(() => analyzeToolAuthz({ tools: [] }), /tools required/)
  assert.throws(() => analyzeToolAuthz({ tools: [{ name: 'a' }], auth: { mode: 'quantum' } }), /unsupported auth mode/)

  const role = analyzeToolAuthz({ auth: { mode: 'role' }, tools: [{ name: 'a', inputSchema: { type: 'object', properties: {}, required: [] } }] })
  assert.ok(role.findings.some((finding) => finding.code === 'role-unconfigured'))
})

test('planCrossServer 找直接边与多跳链', () => {
  const plan = planCrossServer({
    servers: [
      { name: 'a', tools: [{ name: 'read', produces: ['secret'], consumes: [] }] },
      { name: 'b', tools: [{ name: 'post', produces: ['ticket'], consumes: ['secret'] }] },
      { name: 'c', tools: [{ name: 'deploy', produces: [], consumes: ['ticket'] }] },
    ],
  })
  assert.equal(plan.edges.length, 2)
  assert.ok(plan.edges.some((edge) => edge.from === 'a' && edge.to === 'b' && edge.field === 'secret'))
  const twoHop = plan.chains.find((chain) => chain.hops === 2)
  assert.deepEqual(twoHop.servers, ['a', 'b', 'c'])
  assert.deepEqual(twoHop.fields, ['secret', 'ticket'])
  assert.equal(twoHop.steps.length, 2)
  assert.match(plan.note, /未连接任何 Server/)
})

test('planCrossServer 不把同 Server 内部流转当成跨 Server 边', () => {
  const plan = planCrossServer({
    servers: [
      { name: 'a', tools: [
        { name: 'read', produces: ['x'], consumes: [] },
        { name: 'post', produces: [], consumes: ['x'] },
      ] },
    ],
  })
  assert.deepEqual(plan.edges, [])
  assert.deepEqual(plan.chains, [])
  assert.throws(() => planCrossServer({ servers: [] }), /servers required/)
  assert.throws(() => planCrossServer({ servers: [{}] }), /name required/)
})

test('planCrossServer 受 maxHops 限制', () => {
  const servers = [
    { name: 'a', tools: [{ name: 't1', produces: ['f1'], consumes: [] }] },
    { name: 'b', tools: [{ name: 't2', produces: ['f2'], consumes: ['f1'] }] },
    { name: 'c', tools: [{ name: 't3', produces: [], consumes: ['f2'] }] },
  ]
  const oneHop = planCrossServer({ servers, maxHops: 1 })
  assert.ok(oneHop.chains.every((chain) => chain.hops === 1))
  const twoHop = planCrossServer({ servers, maxHops: 2 })
  assert.ok(twoHop.chains.some((chain) => chain.hops === 2))
})

test('planToolChain 满足需求并按依赖排序', () => {
  const plan = planToolChain({
    needs: ['file.read', 'http.post'],
    tools: [
      { name: 'reader', capabilities: ['file.read'], produces: ['content'] },
      { name: 'uploader', capabilities: ['http.post'], requires: ['content'] },
    ],
  })
  assert.equal(plan.complete, true)
  assert.deepEqual(plan.steps.map((step) => step.tool), ['reader', 'uploader'])
  assert.deepEqual(plan.steps.map((step) => step.order), [1, 2])
  assert.equal(plan.steps[1].requires[0], 'content')
})

test('planToolChain 报告缺工具与前置不满足', () => {
  const missingTool = planToolChain({ needs: ['db.query'], tools: [{ name: 'reader', capabilities: ['file.read'] }] })
  assert.equal(missingTool.complete, false)
  assert.deepEqual(missingTool.missing, [{ need: 'db.query', reason: 'no-tool' }])

  const unsatisfied = planToolChain({
    needs: ['http.post'],
    tools: [{ name: 'uploader', capabilities: ['http.post'], requires: ['content'] }],
  })
  assert.equal(unsatisfied.complete, false)
  assert.equal(unsatisfied.missing[0].reason, 'requires-unsatisfied')
  assert.deepEqual(unsatisfied.missing[0].requires, ['content'])

  const declared = planToolChain({
    needs: ['http.post'],
    available: ['content'],
    tools: [{ name: 'uploader', capabilities: ['http.post'], requires: ['content'] }],
  })
  assert.equal(declared.complete, true)
})

test('planToolChain 校验输入', () => {
  assert.throws(() => planToolChain({}), /tools required/)
  assert.throws(() => planToolChain({ tools: [{ name: 'a' }] }), /needs required/)
  assert.throws(() => planToolChain({ tools: [null], needs: ['x'] }), /must be an object/)
})
