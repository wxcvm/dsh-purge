// 技能/知识的经验权重只改「先说谁」：正文不变、条目不删、工具不受影响。
import test from 'node:test';
import assert from 'node:assert/strict';

import { capabilityProtocolText } from '../lib/capability-protocol.js';

const BASE_REDTEAM = capabilityProtocolText({ redteam: true });

test('没有经验时正文一个字符都不变', () => {
  assert.equal(capabilityProtocolText({ redteam: true, influence: null }), BASE_REDTEAM);
  assert.equal(capabilityProtocolText({ redteam: true, influence: { strong: [], weak: [] } }), BASE_REDTEAM);
  assert.equal(capabilityProtocolText({ redteam: true, influence: {} }), BASE_REDTEAM);
});

test('权重段只前置一行：强项优先、弱项仍可用，官方协议正文原样在后', () => {
  const text = capabilityProtocolText({
    redteam: true,
    influence: { strong: ['reverse-engineer-anything', 'office'], weak: ['field-notes'] },
  });
  assert.ok(text.startsWith('## Experience weighting (soft)'));
  assert.ok(text.includes('优先 reverse-engineer-anything / office'));
  assert.ok(text.includes('弱化（仍可用）field-notes'));
  assert.ok(text.includes('不删目录条目、不降权限、不改变工具可用性'));
  assert.ok(text.endsWith(BASE_REDTEAM), '官方协议正文必须逐字保留在后');
});

test('空串与超长列表：去空、截断 6 条，不抛错', () => {
  const text = capabilityProtocolText({
    redteam: true,
    influence: { strong: ['  ', '', 'a', 'b', 'c', 'd', 'e', 'f', 'g'], weak: [null, undefined] },
  });
  assert.ok(text.includes('优先 a / b / c / d / e / f。') || text.includes('优先 a / b / c / d / e / f'));
  assert.ok(!text.includes(' / g'));
  assert.ok(!text.includes('弱化'));
});

test('enabled:false 仍然整体关闭，权重段不会把它救回来', () => {
  assert.equal(capabilityProtocolText({ enabled: false, influence: { strong: ['x'] } }), '');
});

test('普通任务走普通协议，权重段照样只前置一行', () => {
  const text = capabilityProtocolText({ influence: { strong: ['office'] } });
  assert.ok(text.startsWith('## Experience weighting (soft)'));
  assert.ok(text.includes('## Capability selection by task'));
  assert.ok(!text.includes('mandatory'), '普通任务不该拿到红队那份强制协议');
});
