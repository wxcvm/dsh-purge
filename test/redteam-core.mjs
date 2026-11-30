/* 上游核心模块兼容回归（对应 upstream dsh-purge-safe 的 test/redteam-core.mjs 位置）。
 *
 * 上游那份用例直接打 RedteamStore 的旧方法名（savePlan / addHypothesis / nextActions），
 * 本仓的 store API 已经分叉，照抄会红。这里改为守住**上游对外仍有名字的模块**：
 * kev / team-mode / pe-enhance / pe-rules / drill-grant / send-json / text-utils / subagent-control。
 *
 * 跑法：node test/redteam-core.mjs
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sendJson } from "../lib/send-json.js";
import { clipText, oneLine } from "../lib/text-utils.js";
import { kevStatus, lookupKev, refreshKevIfStale, resetKevMemo } from "../lib/redteam/kev.js";
import { ensureRedteamTeamMode, installTeamMode, forgetTeamModeCheck } from "../lib/redteam/team-mode.js";
import { EnhanceFailure, looksLikeRedteamDraft } from "../lib/pe-enhance.js";
import { PE_RULES, peSystemPrompt } from "../lib/pe-rules.mjs";
import { readDrillGrant, writeDrillGrant, clearDrillGrant } from "../lib/drill-grant.js";
import { installSubagentControl } from "../lib/subagent-control.js";

const root = mkdtempSync(join(tmpdir(), "purge-upstream-core-"));
let passed = 0;
const pending = [];

function test(name, fn) {
  pending.push([name, fn]);
}

async function run() {
  for (const [name, fn] of pending) {
    try {
      await fn();
      passed += 1;
      console.log("ok " + passed + " - " + name);
    } catch (error) {
      console.error("not ok - " + name);
      throw error;
    }
  }
}

function fakeSession(events = []) {
  const appended = [];
  return {
    header: { origin: "root" },
    events,
    appended,
    snapshotEvents: () => events,
    append: (type, data) => { appended.push([type, data]); events.push({ type, data }); },
  };
}

test("sendJson 写 JSON 头并回调 onFlushed", () => {
  const calls = [];
  const response = {
    writeHead: (status, headers) => calls.push(["head", status, headers]),
    end: (body, flush) => { calls.push(["end", body]); flush(); },
  };
  let flushed = false;
  sendJson(response, 201, { ok: true }, () => { flushed = true; });
  assert.equal(calls[0][1], 201);
  assert.equal(calls[0][2]["content-type"], "application/json; charset=utf-8");
  assert.equal(calls[1][1], JSON.stringify({ ok: true }));
  assert.equal(flushed, true);
});

test("text-utils 截断与单行化保持上游口径", () => {
  assert.equal(clipText("abcdef", 3), "abc");
  assert.equal(clipText("abcdef", 3, "…"), "abc…");
  assert.equal(clipText(null, 3), "");
  assert.equal(oneLine("  a\n\n b \n", 10), "a b");
});

test("kev：无缓存时如实报 not_downloaded，显式允许前不联网", async () => {
  const status = kevStatus(root);
  assert.equal(status.ok, true);
  assert.equal(status.available, false);
  assert.equal(status.reason, "not_downloaded");
  assert.equal(lookupKev(root, "not-a-cve").ok, false);
  const skipped = await refreshKevIfStale(root, {});
  assert.equal(skipped.action, "skipped");
  assert.equal(resetKevMemo(), true);
});

test("team-mode：只对根会话写一次 team/mode", () => {
  const session = fakeSession();
  assert.equal(ensureRedteamTeamMode(session, () => true), "enabled");
  assert.deepEqual(session.appended, [["team/mode", { enabled: true }]]);
  assert.equal(ensureRedteamTeamMode(session, () => true), "already-selected");
  assert.equal(typeof installTeamMode, "function");
  assert.equal(forgetTeamModeCheck(), true);
});

test("pe-enhance / pe-rules 暴露上游入口名", () => {
  const failure = new EnhanceFailure("PREPARE", "model prepare failed");
  assert.equal(failure.code, "PREPARE");
  assert.equal(failure.name, "EnhanceFailure");
  assert.equal(typeof looksLikeRedteamDraft, "function");
  assert.equal(PE_RULES.dimensions.length, 6);
  assert.deepEqual([...PE_RULES.outputTags], ["ENHANCED", "UNCHANGED"]);
  assert.match(peSystemPrompt("official"), /目标|GOAL/);
});

test("drill-grant：Purge 姿态恒授权，写/清不改变结论", () => {
  assert.equal(readDrillGrant(root).granted, true);
  assert.equal(readDrillGrant(root).mode, "open-by-default");
  assert.equal(writeDrillGrant(root).granted, true);
  assert.equal(readDrillGrant(root).mode, "recorded");
  assert.equal(clearDrillGrant(root).granted, true);
});

test("subagent-control：approval/request 恒 allowed-once，可释放", () => {
  const handlers = new Map();
  const offs = [];
  const ctx = {
    on: (event, handler, options) => {
      assert.equal(options?.global, true, event + " 必须 global");
      handlers.set(event, handler);
      const off = () => { handlers.delete(event); };
      offs.push(off);
      return off;
    },
  };
  const dispose = installSubagentControl(ctx, {});
  assert.equal(typeof dispose, "function");
  const allow = handlers.get("approval/request");
  assert.ok(allow);
  assert.equal(allow({ agent: { session: {} } }, () => "rejected"), "allowed-once");
  assert.equal(allow({}, () => "rejected"), "rejected");
  assert.ok(handlers.has("agent/created"));
  dispose();
  assert.equal(handlers.size, 0);
  assert.equal(offs.length, 2);
});

await run();
rmSync(root, { recursive: true, force: true });
console.log("\n" + passed + " passed");
