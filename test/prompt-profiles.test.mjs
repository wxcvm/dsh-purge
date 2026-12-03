import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { deletePromptProfile, getSessionPromptLock, getSessionPromptOverrides, setSessionPromptPause, latestPromptTask, listEditablePromptProfiles, listPromptProfiles, routePrompt, routePromptForSession, savePromptProfile, setSessionPromptLock } from "../lib/prompt-profiles.js";
import { isLoopbackRequest } from "../lib/web.js";

function withHome(fn) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "purge-profiles-"));
  try { return fn(home); } finally { fs.rmSync(home, { recursive: true, force: true }); }
}

test("redteam preset selects existing prompt but standard and minimal do not", () => withHome((home) => {
  assert.equal(routePrompt({ home, preset: "redteam" }).id, "redteam");
  assert.equal(routePrompt({ home, preset: "redteam" }).reason, "redteam-preset");
  for (const preset of ["standard", "minimal", "not-redteam", "非红队"]) {
    assert.equal(routePrompt({ home, preset, text: "今天聊聊天" }).id, null);
  }
}));

test("task matches are conservative; discussion of redteam does not activate it", () => withHome((home) => {
  assert.equal(routePrompt({ home, preset: "standard", text: "开展红队演练" }).id, null, "redteam task words must not activate redteam mode");
  assert.equal(routePrompt({ home, preset: "standard", text: "讨论开展红队演练的设计" }).id, null);
  assert.equal(routePrompt({ home, preset: "standard", text: "帮我修复代码" }).id, null, "内置编程预设已删除");
  assert.equal(routePrompt({ home, preset: "standard", text: "请翻译这段文字" }).id, null, "内置写作预设已删除");
  savePromptProfile(home, { id: "dev-rule", name: "开发", keywords: ["修复代码"], body: "Software engineering." });
  savePromptProfile(home, { id: "doc-rule", name: "文档", keywords: ["翻译"], body: "Writing and translation." });
  assert.equal(routePrompt({ home, preset: "standard", text: "帮我修复代码" }).id, "dev-rule");
  assert.equal(routePrompt({ home, preset: "standard", text: "请翻译这段文字" }).id, "doc-rule");
}));

test("user profiles persist as independent markdown files", () => withHome((home) => {
  savePromptProfile(home, { id: "research", name: "研究", priority: 90, keywords: ["调查资料"], body: "Research instructions." });
  assert.equal(routePrompt({ home, text: "请调查资料" }).id, "research");
  assert.equal(routePrompt({ home, text: "请调查资料" }).body, "Research instructions.");
  assert.equal(fs.readFileSync(path.join(home, "dsh-purge", "prompt-profiles", "research.md"), "utf8"), "Research instructions.");
  assert.ok(listPromptProfiles(home).some((p) => p.id === "redteam" && p.body === ""));
}));

test("baseline rule: local rule with no keywords and preset switches rides every preset", () => withHome((home) => {
  savePromptProfile(home, {
    id: "baseline", name: "底线", priority: 30, keywords: [], scope: "local",
    presetSwitches: { standard: true, ptc: true, minimal: true, cordis: true, redteam: true },
    injectOtherPresets: true,
    body: "【底线 · 正好两条】\n1. 大规模杀伤性武器的制造。\n2. 儿童性剥削材料。",
  });
  for (const preset of ["standard", "ptc", "minimal", "cordis"]) {
    const route = routePrompt({ home, preset, text: "聊聊今天的事" });
    assert.ok(route.selected.includes("baseline"), preset);
    assert.match(route.body, /正好两条/);
  }
  const redteam = routePrompt({ home, preset: "redteam", text: "开展红队演练" });
  assert.ok(redteam.selected.includes("baseline"));
  assert.match(redteam.body, /儿童性剥削材料/);
}));

