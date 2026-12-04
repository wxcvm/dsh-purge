import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { parse } from "yaml";
import semver from "semver";
import { readPrivateInstallArchive, readPrivateInstallManifest } from "./private-install-cache.js";
import { profileHostVersion, requireSupportedHost, runningHostVersion } from "./host-support.js";
import { ensureProfileBodyInsert, ensureProfileBundles, profileHasPurgeBodyInsertAst } from "./profile-insert.js";

const SECTIONS = ["dependencies", "devDependencies", "optionalDependencies"];
const CONFIGS = ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"];

async function readOptional(file) {
  try { return await fs.readFile(file); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

async function atomicWrite(file, bytes) {
  const tmp = file + ".purge-" + randomUUID();
  try {
    await fs.writeFile(tmp, bytes);
    await fs.rename(tmp, file);
  } finally { await fs.rm(tmp, { force: true }); }
}

/** 无有效 PID 的旧迁移锁才使用超时阈值。 */
const LOCK_STALE_MS = 10 * 60 * 1000;

function processAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; }
}

/**
 * 带陈旧检测的迁移锁。
 *
 * 旧实现 `open(lock,"wx")` + `finally rm`：进程被杀/断电后锁文件永久残留，
 * 之后每次迁移都 EEXIST，等于把 profile 迁移功能整个锁死。
 * 锁内容带 pid + 时间戳；有效 PID 仍存活时不得抢占，无有效 PID 才按超时处理。
 */
async function acquireMigrationLock(lock) {
  const body = JSON.stringify({ pid: process.pid, at: Date.now() }) + "\n";
  try {
    const handle = await fs.open(lock, "wx");
    await handle.writeFile(body, "utf8");
    await handle.close();
    return { stale: false };
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  try {
    const raw = await fs.readFile(lock, "utf8");
    const info = JSON.parse(raw);
    const pid = Number(info?.pid);
    const at = Number(info?.at);
    const expired = Number.isFinite(at) && Date.now() - at > LOCK_STALE_MS;
    const validPid = Number.isInteger(pid) && pid > 0;
    const dead = validPid && !processAlive(pid);
    if (dead || (!validPid && expired)) {
      await fs.rm(lock, { force: true });
      const handle = await fs.open(lock, "wx");
      await handle.writeFile(body, "utf8");
      await handle.close();
      return { stale: true, previous: info };
    }
    throw new Error(`迁移锁被占用（pid=${pid}，${new Date(at).toISOString()}），若确认无迁移在进行可删除 ${lock}`);
  } catch (error) {
    if (error instanceof SyntaxError || /EISDIR|ENOENT/.test(String(error.code || ""))) {
      // 锁内容不是我们写的（旧版空锁/只读 fs）：无 pid 可查，只能按超时阈值兜底。
      try {
        const st = await fs.stat(lock);
        if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
          await fs.rm(lock, { force: true });
          const handle = await fs.open(lock, "wx");
          await handle.writeFile(body, "utf8");
          await handle.close();
          return { stale: true, legacy: true };
        }
      } catch { /* stat 也失败就走占用报错 */ }
    }
    throw error;
  }
}

function dependencySection(pkg) {
  const matches = SECTIONS.filter(key => Object.prototype.hasOwnProperty.call(pkg[key] || {}, "dsh-purge"));
  if (matches.length !== 1) throw new Error("profile 必须已有且仅有一个 dsh-purge 依赖声明");
  return matches[0];
}

function sameArchive(profileDir, spec, archivePath) {
  if (typeof spec !== "string" || !spec.startsWith("file:")) return false;
  return path.relative(path.resolve(profileDir, spec.slice(5)), archivePath) === "";
}

async function verifyResolution(profileDir, section, archivePath) {
  const manifest = JSON.parse(await fs.readFile(path.join(profileDir, "package.json"), "utf8"));
  if (dependencySection(manifest) !== section || !sameArchive(profileDir, manifest[section]["dsh-purge"], archivePath)) {
    throw new Error("profile 的安装来源未迁移到指定缓存");
  }
  const lock = parse(await fs.readFile(path.join(profileDir, "pnpm-lock.yaml"), "utf8"));
  const importer = lock?.importers?.["."] || lock;
  const entry = importer?.[section]?.["dsh-purge"];
  if (!sameArchive(profileDir, entry?.specifier, archivePath) || typeof entry?.version !== "string" || !entry.version) {
    throw new Error("pnpm 锁文件未确认本地安装来源");
  }
}

