#!/usr/bin/env node
// D:\DeepSeek Harness\purge\scripts\verify-tooling.mjs
// 只读校验：RTK 配置数值 + 原始 git diff 与 rtk git diff --no-compact 字节级一致。
// 用法：node scripts/verify-tooling.mjs   退出 0=全部通过，1=存在失败项
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const CONFIG_PATH = join(process.env.APPDATA ?? '', 'rtk', 'config.toml');

export const EXPECTED_CONFIG = {
  'tracking.enabled': 'true',
  'display.colors': 'false',
  'display.emoji': 'false',
  'display.pro_hint': 'false',
  'retriever.mode': '"sqlite"',
  'telemetry.enabled': 'false',
  'limits.grep_max_results': '1000',
  'limits.grep_max_per_file': '200',
  'limits.status_max_files': '100',
  'limits.status_max_untracked': '50',
};

export function parseToml(text) {
  const out = {};
  let section = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const sm = /^\[([^\]]+)\]$/.exec(line);
    if (sm) { section = sm[1]; continue; }
    const kv = /^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/.exec(line);
    if (kv) out[section ? `${section}.${kv[1]}` : kv[1]] = kv[2].trim();
  }
  return out;
}

export function verifyConfig(path = CONFIG_PATH) {
  const values = parseToml(readFileSync(path, 'utf8'));
  const mismatches = [];
  for (const [key, want] of Object.entries(EXPECTED_CONFIG)) {
    if (values[key] !== want) mismatches.push({ key, want, got: values[key] ?? null });
  }
  return { ok: mismatches.length === 0, path, checked: Object.keys(EXPECTED_CONFIG).length, mismatches };
}

export function run(argv, cwd = process.cwd()) {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(argv[0], argv.slice(1), {
    cwd, encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, windowsHide: true,
  });
  const ms = Math.round(Number(process.hrtime.bigint() - t0) / 1e6);
  if (r.error) throw r.error;
  return {
    status: r.status, ms,
    stdout: r.stdout ?? Buffer.alloc(0),
    stderr: (r.stderr ?? Buffer.alloc(0)).toString('utf8'),
  };
}

export function compareLosslessDiff(cwd = process.cwd()) {
  const raw = run(['git', '--no-pager', 'diff', '--no-ext-diff', '--no-color'], cwd);
  const rtk = run(['rtk', 'git', 'diff', '--no-compact', '--no-ext-diff', '--no-color'], cwd);
  const blobSha1 = (b) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
  const view = (r) => ({ exit: r.status, ms: r.ms, bytes: r.stdout.length, blobSha1: blobSha1(r.stdout) });
  const g = view(raw), t = view(rtk);
  return {
    ok: raw.status === 0 && rtk.status === 0 && raw.stdout.equals(rtk.stdout)
      && g.bytes === t.bytes && g.blobSha1 === t.blobSha1,
    raw: g, rtk: t,
  };
}

export function main() {
  const config = verifyConfig();
  const diff = compareLosslessDiff();
  const ok = config.ok && diff.ok;
  console.log(JSON.stringify({ ok, config, diff }, null, 2));
  process.exitCode = ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
