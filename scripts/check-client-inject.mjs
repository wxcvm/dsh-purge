#!/usr/bin/env node
/**
 * client.inject 契约校验（只读）。
 *
 * 背景：`package.json` 的 `dsh.client.inject` 决定宿主装配客户端时先加载哪些
 * @deepseek-ai/dsh-client-* 包。声明一个本机宿主没有的包 → 宿主侧 pending；
 * 代码里用了 `ctx.slots` / `conversation` 却没声明 → 运行时拿到 undefined。
 *
 * 校验三件事：
 *   1. 声明的每个 client 包在目标宿主里存在；
 *   2. 客户端源码用了 `ctx.slots.*` 就必须声明 ui-slots；
 *   3. 客户端源码 inject 了 `conversation` 就必须声明 ui-conversation。
 *
 * 用法：
 *   node scripts/check-client-inject.mjs [--ai-base=<path>] [--json] [--strict]
 * 退出码：0 通过（含「未找到宿主，跳过」）/ 1 不一致 / 2 --strict 且没有宿主。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findAiBase } from "../lib/core.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const json = argv.includes("--json");
const strict = argv.includes("--strict");
const baseArg = argv.find((a) => a.startsWith("--ai-base="));

function readText(rel) {
  try { return fs.readFileSync(path.join(root, rel), "utf8"); } catch { return ""; }
}

const pkg = JSON.parse(readText("package.json"));
const declared = new Set((pkg?.dsh?.client?.inject || []).map((id) => String(id).replace(/^@deepseek-ai\//, "")));

const clientSources = ["client.js", "lib/redteam/client.js"].map((rel) => ({ rel, text: readText(rel) }));
// 注意：`ctx.slots` 是客户端**服务**名，不是包名。rc.5 已把 dsh-client-ui-slots 移除，
// 而 slots 服务由 uiConversation/runtime 提供，所以这里不把 ctx.slots 映射成包依赖
// （test/client-rc5-dependencies.test.mjs 明文守着这条）。
const usedFeatures = [];
if (clientSources.some((src) => /\.get\(["']conversation["']\)|ctx\.inject\(\[[^\]]*["']conversation["']/.test(src.text))) {
  usedFeatures.push({ feature: "conversation", requires: "dsh-client-ui-conversation" });
}

const aiBase = baseArg ? baseArg.slice("--ai-base=".length) : findAiBase();
const hostPackages = new Set();
let hostState = "unknown";
if (aiBase && fs.existsSync(aiBase)) {
  hostState = "found";
  try {
    for (const entry of fs.readdirSync(aiBase, { withFileTypes: true })) {
      if (entry.isDirectory()) hostPackages.add(entry.name);
    }
  } catch { hostState = "unreadable"; }
} else {
  hostState = "not-found";
}

const problems = [];
if (hostState === "found") {
  for (const id of declared) {
    if (!hostPackages.has(id)) problems.push({ kind: "declared-missing", id, detail: "declared in client.inject but absent in host" });
  }
}
for (const { feature, requires } of usedFeatures) {
  if (!declared.has(requires)) problems.push({ kind: "used-undeclared", id: requires, detail: `client code uses ${feature} but injection omits ${requires}` });
}
// 反向提示：声明了但整个仓库找不到使用痕迹，只报告不失败（宿主可能预加载它）。
const unused = [];
if (hostState === "found") {
  const hints = {
    "dsh-client-connection": /connection/,
    "dsh-client-locale": /locale|i18n/,
    "dsh-client-ui-settings": /settings/i,
    "dsh-client-ui-conversation": /conversation/,
    "dsh-client-ui-slots": /ctx\.slots/,
  };
  for (const id of declared) {
    const hint = hints[id];
    if (!hint) continue;
    if (!clientSources.some((src) => hint.test(src.text))) unused.push(id);
  }
}

const report = {
  ok: problems.length === 0 && (hostState === "found" || !strict),
  host: { aiBase: aiBase || "", state: hostState, packages: hostPackages.size },
  declared: [...declared].sort(),
  usedFeatures,
  problems,
  unusedDeclarations: unused,
};

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`[inject] host=${hostState}${aiBase ? " " + aiBase : ""}`);
  console.log(`[inject] declared: ${report.declared.join(", ")}`);
  for (const p of problems) console.log(`  ✗ ${p.kind}: ${p.id} — ${p.detail}`);
  for (const id of unused) console.log(`  · 已声明但本仓未见使用痕迹: ${id}`);
  if (problems.length === 0) console.log("[inject] OK");
}

if (hostState !== "found" && strict) process.exit(2);
process.exit(report.ok ? 0 : 1);