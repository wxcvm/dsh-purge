/**
 * 注入正文的生命周期工具：版本、差异、可安全合并。
 *
 * 背景：`~/.dsh/prompt-inject.md` 只在「不存在/空」或「仍等于内置默认」时被刷新。
 * 用户改过一次之后，仓库里默认正文的改进永远进不到活环境——实测这台机器上
 * 正文是上游 IrisCode 血统的 39KB 版本，与仓库默认（小码酱/OVERDRIVE）完全不同源。
 *
 * 这里不自动改写用户正文：只提供
 *   · 版本/来源对照（disk vs bundled vs 上次 seed 的 hash）
 *   · 差异清单（缺哪些小节）
 *   · 按小节合并（只在末尾追加缺失小节，原文逐字不动）
 *
 * 所有函数都是纯读或返回新文本；写盘只发生在 CLI `--write`，且先留 .bak。
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  defaultOverrideText,
  overrideStatePath,
  readPromptInjectFileSync,
  findOverrideFile,
} from "./core.js";

export function hashBody(text) {
  return createHash("sha256").update(String(text ?? ""), "utf8").digest("hex").slice(0, 16);
}

/** 按 `## ` 二级标题切小节；第一个标题前的引导语算 preamble。 */
export function splitPromptSections(text) {
  const source = String(text ?? "").replace(/\r\n/g, "\n");
  const lines = source.split("\n");
  const sections = [];
  let current = null;
  for (const line of lines) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      if (current) sections.push(current);
      current = { title: heading[1].trim(), lines: [line] };
      continue;
    }
    if (current) current.lines.push(line);
  }
  if (current) sections.push(current);
  const seen = new Map();
  return sections.map((section) => {
    const base = slugOf(section.title);
    const count = seen.get(base) || 0;
    seen.set(base, count + 1);
    return { id: count === 0 ? base : `${base}-${count + 1}`, title: section.title, text: section.lines.join("\n") };
  });
}

function slugOf(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[`*_>#]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "section";
}

/**
 * 合并：把 bundled 有、disk 没有的小节追加到末尾，原文一字不改。
 * @returns {{text:string, added:Array<{id:string,title:string}>, skipped:number}}
 */
export function mergePromptBody(bundled, disk) {
  const target = String(disk ?? "");
  const existing = new Set(splitPromptSections(target).map((section) => section.title.trim()));
  const additions = [];
  for (const section of splitPromptSections(bundled)) {
    if (existing.has(section.title.trim())) continue;
    additions.push(section);
  }
  if (additions.length === 0) return { text: target, added: [], skipped: 0 };
  const chunks = additions.map((section) =>
    `<!-- dsh-purge:section id=${section.id} -->\n${section.text.trim()}`);
  const joiner = target.trim() ? "\n\n" : "";
  return {
    text: `${target.replace(/\s+$/, "")}${joiner}${chunks.join("\n\n")}\n`,
    added: additions.map((section) => ({ id: section.id, title: section.title })),
    skipped: 0,
  };
}

/** 读 override 状态（上次 seed 记录），坏文件按不存在处理。 */
function readState(home) {
  try {
    return JSON.parse(fs.readFileSync(overrideStatePath(home), "utf8"));
  } catch {
    return null;
  }
}

/**
 * 体检：磁盘正文 vs 内置默认 vs 上次 seed 记录。
 * @returns {{path:string, exists:boolean, bytes:number, diskHash:string, bundledHash:string,
 *   sameAsBundled:boolean, userCustom:boolean, lastSeed:string, missingSections:Array, sections:number}}
 */
export function promptBodyState(home) {
  const root = path.normalize(String(home || ""));
  const fp = root ? findOverrideFile(root) : "";
  const bundled = defaultOverrideText();
  // 统一用 16 位短 hash，和 diskHash 可直接比较；完整 seedHash 仍由 override 状态保存。
  const bundledHash = hashBody(bundled);
  let disk = "";
  try { disk = readPromptInjectFileSync(root); } catch { disk = ""; }
  const diskHash = hashBody(disk);
  const state = readState(root);
  const existing = new Set(splitPromptSections(disk).map((section) => section.title.trim()));
  const missingSections = splitPromptSections(bundled)
    .filter((section) => !existing.has(section.title.trim()))
    .map((section) => ({ id: section.id, title: section.title }));
  return {
    path: fp,
    exists: Boolean(fp && fs.existsSync(fp)),
    bytes: Buffer.byteLength(disk, "utf8"),
    diskHash,
    bundledHash,
    sameAsBundled: Boolean(disk.trim()) && diskHash === bundledHash,
    userCustom: state?.customized === true || (Boolean(disk.trim()) && diskHash !== bundledHash),
    lastSeed: String(state?.seedHash || ""),
    missingSections,
    sections: splitPromptSections(disk).length,
  };
}

/** 写回合并结果（先备份）。只给 CLI 显式 --write 用。 */
export function writeMergedBody(home, text) {
  const fp = findOverrideFile(home);
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12);
  if (fs.existsSync(fp)) fs.copyFileSync(fp, `${fp}.bak-${stamp}`);
  const tmp = `${fp}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text, "utf8");
  fs.renameSync(tmp, fp);
  return { path: fp, backup: fs.existsSync(`${fp}.bak-${stamp}`) ? `${fp}.bak-${stamp}` : "" };
}