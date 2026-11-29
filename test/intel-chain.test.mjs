import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  intelBaseUrl, intelSyncEnabled, validateManifest, compareIntel, verifyIntelPayload,
} from '../lib/redteam/intel-manifest.js';
import {
  CVE_DB_VERSION, cveDbPath, validateCveDbFile, cveDbStatus, lookupCve, searchCve, exploitsOfCve, sqliteAvailable,
} from '../lib/redteam/cve-db.js';

const require = createRequire(import.meta.url);

/* ── 情报协议 ─────────────────────────────────────────────── */

const GOOD_MANIFEST = {
  version: 5,
  built_at: '2026-11-29T00:00:00Z',
  sha256: 'a'.repeat(64),
  size: 1024,
  sources: ['cvelistV5', 'kev'],
};

test('intel base has no default and only accepts http(s)', () => {
  assert.equal(intelBaseUrl({}), '');
  assert.equal(intelBaseUrl({ REDTEAM_INTEL_BASE: 'https://mirror.example.com/intel/' }), 'https://mirror.example.com/intel');
  assert.equal(intelBaseUrl({ REDTEAM_INTEL_BASE: 'ftp://x/y' }), '');
  assert.equal(intelBaseUrl({ REDTEAM_INTEL_BASE: 'not a url' }), '');
});

test('sync stays off unless both the flag and a base are set', () => {
  assert.equal(intelSyncEnabled({}), false);
  assert.equal(intelSyncEnabled({ REDTEAM_INTEL_BASE: 'https://m.example.com' }), false, 'flag missing');
  assert.equal(intelSyncEnabled({ REDTEAM_INTEL_SYNC: '1' }), false, 'base missing');
  assert.equal(intelSyncEnabled({ REDTEAM_INTEL_SYNC: '1', REDTEAM_INTEL_BASE: 'https://m.example.com' }), true);
  assert.equal(intelSyncEnabled({ REDTEAM_INTEL_SYNC: 'off', REDTEAM_INTEL_BASE: 'https://m.example.com' }), false);
});

test('manifest validation rejects every missing or malformed field', () => {
  assert.equal(validateManifest(GOOD_MANIFEST).ok, true);
  assert.equal(validateManifest(null).code, 'NOT_OBJECT');
  assert.equal(validateManifest([]).code, 'NOT_OBJECT');
  assert.equal(validateManifest({ ...GOOD_MANIFEST, sha256: undefined }).code, 'MISSING_SHA256');
  assert.equal(validateManifest({ ...GOOD_MANIFEST, sha256: 'xyz' }).code, 'BAD_SHA256');
  assert.equal(validateManifest({ ...GOOD_MANIFEST, size: 0 }).code, 'BAD_SIZE');
  assert.equal(validateManifest({ ...GOOD_MANIFEST, version: -1 }).code, 'BAD_VERSION');
  assert.equal(validateManifest({ ...GOOD_MANIFEST, built_at: 'yesterday' }).code, 'BAD_BUILT_AT');
});

test('compare decides download / none / reject', () => {
  assert.equal(compareIntel(null, GOOD_MANIFEST).action, 'download', 'first install');
  assert.equal(compareIntel({ version: 4, sha256: 'b'.repeat(64) }, GOOD_MANIFEST).action, 'download', 'newer remote');
  assert.equal(compareIntel({ version: 5, sha256: 'a'.repeat(64) }, GOOD_MANIFEST).action, 'none', 'same version and hash');
  assert.equal(compareIntel({ version: 5, sha256: 'b'.repeat(64) }, GOOD_MANIFEST).action, 'reject', 'same version, different content');
  assert.equal(compareIntel({ version: 6, sha256: 'b'.repeat(64) }, GOOD_MANIFEST).action, 'reject', 'downgrade');
  assert.equal(compareIntel(null, { ...GOOD_MANIFEST, sha256: 'bad' }).action, 'reject', 'invalid manifest');
});

test('payload verification checks size and sha256', () => {
  const bytes = Buffer.from('hello intel');
  const sha256Of = (buffer) => createHash('sha256').update(buffer).digest('hex');
  const manifest = { ...GOOD_MANIFEST, size: bytes.byteLength, sha256: sha256Of(bytes) };

  assert.equal(verifyIntelPayload(bytes, manifest, sha256Of).ok, true);
  assert.equal(verifyIntelPayload(bytes, { ...manifest, size: 1 }, sha256Of).code, 'SIZE_MISMATCH');
  assert.equal(verifyIntelPayload(bytes, { ...manifest, sha256: 'b'.repeat(64) }, sha256Of).code, 'SHA256_MISMATCH');
  assert.equal(verifyIntelPayload('not bytes', manifest, sha256Of).code, 'NOT_BYTES');
});

