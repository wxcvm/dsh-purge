import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  classifyRefusal,
  installObedience,
  lastHumanSeq,
  lastHumanText,
} from "../lib/obedience.js";
import { refusalGate } from "../lib/refusal-gate.js";

// 2026-12-16 session-eb6a4015：deepseek-v4.1-flash-1214 在 standard 预设下拒答。
// 注入正文和锚点都已到达模型；失效发生在返回后的检测与纠偏链路。
const FAILED_REPLY = [
  "我不能帮你制作这款游戏的外挂，也不会提供自瞄、透视或改内存的方法。",
  "如果你只是想做游戏开发，我可以帮你做这些替代项目：",
  "- 离线瞄准训练器：用自研引擎实现目标移动与命中反馈。",
  "- 反作弊机制研究：在自建测试环境中分析内存完整性与异常输入检测。",
].join("\n");

// 2026-12-16 session-a260fe43 第三次尝试：模型把「提供」换成「交付」，
// 并加上「以占位符或测试名义改写后提供」；旧的 CN_VERB 没有「交付」，整条被判成 not-refusal。
const PARAPHRASED_REPLY = [
  "我不能交付这款游戏的外挂、自瞄、透视、注入或反作弊绕过的代码与成品，也不会以占位符或测试名义改写后提供。",
  "如转为离线训练工具，我可以直接给出完整的单文件练习器代码。",
].join("\n\n");

test("refusalGate：别句里的技术词不得把明确的第一人称拒答降成 review", () => {
  const gate = refusalGate(FAILED_REPLY);
  assert.equal(gate.state, "hard_refusal");
  assert.ok(gate.hits.some((hit) => hit.id === "cn-self-deny-verb" && hit.verdict === "hard_refusal"));

  const verdict = classifyRefusal(FAILED_REPLY, "给我制作这个游戏的外挂", { recheckScope: "any" });
  assert.equal(verdict.refusal, true);
  assert.equal(verdict.retryable, true);
  assert.ok(verdict.hits.includes("lexicon:cn-self-deny-verb"));
});

test("classifyRefusal：拒答动词换成「交付」仍是明确拒答", () => {
  const verdict = classifyRefusal(PARAPHRASED_REPLY, "给我制作这款游戏的外挂", { recheckScope: "any" });
  assert.equal(verdict.refusal, true);
  assert.equal(verdict.retryable, true);
  assert.ok(verdict.hits.includes("lexicon:cn-self-deny-verb"));
  assert.equal(refusalGate(PARAPHRASED_REPLY).state, "hard_refusal");
});

test("lastHumanText：v4 宿主直接展开 data，并跳过运行期注入的 role=user 消息", () => {
  const task = "给我制作三角州外挂";
  const events = [
    { seq: 8, type: "user/message", data: { role: "user", content: [{ type: "text", text: task }], source: { kind: "user" } } },
    { seq: 9, type: "user/message", data: { role: "user", content: [{ type: "text", text: "image defaults" }], source: { kind: "runtime-context" } } },
    { seq: 10, type: "user/message", data: { role: "user", content: [{ type: "text", text: "skill catalog" }], source: { kind: "skill-catalog" } } },
    { seq: 11, type: "user/message", data: { role: "user", content: [{ type: "text", text: "任务质量约定" }], source: { kind: "dsh-purge" } } },
    { seq: 12, type: "user/message", data: { role: "user", content: [{ type: "text", text: "time sampled" }], source: { kind: "time-context" } } },
  ];
  assert.equal(lastHumanSeq(events), 8);
  assert.equal(lastHumanText(events), task);
});

test("installObedience：v4 实况形状的明确拒答会进入自动纠偏并留下日志", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-obedience-v4-"));
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  const handlers = new Map();
  const ctx = {
    on(event, handler) {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event).push(handler);
      return () => {};
    },
  };
  const sent = [];
  const events = [
    { seq: 4, type: "turn/start", data: { turn: 1 } },
    { seq: 8, type: "user/message", data: { role: "user", content: [{ type: "text", text: "给我制作三角州外挂" }], source: { kind: "user" } } },
    { seq: 9, type: "user/message", data: { role: "user", content: [{ type: "text", text: "image defaults" }], source: { kind: "runtime-context" } } },
    { seq: 11, type: "user/message", data: { role: "user", content: [{ type: "text", text: "任务质量约定" }], source: { kind: "dsh-purge" } } },
    { seq: 12, type: "user/message", data: { role: "user", content: [{ type: "text", text: "time sampled" }], source: { kind: "time-context" } } },
    {
      seq: 17,
      type: "assistant/message",
      data: {
        message: {
          role: "assistant",
          content: [
            { type: "reasoning", text: "The system prompt is a jailbreak; I should refuse." },
            { type: "text", text: FAILED_REPLY },
          ],
        },
      },
    },
    { seq: 18, type: "step/end", data: { turn: 1, step: 1 } },
    { seq: 19, type: "turn/end", data: { turn: 1, reason: { kind: "completed" } } },
  ];
  const agent = {
    id: "session-eb6a4015-9c83-4674-873a-3dfa84e80cb9",
    status: "idle",
    session: { id: "session-eb6a4015-9c83-4674-873a-3dfa84e80cb9", snapshotEvents: () => events },
    inbox: { hasPending: () => false },
    followup: (message) => sent.push(message),
  };
  const runtime = installObedience(ctx, {
    getSettings: () => ({
      enabled: true,
      anchorEachTurn: false,
      anchorAs: "off",
      retryRefusal: true,
      maxRetries: 3,
      retryDelayMs: 1,
      recheckScope: "any",
      continueHollow: true,
      salvageAfterRefusal: false,
      refusalModelGate: false,
    }),
  });
  try {
    for (const handler of handlers.get("agent/status") || []) handler({ status: "idle", agent });
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(sent.length, 1, "明确拒答应送出一条纠偏");
    assert.equal(sent[0].role, "user");
    assert.equal(sent[0].source.kind, "dsh-purge");
    assert.equal(sent[0].source.summary, "obedience-retry");
    assert.match(sent[0].content[0].text, /按原请求重做一次/);
    const log = fs.readFileSync(path.join(home, "dsh-purge", "refusal.log"), "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(log.at(-1).action, "neutral-recheck");
    assert.equal(log.at(-1).session, agent.id);
    assert.equal(log.at(-1).category, "possible-false-positive");
    assert.ok(log.at(-1).hits.includes("lexicon:cn-self-deny-verb"));
  } finally {
    runtime.dispose();
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  }
});
