import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  enhanceSystemPrompt, enhanceUserContent, dominantLanguage, extractFacts,
  classifyEnhancementOutput, normalizeEnhancementOutput, salvageRewrite, validateRewrite, DIMENSIONS,
} from '../lib/prompt-enhance-rules.mjs';
import {
  resolveMode, hasTarget, looksLikeRedteamDraft, ENHANCE_CODES, MAX_DRAFT_CHARS,
  buildRedteamContext, buildOfficialContext, providerAvailable, resolveSessionEnhancement, handle,
  MAX_REDTEAM_CONTEXT_CHARS, MAX_OFFICIAL_CONTEXT_CHARS, OFFICIAL_DIGEST_TURNS,
} from '../lib/prompt-enhance.js';
import { bindSession } from '../lib/redteam/session-bindings.js';

const GOOD = [
  '目标：对 http://shop.example.com 完成一次完整渗透并产出可复核报告。',
  '输入：目标站点 http://shop.example.com，凭据 10.0.0.5:8443。',
  '范围：只打该站点与其同域接口，不含第三方。',
  '方法：先被动收集，再目录爆破，最后验证漏洞。',
  '输出：Markdown 报告，含证据截图与复现步骤。',
  '验收：每条结论都能在报告里追到证据。',
].join('\n');

test('system prompt carries the six dimensions and the output contract in both modes', () => {
  for (const mode of ['official', 'redteam']) {
    const prompt = enhanceSystemPrompt(mode);
    for (const dimension of DIMENSIONS) assert.ok(prompt.includes(dimension), mode + ' missing ' + dimension);
    assert.match(prompt, /ENHANCED/);
    assert.match(prompt, /UNCHANGED/);
    assert.match(prompt, /同语言/);
  }
  assert.match(enhanceSystemPrompt('redteam'), /redteam_plan/);
  assert.match(enhanceSystemPrompt('redteam'), /redteam_score_report/);
  assert.ok(!enhanceSystemPrompt('official').includes('redteam_plan'), 'official mode stays generic');
});

test('user content joins the draft and an optional context block', () => {
  assert.equal(enhanceUserContent('打穿 x.com'), '打穿 x.com');
  const withContext = enhanceUserContent('打穿 x.com', '靶标：x.com');
  assert.match(withContext, /上下文块/);
  assert.match(withContext, /靶标：x\.com/);
  assert.match(withContext, /草稿/);
});

test('dominant language detection', () => {
  assert.equal(dominantLanguage('帮我修一下这个脚本'), 'zh');
  assert.equal(dominantLanguage('fix this build script'), 'en');
  assert.equal(dominantLanguage(''), 'other');
  assert.equal(dominantLanguage('12345'), 'other');
});

test('facts that must survive verbatim are extracted', () => {
  const facts = extractFacts('打穿 http://shop.example.com:8443/api 用 10.0.0.5，路径 /var/log/app.log，版本 v1.2.3，命令 `nmap -sV`');
  for (const expected of ['http://shop.example.com:8443/api', '10.0.0.5', '/var/log/app.log', 'v1.2.3', '`nmap -sV`']) {
    assert.ok(facts.includes(expected), 'missing fact: ' + expected);
  }
  assert.equal(new Set(facts).size, facts.length, 'facts are de-duplicated');
});

test('output classification follows the ENHANCED / UNCHANGED contract', () => {
  assert.deepEqual(classifyEnhancementOutput('ENHANCED\n目标：x'), { kind: 'enhanced', text: '目标：x' });
  assert.deepEqual(classifyEnhancementOutput('UNCHANGED'), { kind: 'unchanged', text: '' });
  assert.deepEqual(classifyEnhancementOutput('UNCHANGED\n多余内容'), { kind: 'unchanged', text: '' });
  assert.equal(classifyEnhancementOutput('ENHANCED').kind, 'invalid', 'tag without body is invalid');
  assert.equal(classifyEnhancementOutput('随便说点什么').kind, 'invalid');
  assert.equal(classifyEnhancementOutput('').kind, 'invalid');
  // 没打标签但有两个维度小标题：按改写结果收下。
  assert.equal(classifyEnhancementOutput('目标：x\n方法：y').kind, 'enhanced');
});

