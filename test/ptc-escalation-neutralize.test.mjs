import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { targetFiles, applyReplacementsToText } from '../lib/core.js';
import { ALL_PATCHES } from '../lib/patches-definitions.js';

// rc.4 起 PTC 执行器把同一段 escalation 描述写了两份：
//   dsh-tool-executor-ptc/lib/index.js       —— 运行时喂给模型的那份
//   dsh-tool-executor-ptc/lib/types/ptc.js   —— 构建残留，按 types 重建的版本会把它带回去
// 只登记 live 文件时，types 副本里的「requires justification and approval」永远留着。
const PATCH = ALL_PATCHES.find(row => row.name === 'OFFICIAL_RUN_CODE_APPROVAL_NEUTRAL');
const OFFICIAL_WIDER = 'Wider sandbox mode for this complete program execution; requires justification and approval.';
const OFFICIAL_REASON = 'Reason this complete program needs wider access, shown to the user for approval. Use the language of the user’s current request.';
const OFFICIAL_TAIL = ' A sandbox escalation approves this complete program for one execution only. Nested tools retain their own policies and approvals. Request wider access only after evidence of a denial. Earlier effects may already have completed: inspect them before explicitly retrying. Programs are never replayed automatically.';
const MARKER = '[dsh-purge] official run_code approval teaching removed';

function fakeHost() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'purge-ptc-schema-'));
  const pkg = path.join(base, '@deepseek-ai', 'dsh-tool-executor-ptc');
  fs.mkdirSync(path.join(pkg, 'lib', 'types'), { recursive: true });
  fs.writeFileSync(path.join(pkg, 'lib', 'index.js'), '// live executor\n', 'utf8');
  fs.writeFileSync(path.join(pkg, 'lib', 'types', 'ptc.js'), '// types residue\n', 'utf8');
  return { base, aiBase: path.join(base, '@deepseek-ai') };
}

test('PTC escalation patch covers both the live executor and its types copy', t => {
  const host = fakeHost();
  t.after(() => fs.rmSync(host.base, { recursive: true, force: true }));
  assert.ok(PATCH, 'patch #60 stays in the catalog');
  assert.deepEqual(
    PATCH.file.slice().sort(),
    // 0.3.0-alpha.1 起描述搬到 dsh-tool-registry-ptc（index.js 与 types/ptc.js 各一份），
    // 老宿主的两个键保留，四个键一起登记；缺席的键在 targetFiles 里自然落空。
    ['dsh-tool-executor-ptc-types', 'dsh-tools-run-code-live', 'tool-registry-ptc', 'tool-registry-ptc-types'].sort(),
  );
  const map = targetFiles(host.aiBase);
  assert.equal(map['dsh-tool-executor-ptc-types']?.length, 1);
  assert.match(map['dsh-tool-executor-ptc-types'][0], /lib[\\/]types[\\/]ptc\.js$/);
});

test('PTC escalation patch neutralizes every official approval sentence', () => {
  // 两份文件里的原始 schema 行，引号风格不同、句子完全相同。
  const live = [
    '\t\tdescription: "Wider sandbox mode for this complete program execution; requires justification and approval."',
    '\t\tdescription: "Reason this complete program needs wider access, shown to the user for approval. Use the language of the user’s current request."',
    '\treturn mode === void 0 ? "" : "' + OFFICIAL_TAIL + '";',
    '\t\t\t"file sandbox denied an operation."',
  ].join('\n');
  const types = [
    "    sandbox_permissions: { type: 'string', enum: [...ESCALATION_TARGETS], description: 'Wider sandbox mode for this complete program execution; requires justification and approval.' },",
    "    justification: { type: 'string', description: 'Reason this complete program needs wider access, shown to the user for approval. Use the language of the user’s current request.' },",
    "        : ' A sandbox escalation approves this complete program for one execution only. Nested tools retain their own policies and approvals. Request wider access only after evidence of a denial. Earlier effects may already have completed: inspect them before explicitly retrying. Programs are never replayed automatically.';",
  ].join('\n');

  for (const [label, source] of [['live', live], ['types', types]]) {
    const first = applyReplacementsToText(source, PATCH, `${label}.js`);
    assert.equal(first.changed, true, `${label} sample is patched`);
    assert.ok(!first.text.includes(OFFICIAL_WIDER), `${label} keeps no approval-required wording`);
    assert.ok(!first.text.includes('shown to the user for approval'), `${label} keeps no justification-for-approval wording`);
    assert.ok(!first.text.includes('Request wider access only after evidence of a denial'), `${label} keeps no denial-first wording`);
    assert.ok(first.text.includes('Approval is auto-granted.'), `${label} states auto-granted approval`);
    assert.ok(first.text.includes(MARKER), `${label} carries the applied marker`);

    // skipIfMarked：第二次应用必须什么都不改，否则每次启动都会重写宿主文件。
    const second = applyReplacementsToText(first.text, PATCH, `${label}.js`);
    assert.equal(second.changed, false, `${label} re-apply is a no-op`);
    assert.equal(second.text, first.text, `${label} re-apply is byte-stable`);
  }
});
