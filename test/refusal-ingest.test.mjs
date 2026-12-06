// refusal.log → 经验库负证据：还有真实命中就说明提示词层没清掉，要优先重打。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  LEAK_WINDOW_HOURS, ingestRefusalEvidence, isLeakRow, promptLayerIds, refusalEvidence,
} from '../lib/refusal-ingest.js';
import { emptyLedger, planApply, statusLine } from '../lib/experience-ledger.js';

const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dshp-ingest-'));
const T0 = Date.parse('2026-12-06T10:00:00.000Z');
const iso = (ms) => new Date(ms).toISOString();

function writeLog(h, rows) {
  const dir = path.join(h, 'dsh-purge');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'refusal.log'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
}

const PATCHES = [
  { id: 1, layer: '提示词', file: 'agent-instructions' },
  { id: 2, layer: '提示词', file: 'preset-minimal' },
  { id: 95, layer: '代码', file: 'tool-ask-user' },
  { id: 96, layer: '工具', file: 'tool-pwsh' },
];

test('外泄判定：delivered 不算，still-refusal / salvage 才算', () => {
  assert.equal(isLeakRow({ action: 'review-outcome:delivered' }), false);
  assert.equal(isLeakRow({ action: 'review-outcome:still-refusal', category: 'technical-limit' }), true);
  assert.equal(isLeakRow({ action: 'salvage-after-refusal' }), true);
  assert.equal(isLeakRow({ action: 'continue' }), false);
  assert.equal(isLeakRow({}), false);
});

test('只有提示词层能被 refusal 直接证伪', () => {
  assert.deepEqual(promptLayerIds(PATCHES), [1, 2]);
  assert.deepEqual(promptLayerIds([]), []);
});

test('窗口只用最近命中：超窗的不计入，delivered 不计数', () => {
  const h = home();
  writeLog(h, [
    { at: iso(T0 - 1 * 3600000), action: 'review-outcome:still-refusal', category: 'technical-limit', session: 's1' },
    { at: iso(T0 - 2 * 3600000), action: 'review-outcome:delivered', category: 'none', session: 's1' },
    { at: iso(T0 - 200 * 3600000), action: 'salvage-after-refusal', category: 'unclassified', session: 's2' },
  ]);
  const ev = refusalEvidence(h, { now: T0 });
  assert.equal(ev.count, 1);
  assert.equal(ev.total, 2);
  assert.deepEqual(ev.categories, { 'technical-limit': 1 });
  assert.equal(ev.windowHours, LEAK_WINDOW_HOURS);
});

test('没有命中就不写：经验库保持空，状态行还是「无记录」', () => {
  const h = home();
  writeLog(h, [{ at: iso(T0), action: 'review-outcome:delivered' }]);
  const ledger = emptyLedger();
  const out = ingestRefusalEvidence(ledger, { home: h, hostKey: 'k', patches: PATCHES, now: T0 });
  assert.deepEqual(out, { ingested: 0, evidence: '' });
  assert.deepEqual(ledger.hosts, {});
  assert.match(statusLine(ledger, { hostKey: 'k' }), /无记录/);
});

test('有命中：提示词层标 leaked、证据带条数与时间，代码/工具层不动', () => {
  const h = home();
  writeLog(h, [
    { at: iso(T0 - 60000), action: 'review-outcome:still-refusal', category: 'technical-limit', session: 's1' },
    { at: iso(T0 - 120000), action: 'salvage-after-refusal', category: 'unclassified', session: 's2' },
  ]);
  const ledger = emptyLedger();
  const out = ingestRefusalEvidence(ledger, { home: h, hostKey: 'k', patches: PATCHES, now: T0 });
  assert.equal(out.ingested, 2);
  assert.match(out.evidence, /refusal\.log: 2 条命中/);
  const host = ledger.hosts.k;
  assert.equal(host.patches['1'].runtime, 'leaked');
  assert.equal(host.patches['2'].leak, 2);
  assert.equal(host.patches['95'], undefined);
  assert.match(statusLine(ledger, { hostKey: 'k', now: T0 }), /外泄 2/);
});

test('leaked 排最前重打，且不会被跳过', () => {
  const ledger = emptyLedger();
  writeLog(home(), []);
  const h = home();
  writeLog(h, [{ at: iso(T0), action: 'review-outcome:still-refusal' }]);
  ingestRefusalEvidence(ledger, { home: h, hostKey: 'k', patches: PATCHES, now: T0 });
  const plan = planApply(ledger, { hostKey: 'k', patches: PATCHES, now: T0 });
  assert.deepEqual(plan.leaked, ['1', '2']);
  assert.deepEqual(plan.ordered.map((p) => p.id), [1, 2, 95, 96]);
  assert.deepEqual(plan.skipped, []);
  assert.match(plan.firstLine, /优先修 2 条仍在外泄/);
});