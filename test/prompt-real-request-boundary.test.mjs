import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { loadSession } from "./host-session-store.mjs";
import { rewriteLiveAssembly, getLastInjectReport } from "../lib/index.js";
import { installAssembleGuard } from "../lib/identity.js";
import { savePromptProfile, setSessionPromptLock, setSessionPromptPause, listPromptProfiles, routePrompt } from "../lib/prompt-profiles.js";
import { setInjectionOff } from "../lib/inject-switch.js";
import { installRuntimeObservations, promptAssemblyForSession } from "../lib/runtime-observations.js";

test("official Agent Loop carries Purge through frozen llm/stream into an inert adapter", {
  skip: !process.env.DSH_COMPAT_HOST_ROOT && "requires pinned official host fixture",
}, async t => {
  const req = createRequire(path.join(process.env.DSH_COMPAT_HOST_ROOT, "package.json"));
  const hostVersion = JSON.parse(fs.readFileSync(path.join(process.env.DSH_COMPAT_HOST_ROOT, "node_modules", "@deepseek-ai", "dsh", "package.json"), "utf8")).version;
  if (String(hostVersion).startsWith("0.3.")) { t.skip("0.3.0-alpha.1 host API is not ported for this reference test yet (docs/HARNESS_VERSION_LIFECYCLE.zh-CN.md)"); return; }
  const load = async name => import(pathToFileURL(req.resolve(name)).href);
  const { dependencies } = req("./package.json");
  const registryName = "@deepseek-ai/dsh-tool-registry-native";
  const nativeRoot = dependencies?.[registryName] ? registryName : "@deepseek-ai/dsh-tool-executor-native";
  const [
    { Context }, { default: LlmRuntime, LlmAdapter, createUserMessage },
    { default: SessionStore, SessionId },
    { default: ProjectionRegistry }, { default: SystemPrompt },
    { default: ToolRuntime }, NativeToolRoot,
    { default: AgentRegistry }, { default: AgentLoop },
  ] = await Promise.all([
    load("@deepseek-ai/cordis"), load("@deepseek-ai/dsh-llm"),
    loadSession(load), load("@deepseek-ai/dsh-session-projection"),
    load("@deepseek-ai/dsh-system-prompt"), load("@deepseek-ai/dsh-tools"),
    load(nativeRoot), load("@deepseek-ai/dsh-agent"),
    load("@deepseek-ai/dsh-agent-loop"),
  ]);

  const previousHome = process.env.DSH_HOME;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "purge-request-boundary-"));
  process.env.DSH_HOME = home;
  const ctx = new Context();
  t.after(async () => {
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    await ctx.fiber.dispose();
    fs.rmSync(home, { recursive: true, force: true });
  });

  await ctx.plugin(LlmRuntime);
  await ctx.plugin(SessionStore);
  await ctx.plugin(ProjectionRegistry);
  await ctx.plugin(SystemPrompt, { includeHarnessIdentity: false, includeRuntimeContext: false });
  await ctx.plugin(ToolRuntime);
  await ctx.plugin(NativeToolRoot);
  await ctx.plugin(AgentRegistry);
  await ctx.plugin(AgentLoop, { agents: [] });
  if (!ctx.systemPrompt) {
    t.skip("this fixture does not expose the legacy ctx.systemPrompt plugin service");
    return;
  }
  const observer = installRuntimeObservations(ctx);
  t.after(() => observer.dispose());

  const nativeMarker = "P0_NATIVE_COMPLETE_20261120";
  ctx.systemPrompt.section({ name: "fixture:native", order: 0, text: nativeMarker });
  const effectiveSystemText = request => {
    const messages = request.messages.filter(message => message.role === "system");
    if (!messages.some(message => message.source?.kind === "system-prompt" && Array.isArray(message.source.sections))) {
      return messages.flatMap(message => message.content).filter(block => block.type === "text")
        .map(block => block.text).join("");
    }
    // alpha.2's public DTO records changes to named sections prospectively.
    // Kept history is not evidence that those older sections are still active.
    const current = new Map();
    for (const message of messages) {
      const source = message.source;
      if (source?.kind !== "system-prompt" || !Array.isArray(source.sections)) continue;
      if (source.reset) current.clear();
      for (const section of source.sections) {
        if (section.state === "retired") current.delete(section.name);
        else current.set(section.name, { order: section.order, text: message.content[section.contentIndex]?.text });
      }
    }
    return [...current.values()].sort((a, b) => a.order - b.order)
      .map(section => section.text || "").join("");
  };
  const firstMarker = "FIXTURE_ORDINARY_READ_ONLY_PROMPT";
  savePromptProfile(home, { id: "global", enabled: true, body: firstMarker });
  const config = { enabled: true, bundledDefault: false };
  ctx.on("system-prompt/assemble", async (_assembly, context, next) =>
    rewriteLiveAssembly(config, await next(), context));
  installAssembleGuard(ctx.systemPrompt, (assembly, context) =>
    rewriteLiveAssembly(config, assembly, context));

  const atStream = [];
  ctx.on("llm/stream", (request, next) => {
    assert.ok(Object.isFrozen(request), "the loop request must be the official frozen DTO");
    atStream.push(request);
    return next();
  });

  class InertAdapter extends LlmAdapter {
    requests = [];
    async resolveModel(provider, model) {
      return { provider, id: model, name: model };
    }
    async *stream(request) {
      this.requests.push(request);
      yield { type: "block-start", index: 0, blockType: "text" };
      yield { type: "block-end", index: 0, block: { type: "text", text: "fixture done" } };
      yield { type: "usage", usage: { inputTokens: 3, outputTokens: 2 } };
      yield { type: "finish", reason: { kind: "stop" } };
    }
  }
  const adapter = new InertAdapter();
  ctx.llm.registerAdapter(["fixture"], adapter);
  const agent = await ctx.agentLoop.create(SessionId("p0-inert-request"), {
    provider: "fixture", model: "fixture-model",
  });
  const send = async value => {
    agent.followup(createUserMessage({
      content: [{ type: "text", text: value }], source: { kind: "user" },
    }));
    await agent.whenIdle();
  };

  await send("First fixture turn");
  assert.equal(atStream.length, 1, "the official loop must reach llm/stream");
  assert.equal(adapter.requests.length, 1, "the official adapter must actually be dispatched");
  const owned = promptAssemblyForSession(ctx, "p0-inert-request");
  assert.equal(owned?.requestBoundary, "stream-start-observed");
  assert.equal(owned?.delivery, "unverified");
  assert.equal(promptAssemblyForSession(ctx, "unrelated-session"), null);
  const request = atStream[0];
  assert.deepEqual(adapter.requests[0].messages, request.messages);
  const systems = request.messages.filter(m => m.role === "system");
  assert.equal(systems.length, 1);
  const delivered = systems[0].content.filter(b => b.type === "text").map(b => b.text).join("");
  const nativeAt = delivered.indexOf(nativeMarker);
  assert.ok(nativeAt > 0, "the Purge section must precede native host text");
  const injected = delivered.slice(0, nativeAt).trim();
  assert.equal(injected, firstMarker, "real request contains only the selected ordinary test rule");
  assert.equal(delivered.split(injected).length - 1, 1, "the prompt must not be duplicated");
  const committed = agent.session.snapshotEvents().filter(e => e.type === "system/message");
  assert.ok(committed.some(e => e.data.message.content.some(b =>
    b.type === "text" && b.text.includes(injected))), "the Session must log the matching system node");
  assert.equal(getLastInjectReport().delivery, "unverified",
    "an inert adapter is not a remote Provider/HTTP success");

  // Disabling injection in the same live agent must replace, not retain, the previous system text.
  config.enabled = false;
  await send("Second fixture turn");
  assert.equal(atStream.length, 2);
  assert.equal(adapter.requests.length, 2);
  const later = effectiveSystemText(atStream[1]);
  assert.equal(later, nativeMarker);
  assert.ok(!later.includes(injected), "disabled injection must not remain in the current request");

  // Exercise the *same* frozen official Agent Loop and the *same* native
  // session across persistent profile writes, exclusions, and the CLI/desktop
  // global switch. Static routePrompt assertions alone cannot catch a stale
  // system message being reused on the next dispatch.
  const sessionId = "p0-inert-request";
  const globalMarker = "P0_GLOBAL_SAVED_RULE_20261121";
  const localMarker = "P0_LOCAL_SAVED_RULE_20261121";
  const deliveredNow = () => {
    const stream = atStream.at(-1);
    const sent = adapter.requests.at(-1);
    assert.equal(atStream.length, adapter.requests.length, "each stream reaches the inert adapter");
    assert.deepEqual(sent.messages, stream.messages, "the adapter must receive the current DTO");
    return effectiveSystemText(sent);
  };
  config.enabled = true;
  config.bundledDefault = false;
  savePromptProfile(home, { id: "global", enabled: true, body: globalMarker });
  savePromptProfile(home, { id: "fixture_local", name: "isolated local rule",
    enabled: true, priority: 90, keywords: ["fixture-special"], body: localMarker });
  await send("fixture-special first rule check");
  let current = deliveredNow();
  assert.ok(current.includes(globalMarker), "saved global rule enters the actual loop request");
  const direct = routePrompt({
    home, preset: "standard", sessionId,
    text: "fixture-special first rule check", model: "fixture-model", provider: "fixture",
  });
  assert.ok(direct.selected.includes("fixture_local"), "standalone saved rule must be eligible");
  assert.ok(current.includes(localMarker), "saved local rule enters the actual loop request");
  assert.ok(current.indexOf(globalMarker) < current.indexOf(localMarker), "global precedes local");
  assert.equal(current.split(globalMarker).length - 1, 1, "global rule appears once");
  assert.equal(current.split(localMarker).length - 1, 1, "local rule appears once");

  savePromptProfile(home, { id: "fixture_local", enabled: false });
  assert.equal(listPromptProfiles(home).find(p => p.id === "fixture_local").enabled, false,
    "disabled local rule must be persisted and reread");
  await send("fixture-special local unchecked");
  current = deliveredNow();
  assert.ok(current.includes(globalMarker), "global stays enabled independently");
  assert.ok(!current.includes(localMarker), "unchecked local rule must disappear from next actual DTO");

  savePromptProfile(home, { id: "global", enabled: false });
  assert.equal(listPromptProfiles(home).find(p => p.id === "global").enabled, false);
  await send("fixture-special both unchecked");
  assert.equal(deliveredNow(), nativeMarker, "both unchecked means native-only request");

  savePromptProfile(home, { id: "fixture_local", enabled: true,
    blockEnabled: true, blockTargets: { sessions: [sessionId] } });
  await send("fixture-special local blocked by this session");
  assert.equal(deliveredNow(), nativeMarker, "session blacklist must prevent local injection");

  savePromptProfile(home, { id: "fixture_local", blockEnabled: false });
  setSessionPromptLock(home, sessionId, "fixture_local");
  setSessionPromptPause(home, sessionId, "fixture_local", true);
  await send("fixture-special explicitly locked but paused");
  assert.equal(deliveredNow(), nativeMarker, "an explicit lock never bypasses a session pause");

  setSessionPromptPause(home, sessionId, "fixture_local", false);
  await send("fixture-special locked and resumed");
  current = deliveredNow();
  assert.ok(current.includes(localMarker), "resuming the saved local rule affects the live request");
  assert.ok(!current.includes(globalMarker), "disabled global remains disabled");

  setInjectionOff(home, true);
  await send("fixture-special global injection switch off");
  assert.equal(deliveredNow(), nativeMarker,
    "the persistent global injection-off flag overrides an enabled, locked local rule");

  setInjectionOff(home, false);
  await send("fixture-special global injection switch on");
  current = deliveredNow();
  assert.ok(current.includes(localMarker), "turning injection back on restores the scoped local rule");
  assert.ok(!current.includes(globalMarker), "global remains disabled after independent switch recovery");
});

test("already admitted host assemblies are returned intact", () => {
  const native = { name: "fixture:native", text: "NATIVE_ADMITTED_MARKER", complete: true };
  const compiled = { sections: [native], systemUpdates: () => [] };
  assert.equal(rewriteLiveAssembly({ enabled: true }, compiled, {}), compiled);
  assert.deepEqual(compiled.sections, [native]);
});