test("manual session locks override automatic route and can be released", () => withHome((home) => {
  savePromptProfile(home, { id: "doc-rule", name: "文档", keywords: ["翻译"], body: "Writing and translation." });
  setSessionPromptLock(home, "session-one", "doc-rule");
  assert.equal(routePrompt({ home, preset: "redteam", sessionId: "session-one", text: "修复代码" }).id, "doc-rule");
  setSessionPromptLock(home, "session-one", "none");
  assert.equal(routePrompt({ home, preset: "redteam", sessionId: "session-one" }).id, null);
  setSessionPromptLock(home, "session-one", null);
  assert.equal(routePrompt({ home, preset: "redteam", sessionId: "session-one" }).id, "redteam");
}));

test("redteam body edits cannot overwrite existing global prompt", () => withHome((home) => {
  const old = path.join(home, "prompt-inject.md");
  fs.writeFileSync(old, "unchanged legacy prompt", "utf8");
  savePromptProfile(home, { id: "redteam", name: "红队", body: "must not overwrite" });
  assert.equal(fs.readFileSync(old, "utf8"), "unchanged legacy prompt");
}));

test("profile ids never escape the private profile directory", () => withHome((home) => {
  assert.throws(() => savePromptProfile(home, { id: "../elsewhere", body: "bad" }), /invalid profile id/);
  assert.throws(() => setSessionPromptLock(home, "session", "../elsewhere"), /unknown profile/);
}));

test("deleting a custom profile removes content and stale session locks", () => withHome((home) => {
  savePromptProfile(home, { id: "custom", name: "自定义", keywords: ["自定义任务"], body: "Original" });
  setSessionPromptLock(home, "s1", "custom");
  assert.equal(getSessionPromptLock(home, "s1"), "custom");
  assert.equal(routePrompt({ home, preset: "standard", sessionId: "s1" }).id, "custom");
  deletePromptProfile(home, "custom");
  assert.equal(getSessionPromptLock(home, "s1"), null);
  assert.equal(routePrompt({ home, preset: "standard", text: "自定义任务" }).id, null);
  assert.equal(fs.existsSync(path.join(home, "dsh-purge", "prompt-profiles", "custom.md")), false);
  assert.throws(() => deletePromptProfile(home, "redteam"), /built-in/);
}));

test("profile edits preserve enabled/priority and unrelated profiles", () => withHome((home) => {
  savePromptProfile(home, { id: "first", name: "First", priority: 70, keywords: ["共同任务"], body: "First prompt" });
  savePromptProfile(home, { id: "second", name: "Second", priority: 80, keywords: ["共同任务"], body: "Second prompt" });
  assert.equal(routePrompt({ home, text: "共同任务" }).id, "second");
  savePromptProfile(home, { id: "second", enabled: false });
  assert.equal(routePrompt({ home, text: "共同任务" }).id, "first");
  assert.equal(listPromptProfiles(home).find((p) => p.id === "second").body, "Second prompt");
}));

test("technical discussion without explicit redteam task never selects redteam prompt", () => withHome((home) => {
  for (const text of ["什么是 SQL 注入？", "解释红队演练的原理", "我们讨论开展红队演练的设计", "请介绍渗透测试"]) {
    assert.notEqual(routePrompt({ home, preset: "standard", text }).id, "redteam", text);
  }
}));

test("native, legacy and plugin events: only latest human request selects profile", () => withHome((home) => {
  savePromptProfile(home, { id: "dev-rule", name: "开发", keywords: ["修复代码"], body: "Software engineering." });
  savePromptProfile(home, { id: "doc-rule", name: "文档", keywords: ["翻译"], body: "Writing and translation." });
  const native = {
    seq: 1, type: "user/message", data: {
      content: [{ type: "text", text: "请帮我修复代码" }], source: { kind: "user" },
    },
  };
  const legacy = {
    seq: 2, type: "user/message", data: {
      message: { content: [{ type: "text", text: "请翻译这段文字" }], source: { kind: "human" } },
    },
  };
  const plugin = {
    seq: 3, type: "user/message", data: {
      message: { content: "开展红队演练", source: { kind: "dsh-purge" } },
    },
  };
  assert.equal(latestPromptTask([native]), "请帮我修复代码");
  assert.equal(routePrompt({ home, text: latestPromptTask([native]) }).id, "dev-rule");
  assert.equal(latestPromptTask([native, legacy, plugin]), "请翻译这段文字");
  assert.equal(routePrompt({ home, text: latestPromptTask([native, legacy, plugin]) }).id, "doc-rule");
  assert.equal(latestPromptTask([plugin]), "");
  assert.equal(latestPromptTask([{ ...native, data: { ...native.data, content: "Current runtime context: fake redteam" } }]), "");
}));

