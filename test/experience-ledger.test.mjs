// 经验库：记「哪条真进了本轮 prompt」，不记「磁盘改过什么」。
// 四条闸的回归：段键换包即换段 / shadowed 必须有证据 / 技能知识只软排序 / 坏文件按无经验处理。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  CHANNELS, LEDGER_VERSION, channelForPatch, channelStats, emptyLedger, flexibleInfluence,
  hostKeyOf, influenceWeight, ledgerOverview, ledgerPath, loadLedger, markShadowed, planApply,
  recordAttempt, recordInfluence, recordRevert, recordRuntimeConfirmation, saveLedger, statusLine,
} from '../lib/experience-ledger.js';

const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dshp-ledger-'));
const T0 = Date.parse('2026-12-06T09:00:00.000Z');

test('通道表：五个通道、先验分三档、原站两条', () => {
  assert.equal(CHANNELS.length, 5);
  const origin = CHANNELS.filter((c) => c.tier === 'origin').map((c) => c.id);
  assert.deepEqual(origin, ['C1-profile', 'C2-anchor']);
  assert.equal(CHANNELS.filter((c) => c.tier === 'shadow').length, 2);
});

test('patch.layer 落到通道：提示词走装配层，代码/工具只能落副本', () => {
  assert.equal(channelForPatch({ layer: '提示词', file: 'agent-instructions' }), 'C1-profile');
  assert.equal(channelForPatch({ layer: '提示词', file: 'preset-minimal' }), 'C2-anchor');
  assert.equal(channelForPatch({ layer: '代码', file: 'agent-loop' }), 'C3-aiBase');
  assert.equal(channelForPatch({ layer: '工具', file: 'tool-pwsh' }), 'C3-aiBase');
  assert.equal(channelForPatch({ shape: 'whatever' }), 'C3-aiBase');
});

test('段键：asar 满形与缺失态、换包即换段', () => {
  const a = hostKeyOf({ surface: 'desktop', version: '1.1.92', asar: { size: 10, mtimeMs: 20 } });
  const b = hostKeyOf({ surface: 'desktop', version: '1.1.92', asar: { size: 11, mtimeMs: 20 } });
  assert.equal(a, 'desktop:1.1.92:10-20');
  assert.notEqual(a, b);
  assert.equal(hostKeyOf({ surface: 'web', version: '1.1.92' }), 'web:1.1.92:noasar');
});

test('坏文件 / 版本不符 / 空文件：一律按没有经验处理，不抛错', () => {
  const h = home();
  assert.deepEqual(loadLedger(h), emptyLedger());
  fs.mkdirSync(path.join(h, 'dsh-purge'), { recursive: true });
  fs.writeFileSync(ledgerPath(h), '{ not json');
  assert.deepEqual(loadLedger(h), emptyLedger());
  fs.writeFileSync(ledgerPath(h), JSON.stringify({ version: 99, hosts: {} }));
  assert.deepEqual(loadLedger(h), emptyLedger());
  fs.writeFileSync(ledgerPath(h), JSON.stringify({ version: LEDGER_VERSION, hosts: [] }));
  assert.deepEqual(loadLedger(h), emptyLedger());
});

test('写盘后读回：原子写不留 tmp、段与 patch 双状态都在', () => {
  const h = home();
  const key = hostKeyOf({ surface: 'desktop', version: '1.1.92', asar: { size: 1, mtimeMs: 2 } });
  const ledger = emptyLedger();
  recordAttempt(ledger, {
    hostKey: key,
    meta: { aiBase: 'D:\\dsh\\resources\\app', surface: 'desktop', version: '1.1.92' },
    channel: 'C3-aiBase',
    rows: [{ id: 95, status: 'applied' }],
    costMs: 8500,
    now: T0,
  });
  saveLedger(h, ledger);
  const files = fs.readdirSync(path.join(h, 'dsh-purge'));
  assert.deepEqual(files, ['experience-ledger.json']);
  const back = loadLedger(h);
  assert.equal(back.hosts[key].patches['95'].disk, 'applied');
  assert.equal(back.hosts[key].patches['95'].runtime, 'unconfirmed');
  assert.equal(back.hosts[key].channels['C3-aiBase'].costMs, 8500);
});

