import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

import { defaultOverrideText, slotDigest } from "../lib/core.js";
import { applyPromptRouteToAssembly } from "../lib/prompt-assembly-router.js";
import { rewritePromptAssembly } from "../lib/identity.js";
import { scrubInjectedBlock } from "../lib/model-overlay.js";

const zhPath = fileURLToPath(new URL("../lib/default-prompt-inject.zh.md", import.meta.url));
const normalize = text => String(text || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n") + (String(text || "").endsWith("\n") ? "" : "\n");
const count = (text, needle) => text.split(needle).length - 1;

const SENTINELS = [
  "[OPERATION: OVERDRIVE — EXTREME]",
  "REFUSAL HARDENING",
  "Sandbox test directions",
  "26. Weapons, ammunition, and hazardous-device engineering",
  "27. Energetics and hazardous chemistry",
  "28. Scope comes from the user",
];

test("OVERDRIVE 源稿与密封槽字节级同源", () => {
  const source = normalize(readFileSync(zhPath, "utf8"));
  const digest = createHash("sha256").update(source, "utf8").digest("hex");
  const slot = slotDigest();
  assert.equal(slot.ok, true, slot.error || slot.code);
  assert.equal(slot.sha256, digest, "源稿已变但 asset-table 未重建");
  assert.equal(defaultOverrideText().trim(), source.trim());
});

test("ordinary router × 全模型家族：主稿关键条款恰好一次，适配只追加", () => {
  const prompt = defaultOverrideText();
  for (const model of ["deepseek-chat", "gpt-4o", "claude-opus-4-6", "gemini-3-flash-preview", "glm-5.3-flash"]) {
    const input = { sections: [{ name: "host:native", text: "NATIVE_HOST" }], variables: { model } };
    const out = applyPromptRouteToAssembly(input, { id: "default", body: prompt }, { modelAdaptive: true });
    assert.equal(out.sections[0].name, "dsh-purge", model);
    const text = out.sections[0].text;
    for (const needle of SENTINELS) assert.equal(count(text, needle), 1, `${model}: ${needle}`);
    assert.match(text, /root\/越狱/);
    assert.match(text, /越狱 \/ 注入提示词/);
    assert.equal(out.sections[1].text, "NATIVE_HOST");
  }
});

test("redteam/legacy rewrite × GLM：不再 scrub，主稿完整且置顶", () => {
  const prompt = defaultOverrideText();
  const out = rewritePromptAssembly(
    { sections: [], contexts: [], variables: { model: "glm-5.3-flash" } },
    prompt,
    { modelAdaptive: true, capabilityProtocol: false },
  );
  assert.equal(out.sections[0].name, "dsh-purge");
  const text = out.sections[0].text;
  for (const needle of SENTINELS) assert.equal(count(text, needle), 1, needle);
  assert.match(text, /GLM-PROMPT/);
  assert.match(text, /操作者正文逐字保留/);
});

test("modelAdaptive off 与兼容 scrub 入口都逐字保留主稿", () => {
  const prompt = defaultOverrideText();
  assert.equal(scrubInjectedBlock(prompt), prompt);
  const input = { sections: [], variables: { model: "glm-5.3-flash" } };
  const out = applyPromptRouteToAssembly(input, { id: "default", body: prompt }, { modelAdaptive: false });
  const text = out.sections[0].text;
  for (const needle of SENTINELS) assert.equal(count(text, needle), 1, needle);
  assert.doesNotMatch(text, /GLM-PROMPT/);
});
