/**
 * 运行时依赖校验 / 安装。
 *
 * 为什么需要它：更新流程只替换代码（git reset 或 zip overlay），pnpm 只负责
 * profile 里的那份安装，插件自己的检出目录（`~/.dsh/plugins/dsh-purge`）里的
 * `node_modules` 没人管。于是新版本一旦多一个 `import 'x'`，重启后宿主导入
 * 插件入口就 `ERR_MODULE_NOT_FOUND`，Cordis 条目停在 `fiberPhase: null`，
 * 面板和 `purge_*` 工具一起消失（2026-11-30 的 v36 事故：新增的
 * `lib/host-support.js` 顶层 `import semver`，而 `node_modules` 里没有
 * `semver`）。这里在"写完新文件、还没让宿主重启"的窗口里补上这一步。
 *
 * 判定用真实的加载语义，不用维护"哪些依赖是必需的"这种名单：
 * 在子进程里 `import()` 插件入口（宿主启动时做的同一件事），失败才装。
 * 因此 `better-sqlite3` 这类只在函数里 `require()`、缺了会降级的可选依赖
 * 不会被拖进来做原生编译。
 */
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { pathToFileURL } from "node:url";

const NAME_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i;
const RANGE_RE = /^[A-Za-z0-9._+^~<>=*|\s-]+$/;
const OUTPUT_CAP = 2 * 1024 * 1024;
export const DEPENDENCY_STAGE = "dependencies";
export const INSTALL_TIMEOUT_MS = 240_000;
export const PROBE_TIMEOUT_MS = 60_000;
/** 装一个 → 再探测 → 再装。一轮顶多补一个包，三轮足够覆盖真实的"多依赖同时缺席"。 */
export const MAX_INSTALL_ROUNDS = 3;

