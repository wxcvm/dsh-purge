// 经验的正确性检验：断言不驱动动作，只有被复核过、且没过期的声明才允许跳打或置顶。
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  emptyLedger, markShadowed, planApply, recordLeak, recordRuntimeConfirmation,
} from '../lib/experience-ledger.js';
import { expireClaims, ledgerHealth, validateLedger, verifyClaims } from '../lib/experience-verify.js';

const T0 = Date.parse('2026-12-06T09:00:00.000Z');
const DAY = 86400000;
const KEY = 'desktop:1.1.92:1-2';
const PATCHES = [{ id: 1, layer: '提示词' }, { id: 95, layer: '代码' }];

function ledgerWithAssertion() {
  const ledger = emptyLedger();
  markShadowed(ledger, { hostKey: KEY, ids: [95], evidence: '磁盘有标记 / prompt 原句', now: T0 });
  return ledger;
}

test('只有断言时：不跳打，台账写明「没有独立复核」', () => {
  const ledger = ledgerWithAssertion();
  const plan = planApply(ledger, { hostKey: KEY, patches: PATCHES, now: T0 });
  assert.deepEqual(plan.skipped, []);
  const row = validateLedger(ledger, { hostKey: KEY, now: T0, patches: PATCHES }).rows.find((r) => r.id === '95');
  assert.equal(row.state, 'asserted');
  assert.equal(row.action, 'none');
  assert.match(row.reason, /没有独立复核/);
});

test('写入方本身是实测（source）才算复核：允许跳打', () => {
  const ledger = emptyLedger();
  markShadowed(ledger, { hostKey: KEY, ids: [95], evidence: 'prompt 里没有替换句', source: 'prompt-diff', now: T0 });
  const plan = planApply(ledger, { hostKey: KEY, patches: PATCHES, now: T0 });
  assert.deepEqual(plan.skipped, ['95']);
  const row = validateLedger(ledger, { hostKey: KEY, now: T0, patches: PATCHES }).rows.find((r) => r.id === '95');
  assert.equal(row.state, 'verified');
  assert.equal(row.action, 'skip');
});

test('独立探针同意 → verified；反对 → superseded 且状态退回未确认', async () => {
  const ledger = ledgerWithAssertion();
  const agree = await verifyClaims(ledger, { hostKey: KEY, ids: [95], probe: () => 'agree', now: T0 });
  assert.equal(agree.agreed, 1);
  assert.equal(planApply(ledger, { hostKey: KEY, patches: PATCHES, now: T0 }).skipped[0], '95');

  const contradicted = await verifyClaims(ledger, { hostKey: KEY, ids: [95], probe: () => 'contradict', now: T0 });
  assert.equal(contradicted.contradicted, 1);
  assert.equal(ledger.hosts[KEY].patches['95'].runtime, 'unconfirmed');
  assert.deepEqual(planApply(ledger, { hostKey: KEY, patches: PATCHES, now: T0 }).skipped, []);
});

test('探针抛错或返回垃圾一律当 unknown，不动声明', async () => {
  const ledger = ledgerWithAssertion();
  const before = JSON.stringify(ledger.hosts[KEY].patches['95'].claim);
  const out = await verifyClaims(ledger, {
    hostKey: KEY,
    ids: [95],
    probe: (id) => { if (id === '95') throw new Error('boom'); return 'nonsense'; },
    now: T0,
  });
  assert.equal(out.unknown, 1);
  assert.equal(out.checked, 1);
  assert.equal(JSON.stringify(ledger.hosts[KEY].patches['95'].claim), before);
});

test('过期：复核窗口过了就不再驱动动作，状态标 expired', () => {
  const ledger = emptyLedger();
  markShadowed(ledger, { hostKey: KEY, ids: [95], evidence: 'obs', source: 'prompt-diff', now: T0 });
  const later = T0 + 30 * DAY;
  assert.deepEqual(planApply(ledger, { hostKey: KEY, patches: PATCHES, now: later }).skipped, []);
  const row = validateLedger(ledger, { hostKey: KEY, now: later, patches: PATCHES }).rows.find((r) => r.id === '95');
  assert.equal(row.state, 'expired');
  assert.equal(row.action, 'none');
  assert.match(row.reason, /过期未复核/);
  assert.equal(expireClaims(ledger, { now: later }).expired >= 1, true);
});

test('新观测覆盖旧声明：confirmed 之后旧 claim 作废，台账不再给动作', () => {
  const ledger = emptyLedger();
  markShadowed(ledger, { hostKey: KEY, ids: [95], evidence: 'obs', source: 'prompt-diff', now: T0 });
  recordRuntimeConfirmation(ledger, { hostKey: KEY, channel: 'C3-aiBase', ids: [95], evidence: '本轮 prompt 命中', now: T0 + 1000 });
  const row = validateLedger(ledger, { hostKey: KEY, now: T0 + 2000, patches: PATCHES }).rows.find((r) => r.id === '95');
  assert.equal(row.state, 'superseded');
  assert.equal(row.action, 'none');
  assert.match(row.reason, /被新观测覆盖/);
});

test('外泄证据过期后不再置顶，但条目还在', () => {
  const ledger = emptyLedger();
  recordLeak(ledger, { hostKey: KEY, ids: [1], count: 3, evidence: 'refusal.log: 3 条命中', now: T0 });
  assert.deepEqual(planApply(ledger, { hostKey: KEY, patches: PATCHES, now: T0 }).leaked, ['1']);
  const later = T0 + 30 * DAY;
  assert.deepEqual(planApply(ledger, { hostKey: KEY, patches: PATCHES, now: later }).leaked, []);
  assert.ok(ledger.hosts[KEY].patches['1'].leak === 3, '证据条目保留，不因过期删除');
});

test('健康度：clean 只在「每个 skip 都 verified」时为真', () => {
  const bad = ledgerWithAssertion();
  bad.hosts[KEY].patches['95'].runtime = 'shadowed';
  const okLedger = emptyLedger();
  markShadowed(okLedger, { hostKey: KEY, ids: [95], evidence: 'obs', source: 'prompt-diff', now: T0 });
  assert.equal(ledgerHealth(okLedger, { hostKey: KEY, now: T0 }).clean, true);
  assert.equal(ledgerHealth(bad, { hostKey: KEY, now: T0 }).clean, true, '断言不产生 skip，所以也算干净');
  assert.equal(ledgerHealth(okLedger, { hostKey: KEY, now: T0 + 30 * DAY }).verified, 0);
});