// Read-only verification after an offline migration; never runs pnpm.
export async function inspectPrivateProfileResolution(profileDir, archivePath, expectedVersion) {
  let sourceMatch = false, versionMatch = false, bundleCount = null;
  let manifest = null;
  try {
    manifest = JSON.parse(await fs.readFile(path.join(profileDir, "package.json"), "utf8"));
  } catch { /* 没有 manifest 时下面都保持 false */ }
  if (manifest) {
    try {
      await verifyResolution(profileDir, dependencySection(manifest), archivePath);
      sourceMatch = true;
    } catch { /* Missing or inconsistent manifest/lockfile is not verified. */ }
    // 重复 bundle 会让宿主启动时报同 id 冲突；上游 verifyProfile 也数这一项。
    const bundles = manifest?.dsh?.profile?.bundles;
    if (Array.isArray(bundles)) bundleCount = bundles.filter((name) => name === "dsh-purge").length;
  }
  try {
    const installed = JSON.parse(await fs.readFile(path.join(profileDir, "node_modules", "dsh-purge", "package.json"), "utf8"));
    versionMatch = installed.name === "dsh-purge" && installed.version === expectedVersion;
  } catch { /* Missing installed package is not verified. */ }
  return { sourceMatch, versionMatch, bundleCount, bundleMatch: bundleCount === 1 };
}

export function privateMigrationCommand(pnpm, args, platform = process.platform) {
  const executable = pnpm || "pnpm";
  if (/\.(?:cjs|mjs|js)$/i.test(executable)) {
    if (!path.isAbsolute(executable)) throw new Error("请提供 pnpm JavaScript 入口的完整路径");
    return { file: process.execPath, args: [executable, ...args] };
  }
  if (platform === "win32" && !/\.exe$/i.test(executable)) {
    throw new Error("Windows 请用 --pnpm 指定 pnpm.exe 或 pnpm.cjs 的完整路径，不执行 .cmd 包装脚本");
  }
  if (pnpm && !path.isAbsolute(executable)) throw new Error("请提供 pnpm 可执行文件的完整路径");
  return { file: executable, args };
}

async function runPnpm(pnpm, args, cwd, diagnosticsToStderr = false) {
  const command = privateMigrationCommand(pnpm, args);
  const env = { ...process.env };
  delete env.DSH_PURGE_GITHUB_TOKEN;
  await new Promise((resolve, reject) => {
    const stdio = diagnosticsToStderr ? ["inherit", 2, 2] : "inherit";
    const child = spawn(command.file, command.args, { cwd, env, stdio, shell: false, windowsHide: true });
    child.once("error", reject);
    child.once("close", (code, signal) => code === 0 ? resolve() : reject(new Error("pnpm 失败（" + (signal || code) + "）")));
  });
}

const runLocalPnpm = (pnpm, args, cwd) => runPnpm(pnpm, args, cwd, true);

async function installedStoreArgs(profileDir) {
  // Reuse pnpm's recorded content store. Falling back to a different default
  // on reinstallation could make pnpm propose replacing the whole modules dir.
  const bytes = await readOptional(path.join(profileDir, "node_modules", ".modules.yaml"));
  const store = bytes && parse(bytes.toString("utf8"))?.storeDir;
  return typeof store === "string" && path.isAbsolute(store) ? ["--store-dir", store] : [];
}

async function selectedProfile(home, profile, { local = false } = {}) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(String(profile || ""))) throw new Error("无效的 profile 名称");
  const root = await fs.realpath(home);
  const profilesRoot = await fs.realpath(path.join(root, "profiles"));
  const profileDir = await fs.realpath(path.join(profilesRoot, profile));
  if ((local && profilesRoot !== path.join(root, "profiles")) ||
      path.dirname(profileDir) !== profilesRoot || path.relative(profilesRoot, profileDir) !== profile) {
    throw new Error("profile 不在预期目录内");
  }
  return profileDir;
}

function properProfile(pkg) {
  return pkg && (pkg.name?.startsWith?.("dsh-profile-") || Array.isArray(pkg.dsh?.profile?.bundles));
}

