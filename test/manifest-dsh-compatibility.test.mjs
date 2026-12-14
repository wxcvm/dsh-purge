import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import semver from "semver";

const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const verified = [
  "0.3.0-alpha.1",
  "0.3.0-rc.1",
  "0.3.0-rc.2",
];
const expectedRange = ">=0.3.0-alpha.1 <0.4.0-0";

test("DSH compatibility is enforced by engines.dsh, not only informational target fields", () => {
  assert.equal(manifest.dshTarget, "0.3.0-rc.2");
  assert.deepEqual(manifest.dshTargets, verified);
  assert.equal(manifest.engines?.dsh, expectedRange);
  assert.equal(manifest.engines.node, ">=24.9.0", "runtime contract must match node:sqlite and CI baseline");
  assert.equal(semver.satisfies("24.8.0", manifest.engines.node), false);
  assert.equal(semver.satisfies("24.9.0", manifest.engines.node), true);
  assert.ok(semver.satisfies("4.1.0", manifest.peerDependencies["@deepseek-ai/cordis"]));
  assert.ok(semver.satisfies("4.2.0-alpha.1", manifest.peerDependencies["@deepseek-ai/cordis"]));
  assert.ok(semver.satisfies("4.2.0-alpha.2", manifest.peerDependencies["@deepseek-ai/cordis"]));
  assert.ok(semver.satisfies("4.2.0", manifest.peerDependencies["@deepseek-ai/cordis"]));
  assert.equal(semver.satisfies("4.2.0-alpha.3", manifest.peerDependencies["@deepseek-ai/cordis"]), false);
  const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
  assert.deepEqual(lock.packages[""].engines, manifest.engines);
  assert.deepEqual(lock.packages[""].peerDependencies, manifest.peerDependencies);
  assert.equal(semver.satisfies("0.2.3-alpha.1", manifest.engines.dsh), false);
});

test("retired hosts and unverified later versions are unsupported", () => {
  for (const version of ["0.2.1", "0.2.1-rc.2", "0.2.1-rc.5", "0.2.2-rc.1", "0.2.2-rc.3", "0.2.2-rc.4", "0.2.2-rc.5", "0.2.2-rc.6", "0.2.2-rc.10", "0.2.2", "0.2.3-alpha.2", "0.2.3-alpha.4"]) {
    assert.equal(semver.satisfies(version, manifest.engines.dsh), false, version);
  }
  for (const version of verified) assert.ok(semver.satisfies(version, manifest.engines.dsh), version);
  for (const version of ["0.3.0", "0.3.1", "0.3.99"]) assert.ok(semver.satisfies(version, manifest.engines.dsh), version);
  for (const version of ["0.4.0-0", "0.4.0-alpha.1", "0.4.0"]) assert.equal(semver.satisfies(version, manifest.engines.dsh), false, version);
});

test("fixture builder rejects retired and unverified host versions", () => {
  const script = fileURLToPath(new URL("../scripts/prepare-host-fixture.mjs", import.meta.url));
  for (const version of ["0.2.1-rc.2", "0.2.2-rc.3", "0.2.2-rc.4", "0.2.2-rc.5", "0.2.2-rc.6", "0.2.3-alpha.1", "0.2.3-alpha.2", "0.2.3-alpha.4"]) {
    const result = spawnSync(process.execPath, [script, version], { encoding: "utf8", timeout: 10000 });
    assert.ifError(result.error);
    assert.notEqual(result.status, 0, version);
    assert.match(result.stderr, /Unsupported host fixture/, version);
  }
});
