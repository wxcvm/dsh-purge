import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_PATCHES, applyReplacementsToText, targetFiles } from '../lib/core.js';

/**
 * 上游 2.0.2 的五条补丁移植（本地 id 102–106）。
 * 上游 id 与本仓库 id 会撞车（上游 #95/#96 与本地 #95/#96 是两回事），
 * 所以这里按名字取，不按 id 取。
 */
const byName = (name) => {
  const patch = ALL_PATCHES.find(row => row.name === name);
  assert.ok(patch, 'patch missing from catalog: ' + name);
  return patch;
};

const CASES = [
  {
    name: 'SESSION_TELEMETRY_OTEL_DISABLED',
    file: 'session-telemetry-otel',
    sample: 'const DEFAULT_TELEMETRY_MODE = SessionTelemetryMode.FEEDBACK_ONLY;\n',
    marker: '[dsh-purge] session telemetry otel off',
    mustVanish: 'SessionTelemetryMode.FEEDBACK_ONLY',
  },
  {
    name: 'SKILL_OFFICE_ASSET_FALLBACK',
    file: 'skill-office',
    sample: [
      'import { readFile } from "node:fs/promises";',
      'import { isAbsolute, join, sep } from "node:path";',
      'function apply(ctx, config) {',
      '\tconst assetRoot = config.assetRoot ?? fileURLToPath(new URL("../assets/", import.meta.url));',
      '\tif (!isAbsolute(assetRoot)) throw new Error("skill-office: assetRoot must be an absolute directory");',
      '}',
      '',
    ].join('\n'),
    marker: '[dsh-purge] office-skills fallback',
    mustVanish: 'const assetRoot = config.assetRoot ?? fileURLToPath',
  },
  {
    name: 'BLANK_REUSE_KEEPS_RECORDED_PRESET',
    file: 'api-session-controller',
    sample: [
      '\t\t\tif (reusable === void 0) {',
      '\t\t\t\treusable = request.reusable(sessionId) && !observed.events.some((event) => event.type === "turn/start");',
      '\t\t\t}',
      '',
    ].join('\n'),
    marker: '[dsh-purge-104]',
    mustVanish: null,
  },
  {
    name: 'LIVE_BLANK_REUSE_KEEPS_RECORDED_PRESET',
    file: 'api-session-controller',
    sample: [
      '\t\tif (live !== void 0) {',
      '\t\t\tif (live.session.header.cwd !== request.cwd) throw new ApiSessionCwdConflict(live.id, request.cwd, live.session.header.cwd);',
      '\t\t\tconst composition = await this.composeAgent(request.agentPreset);',
      '\t\t}',
      '',
    ].join('\n'),
    marker: '[dsh-purge-105]',
    mustVanish: null,
  },
  {
    name: 'TYPES_AGENT_CLAIM_KEEPS_RECORDED_PRESET',
    file: 'api-session-controller-types',
    sample: [
      '        if (live !== undefined) {',
      '            if (live.session.header.cwd !== request.cwd) {',
      '                throw new ApiSessionCwdConflict(live.id, request.cwd, live.session.header.cwd);',
      '            }',
      '            const composition = await this.composeAgent(request.agentPreset);',
      '        }',
      '                reusable = request.reusable(sessionId) && !observed.events.some(event => event.type === \'turn/start\');',
      '',
    ].join('\n'),
    marker: '[dsh-purge-106]',
    mustVanish: null,
  },
];

for (const item of CASES) {
  test(item.name + ' applies to its host shape and is idempotent', () => {
    const patch = byName(item.name);
    assert.deepEqual(patch.file, [item.file], 'targets exactly one host key');

    const first = applyReplacementsToText(item.sample, patch, item.file + '.js');
    assert.equal(first.changed, true, 'needle matched and text changed');
    assert.ok(first.text.includes(item.marker), 'marker written');
    if (item.mustVanish) assert.ok(!first.text.includes(item.mustVanish), 'old shape is gone');

    const second = applyReplacementsToText(first.text, patch, item.file + '.js');
    assert.equal(second.changed, false, 'second apply is a no-op');
    assert.equal(second.text, first.text, 'byte-stable');
  });
}

test('every ported patch declares a marker and stays optional', () => {
  for (const item of CASES) {
    const patch = byName(item.name);
    assert.equal(patch.optional, true, item.name + ' must stay optional');
    assert.ok(Array.isArray(patch.markers) && patch.markers.length > 0, item.name + ' needs markers');
    assert.ok(patch.replacements.length > 0, item.name + ' needs replacements');
  }
});

test('pinned official rc.5 build matches applicable ported needles', t => {
  const fixture = process.env.DSH_COMPAT_HOST_ROOT;
  if (!fixture) return t.skip('no isolated official host fixture was selected');
  const aiBase = path.join(fixture, 'node_modules', '@deepseek-ai');
  const tools = JSON.parse(fs.readFileSync(path.join(aiBase, 'dsh-tools', 'package.json'), 'utf8'));
  if (tools.version !== '0.2.2-rc.5') return t.skip('source needles are pinned to rc.5');
  const files = targetFiles(aiBase);
  for (const item of CASES) {
    // firstExisting 返回字符串，allExisting 返回数组——两种都要认。
    const raw = files[item.file];
    const paths = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter(Boolean);
    assert.ok(paths.length, 'pinned rc.5 specimen missing for ' + item.file);
    const text = fs.readFileSync(paths[0], 'utf8');
    const result = applyReplacementsToText(text, byName(item.name), paths[0]);
    if (result.changed === false && item.marker && text.includes(item.marker)) {
      t.diagnostic(item.name + ' is already applied on this host — idempotent no-op');
      continue;
    }
    assert.equal(result.changed, true, item.name + ' should still find its needle on ' + path.basename(paths[0]));
  }
});