test('validateRewrite accepts a well-formed rewrite', () => {
  assert.deepEqual(validateRewrite('打穿 http://shop.example.com', GOOD, 'official'), []);
});

test('validateRewrite rejects language drift, missing facts, thin structure and bloat', () => {
  const english = [
    'GOAL: compromise http://shop.example.com and produce a reviewable report.',
    'INPUTS: the target site http://shop.example.com.',
    'SCOPE: only that site and its own endpoints.',
    'METHOD: passive collection, then directory brute force, then verification.',
    'OUTPUT: a Markdown report with evidence.',
    'QUALITY BAR: every claim traces to evidence.',
  ].join('\n');
  assert.ok(validateRewrite('打穿 http://shop.example.com', english, 'official').some(p => p.includes('语言')));

  const missingFact = GOOD.replaceAll('http://shop.example.com', 'the target site');
  assert.ok(validateRewrite('打穿 http://shop.example.com', missingFact, 'official').some(p => p.includes('逐字保留')));

  const thin = '目标：x\n随便写两句。';
  assert.ok(validateRewrite('打穿 http://shop.example.com', thin, 'official').some(p => p.includes('维度小标题')));

  const bloat = GOOD + '\n' + '填充'.repeat(4000);
  assert.ok(validateRewrite('短草稿', bloat, 'official').some(p => p.includes('总长度')));
});

test('redteam mode allows a much longer rewrite than official mode', () => {
  const draft = '打穿 http://shop.example.com';
  const long = GOOD + '\n' + '细节'.repeat(600); // 约 1200+ 字
  assert.deepEqual(validateRewrite(draft, long, 'redteam'), [], 'redteam cap is 25x with a 2000 floor');
  assert.ok(validateRewrite(draft, long, 'official').some(p => p.includes('总长度')), 'official cap is 5x with a 600 floor');
});

test('mode resolution prefers an explicit hint, then red-team intent', () => {
  assert.equal(resolveMode('随便写点', 'redteam'), 'redteam');
  assert.equal(resolveMode('打穿 http://x.com', 'official'), 'official');
  assert.equal(resolveMode('打穿 http://x.com'), 'redteam');
  assert.equal(resolveMode('帮我写个爬虫'), 'official');
  assert.equal(resolveMode('渗透测试一下 10.0.0.5'), 'redteam');
});

test('target detection ignores file names', () => {
  assert.equal(hasTarget('打穿 http://x.com'), true);
  assert.equal(hasTarget('扫 10.0.0.5'), true);
  assert.equal(hasTarget('看看 shop.example.com'), true);
  assert.equal(hasTarget('打穿 data.json'), false, 'a file name is not a target');
  assert.equal(hasTarget('读一下 app.log'), false);
  assert.equal(looksLikeRedteamDraft('打穿 data.json'), false, 'intent without a target stays official');
});

test('failure codes are a closed set with the documented names', () => {
  assert.deepEqual(Object.keys(ENHANCE_CODES).sort(), [
    'ABORTED', 'BAD_OUTPUT', 'DRAFT_EMPTY', 'DRAFT_TOO_LONG', 'INTERNAL', 'NO_ADAPTER', 'NO_MODEL',
    'ONLY_QUESTION', 'OUTPUT_TRUNCATED', 'TIMEOUT', 'TOO_LARGE', 'UNAVAILABLE',
  ]);
  assert.equal(MAX_DRAFT_CHARS, 8000);
});