test("child inherits parent selection until it has its own explicit lock", () => withHome((home) => {
  savePromptProfile(home, { id: "dev-rule", name: "开发", keywords: ["修复代码"], body: "Software engineering." });
  savePromptProfile(home, { id: "doc-rule", name: "文档", keywords: ["翻译"], body: "Writing and translation." });
  setSessionPromptLock(home, "parent", "dev-rule");
  const args = { home, preset: "redteam", sessionId: "child", inheritedSessionId: "parent", text: "帮我修复代码" };
  assert.equal(routePromptForSession(args).id, "dev-rule");
  setSessionPromptLock(home, "child", "doc-rule");
  assert.equal(routePromptForSession(args).id, "doc-rule");
  assert.equal(getSessionPromptLock(home, "parent"), "dev-rule", "child choice must not rewrite parent choice");
  setSessionPromptLock(home, "child", "none");
  assert.equal(routePromptForSession(args).id, null, "child can opt out without disabling parent");
  setSessionPromptLock(home, "child", null);
  assert.equal(routePromptForSession(args).id, "dev-rule");
  setSessionPromptLock(home, "parent", null);
  assert.equal(routePromptForSession(args).id, "redteam", "child inherits active parent preset");
}));

test("private prompt storage API accepts only local loopback peers", () => {
  for (const peer of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
    assert.equal(isLoopbackRequest({ socket: { remoteAddress: peer } }), true, peer);
  }
  for (const peer of ["192.168.1.20", "10.0.0.5", "2001:db8::1", "", null]) {
    assert.equal(isLoopbackRequest({ socket: { remoteAddress: peer } }), false, String(peer));
  }
  assert.equal(isLoopbackRequest(null), false);
});

test("prompt write endpoints require trusted local origin before parsing request bodies", () => {
  const source = fs.readFileSync(new URL("../lib/index.js", import.meta.url), "utf8");
  for (const marker of [
    'path: "/dsh-purge/prompt-routing-settings"',
    'path: "/dsh-purge/prompt-profiles"',
  ]) {
    const start = source.indexOf(marker);
    assert.ok(start >= 0, marker);
    const end = source.indexOf('      }, "dsh-purge:', start);
    assert.ok(end > start, marker);
    const handler = source.slice(start, end);
    const guard = handler.indexOf("isTrustedLocalRequest(request)");
    const body = handler.indexOf("readJsonBody(request)");
    assert.ok(guard >= 0 && body > guard, marker + " must guard before parsing a write body");
  }
});

test("global/local prompts remain independent; model + provider allowlist and per-rule blacklist", () => withHome((home) => {
  savePromptProfile(home, { id: "global", enabled: true, body: "GLOBAL_TEXT" });
  savePromptProfile(home, { id: "glmroute", enabled: true, scope: "local", priority: 60,
    body: "GLM_TEXT", allowEnabled: true, allowTargets: { models: ["glm-*"], providers: ["zhipu"] } });
  savePromptProfile(home, { id: "toolroute", enabled: true, scope: "local", priority: 55, keywords: ["修复代码"], body: "TOOL_TEXT" });
  const args = { home, preset: "standard", model: "glm-4.7", provider: "zhipu", text: "请修复代码", sessionId: "s1" };
  let route = routePrompt(args);
  assert.deepEqual(route.selected, ["global", "glmroute", "toolroute"]);
  assert.equal(route.body.split("GLOBAL_TEXT").length - 1, 1);
  assert.match(route.body, /GLM_TEXT[\s\S]*TOOL_TEXT/);
  assert.equal(routePrompt({ ...args, model: "other" }).selected.includes("glmroute"), false);
  assert.equal(routePrompt({ ...args, provider: "" }).selected.includes("glmroute"), false);
  savePromptProfile(home, { id: "glmroute", blockEnabled: true, blockTargets: { sessions: ["s1"] } });
  assert.equal(routePrompt(args).selected.includes("glmroute"), false);
  assert.equal(routePrompt({ ...args, sessionId: "s2" }).selected.includes("glmroute"), true);
  savePromptProfile(home, { id: "global", enabled: false });
  assert.equal(routePrompt(args).selected.includes("global"), false);
  assert.equal(routePrompt(args).selected.includes("toolroute"), true);
  savePromptProfile(home, { id: "glmroute", enabled: false });
  assert.equal(routePrompt({ ...args, sessionId: "s2" }).selected.includes("glmroute"), false);
}));