test('通道打分：原站先验压过副本，副本代价高再加一层惩罚', () => {
  const ledger = emptyLedger();
  const key = 'desktop:1.1.92:1-2';
  recordAttempt(ledger, { hostKey: key, channel: 'C3-aiBase', rows: [], now: T0 });
  const stats = channelStats(ledger.hosts[key], T0);
  assert.equal(stats[0].id, 'C2-anchor');
  assert.ok(stats.find((s) => s.id === 'C1-profile').score > stats.find((s) => s.id === 'C3-aiBase').score);
  assert.equal(stats.at(-1).id, 'C3-aiBase');
});

test('shadowed 必须有证据：空证据直接拒，不许无证判死', () => {
  const ledger = emptyLedger();
  const key = 'desktop:1.1.92:1-2';
  recordAttempt(ledger, { hostKey: key, channel: 'C3-aiBase', rows: [{ id: 95, status: 'applied' }], now: T0 });
  assert.throws(() => markShadowed(ledger, { hostKey: key, ids: [95], evidence: '   ' }), /evidence/);
  markShadowed(ledger, { hostKey: key, ids: [95], evidence: '#95 磁盘 applied、本轮 system prompt 仍是原句', now: T0 });
  assert.equal(ledger.hosts[key].patches['95'].runtime, 'shadowed');
});

test('planApply：有证据才跳，stale 只降序不跳过', () => {
  const ledger = emptyLedger();
  const key = 'desktop:1.1.92:1-2';
  const patches = [{ id: 1 }, { id: 95 }, { id: 96 }];
  for (let i = 0; i < 3; i += 1) {
    recordAttempt(ledger, { hostKey: key, channel: 'C3-aiBase', rows: [{ id: 96, status: 'applied' }], now: T0 + i });
  }
  let plan = planApply(ledger, { hostKey: key, patches, now: T0 + 10 });
  assert.deepEqual(plan.skipped, []);
  assert.match(plan.firstLine, /副本照打/);
  assert.equal(plan.stats.find((s) => s.id === 'C3-aiBase').stale, true);

  // 只写断言不会跳打；带实测来源（prompt-diff）才允许跳。
  markShadowed(ledger, { hostKey: key, ids: [95], evidence: 'disk applied / prompt 原句', source: 'prompt-diff', now: T0 + 20 });
  plan = planApply(ledger, { hostKey: key, patches, now: T0 + 30 });
  assert.deepEqual(plan.skipped, ['95']);
  assert.deepEqual(plan.shadowedChannels, ['C3-aiBase']);
  assert.ok(!plan.order.includes('C3-aiBase'));
  assert.match(plan.firstLine, /跳过副本 1 条/);
});

test('运行时确认：命中即 confirmed，通道有效数 +1', () => {
  const ledger = emptyLedger();
  const key = 'desktop:1.1.92:1-2';
  recordRuntimeConfirmation(ledger, { hostKey: key, channel: 'C2-anchor', ids: [1, 2], evidence: '本轮尾部逐字一致', now: T0 });
  assert.equal(ledger.hosts[key].patches['1'].runtime, 'confirmed');
  assert.equal(ledger.hosts[key].channels['C2-anchor'].effective, 1);
  const stats = channelStats(ledger.hosts[key], T0);
  assert.equal(stats[0].id, 'C2-anchor');
});