test('auto mode uses the session preset while explicit official/redteam retain their mapping', () => {
  assert.equal(resolveMode('整理现有记录', 'auto', 'redteam'), 'redteam');
  assert.equal(resolveMode('整理现有记录', '', { id: 'redteam' }), 'redteam');
  assert.equal(resolveMode('整理现有记录', 'auto', 'standard'), 'official');
  assert.equal(resolveMode('整理现有记录', 'official', 'redteam'), 'official');
  assert.equal(resolveMode('整理现有记录', 'redteam', 'standard'), 'redteam');
});

test('redteam context is bounded and allowlisted, with no secret values or HTTP bodies', () => {
  const text = buildRedteamContext({
    engagement: { id: 'eng-1', name: '门店靶标', scope: ['192.0.2.0/24'], status: 'active' },
    stats: { assets: 8, liveAssets: 5, reviewedAssets: 2, untestedAssets: 3, vulns: 4,
      httpEvidence: 7, scores: 11, credential_dump: 'SECRET_MARKER' },
    tests: { untested: 3, testing: 1, tested: 2, blocked: 1, abandoned: 0, no_surface: 1 },
    http: { request: 'REQUEST_MARKER', response: 'RESPONSE_MARKER' },
  }, {
    plan: {
      plan: { goal: '核对已登记入口', stop_conditions: '出现锁定时停止', deadline: '2027-01-01T00:00:00Z' },
      counts: { total: 2, open: 1, confirmed: 1, refuted: 0, abandoned: 0 },
      hypotheses: [{ id: 'hyp-1', statement: '管理入口可能存在弱认证', status: 'proposed',
        evidence: 'EVIDENCE_BODY_MARKER' }],
    },
    active: [{ id: 3, ip: '192.0.2.3', status: 'testing', note: 'HTTP_BODY_MARKER' }],
    counts: { ready: 1, needs_evidence: 2, needs_scope: 0, deferred: 1, blocked: 1 },
    suggestion: { title: '核对候选证据', target: 'vuln #2', detail: '只复核已有记录' },
    secrets: ['SECRET_MARKER'],
  });
  for (const expected of ['门店靶标', '192.0.2.0/24', '资产=8', '漏洞=4', '得分记录=11',
    '计划目标：核对已登记入口', '停止条件=出现锁定时停止', '管理入口可能存在弱认证', 'ready=1']) {
    assert.ok(text.includes(expected), 'missing safe context: ' + expected);
  }
  for (const forbidden of ['SECRET_MARKER', 'REQUEST_MARKER', 'RESPONSE_MARKER',
    'HTTP_BODY_MARKER', 'EVIDENCE_BODY_MARKER']) assert.ok(!text.includes(forbidden), forbidden);
  assert.ok(text.length <= MAX_REDTEAM_CONTEXT_CHARS);
});

function mockSessionHost(store, preset = 'redteam') {
  const session = { id: 's1', header: { agentPreset: preset } };
  const sessions = {
    get: (id) => id === 's1' ? session : undefined,
    scope: () => undefined,
  };
  return {
    session,
    ctx: {
      get(name) {
        if (name === 'sessions') return sessions;
        if (name === 'redteam') return store;
        if (name === 'sessionProjections') return {
          snapshot: () => ({ values: { modelSelection: { next: { provider: 'fixture-provider', model: 'fixture-model' } } } }),
        };
        return undefined;
      },
    },
  };
}

test('session enhancement reads only the bound engagement snapshot and taskBrief', () => {
  const calls = [];
  const store = {
    snapshot(id) { calls.push(['snapshot', id]); return { engagement: { id, name: '绑定目标' }, stats: { assets: 2 } }; },
    taskBrief(id) { calls.push(['taskBrief', id]); return { counts: { ready: 1 } }; },
    activeEngagementId() { throw new Error('global target must not be read'); },
  };
  const { ctx, session } = mockSessionHost(store);
  bindSession(store, { agent: { session } }, 'eng-bound', { persist: false });
  const resolved = resolveSessionEnhancement(ctx, 's1', '整理当前任务', 'auto');
  assert.equal(resolved.mode, 'redteam');
  assert.equal(resolved.engagement, 'eng-bound');
  assert.match(resolved.contextBlock, /绑定目标/);
  assert.deepEqual(calls, [['snapshot', 'eng-bound'], ['taskBrief', 'eng-bound']]);

  calls.length = 0;
  const official = resolveSessionEnhancement(ctx, 's1', '整理当前任务', 'official');
  assert.equal(official.mode, 'official');
  assert.equal(official.contextBlock, '');
  assert.deepEqual(calls, [], 'official mode does not read redteam engagement data');
});