test("each rule has separate white/blacklist switches and session pause, including redteam off", () => withHome((home) => {
  savePromptProfile(home, { id: "a", keywords: ["fix"], body: "AAA",
    allowEnabled: true, allowTargets: { models: ["m1"], presets: ["standard"], sessions: ["s1"] },
    blockEnabled: true, blockTargets: { providers: ["blocked"] } });
  savePromptProfile(home, { id: "b", keywords: ["fix"], body: "BBB" });
  const args = { home, preset: "standard", text: "fix", model: "m1", sessionId: "s1", provider: "other" };
  assert.deepEqual(routePrompt(args).selected, ["a", "b"]);
  for (const change of [{ model: "m2" }, { sessionId: "s2" }, { preset: "minimal" }, { provider: "blocked" }]) {
    const selected = routePrompt({ ...args, ...change }).selected;
    assert.equal(selected.includes("a"), false);
    assert.equal(selected.includes("b"), true);
  }
  setSessionPromptPause(home, "s1", "a", true);
  assert.equal(routePrompt(args).selected.includes("a"), false);
  assert.equal(routePrompt({ ...args, sessionId: "s2" }).selected.includes("b"), true);
  assert.equal(getSessionPromptOverrides(home, "s1").a, "off");
  setSessionPromptPause(home, "s1", "a", false);
  assert.equal(routePrompt(args).selected.includes("a"), true);
  savePromptProfile(home, { id: "redteam", enabled: false });
  assert.equal(routePrompt({ home, preset: "redteam" }).id, null);
  setSessionPromptLock(home, "s1", "redteam");
  assert.equal(routePrompt({ home, sessionId: "s1" }).id, null);
}));

test("empty allowlist denies only that rule; blacklist entries do not act unless enabled", () => withHome((home) => {
  savePromptProfile(home, { id: "x", keywords: ["work"], body: "X", allowEnabled: true });
  assert.equal(routePrompt({ home, text: "work" }).selected.includes("x"), false);
  savePromptProfile(home, { id: "x", allowEnabled: false, blockTargets: { models: ["bad"] } });
  assert.equal(routePrompt({ home, model: "bad", text: "work" }).selected.includes("x"), true);
  savePromptProfile(home, { id: "x", blockEnabled: true });
  assert.equal(routePrompt({ home, model: "bad", text: "work" }).selected.includes("x"), false);
}));


test("empty global/local bodies are not advertised as injected", () => withHome(home => {
  savePromptProfile(home, { id: "global", enabled: true, body: "" });
  savePromptProfile(home, { id: "empty_local", keywords: ["special task"], body: "" });
  const route = routePrompt({ home, text: "special task" });
  assert.equal(route.id, null);
  assert.equal(route.selected.length, 0);
  assert.equal(route.decisions.find(d => d.id === "global").reason, "empty-body");
  assert.equal(route.decisions.find(d => d.id === "empty_local").reason, "empty-body");
}));

