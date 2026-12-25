import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { stagePrivateInstallArchive } from "../lib/private-install-cache.js";
import { migratePrivateProfile, privateMigrationCommand, inspectPrivateProfileResolution } from "../lib/private-profile-migration.js";

const sha = "a".repeat(40), version = "1.2.3";
const old = JSON.stringify({ dependencies: { "dsh-purge": "https://example.invalid/old.tgz", other: "1.0.0" } });
const oldLock = "lockfileVersion: '9.0'\n";
function archive() {
  const data = Buffer.from(JSON.stringify({ name: "dsh-purge", version, engines: { dsh: "^0.3.0-rc.4 || ^0.4.0-0" } }));
  const header = Buffer.alloc(512);
  header.write("repo/package.json");
  header.write(data.length.toString(8).padStart(11, "0"), 124);
  header[156] = 48;
  return gzipSync(Buffer.concat([header, data, Buffer.alloc((512 - data.length % 512) % 512 + 1024)]));
}
async function fixture(t) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "purge-migration-"));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const dir = path.join(home, "profiles", "desktop");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "package.json"), old);
  await fs.writeFile(path.join(dir, "pnpm-lock.yaml"), oldLock);
  await stagePrivateInstallArchive({ home, sha, version, fetchArchive: async () => archive() });
  const host = path.join(dir, "node_modules", "@deepseek-ai", "dsh");
  await fs.mkdir(host, { recursive: true });
  await fs.writeFile(path.join(host, "package.json"), JSON.stringify({ name: "@deepseek-ai/dsh", version: "0.4.0-alpha.1" }));
  return { home, dir, host, profile: "desktop", sha, hostStopped: true };
}
async function resolveLock(dir) {
  const pkg = JSON.parse(await fs.readFile(path.join(dir, "package.json"), "utf8"));
  const spec = pkg.dependencies["dsh-purge"];
  assert.match(spec, /^file:/);
  await fs.writeFile(path.join(dir, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      dsh-purge:\n        specifier: " + JSON.stringify(spec) + "\n        version: " + JSON.stringify(spec) + "\n");
}
test("migration requires confirmation and validates the profile name", async t => {
  const opts = await fixture(t);
  await assert.rejects(migratePrivateProfile({ ...opts, hostStopped: false }), /host-stopped/);
  await assert.rejects(migratePrivateProfile({ ...opts, profile: "../desktop" }), /profile/);
  assert.equal(await fs.readFile(path.join(opts.dir, "package.json"), "utf8"), old);
});
test("offline migration rejects an incompatible candidate before creating migration files", async t => {
  const opts = await fixture(t);
  await fs.writeFile(path.join(opts.host, "package.json"),
    JSON.stringify({ name: "@deepseek-ai/dsh", version: "0.5.0-alpha.1" }));
  await assert.rejects(migratePrivateProfile({
    ...opts, run: () => assert.fail("must not run pnpm"),
  }), { code: "DSH_HOST_UNVERIFIED" });
  assert.equal(await fs.readFile(path.join(opts.dir, "package.json"), "utf8"), old);
  assert.equal(await fs.readFile(path.join(opts.dir, "pnpm-lock.yaml"), "utf8"), oldLock);
  await assert.rejects(fs.stat(path.join(opts.dir, ".dsh-purge-private-migration.lock")), { code: "ENOENT" });
});

test("retired Alpha2 is rejected before any profile migration writes", async t => {
  const opts = await fixture(t);
  await fs.writeFile(path.join(opts.host, "package.json"),
    JSON.stringify({ name: "@deepseek-ai/dsh", version: "0.2.3-alpha.2" }));
  await assert.rejects(migratePrivateProfile({
    ...opts, run: () => assert.fail("must not run pnpm"),
  }), { code: "DSH_HOST_RETIRED" });
  assert.equal(await fs.readFile(path.join(opts.dir, "package.json"), "utf8"), old);
  assert.equal(await fs.readFile(path.join(opts.dir, "pnpm-lock.yaml"), "utf8"), oldLock);
  await assert.rejects(fs.stat(path.join(opts.dir, ".dsh-purge-private-migration.lock")), { code: "ENOENT" });
});

test("migration resolves lockfile before installing and verifies installed version", async t => {
  const opts = await fixture(t), calls = [];
  const result = await migratePrivateProfile({ ...opts, run: async (_, args, dir) => {
    calls.push(args);
    if (args.includes("--lockfile-only")) await resolveLock(dir);
    else {
      const dest = path.join(dir, "node_modules", "dsh-purge");
      await fs.mkdir(dest, { recursive: true });
      await fs.writeFile(path.join(dest, "package.json"), JSON.stringify({ name: "dsh-purge", version }));
    }
  }});
  assert.equal(result.ok, true);
  assert.equal(result.needsRestart, true);
  assert.deepEqual(calls, [["install", "--lockfile-only", "--no-frozen-lockfile", "--ignore-scripts"], ["install", "--frozen-lockfile", "--ignore-scripts"]]);
  assert.equal(await fs.readFile(path.join(result.backupDir, "package.json"), "utf8"), old);
  assert.equal(JSON.parse(await fs.readFile(path.join(opts.dir, "package.json"), "utf8")).dependencies.other, "1.0.0");
});
test("resolution failure restores manifest and lockfile exactly", async t => {
  const opts = await fixture(t);
  await assert.rejects(migratePrivateProfile({ ...opts, run: async (_, args, dir) => {
    await fs.writeFile(path.join(dir, "pnpm-lock.yaml"), "broken");
    throw new Error("resolution failed");
  }}), /restored/);
  assert.equal(await fs.readFile(path.join(opts.dir, "package.json"), "utf8"), old);
  assert.equal(await fs.readFile(path.join(opts.dir, "pnpm-lock.yaml"), "utf8"), oldLock);
});
test("install failure preserves resolved configuration and reports incomplete installation", async t => {
  const opts = await fixture(t);
  await assert.rejects(migratePrivateProfile({ ...opts, run: async (_, args, dir) => {
    if (args.includes("--lockfile-only")) await resolveLock(dir);
    else throw new Error("install failed");
  }}), /install_incomplete/);
  assert.match(await fs.readFile(path.join(opts.dir, "package.json"), "utf8"), /file:/);
  const dirs = await fs.readdir(path.join(opts.home, "dsh-purge", "profile-migrations"));
  const journal = JSON.parse(await fs.readFile(path.join(opts.home, "dsh-purge", "profile-migrations", dirs[0], "migration.json"), "utf8"));
  assert.equal(journal.restoration, "install_incomplete");
});
test("Windows launcher rejects command wrappers", () => {
  assert.throws(() => privateMigrationCommand("pnpm.cmd", [], "win32"), /pnpm.exe/);
  const js = path.resolve("pnpm.cjs");
  assert.deepEqual(privateMigrationCommand(js, ["install"], "win32"), { file: process.execPath, args: [js, "install"] });
});

test("profile verification reads current source and installed version independently", async t => {
  const opts = await fixture(t);
  const cache = await stagePrivateInstallArchive({ home: opts.home, sha, version, fetchArchive: async () => archive() });
  const before = await inspectPrivateProfileResolution(opts.dir, cache.archivePath, version);
  assert.equal(before.sourceMatch, false);
  assert.equal(before.versionMatch, false);
  // bundle 计数是独立字段：fixture 没有 dsh.profile.bundles 时为 null，不能当成 0。
  assert.equal(before.bundleMatch, before.bundleCount === 1);
  const result = await migratePrivateProfile({ ...opts, run: async (_, args, dir) => {
    if (args.includes("--lockfile-only")) await resolveLock(dir);
    else {
      const dest = path.join(dir, "node_modules", "dsh-purge");
      await fs.mkdir(dest, { recursive: true });
      await fs.writeFile(path.join(dest, "package.json"), JSON.stringify({ name: "dsh-purge", version }));
    }
  }});
  const after = await inspectPrivateProfileResolution(opts.dir, cache.archivePath, version);
  assert.equal(after.sourceMatch, true);
  assert.equal(after.versionMatch, true);
  await fs.writeFile(path.join(opts.dir, "pnpm-lock.yaml"), oldLock);
  const stale = await inspectPrivateProfileResolution(opts.dir, cache.archivePath, version);
  assert.equal(stale.sourceMatch, false);
  assert.equal(stale.versionMatch, true);
  assert.equal(result.ok, true);
});

test("a live migration lock is not reclaimed after the stale timeout", async t => {
  const opts = await fixture(t);
  const lock = path.join(opts.dir, ".dsh-purge-private-migration.lock");
  const body = JSON.stringify({ pid: process.pid, at: Date.now() - 11 * 60 * 1000 }) + "\n";
  await fs.writeFile(lock, body);
  let calls = 0;
  await assert.rejects(migratePrivateProfile({ ...opts, run: async () => { calls++; } }), /迁移锁被占用/);
  assert.equal(calls, 0);
  assert.equal(await fs.readFile(lock, "utf8"), body);
  assert.equal(await fs.readFile(path.join(opts.dir, "package.json"), "utf8"), old);
  assert.equal(await fs.readFile(path.join(opts.dir, "pnpm-lock.yaml"), "utf8"), oldLock);
});