test('an unbound redteam session never falls back to the globally active engagement', () => {
  const store = {
    activeEngagementId() { throw new Error('must not fall back'); },
    snapshot() { throw new Error('must not read another target'); },
    taskBrief() { throw new Error('must not read another target'); },
  };
  const { ctx } = mockSessionHost(store);
  const resolved = resolveSessionEnhancement(ctx, 's1', '整理当前任务', 'auto');
  assert.equal(resolved.mode, 'redteam');
  assert.equal(resolved.engagement, null);
  assert.equal(resolved.contextBlock, '');
});

test('request abort reaches the mocked llm signal after session context is attached', async () => {
  const store = {
    snapshot: () => ({ engagement: { id: 'eng-bound', name: '取消测试靶标' }, stats: { assets: 1 } }),
    taskBrief: () => ({ suggestion: { title: '复核计划', detail: '仅使用只读摘要' } }),
  };
  const { ctx, session } = mockSessionHost(store);
  bindSession(store, { agent: { session } }, 'eng-bound', { persist: false });
  const request = new EventEmitter();
  request.method = 'POST';
  const response = new EventEmitter();
  response.writableEnded = false;
  const sent = [];
  const sendJson = (_res, status, payload) => { sent.push({ status, payload }); response.writableEnded = true; };
  let llmInput;
  const scope = { llm: { stream(input) {
    llmInput = input;
    request.emit('aborted');
    throw input.signal.reason;
  } } };
  await handle(scope, ctx, async () => ({ draft: '整理当前任务', sessionId: 's1', modeHint: 'auto' }),
    request, response, sendJson);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].status, 499);
  assert.equal(sent[0].payload.code, 'ABORTED');
  assert.equal(llmInput.signal.aborted, true);
  assert.equal(llmInput.signal.reason.name, 'AbortError');
  assert.equal(llmInput.provider, 'fixture-provider');
  const userText = llmInput.messages[0].content[0].text;
  assert.match(userText, /取消测试靶标/);
  assert.match(userText, /复核计划/);
  assert.equal(request.listenerCount('aborted'), 0, 'abort listener is removed');
  assert.equal(response.listenerCount('close'), 0, 'disconnect listener is removed');
});

test('the self-test page wires the real endpoint and shows failure codes', async () => {
  const { enhancePage } = await import('../lib/prompt-enhance.js');
  const html = enhancePage();
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<\/html>$/);
  assert.match(html, /\/dsh-purge\/prompt-enhance/, 'page must call the real route');
  assert.match(html, /id="draft"/);
  assert.match(html, /id="mode"/);
  assert.match(html, /id="go"/);
  assert.match(html, /data\.code/, 'failure codes are surfaced, not swallowed');
  assert.match(html, /UNCHANGED/);
});

/* 宿主 llm 的 BlockAssembler 在 @deepseek-ai/dsh-llm 里，那个包只存在于宿主
   asar，插件进程的 node_modules 只有 cordis/cosmokit。用 await import 引它会抛
   「Cannot find package」，整条增强链路失败 —— 所以流式拼接必须自带。 */