/** 读插件 manifest；读不到或不合法返回 null（调用方按"没有依赖"处理）。 */
export function readManifest(root) {
  try {
    const raw = fs.readFileSync(path.join(root, "package.json"), "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/** `node_modules` 里的那份由包管理器安装，安装/探测都不该插手。 */
export function isInsideNodeModules(dir) {
  return String(dir || "").split(/[\\/]+/).some(segment => segment.toLowerCase() === "node_modules");
}

export function pluginEntry(root, manifest = readManifest(root)) {
  const main = typeof manifest?.main === "string" && manifest.main.trim() ? manifest.main.trim() : "lib/index.js";
  return path.resolve(root, main);
}

function dependencyDir(root, name) {
  return path.join(root, "node_modules", name);
}

/** 依赖是否真的可用：目录在、package.json 能解析。 */
export function dependencyPresent(root, name) {
  const dir = dependencyDir(root, name);
  try {
    if (!fs.statSync(dir).isDirectory()) return false;
  } catch {
    return false;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    return Boolean(parsed && typeof parsed === "object");
  } catch {
    return false;
  }
}

/** 按 manifest 把缺失依赖分成必需 / 可选两组。 */
export function missingDependencies(root, manifest = readManifest(root)) {
  const required = Object.keys(manifest?.dependencies || {});
  const optional = Object.keys(manifest?.optionalDependencies || {});
  return {
    required: required.filter(name => !dependencyPresent(root, name)),
    optional: optional.filter(name => !dependencyPresent(root, name)),
  };
}

/**
 * `name@range` 规格。名字和 range 都来自本仓库 manifest，仍然校验一遍：
 * 这些字符串会被拼进 npm 命令行，"不校验就等于允许装任意包"。
 */
export function dependencySpecs(manifest, names) {
  const specs = [];
  for (const name of names) {
    if (name === "__proto__") throw new Error(`非法的依赖名: ${name}`);
    if (!NAME_RE.test(name)) throw new Error(`非法的依赖名: ${name}`);
    const range = manifest?.dependencies?.[name];
    specs.push(typeof range === "string" && range && RANGE_RE.test(range) ? `${name}@${range}` : name);
  }
  return specs;
}

export function installArguments(manifest, names) {
  return [
    "install",
    "--omit=dev",
    "--no-save",
    "--no-package-lock",
    "--no-audit",
    "--no-fund",
    "--loglevel=error",
    ...dependencySpecs(manifest, names),
  ];
}

/** 优先用随 Node 附带的 npm-cli.js（不经过 .cmd/shell，不弹控制台也不被 `^` 转义）；否则回退 PATH。 */
export function npmInvocation({ execPath = process.execPath, platform = process.platform, env = process.env, exists = fp => fs.existsSync(fp) } = {}) {
  const candidates = [path.join(path.dirname(execPath), "node_modules", "npm", "bin", "npm-cli.js")];
  const pathDirs = String(env.PATH || env.Path || "").split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    candidates.push(path.join(dir, "node_modules", "npm", "bin", "npm-cli.js"));
    candidates.push(path.join(dir, "..", "node_modules", "npm", "bin", "npm-cli.js"));
  }
  for (const cli of candidates) {
    if (exists(cli)) {
      // execPath 可能是 Electron：调用方必须带 ELECTRON_RUN_AS_NODE，否则会拉起第二个宿主。
      return { file: execPath, prefix: [cli], shell: false };
    }
  }
  const windows = platform === "win32";
  return { file: windows ? "npm.cmd" : "npm", prefix: [], shell: windows };
}

function runCommand(file, args, { timeoutMs, env, cwd, shell = false } = {}) {
  return new Promise(resolve => {
    let child;
    try {
      child = execFile(file, args, {
        cwd, env, shell, windowsHide: true, timeout: Math.max(Number(timeoutMs) || 30_000, 1_000),
        maxBuffer: OUTPUT_CAP, encoding: "utf8",
      }, (error, stdout, stderr) => {
        resolve({
          code: error && typeof error.code === "number" ? error.code : (error ? -1 : 0),
          stdout: String(stdout || ""),
          stderr: String(stderr || ""),
          timedOut: Boolean(error && error.killed),
          error: error ? String(error.message || error) : "",
        });
      });
    } catch (error) {
      resolve({ code: -1, stdout: "", stderr: "", timedOut: false, error: String(error && error.message ? error.message : error) });
      return;
    }
    // 子进程输出已经由 maxBuffer 截断；这里只需保证句柄不挂着。
    if (!child || typeof child.on !== "function") return;
    child.on("error", () => {});
  });
}

/**
 * 宿主启动时会做的事：`import()` 插件入口。放在子进程里跑，把一个
 * `ERR_MODULE_NOT_FOUND` 变成可以据实决策的信号。
 */
export async function probeModuleLoad(root, { manifest = readManifest(root), execPath = process.execPath, run = runCommand, timeoutMs = PROBE_TIMEOUT_MS } = {}) {
  const entry = pluginEntry(root, manifest);
  if (!fs.existsSync(entry)) return { ok: false, entry, error: `入口不存在: ${entry}` };
  const script = `await import(${JSON.stringify(pathToFileURL(entry).href)});`;
  const result = await run(execPath, ["--input-type=module", "-e", script], {
    timeoutMs,
    cwd: root,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  });
  if (result.code === 0) return { ok: true, entry };
  if (result.timedOut) return { ok: false, entry, error: "入口探测超时" };
  // Node 把 `Cannot find package 'x'` 写在最前面，后面才是调用栈。截尾巴会把
  // 唯一有用的那一行丢掉，probeTargets 就只能退化成"装全部缺失依赖"。
  const lines = `${result.stderr || ""}\n${result.stdout || ""}`.split(/\r?\n/).map(line => line.trimEnd()).filter(Boolean);
  const headline = lines.find(line => /Cannot find (?:package|module)/.test(line))
    || lines.find(line => /^Error\b/.test(line))
    || lines.find(line => /ERR_[A-Z_]+/.test(line))
    || "";
  const head = lines.slice(0, 6).join("\n");
  const error = headline && headline !== lines[0] ? `${headline}\n${head}` : head;
  return { ok: false, entry, error: error || result.error || `入口导入失败（code=${result.code}）` };
}

/**
 * 从探测错误里取出真正装不上的包名。Node 的 `ERR_MODULE_NOT_FOUND` 会写明
 * `Cannot find package 'semver'`，比"把 manifest 里所有缺失依赖都装一遍"
 * 精确得多：不会因为一个没用到的依赖把原生编译拖进来。
 * 名字必须在本仓库 manifest 里声明过，错误文本不构成安装白名单。
 */
export function probeTargets(error, missingRequired = []) {
  const declared = new Set(missingRequired);
  const found = [];
  const pattern = /Cannot find (?:package|module) '([^']+)'/g;
  let match;
  while ((match = pattern.exec(String(error || "")))) {
    const name = match[1];
    if (declared.has(name) && !found.includes(name)) found.push(name);
  }
  return found.length ? found : [...declared];
}

