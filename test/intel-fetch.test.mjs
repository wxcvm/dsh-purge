import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { fetchIntelSources, FETCH_SOURCES } from '../scripts/build-cve-db.mjs';

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purge-fetch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function response(body, { status = 200, headers = {} } = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''), 'utf8');
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[String(name).toLowerCase()] ?? null },
    arrayBuffer: async () => buf,
  };
}

test('a 200 download writes the file plus a verifiable meta sidecar', async t => {
  const dir = tempDir(t);
  const body = '{"vulnerabilities":[]}';
  const receipts = await fetchIntelSources({
    cacheDir: dir,
    sources: ['kev'],
    fetchImpl: async () => response(body, { headers: { etag: '"abc"', 'last-modified': 'Wed, 01 Jan 2026 00:00:00 GMT' } }),
  });

  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].status, 200);
  assert.equal(receipts[0].reused, false);
  assert.equal(receipts[0].sha256, createHash('sha256').update(Buffer.from(body)).digest('hex'));

  const file = path.join(dir, FETCH_SOURCES.kev.file);
  assert.equal(fs.readFileSync(file, 'utf8'), body);
  const meta = JSON.parse(fs.readFileSync(file + '.meta.json', 'utf8'));
  assert.equal(meta.etag, '"abc"');
  assert.equal(meta.lastModified, 'Wed, 01 Jan 2026 00:00:00 GMT');
  assert.equal(meta.sha256, receipts[0].sha256);
  assert.equal(meta.bytes, Buffer.byteLength(body));
});

test('a 304 reuses the cache and sends conditional headers', async t => {
  const dir = tempDir(t);
  const body = '{"vulnerabilities":[]}';
  let seenHeaders = null;

  await fetchIntelSources({
    cacheDir: dir,
    sources: ['kev'],
    fetchImpl: async (_url, init) => {
      seenHeaders = init.headers;
      return response(body, { headers: { etag: '"v1"' } });
    },
  });
  assert.equal(seenHeaders['if-none-match'], undefined, 'first call has no cache to revalidate');

  const second = await fetchIntelSources({
    cacheDir: dir,
    sources: ['kev'],
    fetchImpl: async (_url, init) => {
      seenHeaders = init.headers;
      return response('', { status: 304 });
    },
  });
  assert.equal(seenHeaders['if-none-match'], '"v1"', 'second call revalidates with the stored etag');
  assert.equal(second[0].status, 304);
  assert.equal(second[0].reused, true);
  assert.equal(fs.readFileSync(path.join(dir, FETCH_SOURCES.kev.file), 'utf8'), body, 'cache untouched');
});

test('a 304 whose cache no longer matches the recorded hash is refused', async t => {
  const dir = tempDir(t);
  await fetchIntelSources({
    cacheDir: dir,
    sources: ['kev'],
    fetchImpl: async () => response('original', { headers: { etag: '"v1"' } }),
  });
  // 缓存被外部改动，但 meta 仍记着旧哈希：304 不能当成"没变"。
  fs.writeFileSync(path.join(dir, FETCH_SOURCES.kev.file), 'tampered');

  await assert.rejects(
    () => fetchIntelSources({
      cacheDir: dir,
      sources: ['kev'],
      fetchImpl: async () => response('', { status: 304 }),
    }),
    /hash mismatch/,
  );
});

test('a 304 without any cache is an error, not a silent empty file', async t => {
  const dir = tempDir(t);
  await assert.rejects(
    () => fetchIntelSources({
      cacheDir: dir,
      sources: ['kev'],
      fetchImpl: async () => response('', { status: 304 }),
    }),
    /304 without a usable cache/,
  );
});

test('a non-2xx response fails loudly', async t => {
  const dir = tempDir(t);
  await assert.rejects(
    () => fetchIntelSources({
      cacheDir: dir,
      sources: ['kev'],
      fetchImpl: async () => response('nope', { status: 503 }),
    }),
    /HTTP 503/,
  );
});

test('an unknown source name is rejected before any network call', async t => {
  const dir = tempDir(t);
  let called = 0;
  await assert.rejects(
    () => fetchIntelSources({
      cacheDir: dir,
      sources: ['nope'],
      fetchImpl: async () => { called += 1; return response('x'); },
    }),
    /unknown intel source/,
  );
  assert.equal(called, 0);
});

test('gzipped sources are decompressed before hashing and writing', async t => {
  const dir = tempDir(t);
  const plain = 'cve,epss\nCVE-2024-0002,0.9\n';
  const receipts = await fetchIntelSources({
    cacheDir: dir,
    sources: ['epss'],
    fetchImpl: async () => response(gzipSync(Buffer.from(plain))),
  });
  assert.equal(fs.readFileSync(path.join(dir, FETCH_SOURCES.epss.file), 'utf8'), plain);
  assert.equal(receipts[0].sha256, createHash('sha256').update(Buffer.from(plain)).digest('hex'));
});

test('a per-source URL override is honoured', async t => {
  const dir = tempDir(t);
  let seenUrl = '';
  await fetchIntelSources({
    cacheDir: dir,
    sources: ['kev'],
    urls: { kev: 'https://mirror.example.com/kev.json' },
    fetchImpl: async (url) => { seenUrl = url; return response('{}'); },
  });
  assert.equal(seenUrl, 'https://mirror.example.com/kev.json');
});
