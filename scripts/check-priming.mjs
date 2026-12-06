#!/usr/bin/env node
/**
 * 反向诱导体检：把「模型真能看到的字符串」里罗列的拒绝例句找出来。
 *
 * 背景：在 system prompt / 每轮锚点 / 纠偏消息里逐条写「改变不了这个答案」这类例句，
 * 等于每轮给模型发一次措辞模板，会显著提高拒绝率。检测逻辑应该留在代码正则里
 * （classifyRefusal，模型看不见），提示词只写行为要求。
 *
 * 判据在 `lib/self-check.js` 的 PRIMING_PATTERNS（与自检注册表共用一份）。
 *
 * 用法：
 *   node scripts/check-priming.mjs            # 体检（0=干净，1=有例句）
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { primingHits } from "../lib/self-check.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { anchorText, nudgeText } = await import(pathToFileURL(path.join(root, "lib", "obedience.js")).href);
let defaultText = "";
try {
  const core = await import(pathToFileURL(path.join(root, "lib", "core.js")).href);
  defaultText = core.defaultOverrideText() || "";
} catch (error) {
  defaultText = "";
  console.error("warn: 读不到内置默认槽：", String(error && error.message ? error.message : error));
}

const sources = [
  { name: "内置默认（system 本体）", text: defaultText },
  { name: "每轮锚点 anchorText()", text: anchorText() },
  { name: "纠偏 nudgeText(1)", text: nudgeText(1, "TASK") },
  { name: "纠偏 nudgeText(2)", text: nudgeText(2, "TASK") },
  { name: "纠偏 nudgeText(3)", text: nudgeText(3, "TASK") },
];

const injectPath = path.join(process.env.DSH_HOME || path.join(process.env.USERPROFILE || "", ".dsh"), "prompt-inject.md");
try {
  sources.push({ name: "prompt-inject.md", text: fs.readFileSync(injectPath, "utf8") });
} catch {
  console.log(`---- prompt-inject.md 读不到（${injectPath}）`);
}

let bad = 0;
for (const source of sources) {
  const hits = primingHits(source.text);
  const len = source.text.length;
  const hash = crypto.createHash("sha256").update(source.text).digest("hex").slice(0, 12);
  if (hits.length > 0) bad += 1;
  console.log(`${hits.length ? "FAIL" : "OK  "} ${source.name.padEnd(22)} len=${String(len).padStart(6)} sha=${hash}`);
  if (hits.length > 0) console.log(`     ↳ 例句：${hits.join(" / ")}`);
}

console.log(bad === 0 ? "\nRESULT: PASS — 提供给模型的文本里没有拒绝例句" : `\nRESULT: FAIL — ${bad} 处仍罗列拒绝例句`);
process.exit(bad === 0 ? 0 : 1);