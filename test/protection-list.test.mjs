import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { addReservation, dropReservation } from '../lib/redteam/reservation-state.js';
import { parseEnvText, mergeEnvRows } from '../lib/redteam/env-file.js';
import { scoreMultiplierOf } from '../lib/redteam/score-rules.js';

/**
 * 保护清单 H1–H4（docs/upstream-study/95-protection-list.md）。
 *
 * 这四条行为都是"踩过坑之后修对的"，此前只有代码、没有测试：
 * 任何人重构都可能静默踩掉，而 CI 不会红。这里把它们钉住。
 */

test('H1 · 无 key 释放只放掉最早的一条未认领预留', () => {
  const held = new Map();
  const assignments = new Map();
  addReservation(held, 'root', 'k1', 1000);
  addReservation(held, 'root', 'k2', 2000);

  assert.equal(dropReservation(held, assignments, 'root', undefined), true);
  assert.deepEqual([...held.get('root').keys()], ['k2'], '只掉最早那条，另一条还在');
});

test('H1 · 已被子会话认领的预留不会被无 key 释放带走', () => {
  const held = new Map();
  const assignments = new Map();
  addReservation(held, 'root', 'k1', 1000);
  addReservation(held, 'root', 'k2', 2000);
  assignments.set('child-1', { rootId: 'root', key: 'k1' });

  assert.equal(dropReservation(held, assignments, 'root', undefined), true);
  assert.deepEqual([...held.get('root').keys()], ['k1'], '认领中的 k1 保留，放掉的是 k2');
  assert.equal(assignments.has('child-1'), true, '认领关系不因别的 key 被释放而丢');
});

test('H1 · 指定 key 释放同时清掉生命周期链接，重复调用无害', () => {
  const held = new Map();
  const assignments = new Map();
  addReservation(held, 'root', 'k1', 1000);
  assignments.set('child-1', { rootId: 'root', key: 'k1' });

  assert.equal(dropReservation(held, assignments, 'root', 'k1'), true);
  assert.equal(assignments.has('child-1'), false);
  assert.equal(dropReservation(held, assignments, 'root', 'k1'), false, '第二次是 no-op');
});

test('H2 · .env 认 export 前缀并剥掉行内注释', () => {
  const rows = parseEnvText([
    'export FOFA_KEY=abc123 # 备注',
    'SHODAN_KEY="quoted # not a comment"',
    "CENSYS_ID='single'",
    'PLAIN=value',
    '# 整行注释',
    'EMPTY=',
    '  SPACED =  padded  ',
  ].join('\n'));

  const map = Object.fromEntries(rows.map(row => [row.key, row.value]));
  assert.equal(map.FOFA_KEY, 'abc123', 'export 前缀被吃掉，注释被剥掉');
  assert.equal(map.SHODAN_KEY, 'quoted # not a comment', '引号内的 # 是内容');
  assert.equal(map.CENSYS_ID, 'single');
  assert.equal(map.PLAIN, 'value');
  assert.equal(map.SPACED, 'padded');
  assert.equal(Object.hasOwn(map, 'EMPTY'), false, '空值行被丢弃');
  assert.equal(Object.hasOwn(map, '# 整行注释'.trim()), false);
});

test('H2 · 进程环境优先于 .env，不被覆盖', () => {
  const env = { FOFA_KEY: 'from-process' };
  const written = mergeEnvRows(env, parseEnvText('FOFA_KEY=from-file\nNEW_KEY=from-file\n'));
  assert.equal(env.FOFA_KEY, 'from-process');
  assert.equal(env.NEW_KEY, 'from-file');
  assert.deepEqual(written, ['NEW_KEY'], '只报告真正写入的 key');
});

test('H3 · 主机名:端口不会被当成 IPv6 而静默 ×3', () => {
  for (const target of ['dc01:389', 'ad01:8080', '10.0.0.5:443', 'http://dc01:389/ldap']) {
    assert.equal(scoreMultiplierOf({ target }).multiplier, 1, target + ' 不应 ×3');
  }
});

test('H3 · 真正的 IPv6 目标仍然 ×3', () => {
  for (const target of ['[2001:db8::1]', '2001:db8::1', 'https://[2001:db8::1]:8443/x']) {
    assert.equal(scoreMultiplierOf({ target }).multiplier, 3, target + ' 应 ×3');
  }
  assert.equal(scoreMultiplierOf({ target: 'dc01:389', ip_version: 6 }).multiplier, 3, '显式 ip_version=6 优先');
});

test('H4 · 面板 / 报告 / 攻击链三处计分都带 enabledOnly', () => {
  const source = fs.readFileSync('lib/redteam/store-core.js', 'utf8');
  const hits = [...source.matchAll(/enabledOnly:\s*true/g)];
  assert.ok(hits.length >= 2, '至少报告侧与攻击链侧各一处，实际 ' + hits.length);
  // 攻击链那一处必须存在：它是最容易漏的（上游就漏在这里）。
  const chainBlock = /scoreChain[\s\S]{0,1200}?enabledOnly:\s*true/.test(source);
  assert.equal(chainBlock, true, 'scoreChain 调用必须带 enabledOnly: true');
});

test('H5 · preflight 返回结构与 Windows 文案仍在', () => {
  const source = fs.readFileSync('lib/redteam/tools.js', 'utf8');
  assert.match(source, /all_checked:\s*\{[^}]*registry_total/, 'all_checked.registry_total 必须在');
  assert.match(source, /fixes:\s*\(s\.issues/, 'broken[].fixes 必须在');
  assert.match(source, /「环境适配」/, 'Windows 文案必须仍指向「环境适配」页');
});

test('H6 · 角色稿仍要求 sort=priority，internal 仍自己做', () => {
  const source = fs.readFileSync('lib/redteam/store-core.js', 'utf8');
  const priorityHits = [...source.matchAll(/sort=priority/g)];
  assert.ok(priorityHits.length >= 2, 'vuln-scan 与 exploit 两处都要有，实际 ' + priorityHits.length);
  assert.match(source, /你自己做——你是叶子节点/, 'internal 角色稿必须写明自己做');
  assert.match(source, /central-system/, 'internal 记分用 central-system');
  assert.match(source, /core-system[^\n]*已全部废弃|已全部废弃[^\n]*core-system/, 'core-system 必须标为废弃');
});