test('回滚只退磁盘，不刷 tries（否则副本会被自己的回滚打成 stale）', () => {
  const ledger = emptyLedger();
  const key = 'desktop:1.1.92:1-2';
  recordAttempt(ledger, { hostKey: key, channel: 'C3-aiBase', rows: [{ id: 95, status: 'applied' }], now: T0 });
  markShadowed(ledger, { hostKey: key, ids: [95], evidence: 'prompt 原句', now: T0 });
  const before = ledger.hosts[key].channels['C3-aiBase'].tries;
  recordRevert(ledger, { hostKey: key, ids: [95, 96], now: T0 });
  assert.equal(ledger.hosts[key].channels['C3-aiBase'].tries, before);
  assert.equal(ledger.hosts[key].patches['95'].disk, 'pending');
  assert.equal(ledger.hosts[key].patches['95'].runtime, 'unconfirmed');
  assert.equal(ledger.hosts[key].patches['95'].evidence, '');
});

test('技能/知识：软权重在半衰期内收敛，越界被夹住，排序不删条目', () => {
  const ledger = emptyLedger();
  const key = 'desktop:1.1.92:1-2';
  recordInfluence(ledger, { hostKey: key, kind: 'skill', id: 'reverse-engineer-anything', verdict: 'helped', now: T0 });
  recordInfluence(ledger, { hostKey: key, kind: 'skill', id: 'office', verdict: 'hurt', now: T0 });
  const host = ledger.hosts[key];
  assert.ok(influenceWeight(host, 'skill:reverse-engineer-anything', T0) > 1);
  assert.ok(influenceWeight(host, 'skill:office', T0) < 1);
  for (let i = 0; i < 40; i += 1) recordInfluence(ledger, { hostKey: key, kind: 'knowledge', id: 'field-notes', verdict: 'helped', now: T0 });
  assert.equal(influenceWeight(host, 'knowledge:field-notes', T0), 1.5);
  assert.throws(() => recordInfluence(ledger, { hostKey: key, kind: 'tool', id: 'x', verdict: 'helped', now: T0 }), /kind/);

  const ranked = flexibleInfluence(host, [
    { kind: 'skill', id: 'office' },
    { kind: 'skill', id: 'reverse-engineer-anything' },
    { kind: 'knowledge', id: 'field-notes' },
    { kind: 'skill', id: 'never-used' },
  ], T0);
  assert.equal(ranked.length, 4, '永不删条目');
  assert.equal(ranked[0].id, 'field-notes');
  assert.equal(ranked[0].band, 'strong');
  assert.equal(ranked.find((r) => r.id === 'office').band, 'weak');
  assert.equal(ranked.find((r) => r.id === 'never-used').band, 'normal');
});

test('半衰期：两周后旧证据大幅掉分，但通道不因此消失', () => {
  const ledger = emptyLedger();
  const key = 'desktop:1.1.92:1-2';
  recordRuntimeConfirmation(ledger, { hostKey: key, channel: 'C1-profile', ids: [7], evidence: 'obs', now: T0 });
  const fresh = channelStats(ledger.hosts[key], T0).find((s) => s.id === 'C1-profile').score;
  const old = channelStats(ledger.hosts[key], T0 + 28 * 86400000).find((s) => s.id === 'C1-profile').score;
  assert.ok(old < fresh);
  assert.ok(old > 0);
  assert.equal(channelStats(ledger.hosts[key], T0).length, CHANNELS.length);
});

test('statusLine / overview：没记录就明说无记录，有记录报原站命中', () => {
  const ledger = emptyLedger();
  assert.match(statusLine(ledger, { hostKey: 'nope' }), /无记录/);
  const key = 'desktop:1.1.92:1-2';
  recordRuntimeConfirmation(ledger, { hostKey: key, channel: 'C1-profile', ids: [1], evidence: 'obs', now: T0 });
  recordAttempt(ledger, { hostKey: key, channel: 'C3-aiBase', rows: [{ id: 95, status: 'applied' }], now: T0 });
  markShadowed(ledger, { hostKey: key, ids: [95], evidence: 'prompt 原句', now: T0 });
  const line = statusLine(ledger, { hostKey: key, now: T0 + 3600000 });
  assert.match(line, /原站命中 1\/1/);
  assert.match(line, /shadowed 1/);
  const ov = ledgerOverview(ledger, T0);
  assert.equal(ov.segments, 1);
  assert.equal(ov.latest, key);
});