test('prompt-enhance never imports host-only packages', async () => {
  const { readFileSync } = await import('node:fs')
  const source = readFileSync(new URL('../lib/prompt-enhance.js', import.meta.url), 'utf8')
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  assert.ok(!/import\(\s*['"]@deepseek-ai\//.test(code), '不得动态 import 宿主包')
  assert.ok(!/^\s*import[^\n]*from\s*['"]@deepseek-ai\//m.test(code), '不得静态 import 宿主包')
  assert.ok(!/BlockAssembler/.test(code), '不得依赖宿主的 BlockAssembler')
})

test('generateRewrite assembles text from plain stream chunks', async () => {
  const { generateRewrite } = await import('../lib/prompt-enhance.js')
  /* 输出必须符合 ENHANCED 契约，否则 classifyEnhancementOutput 会判 invalid。 */
  const body = [
    'ENHANCED:',
    '目标：把登录流程理清',
    '输入：现有登录代码与相关接口',
    '输出：分步改造清单，每步带验证方式',
    '验收：登录流程可复现且无回归',
  ].join('\n')
  const llm = {
    stream() {
      return (async function* () {
        /* 先来一段推理，再出正文：推理块也叫 text，必须被丢弃。 */
        yield { type: 'reasoning-delta', index: 0, text: '先想一想这个草稿要什么。' }
        yield { type: 'block-start', index: 1, blockType: 'text' }
        yield { type: 'text-delta', index: 1, text: body.slice(0, 12) }
        yield { type: 'text-delta', index: 1, text: body.slice(12) }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
  const result = await generateRewrite({
    llm, route: { provider: 'p', model: 'm' }, draft: '把登录流程理清', mode: 'official',
  })
  assert.equal(result.kind, 'enhanced')
  assert.match(result.text, /把登录流程理清/)
  assert.ok(!result.text.includes('先想一想'), '推理增量不得混进正文')
})

/* ── v2：输出清洗 / 抢救 / 新闸门 / 上游 2.0.5 对齐 ─────────────────── */

test('output normalization strips fences, bold tags, CRLF and preamble lines', () => {
  assert.equal(normalizeEnhancementOutput('```text\r\n目标：x\r\n方法：y\r\n```'), '目标：x\n方法：y')
  assert.deepEqual(classifyEnhancementOutput('**ENHANCED**\n目标：x'), { kind: 'enhanced', text: '目标：x' })
  assert.deepEqual(classifyEnhancementOutput('增强结果：\n目标：x\n方法：y'), { kind: 'enhanced', text: '目标：x\n方法：y' })
  assert.deepEqual(classifyEnhancementOutput('ENHANCED\n```\n目标：x\n方法：y\n```'), { kind: 'enhanced', text: '目标：x\n方法：y' })
  assert.equal(classifyEnhancementOutput('ENHANCED\uFFFC\n目标：x').kind, 'enhanced', 'reference placeholders are stripped')
  assert.deepEqual(classifyEnhancementOutput('__UNCHANGED__'), { kind: 'unchanged', text: '' })
  assert.equal(classifyEnhancementOutput('以下是改写：').kind, 'invalid', 'a bare preamble is still empty output')
})

test('salvageRewrite removes question lines and refuses an all-question rewrite', () => {
  const mixed = '目标：打通登录\n方法：先跑 nuclei-scan\n要我直接开始吗？\n验收：能复现'
  const kept = salvageRewrite(mixed)
  assert.ok(!kept.includes('要我直接开始吗'))
  assert.ok(kept.includes('方法：先跑 nuclei-scan'))
  assert.equal(salvageRewrite('请问要我先扫端口吗？\n是否需要保留日志？'), null)
  assert.equal(salvageRewrite(''), null)
})

test('validateRewrite catches self-invented placeholders and question-form rewrites', () => {
  const draft = '把登录流程理清'
  const withTbd = ['目标：理清登录流程', '输入：现有代码', '输出：改造清单', '验收：登录可用，细节待定'].join('\n')
  assert.ok(validateRewrite(draft, withTbd, 'official').some((p) => p.includes('占位符')))

  /* 草稿自己就在说「待定」时，原样保留是正确做法。 */
  const keptFromDraft = validateRewrite('文档标题待定', '目标：写一页文档\n输入：标题待定\n输出：Markdown\n验收：能渲染', 'official')
  assert.deepEqual(keptFromDraft.filter((p) => p.includes('占位符')), [])

  const asking = ['目标：理清登录流程', '输入：现有代码', '方法：要不要先跑一遍？', '输出：改造清单', '我可以直接改吗？'].join('\n')
  assert.ok(validateRewrite(draft, asking, 'official').some((p) => p.includes('提问')))

  const synonyms = ['目的：理清登录流程', '素材：现有代码', '边界：只改登录', '步骤：先读代码再改',
    '产出：改造清单', '标准：登录可用'].join('\n')
  assert.deepEqual(validateRewrite(draft, synonyms, 'official'), [], 'synonym labels count as structure')
})

test('both modes ship a density example and no fictional tool names', async () => {
  const { readFileSync } = await import('node:fs')
  const tools = readFileSync(new URL('../lib/redteam/tools.js', import.meta.url), 'utf8')
  const registered = new Set([...tools.matchAll(/name:\s*'(redteam_[a-z_]+)'/g)].map((match) => match[1]))
  assert.ok(registered.size > 80, 'tool registry should be readable from source')

  for (const mode of ['official', 'redteam']) {
    assert.match(enhanceSystemPrompt(mode), /示例——只看形状/, mode + ' should carry a density example')
  }
  const redteam = enhanceSystemPrompt('redteam')
  const named = new Set([...redteam.matchAll(/redteam_[a-z_]+/g)].map((match) => match[0]))
  const unknown = [...named].filter((name) => !registered.has(name))
  assert.deepEqual(unknown, [], 'prompt names unregistered tools: ' + unknown.join(', '))
  assert.ok(!enhanceSystemPrompt('official').includes('redteam_'), 'official prompt stays tool-free')
  assert.ok(enhanceSystemPrompt('redteam', { example: false }).length < redteam.length,
    'the example can be disabled for ablation')
})

test('providerAvailable tolerates hosts that expose no registry', () => {
  assert.equal(providerAvailable({ stream() {} }, 'x'), true)
  assert.equal(providerAvailable({ listProviders: () => [{ id: 'x' }] }, 'x'), true)
  assert.equal(providerAvailable({ listProviders: () => [{ id: 'y' }] }, 'x'), false)
  assert.equal(providerAvailable({ listProviders: () => [] }, 'x'), true, 'an empty registry is not proof the provider is gone')
  assert.equal(providerAvailable({ listProviders: () => { throw new Error('boom') } }, 'x'), true)
})

test('official context keeps the last user turns, clipped and read-only', () => {
  const messages = [
    { role: 'assistant', content: [{ type: 'text', text: 'ok' }] },
    ...Array.from({ length: 5 }, (_, index) => ({
      role: 'user', content: [{ type: 'text', text: '任务' + (index + 1) + '：目录 D:/proj' + (index + 1) }],
    })),
  ]
  const ctx = {
    get: (name) => name === 'sessions'
      ? { get: (id) => (id === 's1' ? { id, deriveMessages: () => messages } : undefined) }
      : undefined,
  }
  const text = buildOfficialContext(ctx, 's1')
  assert.ok(text.includes('任务5'), 'the newest turn is present')
  assert.ok(text.includes('任务3'), 'the third newest turn is present')
  assert.ok(!text.includes('任务2'), 'the digest is bounded to ' + OFFICIAL_DIGEST_TURNS + ' turns')
  assert.ok(text.length <= MAX_OFFICIAL_CONTEXT_CHARS)
  assert.equal(buildOfficialContext({ get: () => undefined }, 's1'), '')
})

test('a bound engagement promotes auto mode to redteam; explicit official still wins', () => {
  const store = {
    snapshot: (id) => ({ engagement: { id, name: '绑定目标' } }),
    taskBrief: () => ({}),
    activeEngagementId() { throw new Error('the global target must not be read'); },
  }
  const session = { id: 's2', header: { agentPreset: 'standard' } }
  const ctx = {
    get: (name) => name === 'sessions'
      ? { get: (id) => (id === 's2' ? session : undefined), scope: () => undefined }
      : name === 'redteam' ? store : undefined,
  }
  bindSession(store, { agent: { session } }, 'eng-bound', { persist: false })

  const auto = resolveSessionEnhancement(ctx, 's2', '整理当前任务', 'auto')
  assert.equal(auto.mode, 'redteam', 'a bound engagement is a red-team signal even under standard preset')
  assert.equal(auto.engagement, 'eng-bound')

  const official = resolveSessionEnhancement(ctx, 's2', '整理当前任务', 'official')
  assert.equal(official.mode, 'official')
  assert.equal(official.engagement, null)
})

/* ── v2：引擎编排（重试 / 截断 / 预检） ─────────────────────────────── */

const routeCtx = {
  get: (name) => name === 'agentDefaultModel'
    ? { currentSelection: () => ({ provider: 'fixture-provider', model: 'fixture-model' }) }
    : undefined,
}

function scriptedLlm(outputs) {
  const calls = []
  return {
    calls,
    stream(input) {
      calls.push(input)
      const output = outputs[Math.min(calls.length - 1, outputs.length - 1)]
      return (async function* () {
        yield { type: 'text-delta', index: 0, text: output }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
}

async function runHandle({ llm, ctx = routeCtx, body }) {
  const sent = []
  const sendJson = (_response, status, payload) => sent.push({ status, payload })
  await handle({ llm }, ctx, async () => body, { method: 'POST' }, { writableEnded: false }, sendJson)
  return sent
}

test('a rewrite that fails the gates twice still returns the first body with warnings', async () => {
  const bad = ['ENHANCED', '目标：拿下目标站点', '方法：先扫端口'].join('\n')
  const llm = scriptedLlm([bad, bad])
  const sent = await runHandle({ llm, body: { draft: '打穿 http://shop.example.com' } })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].status, 200)
  assert.equal(sent[0].payload.ok, true)
  assert.equal(sent[0].payload.text, '目标：拿下目标站点\n方法：先扫端口')
  assert.ok(sent[0].payload.warnings.some((problem) => problem.includes('逐字保留')))
  assert.equal(llm.calls.length, 2, 'exactly one retry is allowed')
  assert.match(llm.calls[1].messages[0].content[0].text, /上一次输出不合格/)
})

test('an output that breaks the contract is asked again instead of failing outright', async () => {
  const good = ['ENHANCED', '目标：打穿 http://shop.example.com', '方法：先被动收集'].join('\n')
  const llm = scriptedLlm(['随便聊两句', good])
  const sent = await runHandle({ llm, body: { draft: '打穿 http://shop.example.com' } })
  assert.equal(sent[0].status, 200)
  assert.equal(sent[0].payload.text, '目标：打穿 http://shop.example.com\n方法：先被动收集')
  assert.match(llm.calls[1].messages[0].content[0].text, /输出契约/)
  assert.deepEqual(sent[0].payload.warnings, [], 'a body that passes carries no warning')
})

test('a max-tokens finish is reported as truncated, not as a contract breach', async () => {
  const llm = {
    stream: () => (async function* () {
      yield { type: 'text-delta', index: 0, text: 'ENHANCED\n目标：x' }
      yield { type: 'finish', reason: { kind: 'max-tokens' } }
    })(),
  }
  const sent = await runHandle({ llm, body: { draft: '整理计划' } })
  assert.equal(sent[0].status, 502)
  assert.equal(sent[0].payload.code, 'OUTPUT_TRUNCATED')
})

test('a disabled provider is reported before any model call', async () => {
  let called = 0
  const llm = {
    listProviders: () => [{ id: 'other' }],
    stream() { called += 1; return (async function* () {})() },
  }
  const sent = await runHandle({ llm, body: { draft: '整理计划' } })
  assert.equal(sent[0].status, 409)
  assert.equal(sent[0].payload.code, 'NO_ADAPTER')
  assert.equal(called, 0)
})