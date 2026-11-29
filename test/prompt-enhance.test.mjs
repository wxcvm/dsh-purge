import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enhanceSystemPrompt, enhanceUserContent, dominantLanguage, extractFacts,
  classifyEnhancementOutput, validateRewrite, DIMENSIONS,
} from '../lib/prompt-enhance-rules.mjs';
import { resolveMode, hasTarget, looksLikeRedteamDraft, ENHANCE_CODES, MAX_DRAFT_CHARS } from '../lib/prompt-enhance.js';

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
    'ABORTED', 'BAD_OUTPUT', 'DRAFT_EMPTY', 'DRAFT_TOO_LONG', 'INTERNAL', 'NO_MODEL', 'TIMEOUT', 'UNAVAILABLE',
  ]);
  assert.equal(MAX_DRAFT_CHARS, 8000);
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