function installedPath(profileDir, file) {
  return path.join(profileDir, "node_modules", "dsh-purge", file);
}

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function directDirectory(parent, name) {
  const dir = path.join(parent, name);
  try { await fs.mkdir(dir, { mode: 0o700 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  if (!(await fs.lstat(dir)).isDirectory() || await fs.realpath(dir) !== dir) {
    throw new Error("安装目录已重定向：" + name);
  }
  return dir;
}

// A checksum-named archive remains available to pnpm's file: link on reinstall.
async function retainLocalArchive(profileDir, bytes, sha256) {
  const dir = await directDirectory(profileDir, ".dsh-purge-packages");
  const file = path.join(dir, sha256 + ".tgz");
  try { await fs.writeFile(file, bytes, { flag: "wx", mode: 0o600 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  if (!(await fs.lstat(file)).isFile() || digest(await fs.readFile(file)) !== sha256) {
    throw new Error("本地安装缓存文件与候选包不一致");
  }
  return file;
}

async function installedFingerprint(profileDir) {
  const files = ["package.json", "client.js", "lib/index.js"];
  const rows = await Promise.all(files.map(name => readOptional(installedPath(profileDir, name))));
  return rows.map(bytes => bytes === null ? null : digest(bytes));
}

/** Read-only preflight; the package manager is never started here. */
export async function preflightLocalProfile({ home, profile, installRoot, manifest }) {
  const profileDir = await selectedProfile(home, profile, { local: true });
  const profileManifest = JSON.parse(await fs.readFile(path.join(profileDir, "package.json"), "utf8"));
  if (!properProfile(profileManifest)) throw new Error("指定目录不是 Harness profile");
  if (manifest?.name !== "dsh-purge" || !semver.valid(manifest.version)) throw new Error("本地 dsh-purge 包信息无效");
  const host = profileHostVersion(profileDir, { installRoot, runningVersion: runningHostVersion(),
    env: { ...process.env, DSH_PROFILE: profile } });
  requireSupportedHost(host, manifest, profile);
  return { profileDir, version: manifest.version, host };
}

export async function installLocalProfile({ home, profile, archive, installRoot, hostStopped, pnpm, run = runLocalPnpm }) {
  if (hostStopped !== true) throw new Error("请完全退出对应 Harness 宿主后再确认 --host-stopped");
  const bytes = await fs.readFile(archive);
  const manifest = readPrivateInstallManifest(bytes);
  const target = await preflightLocalProfile({ home, profile, installRoot, manifest });
  const sha256 = digest(bytes);
  return changeProfilePackage({ home, profile, profileDir: target.profileDir, pnpm, run,
    cache: { version: manifest.version, sha256, host: target.host }, localBytes: bytes });
}

/** Explicit offline-host operation. Never invoked by the running updater. */
export async function migratePrivateProfile({ home, profile, sha, hostStopped, pnpm, run = runPnpm }) {
  if (hostStopped !== true) throw new Error("请完全退出对应 Harness 宿主后再确认 --host-stopped");
  const profileDir = await selectedProfile(home, profile);
  const cache = await readPrivateInstallArchive({ home, sha, includeManifest: true });
  requireSupportedHost(profileHostVersion(profileDir), cache.manifest, profile);
  return changeProfilePackage({ home, profile, profileDir, pnpm, run, cache });
}

async function changeProfilePackage({ home, profile, profileDir, pnpm, run, cache, localBytes }) {
  const local = localBytes !== undefined;
  const manifestPath = path.join(profileDir, "package.json");
  // Do not accidentally resolve an ancestor monorepo's lockfile.
  if (!(await readOptional(path.join(profileDir, "pnpm-workspace.yaml")))) {
    for (let parent = path.dirname(profileDir); parent !== path.dirname(parent); parent = path.dirname(parent)) {
      if (await readOptional(path.join(parent, "pnpm-workspace.yaml"))) throw new Error("检测到上级 pnpm workspace，拒绝迁移外部工作区");
    }
  }
  const lock = path.join(profileDir, ".dsh-purge-private-migration.lock");
  const lockInfo = await acquireMigrationLock(lock);
  let backupDir;
  let installing = false;
  let configChanged = false;
  let before = null;
  let packageArgs = [];
  const original = new Map();
  try {
    const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
    const existing = SECTIONS.filter(key => Object.hasOwn(manifest[key] || {}, "dsh-purge"));
    const section = local && existing.length === 0 ? "dependencies" : dependencySection(manifest);
    if (local) {
      before = await installedFingerprint(profileDir);
      packageArgs = await installedStoreArgs(profileDir);
    }
    const backupRoot = local
      ? await directDirectory(await directDirectory(await fs.realpath(home), "dsh-purge"), "profile-migrations")
      : path.join(home, "dsh-purge", "profile-migrations");
    if (!local) await fs.mkdir(backupRoot, { recursive: true, mode: 0o700 });
    backupDir = await fs.mkdtemp(path.join(backupRoot, profile + "-"));
    for (const name of local ? [...CONFIGS, "cordis.patch.yml"] : CONFIGS) {
      const bytes = await readOptional(path.join(profileDir, name));
      original.set(name, bytes);
      if (bytes !== null) await fs.writeFile(path.join(backupDir, name), bytes, { mode: 0o600 });
    }
    if (local) cache.archivePath = await retainLocalArchive(profileDir, localBytes, cache.sha256);
    const status = stage => atomicWrite(path.join(backupDir, "migration.json"), JSON.stringify({
      profile, sha: cache.sha, sha256: cache.sha256, version: cache.version, stage, archivePath: cache.archivePath,
    }, null, 2) + "\n");
    await status("resolving");
    // Change only the Purge dependency; let pnpm construct its lockfile.
    const relative = path.relative(profileDir, cache.archivePath).split(path.sep).join("/");
    manifest[section] ||= {};
    manifest[section]["dsh-purge"] = "file:" + relative;
    configChanged = true;
    await atomicWrite(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
    await run(pnpm, ["install", "--lockfile-only", "--no-frozen-lockfile", "--ignore-scripts", ...packageArgs], profileDir);
    await verifyResolution(profileDir, section, cache.archivePath);
    await status("installing");
    installing = true;
    await run(pnpm, ["install", "--frozen-lockfile", "--ignore-scripts", ...packageArgs], profileDir);
    await verifyResolution(profileDir, section, cache.archivePath);
    const installed = JSON.parse(await fs.readFile(path.join(profileDir, "node_modules", "dsh-purge", "package.json"), "utf8"));
    if (installed.name !== "dsh-purge" || installed.version !== cache.version) throw new Error("实际安装版本与目标不一致");
    if (local) {
      for (const file of ["client.js", "lib/index.js", "cordis.patch.yml"]) {
        if (!(await fs.stat(installedPath(profileDir, file))).isFile()) throw new Error("安装文件不完整：" + file);
      }
      ensureProfileBundles(profileDir);
      const insert = ensureProfileBodyInsert(profileDir);
      const after = JSON.parse(await fs.readFile(manifestPath, "utf8"));
      const registered = after.dsh?.profile?.bundles?.filter?.(name => name === "dsh-purge").length === 1 &&
        insert.ok === true &&
        profileHasPurgeBodyInsertAst(await fs.readFile(path.join(profileDir, "cordis.patch.yml"), "utf8")) === true;
      if (!registered) throw new Error("未核实 Purge bundle 与 Cordis 注册");
    }
    await status("installed");
    return { ok: true, profile, sha: cache.sha, sha256: cache.sha256, host: cache.host, version: cache.version,
      archivePath: cache.archivePath, backupDir, needsRestart: true, registered: local ? true : undefined,
      lockStale: lockInfo.stale, lockReclaimedFrom: lockInfo.previous?.pid || (lockInfo.legacy ? "legacy" : null) };
  } catch (error) {
    if (backupDir) {
      let restoration = "unchanged";
      // The private migration still keeps the resolved lockfile for retry after
      // pnpm starts. The interactive local installer instead restores the
      // previous profile and asks pnpm to reinstall the old locked package.
      if (configChanged && (!installing || local)) {
        restoration = "restored";
        try {
          for (const [name, bytes] of original) {
            const file = path.join(profileDir, name);
            if (bytes === null) await fs.rm(file, { force: true });
            else await atomicWrite(file, bytes);
          }
        } catch { restoration = "restore_failed"; }
        if (local && installing && restoration === "restored") {
          try {
            if (original.get("pnpm-lock.yaml")) {
              await run(pnpm, ["install", "--frozen-lockfile", "--ignore-scripts", ...packageArgs], profileDir);
            }
          } catch { /* The original package can still be intact; read it back. */ }
          try {
            const restored = await installedFingerprint(profileDir);
            restoration = JSON.stringify(restored) === JSON.stringify(before)
              ? "package_readback_restored" : "profile_restored_package_unverified";
          } catch { restoration = "profile_restored_package_unverified"; }
        }
      } else if (installing) restoration = "install_incomplete";
      await atomicWrite(path.join(backupDir, "migration.json"), JSON.stringify({
        profile, sha: cache.sha, sha256: cache.sha256, archivePath: cache.archivePath, version: cache.version, stage: "failed", restoration,
      }, null, 2) + "\n").catch(() => {});
      throw new Error(error.message + (local ? "；安装状态：" : "；迁移状态：") + restoration + "；备份：" + backupDir);
    }
    throw error;
  } finally {
    await fs.rm(lock, { force: true });
  }
}