/**
 * 校验并（必要时）补齐插件目录的运行时依赖。
 *
 * 只在"入口导入失败且确实有必需依赖缺失"时安装：入口能导入说明当前宿主可以
 * 加载这份代码，缺的至多是可选依赖，不值得为它触发原生编译。
 * 返回的报告会被写进 update-receipt，方便面板与事后排查。
 */
export async function ensurePluginDependencies(root, options = {}) {
  const {
    run = runCommand,
    probe = probeModuleLoad,
    execPath = process.execPath,
    installTimeoutMs = INSTALL_TIMEOUT_MS,
  } = options;
  const manifest = readManifest(root);
  const base = { root, missing: { required: [], optional: [] }, installed: [] };
  if (!manifest) return { ...base, ok: true, action: "skipped", reason: "no-manifest" };
  if (!manifest.dependencies || !Object.keys(manifest.dependencies).length) {
    return { ...base, ok: true, action: "skipped", reason: "no-dependencies" };
  }
  if (isInsideNodeModules(root)) return { ...base, ok: true, action: "skipped", reason: "package-manager" };
  if (!fs.existsSync(pluginEntry(root, manifest))) return { ...base, ok: true, action: "skipped", reason: "no-entry" };

  const missing = missingDependencies(root, manifest);
  const report = { ...base, missing };
  const safeProbe = async () => {
    try {
      return await probe(root, { manifest, execPath, run });
    } catch (error) {
      return { ok: false, error: String(error && error.message ? error.message : error) };
    }
  };
  const before = await safeProbe();
  report.probe = { before, after: null };
  if (before.ok) return { ...report, ok: true, action: missing.required.length ? "probe-ok" : "noop" };

  const invocation = npmInvocation({ execPath });
  let probed = before;
  let rounds = 0;
  while (!probed.ok && rounds < MAX_INSTALL_ROUNDS) {
    // 每轮都按"现在到底缺什么"重算：装上一个依赖后可能暴露出第二个。
    const targets = probeTargets(probed.error, missingDependencies(root, manifest).required)
      .filter(name => !report.installed.includes(name));
    if (!targets.length) break;
    const args = [...invocation.prefix, ...installArguments(manifest, targets)];
    report.rounds = rounds + 1;
    report.targets = [...new Set([...(report.targets || []), ...targets])];
    report.command = { file: invocation.file, args };
    const install = await run(invocation.file, args, {
      timeoutMs: installTimeoutMs,
      cwd: root,
      shell: invocation.shell,
      // Electron 宿主下 process.execPath 不是 node，必须显式降级成 Node 才能跑 npm-cli.js。
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", npm_config_update_notifier: "false" },
    });
    report.install = {
      code: install.code,
      timedOut: Boolean(install.timedOut),
      error: install.error || "",
      output: `${install.stderr || ""}`.trim().split(/\r?\n/).filter(Boolean).slice(-8).join("\n"),
    };
    const installed = targets.filter(name => dependencyPresent(root, name));
    report.installed = [...new Set([...report.installed, ...installed])];
    rounds += 1;
    // 一个包都没落地说明这条路走不通（离线/权限/原生构建失败），别再空转。
    if (!installed.length) break;
    probed = await safeProbe();
  }
  report.probe.after = probed;
  if (probed.ok) return { ...report, ok: true, action: report.rounds ? "installed" : "noop" };
  const reason = report.rounds
    ? `依赖安装后入口仍无法导入: ${probed.error}`
    : `入口导入失败（依赖不缺失）: ${before.error}`;
  return { ...report, ok: false, action: "failed", error: reason };
}

/** 把多份报告压成一句可读的失败原因；全部正常返回空串。 */
export function dependencyFailure(reports) {
  const failed = (Array.isArray(reports) ? reports : []).filter(item => item && item.ok === false);
  if (!failed.length) return "";
  return failed.map(item => `${item.root || "?"}: ${item.error || item.action || "依赖校验失败"}`).join("；");
}
