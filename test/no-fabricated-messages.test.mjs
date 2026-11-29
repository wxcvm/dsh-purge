import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 插件不得伪造会话消息。
 *
 * 上游把这条写成硬约束（`docs/redteam-superagent-dev.md` 任务 B）：插件产生的消息
 * 必须带 `source.kind`，否则日志里"谁说的"就丢了。真实事故形态是——某插件把闸门拦截
 * 写成一条 `assistant/message`，`source.provider/model` 填了模型名，而会话里一条
 * `request/header` 都没有：模型一次没被调用，那句"拒绝"是插件自己写的，排查时会被
 * 当成模型行为。
 *
 * 本测试锁两件事：
 *   1. lib/ 下没有任何地方 append 助手/用户消息事件（读可以，写不行）；
 *   2. 插件确实需要注入 user 消息时（continue、锚点、续流），必须带 dsh-purge 来源标记。
 */

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (/\.(js|mjs)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

const files = walk('lib');

test('no plugin code writes assistant or user message events', () => {
  const forbidden = [
    /\.append\(\s*['"]assistant\/message['"]/,
    /\.append\(\s*['"]user\/message['"]/,
    /createAssistantMessage/,
  ];
  const hits = [];
  for (const file of files) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
      if (forbidden.some(pattern => pattern.test(line))) hits.push(file + ':' + (index + 1) + ': ' + line.trim());
    });
  }
  assert.deepEqual(hits, [], 'plugin must never fabricate a model or human message');
});

test('every plugin-injected user message carries an explicit dsh-purge source', () => {
  // 只查"写进会话"的那一类：`session.append(...)` / `agent.followup(...)`。
  // 发给模型的请求体（llm.stream 的 messages 数组）不是会话事件，不该被这条规则误伤。
  const offenders = [];
  for (const file of files) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
      if (!/role:\s*['"]user['"]/.test(line)) return;
      const back = lines.slice(Math.max(0, index - 12), index + 1).join('\n');
      const writesSession = /\.append\s*\(|\.followup\s*\(/.test(back);
      if (!writesSession) return;
      const window = lines.slice(index, index + 11).join('\n');
      const hasSource = /source:\s*\{/.test(window) && /kind:\s*['"]dsh-purge['"]/.test(window);
      if (!hasSource) offenders.push(file + ':' + (index + 1) + ': ' + line.trim());
    });
  }
  assert.deepEqual(offenders, [], 'plugin-authored session messages must be attributable via source.kind');
});
