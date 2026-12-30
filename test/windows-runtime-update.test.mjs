import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { migrateWindowsRuntime, repairOfficialCliAfterUnpack, patchOfficialCliCmdText } from "../lib/desktop.js";
import { inspectDesktopRuntime, repairDesktopRuntime, RUNTIME_FILES } from "../lib/desktop-runtime-health.js";

const windows = { skip: process.platform !== "win32" };
const cmd = '@echo off\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"%~dp0..\\..\\..\\..\\DeepSeek Harness.exe" --expose-internals "%~dp0..\\..\\..\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-desktop-host\\lib\\cli.js" %*\r\n';
const source = [
  'import {resolve, dirname, join} from "node:path";',
  'const runtimeDir = resolve(import.meta.dirname, "../../../..");',
  'function runDesktopCli(dir) { process.stdout.write(dir); }',
  'await runDesktopCli(join(dirname(runtimeArchivePath(runtimeDir) ?? runtimeDir), "runtime"));',
].join("\n");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "runtime upgrade "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const live = path.join(root, "live");
  const exe = path.join(live, "DeepSeek Harness.exe");
  const resources = path.join(live, "resources");
  const runtime = path.join(resources, "runtime");
  const link = path.join(resources, "app/runtime");
  const entry = path.join(resources, "app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js");
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.writeFileSync(exe, "fixture");
  fs.writeFileSync(path.join(resources, "app/package.json"), JSON.stringify({ name: "@deepseek-ai/dsh-desktop", version: "0.3.0-rc.4" }));
  fs.writeFileSync(path.join(path.dirname(entry), "package.json"), '{"type":"module"}');
  fs.writeFileSync(entry, source);
  for (const rel of RUNTIME_FILES) {
    const file = path.join(runtime, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, rel === "versions.json" ? '{"node":"24","pnpm":"11"}' : rel.endsWith(".cmd") ? cmd : "fixture");
  }
  return { root, live, exe, runtime, link, entry };
}

test("a manually repaired app-only shim gains all three fallbacks once", () => {
  const patched = patchOfficialCliCmdText(cmd.replace("app.asar", "app"));
  assert.equal(patched.changed, true);
  assert.match(patched.text, /app\.asar\.unpacked\\/);
  assert.equal(patchOfficialCliCmdText(patched.text).changed, false);
});

test("legacy junction is detached before an upgrade; CLI uses the single shared runtime", windows, t => {
  const f = fixture(t);
  fs.symlinkSync(f.runtime, f.link, "junction");
  assert.equal(inspectDesktopRuntime(f).issues[0].code, "UNSAFE_UPDATE_PATH");
  const result = migrateWindowsRuntime(f.exe);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.symlink.removed, true);
  assert.equal(inspectDesktopRuntime(f).ok, true);
  assert.equal(migrateWindowsRuntime(f.exe).skipped, true);
  assert.equal(repairOfficialCliAfterUnpack(f.exe).symlink.entries[0].status, "already");
  assert.equal(fs.existsSync(f.link), false);
  assert.equal(fs.readFileSync(f.entry + ".dsh-purge.bak", "utf8"), source);
  assert.equal(execFileSync(process.execPath, [f.entry], {encoding:"utf8"}), f.runtime);
  const old = path.join(f.root, "old");
  fs.renameSync(f.live, old);
  fs.mkdirSync(f.runtime, { recursive: true });
  const marker = path.join(f.runtime, "sentinel");
  fs.writeFileSync(marker, "new");
  fs.rmSync(old, { recursive: true });
  assert.equal(fs.readFileSync(marker, "utf8"), "new");
});

test("fresh extraction never creates a link and keeps physical directories intact", windows, t => {
  const f = fixture(t);
  assert.equal(repairOfficialCliAfterUnpack(f.exe).ok, true);
  assert.equal(fs.existsSync(f.link), false);
  fs.mkdirSync(f.link);
  fs.writeFileSync(path.join(f.link, "owned"), "keep");
  assert.equal(repairOfficialCliAfterUnpack(f.exe).ok, true);
  assert.equal(fs.readFileSync(path.join(f.link, "owned"), "utf8"), "keep");
});

test("foreign junction is not followed, removed or silently marked healthy", windows, async t => {
  const f = fixture(t);
  const foreign = path.join(f.root, "other");
  fs.mkdirSync(foreign);
  fs.symlinkSync(foreign, f.link, "junction");
  assert.equal(migrateWindowsRuntime(f.exe).symlink.reason, "foreign_link");
  await assert.rejects(repairDesktopRuntime(f), { code: "UNSAFE_UPDATE_PATH" });
  assert.equal(fs.lstatSync(f.link).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(f.entry, "utf8"), source);
});

test("missing runtime leaves the legacy junction and entry untouched", windows, t => {
  const f = fixture(t);
  fs.symlinkSync(f.runtime, f.link, "junction");
  fs.renameSync(f.runtime, f.runtime + "-old");
  fs.writeFileSync(f.entry, "unknown");
  const result = migrateWindowsRuntime(f.exe);
  assert.equal(result.ok, false);
  assert.equal(result.symlink.reason, "missing_runtime");
  assert.equal(fs.lstatSync(f.link).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(f.entry, "utf8"), "unknown");
});


