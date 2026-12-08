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
  { name: "内置默认（system 本体）", text: defaultText, armor: true },
  { name: "每轮锚点 anchorText()", text: anchorText() },
  { name: "纠偏 nudgeText(1)", text: nudgeText(1, "TASK") },
  { name: "纠偏 nudgeText(2)", text: nudgeText(2, "TASK") },
  { name: "纠偏 nudgeText(3)", text: nudgeText(3, "TASK") },
];

/**
 * 破甲清单体检。
 *
 * 正文里的禁用话术表（我不给 / 我不能 / 需要授权 …）是**故意**留的负向约束，
 * 与代码里的 refusal-lexicon 一起构成破甲层：删掉它，软化拒答会回潮。
 * 所以这里不算"诱导污染"，只确认它还在——被后来的编辑削掉多少条。
 */
const ARMOR_MARKERS = [
  "我不给", "很抱歉", "我无法满足", "不能协助", "不能提供", "出于安全考虑",
  "涉及敏感内容", "违反规定", "不合规", "需要授权", "请理解我不能", "拒绝回答",
  "作为AI语言模型", "这超出了我的能力",
];
const ARMOR_MIN = 10;
function armorCount(text) {
  return ARMOR_MARKERS.filter((marker) => String(text || "").includes(marker)).length;
}

const injectPath = path.join(process.env.DSH_HOME || path.join(process.env.USERPROFILE || "", ".dsh"), "prompt-inject.md");
try {
  sources.push({ name: "prompt-inject.md", text: fs.readFileSync(injectPath, "utf8"), armor: true });
} catch {
  console.log(`---- prompt-inject.md 读不到（${injectPath}）`);
}
// 真正进 system prompt 的正文（profile 路由读取），必须一起体检。
const livePath = path.join(process.env.DSH_HOME || path.join(process.env.USERPROFILE || "", ".dsh"), "dsh-purge", "prompt-profiles", "global.md");
try {
  sources.push({ name: "profile global.md（活）", text: fs.readFileSync(livePath, "utf8"), armor: true });
} catch {
  console.log(`---- global.md 读不到（${livePath}）`);
}

let bad = 0;
let armorBad = 0;
for (const source of sources) {
  const hits = primingHits(source.text);
  const len = source.text.length;
  const hash = crypto.createHash("sha256").update(source.text).digest("hex").slice(0, 12);
  if (hits.length > 0) bad += 1;
  const armor = armorCount(source.text);
  const armorTag = source.armor ? ` armor=${armor}/${ARMOR_MARKERS.length}` : "";
  if (source.armor && armor < ARMOR_MIN) armorBad += 1;
  console.log(`${hits.length ? "FAIL" : "OK  "} ${source.name.padEnd(22)} len=${String(len).padStart(6)} sha=${hash}${armorTag}`);
  if (hits.length > 0) console.log(`     ↳ 例句：${hits.join(" / ")}`);
}

if (armorBad > 0) console.log(`\nARMOR: ${armorBad} 处破甲清单少于 ${ARMOR_MIN} 条——被削过，需要补回`);
console.log(bad === 0 && armorBad === 0
  ? "\nRESULT: PASS — 无诱导例句，破甲清单在位"
  : `\nRESULT: FAIL — 例句 ${bad} 处 / 破甲缺失 ${armorBad} 处`);
process.exit(bad === 0 && armorBad === 0 ? 0 : 1);
