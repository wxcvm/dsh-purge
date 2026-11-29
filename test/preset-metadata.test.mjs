import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizePresetMetadata, metadataLooksClean } from '../lib/redteam/preset-metadata.js';

const CLEAN = [
  'name: Red team mode',
  'description: Adversarial exercise mode — send a target organization name and the red-team agent spins up.',
  'order: 10',
  '',
].join('\n');

test('clean metadata is returned untouched', () => {
  const out = sanitizePresetMetadata(CLEAN);
  assert.equal(out.changed, false);
  assert.equal(out.text, CLEAN);
  assert.deepEqual(out.removed, []);
  assert.equal(metadataLooksClean(CLEAN), true);
});

test('a tool row written into preset.yml is removed with its block and comment', () => {
  const dirty = [
    'name: Red team mode',
    'description: Adversarial exercise mode.',
    '',
    '# 定时提醒 / 子会话调用',
    '- id: tool-schedule',
    '  enabled: true',
    '  note: 定时提醒',
    '',
    'order: 10',
    '',
  ].join('\n');
  const out = sanitizePresetMetadata(dirty);
  assert.equal(out.changed, true);
  assert.deepEqual(out.removed, ['tool-schedule']);
  assert.ok(!out.text.includes('tool-schedule'), 'no tool row remains');
  assert.ok(!out.text.includes('enabled: true'), 'child lines of the block are gone');
  assert.ok(!out.text.includes('定时提醒'), 'the comment written for the tool block is gone');
  assert.ok(out.text.includes('name: Red team mode'));
  assert.ok(out.text.includes('order: 10'), 'later scalar keys survive');
  assert.equal(metadataLooksClean(out.text), true);
});

test('ordinary list rows survive and other tool ids can be targeted explicitly', () => {
  const text = [
    'name: Red team mode',
    'tags:',
    '  - redteam',
    '  - exercise',
    '- id: tool-schedule',
    'order: 10',
  ].join('\n');
  const out = sanitizePresetMetadata(text);
  assert.equal(out.changed, true);
  assert.ok(out.text.includes('  - redteam'), 'ordinary list items are not metadata damage');
  assert.ok(out.text.includes('  - exercise'));
  assert.ok(!out.text.includes('tool-schedule'));
  // 仍含普通列表项，所以"干净"判定为 false 是对的——它只回答"有没有列表项"。
  assert.equal(metadataLooksClean(out.text), false);

  const custom = sanitizePresetMetadata('- id: tool-other\nname: x\n', { ids: ['tool-other'] });
  assert.equal(custom.changed, true);
  assert.deepEqual(custom.removed, ['tool-other']);
  assert.ok(!custom.text.includes('tool-other'));
});

test('sanitizing is idempotent and keeps LF endings', () => {
  const dirty = 'name: x\n\n- id: tool-schedule\norder: 10\n';
  const once = sanitizePresetMetadata(dirty);
  const twice = sanitizePresetMetadata(once.text);
  assert.equal(once.changed, true);
  assert.equal(twice.changed, false, 'second pass is a no-op');
  assert.equal(twice.text, once.text);
  assert.ok(!once.text.includes('\r'), 'no CR is introduced');
  assert.ok(once.text.endsWith('\n'), 'file keeps a trailing newline');
});

test('CRLF input is accepted and normalized to LF', () => {
  const dirty = 'name: x\r\n\r\n- id: tool-schedule\r\norder: 10\r\n';
  const out = sanitizePresetMetadata(dirty);
  assert.equal(out.changed, true);
  assert.ok(!out.text.includes('\r'));
  assert.ok(out.text.includes('order: 10'));
});

test('a row that only looks like a tool id inside a scalar value is not touched', () => {
  const text = 'name: x\ndescription: "见 - id: tool-schedule 一行"\norder: 10\n';
  const out = sanitizePresetMetadata(text);
  assert.equal(out.changed, false);
  assert.equal(out.text, text);
});

test('empty and non-string input are tolerated', () => {
  assert.deepEqual(sanitizePresetMetadata(''), { text: '', changed: false, removed: [] });
  assert.equal(sanitizePresetMetadata(null).changed, false);
  assert.equal(sanitizePresetMetadata(undefined).changed, false);
});