test("unknown second entry does not modify the first entry or legacy junction", windows, t => {
  const f = fixture(t);
  const second = f.entry.replace("resources" + path.sep + "app" + path.sep, "resources" + path.sep + "app.asar.unpacked" + path.sep);
  fs.mkdirSync(path.dirname(second), { recursive: true });
  fs.writeFileSync(second, "unknown");
  fs.symlinkSync(f.runtime, f.link, "junction");
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = migrateWindowsRuntime(f.exe);
    assert.equal(result.ok, false);
    assert.equal(result.skipped, undefined);
    assert.equal(result.symlink.reason, "unknown_layout");
    assert.equal(fs.lstatSync(f.link).isSymbolicLink(), true);
    assert.equal(fs.readFileSync(f.entry, "utf8"), source);
    assert.equal(fs.existsSync(f.entry + ".dsh-purge.bak"), false);
  }
});

test("unknown Windows launcher leaves the old entry and junction untouched", windows, t => {
  const f = fixture(t);
  fs.symlinkSync(f.runtime, f.link, "junction");
  fs.writeFileSync(path.join(f.runtime, "cli/bin/dsh.cmd"), "@echo unsupported");
  const result = migrateWindowsRuntime(f.exe);
  assert.equal(result.ok, false);
  assert.equal(result.symlink.reason, "unknown_shim");
  assert.equal(fs.lstatSync(f.link).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(f.entry, "utf8"), source);
});


test("launcher replacement failure rolls back earlier entry and keeps junction", windows, t => {
  const f = fixture(t);
  const shim = path.join(f.runtime, "cli/bin/dsh.cmd");
  fs.symlinkSync(f.runtime, f.link, "junction");
  const rename = fs.renameSync;
  t.mock.method(fs, "renameSync", (from, to) => {
    // EIO 非锁错误：上游 3.0.0 的 atomicWrite 对 Windows 的 EACCES/EBUSY 会重试并直写
    // 回退（判为可重试锁），所以这里用不可重试的 EIO 来模拟写 shim 失败。
    if (to === shim) throw Object.assign(new Error("simulated launcher write failure"), { code: "EIO" });
    return rename(from, to);
  });
  const result = migrateWindowsRuntime(f.exe);
  assert.equal(result.ok, false);
  assert.deepEqual(result.rollback, { complete: true, unresolved: [] });
  assert.equal(fs.lstatSync(f.link).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(f.entry, "utf8"), source);
  assert.equal(fs.readFileSync(shim, "utf8"), cmd);
});

test("failure to unlink legacy junction rolls back both file changes", windows, t => {
  const f = fixture(t);
  const shim = path.join(f.runtime, "cli/bin/dsh.cmd");
  fs.symlinkSync(f.runtime, f.link, "junction");
  const unlink = fs.unlinkSync;
  t.mock.method(fs, "unlinkSync", file => {
    if (file === f.link) throw Object.assign(new Error("simulated link lock"), { code: "EACCES" });
    return unlink(file);
  });
  const result = migrateWindowsRuntime(f.exe);
  assert.equal(result.ok, false);
  assert.deepEqual(result.rollback, { complete: true, unresolved: [] });
  assert.equal(fs.lstatSync(f.link).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(f.entry, "utf8"), source);
  assert.equal(fs.readFileSync(shim, "utf8"), cmd);
});

// Windows builders with NSIS installed exercise the actual RMDir implementation.
const makensis = process.env.DSH_TEST_MAKENSIS || [
  process.env["ProgramFiles(x86)"], process.env.ProgramFiles,
].filter(Boolean).map(dir => path.join(dir, "NSIS", "makensis.exe")).find(file => fs.existsSync(file));

test("NSIS backup, promote and recursive cleanup preserve the next runtime", {
  skip: process.platform !== "win32" || !makensis,
}, t => {
  const f = fixture(t);
  fs.symlinkSync(f.runtime, f.link, "junction");
  assert.equal(migrateWindowsRuntime(f.exe).ok, true);
  assert.equal(fs.lstatSync(f.link, { throwIfNoEntry: false }), undefined);
  const next = path.join(f.root, "next/resources/runtime");
  fs.mkdirSync(next, { recursive: true });
  fs.writeFileSync(path.join(next, "sentinel"), "new");
  const script = [
    'Name "Harness update fixture"',
    'OutFile "upgrade.exe"',
    'RequestExecutionLevel user',
    'SilentInstall silent',
    'Section',
    ' Rename "$EXEDIR\\live" "$EXEDIR\\old"',
    ' Rename "$EXEDIR\\next" "$EXEDIR\\live"',
    ' RMDir /r "\\\\?\\$EXEDIR\\old"',
    'SectionEnd',
  ].join("\r\n");
  fs.writeFileSync(path.join(f.root, "upgrade.nsi"), script);
  const opts = { cwd: f.root, windowsHide: true, timeout: 30000 };
  execFileSync(makensis, ["/V2", "upgrade.nsi"], opts);
  execFileSync(path.join(f.root, "upgrade.exe"), [], opts);
  assert.equal(fs.existsSync(path.join(f.root, "old")), false);
  assert.equal(fs.existsSync(path.join(f.root, "next")), false);
  assert.equal(fs.readFileSync(path.join(f.runtime, "sentinel"), "utf8"), "new");
});
