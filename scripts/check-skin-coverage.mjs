/**
 * 皮肤覆盖率检查：嵌入的 `__DSH_PRODUCT_SKIN_*` CSS 里有多少类真的被 JSX 用到。
 *
 * 为什么要有这个脚本：`scripts/build-client.mjs` 会把上游 16 个 `*-view.css`
 * 原样嵌进 `lib/redteam/client.js`，但 JSX 组件不一定跟着移植。只断言
 * "CSS 文件存在 + 被嵌入"（`test/upstream-file-parity.test.mjs`）会让
 * "皮肤有、页面没有" 永远绿。这个脚本按前缀统计**死类**，把缺口量化。
 *
 * 用法：
 *   node scripts/check-skin-coverage.mjs            打印按前缀分组的三列表
 *   node scripts/check-skin-coverage.mjs --json     输出 JSON
 *   node scripts/check-skin-coverage.mjs --max-dead=440   超过阈值时退出码 1
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const BEGIN = "/* __DSH_PRODUCT_SKIN_BEGIN__ */";
const END = "/* __DSH_PRODUCT_SKIN_END__ */";

/** 上游子页面家族：前缀 → 这一组类属于哪个页面。顺序即报告顺序。 */
export const SKIN_FAMILIES = [
  ["rt-ov-", "态势总览工作台"],
  ["rt-skills-", "技能库"],
  ["rt-session-map-", "会话关系图"],
  ["rt-settings-", "设置页壳"],
  ["rt-ledger-", "战果台账"],
  ["rt-proxy-", "代理设置"],
  ["rt-collab-", "协作空间"],
  ["rt-r2-", "报告 R2"],
  ["rt-file-", "凭据与文件"],
  ["rt-nav-", "分组导航壳"],
];

export function readSplit(file) {
  const source = readFileSync(file, "utf8");
  const begin = source.indexOf(BEGIN);
  const end = source.indexOf(END, begin + BEGIN.length);
  if (begin < 0 || end < 0) throw new Error("skin markers missing in " + file);
  return { css: source.slice(begin, end), jsx: source.slice(0, begin) + source.slice(end + END.length) };
}

export function measureSkin(file) {
  const { css, jsx } = readSplit(file);
  const classes = new Set();
  for (const match of css.matchAll(/\.(rt-[a-z0-9-]+)/g)) classes.add(match[1]);
  const dead = [];
  for (const name of classes) if (!jsx.includes(name)) dead.push(name);
  const families = SKIN_FAMILIES.map(([prefix, label]) => {
    const own = [...classes].filter((name) => name.startsWith(prefix));
    const gone = own.filter((name) => dead.includes(name));
    return { prefix, label, total: own.length, dead: gone.length, deadNames: gone.sort() };
  });
  const claimed = new Set(SKIN_FAMILIES.map(([prefix]) => prefix));
  const orphans = dead.filter((name) => ![...claimed].some((prefix) => name.startsWith(prefix)));
  return { file, total: classes.size, dead: dead.length, families, orphans: orphans.sort() };
}

function main() {
  const file = join(root, "lib", "redteam", "client.js");
  const report = measureSkin(file);
  const json = process.argv.includes("--json");
  if (json) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else {
    console.log("skin classes: " + report.total + "  dead: " + report.dead);
    console.log("prefix".padEnd(20) + "dead/total".padEnd(12) + "page");
    for (const row of report.families) {
      console.log(row.prefix.padEnd(20) + (row.dead + "/" + row.total).padEnd(12) + row.label);
    }
    console.log("other".padEnd(20) + String(report.orphans.length).padEnd(12) + "未归家族");
  }
  const cap = process.argv.find((arg) => arg.startsWith("--max-dead="));
  if (cap) {
    const limit = Number(cap.slice("--max-dead=".length));
    if (Number.isFinite(limit) && report.dead > limit) {
      console.error("dead skin classes " + report.dead + " > " + limit + "; 有子页面只有皮没有组件");
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();