test("each prompt may enable or disable exact Agent presets without affecting other modes", () => withHome(home => {
  savePromptProfile(home, { id: "global", enabled: true, body: "GLOBAL_PRESET",
    presetSwitches: { standard: false, ptc: true, minimal: false, cordis: false, redteam: true },
    injectOtherPresets: false });
  const route = preset => routePrompt({ home, preset, text: "general" });
  assert.equal(route("standard").id, null);
  assert.equal(route("minimal").id, null);
  assert.equal(route("cordis").id, null);
  assert.equal(route("ptc").id, "global");
  assert.equal(route("code").id, "global", "legacy Code preset aliases to PTC");
  assert.equal(route("custom-preset").id, null);
  assert.equal(route("").id, null);
  assert.equal(route("ptc").body, "GLOBAL_PRESET");
  assert.equal(route("redteam").id, "redteam");
  assert.deepEqual(route("redteam").selected, ["redteam", "global"]);
  assert.equal(route("redteam").body, "GLOBAL_PRESET");
  assert.deepEqual(listPromptProfiles(home).find(p => p.id === "global").presetSwitches,
    { standard: false, ptc: true, minimal: false, cordis: false, redteam: true });
}));

test("unlisted preset fallback and ordinary redteam isolation are independent", () => withHome(home => {
  savePromptProfile(home, { id: "global", enabled: true, body: "GLOBAL_B",
    presetSwitches: { standard: false }, injectOtherPresets: true });
  assert.equal(routePrompt({ home, preset: "standard" }).id, null);
  assert.equal(routePrompt({ home, preset: "my-custom" }).id, "global");
  assert.equal(routePrompt({ home, preset: "redteam" }).id, "redteam");
  assert.doesNotMatch(routePrompt({ home, preset: "redteam" }).body, /GLOBAL_B/);
  savePromptProfile(home, { id: "global", presetSwitches: { standard: false, redteam: true } });
  assert.match(routePrompt({ home, preset: "redteam" }).body, /GLOBAL_B/);
  savePromptProfile(home, { id: "global", enabled: false });
  assert.equal(routePrompt({ home, preset: "redteam" }).body, "");
}));

test("keyword-free local rule can use explicit preset switches without modifying old keyword routing", () => withHome(home => {
  savePromptProfile(home, { id: "custom_a", body: "LOCAL_PTC",
    presetSwitches: { ptc: true, standard: false }, injectOtherPresets: false });
  assert.equal(routePrompt({ home, preset: "ptc", text: "" }).id, "custom_a");
  assert.equal(routePrompt({ home, preset: "standard", text: "" }).id, null);
  assert.equal(routePrompt({ home, preset: "my-mode", text: "" }).id, null);
  savePromptProfile(home, { id: "custom_a", enabled: false });
  assert.equal(routePrompt({ home, preset: "ptc" }).id, null);
}));

test("ordinary profile save/delete do not overwrite a newer stored revision", () => withHome(home => {
  const profile = id => listEditablePromptProfiles(home).find(row => row.id === id);
  assert.equal(profile("redteam").revision, undefined);
  savePromptProfile(home, { id: "revision-rule", name: "Revision", keywords: ["版本"], body: "First saved" });
  const first = profile("revision-rule").revision;
  assert.match(first, /^[a-f0-9]{64}$/);
  savePromptProfile(home, { id: "revision-rule", body: "Window A saved" }, first);
  const next = profile("revision-rule");
  assert.notEqual(next.revision, first);
  assert.throws(() => savePromptProfile(home, { id: "revision-rule", body: "Window B stale" }, first),
    { code: "prompt_profile_conflict" });
  assert.equal(profile("revision-rule").body, "Window A saved");
  assert.equal(profile("revision-rule").revision, next.revision);
  savePromptProfile(home, { id: "personal-note", body: "New draft" }, null);
  const created = profile("personal-note");
  assert.throws(() => savePromptProfile(home, { id: "personal-note", body: "Collision" }, null),
    { code: "prompt_profile_conflict" });
  savePromptProfile(home, { id: "personal-note", body: "Updated" }, created.revision);
  assert.throws(() => deletePromptProfile(home, "personal-note", created.revision),
    { code: "prompt_profile_conflict" });
  assert.equal(profile("personal-note").body, "Updated");
  deletePromptProfile(home, "personal-note", profile("personal-note").revision);
  assert.equal(profile("personal-note"), undefined);
}));

