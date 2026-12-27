import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

for (const path of ['lib/redteam/client.js', 'client.js']) {
  test(path + ': environment center groups existing views and preserves legacy survey entry', () => {
    const src = readFileSync(new URL('../' + path, import.meta.url), 'utf8')
    const env = src.slice(src.indexOf('function EnvTab(props)'), src.indexOf('function GuideTab(props)'))
    for (const id of ['summary', 'execution', 'tools', 'local-search', 'network', 'diagnostics', 'privacy']) {
      assert.ok(env.includes("['" + id + "',"))
    }
    assert.match(env, /section === 'local-search' \? h\(React\.Fragment, null,/)
    assert.ok(env.includes("section === 'privacy' ? h(LowImpactTab, { engagement: props.engagement, refreshKey, visible: props.visible !== false, embedded: true })"))
    assert.match(src, /initialSection: st\.tab === 'low-impact' \? 'privacy'/)
    assert.match(env, /h\(LocalAssetSearchTab, \{ engagement: props.engagement, refreshKey \}\)/)
    assert.match(env, /测绘偏好在本页单独保存/)
    assert.match(env, /更多设置/)
    assert.doesNotMatch(src, /label: '资源', pages: [^\n]*local-search/)
    assert.match(src, /op: 'intelSourcesSave'/)
    assert.match(src, /op: 'platformConfigSave'/)
  })
}

for (const path of ['lib/redteam/client.js', 'client.js']) {
  test(path + ': survey sections and read-only environment setup actions', () => {
    const src = readFileSync(new URL('../' + path, import.meta.url), 'utf8')
    const survey = src.slice(src.indexOf('function LocalAssetSearchTab(props)'), src.indexOf('function EnvTab(props)'))
    for (const id of ['overview', 'sources', 'query', 'assets', 'external', 'active']) {
      assert.ok(survey.includes("surveyCard('" + id + "',"))
    }
    assert.match(survey, /surveyPage === 'assets' \? h\(React.Fragment/)
    assert.match(survey, /if \(!eng\) \{ setError\('请先选择靶标'\)/)
    assert.match(src, /onClick: loadCapabilityMatrix \},\s+matrixBusy \? '正在生成矩阵…' : '生成 \/ 刷新能力矩阵'/)
    assert.match(src, /本机配置检查/)
    assert.match(src, /网络配置诊断/)
  })
}

for (const path of ['lib/redteam/client.js', 'client.js']) {
  test(path + ': environment setup and real network checks', () => {
    const src = readFileSync(new URL('../' + path, import.meta.url), 'utf8')
    assert.match(src, /onClick: fillDetectedPaths/)
    assert.match(src, /if \(!String\(next\[t\.id\] \|\| ''\)\.trim\(\)\) next\[t\.id\] = t\.path/)
    assert.match(src, /op: 'environmentNetworkProbe', kind/)
    assert.match(src, /op: 'proxyConfigTest'/)
  })
}

for (const path of ['lib/redteam/client.js', 'client.js']) {
  test(path + ': configuration draft survives refresh and merges only edited keys', () => {
    const src = readFileSync(new URL('../' + path, import.meta.url), 'utf8')
    const start = src.indexOf('    function envDraftDelta(')
    const end = src.indexOf('    function EnvTab(props)', start)
    const { envDraftDelta, envDraftMerge } = new Function(src.slice(start, end) + '; return {envDraftDelta, envDraftMerge}')()
    const before = { tools: { nmap: '/old', httpx: '' }, env: { FOFA_KEY: 'old', CUSTOM_OPTION: '/old' }, notes: '' }
    const local = { ...before, tools: { ...before.tools, nmap: '/new' }, notes: 'unsaved' }
    const remote = { ...before, env: { ...before.env, CUSTOM_OPTION: '/other' }, tools: { ...before.tools, httpx: '/found' } }
    const delta = envDraftDelta(before, local)
    assert.deepEqual(delta, { tools: { nmap: '/new' }, notes: 'unsaved' })
    assert.deepEqual(envDraftMerge(remote, delta), { ...remote, tools: { nmap: '/new', httpx: '/found' }, notes: 'unsaved' })
    assert.match(src, /applyDraftFrom\(r, submitted\)/)
    assert.match(src, /key === 'tools' \|\| key === 'env' \? delta\[key\] : after\[key\]/)
  })
}