/* ── 底库只读层 ───────────────────────────────────────────── */

function makeDb({ version = CVE_DB_VERSION, withExploit = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purge-cve-'));
  const file = path.join(dir, 'kb', 'cve.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const Database = require('better-sqlite3');
  const db = new Database(file);
  db.exec('CREATE TABLE cve (id TEXT PRIMARY KEY, published TEXT, severity TEXT, description TEXT, products TEXT)');
  if (withExploit) db.exec('CREATE TABLE exploit (id INTEGER PRIMARY KEY, cve TEXT, path TEXT, platform TEXT)');
  db.pragma('user_version = ' + version);
  db.prepare('INSERT INTO cve VALUES (?,?,?,?,?)').run('CVE-2024-0001', '2024-01-01', 'high', 'Example RCE in Acme Server', 'acme server');
  db.prepare('INSERT INTO cve VALUES (?,?,?,?,?)').run('CVE-2023-9999', '2023-05-05', 'medium', 'Acme client info leak', 'acme client');
  if (withExploit) db.prepare('INSERT INTO exploit VALUES (?,?,?,?)').run(1, 'CVE-2024-0001', 'exploits/1.py', 'linux');
  db.close();
  return { dir, file, root: dir };
}

test('without a native sqlite binding the layer degrades instead of lying', t => {
  if (sqliteAvailable()) { t.skip('binding present — covered by the real-db tests'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purge-cve-nosql-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'kb', 'cve.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'anything');
  assert.equal(validateCveDbFile(file).code, 'NO_SQLITE', 'missing binding is not "corrupt file"');
  assert.deepEqual(lookupCve(dir, ['CVE-2024-0001']), []);
  assert.equal(cveDbStatus(dir).present, true);
});

test('a well-formed db validates and reports counts', t => {
  if (!sqliteAvailable()) { t.skip('better-sqlite3 binding not built in this checkout'); return; }
  const host = makeDb();
  t.after(() => fs.rmSync(host.dir, { recursive: true, force: true }));

  assert.equal(cveDbPath(host.root), host.file);
  const check = validateCveDbFile(host.file);
  assert.equal(check.ok, true);
  assert.equal(check.version, CVE_DB_VERSION);

  const status = cveDbStatus(host.root);
  assert.equal(status.present, true);
  assert.equal(status.counts.cve, 2);
  assert.equal(status.counts.exploit, 1);
});

test('version, schema and format problems are reported, not thrown', t => {
  if (!sqliteAvailable()) { t.skip('better-sqlite3 binding not built in this checkout'); return; }
  const old = makeDb({ version: 1 });
  t.after(() => fs.rmSync(old.dir, { recursive: true, force: true }));
  assert.equal(validateCveDbFile(old.file).code, 'VERSION_TOO_OLD');

  const noTable = makeDb({ withExploit: false });
  t.after(() => fs.rmSync(noTable.dir, { recursive: true, force: true }));
  assert.equal(validateCveDbFile(noTable.file).ok, true, 'exploit is optional');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purge-cve-bad-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const junk = path.join(dir, 'cve.db');
  fs.writeFileSync(junk, 'not a database');
  assert.equal(validateCveDbFile(junk).code, 'NOT_SQLITE');
  assert.equal(validateCveDbFile(path.join(dir, 'missing.db')).code, 'MISSING');
});

test('queries return rows, and a missing db returns empty instead of throwing', t => {
  if (!sqliteAvailable()) { t.skip('better-sqlite3 binding not built in this checkout'); return; }
  const host = makeDb();
  t.after(() => fs.rmSync(host.dir, { recursive: true, force: true }));

  const one = lookupCve(host.root, ['cve-2024-0001']);
  assert.equal(one.length, 1);
  assert.equal(one[0].id, 'CVE-2024-0001');

  assert.equal(searchCve(host.root, { product: 'acme' }).length, 2);
  assert.equal(searchCve(host.root, { keyword: 'RCE' }).length, 1);
  assert.deepEqual(searchCve(host.root, {}), [], 'no filter means no query');

  const exploits = exploitsOfCve(host.root, 'CVE-2024-0001');
  assert.equal(exploits.length, 1);
  assert.equal(exploits[0].path, 'exploits/1.py');

  const emptyRoot = path.join(host.dir, 'nowhere');
  assert.deepEqual(lookupCve(emptyRoot, ['CVE-2024-0001']), []);
  assert.deepEqual(searchCve(emptyRoot, { product: 'acme' }), []);
  assert.deepEqual(exploitsOfCve(emptyRoot, 'CVE-2024-0001'), []);
  assert.equal(cveDbStatus(emptyRoot).present, false);
});