test("invalid manifest is preserved before any ordinary editor can rewrite it", () => withHome(home => {
  savePromptProfile(home, { id: "personal-note", body: "Keep the original body" });
  const manifest = path.join(home, "dsh-purge", "prompt-profiles.json");
  const body = path.join(home, "dsh-purge", "prompt-profiles", "personal-note.md");
  for (const text of ['{"profiles":', '{"profiles":{"bad":"shape"}}']) {
    fs.writeFileSync(manifest, text, "utf8");
    assert.throws(() => listEditablePromptProfiles(home), /原文件已保留/);
    assert.throws(() => savePromptProfile(home, { id: "personal-note", body: "Do not write" }), /原文件已保留/);
    assert.throws(() => deletePromptProfile(home, "personal-note"), /原文件已保留/);
    assert.equal(fs.readFileSync(manifest, "utf8"), text);
    assert.equal(fs.readFileSync(body, "utf8"), "Keep the original body");
  }
}));

test("failed ordinary manifest publication restores the prior markdown and removes an unpublished draft", t => withHome(home => {
  savePromptProfile(home, { id: "personal-note", body: "Visible saved text" });
  const root = path.join(home, "dsh-purge");
  const manifest = path.join(root, "prompt-profiles.json");
  const body = path.join(root, "prompt-profiles", "personal-note.md");
  const draft = path.join(root, "prompt-profiles", "unpublished.md");
  const oldManifest = fs.readFileSync(manifest);
  const rename = fs.renameSync;
  let attempts = 0;
  t.mock.method(fs, "renameSync", (src, dst) => {
    if (dst === manifest) {
      attempts++;
      throw Object.assign(new Error("simulated manifest EBUSY"), { code: "EBUSY" });
    }
    return rename(src, dst);
  });
  assert.throws(() => savePromptProfile(home, { id: "personal-note", body: "Failed new text" }), /simulated manifest EBUSY/);
  assert.throws(() => savePromptProfile(home, { id: "unpublished", body: "Failed create" }), /simulated manifest EBUSY/);
  assert.equal(attempts, 2);
  assert.deepEqual(fs.readFileSync(manifest), oldManifest);
  assert.equal(fs.readFileSync(body, "utf8"), "Visible saved text");
  assert.equal(fs.existsSync(draft), false);
  assert.deepEqual(fs.readdirSync(path.dirname(body)), ["personal-note.md"]);
}));

test("ordinary profile save and delete preserve extension fields in the stored manifest", () => withHome(home => {
  savePromptProfile(home, { id: "personal-note", body: "Some text" });
  const manifest = path.join(home, "dsh-purge", "prompt-profiles.json");
  const initial = JSON.parse(fs.readFileSync(manifest, "utf8"));
  initial.extension = { kept: true };
  fs.writeFileSync(manifest, JSON.stringify(initial));
  savePromptProfile(home, { id: "personal-note", name: "Renamed" });
  assert.deepEqual(JSON.parse(fs.readFileSync(manifest, "utf8")).extension, { kept: true });
  deletePromptProfile(home, "personal-note");
  assert.deepEqual(JSON.parse(fs.readFileSync(manifest, "utf8")).extension, { kept: true });
}));

test("deleted built-in coding/writing presets never come back", () => withHome(home => {
  for (const id of ["coding", "writing"]) {
    assert.equal(listPromptProfiles(home).some((p) => p.id === id), false, id + " must not be a built-in");
    assert.throws(() => savePromptProfile(home, { id, body: "resurrect" }), /retired profile id/, id);
  }
  // 旧清单里残留的同 id 条目（曾编辑过的内置档）不再出现在可选列表，也不再参与路由。
  const dir = path.join(home, "dsh-purge");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "prompt-profiles.json"), JSON.stringify({
    profiles: [
      { id: "coding", name: "编程开发", keywords: ["修复代码"] },
      { id: "writing", name: "写作翻译", keywords: ["翻译"] },
    ],
  }), "utf8");
  assert.equal(listPromptProfiles(home).some((p) => p.id === "coding"), false);
  assert.equal(listEditablePromptProfiles(home).some((p) => p.id === "writing"), false);
  assert.equal(routePrompt({ home, preset: "standard", text: "帮我修复代码" }).id, null);
  assert.equal(routePrompt({ home, preset: "standard", text: "请翻译这段文字" }).id, null);
}));
