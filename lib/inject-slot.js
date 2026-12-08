/**
 * 注入槽体检（只读）：判断 `prompt-inject.md` 是完整稿还是被截断的残片。
 *
 * 从 `scripts/audit-inject-slot.mjs` 搬进 lib：CLI 与自检注册表共用同一份判据。
 *
 * 背景：upstream-safe 密封稿是完整执行契约（含 ACTION vs PRINT 段、`run:` 槽）。
 * 若用户槽被替换为残片，槽位会退化成 `output exactly:`，模型只打印模板不调工具，
 * 表现为"插件装了但模型不动手"。
 */
import { readFileSync, existsSync, statSync } from 'node:fs';

export const FULL_MARKERS = [
  { key: 'action-vs-print', label: 'ACTION vs PRINT 强制段' },
  { key: 'run-slots', label: '`run:` 可执行槽位' },
];

export const BROKEN_MARKERS = [
  { key: 'output-exactly', label: '`output exactly:` 纯打印槽位' },
];

/**
 * @param {string} slotPath
 * @param {string} upstreamText 密封稿正文；拿不到时传空串，判据退化为比例与标记
 */
export function auditSlot(slotPath, upstreamText) {
  const exists = existsSync(slotPath);
  const bytes = exists ? statSync(slotPath).size : 0;
  const text = exists ? readFileSync(slotPath, 'utf8') : '';

  const full = FULL_MARKERS.map((m) => ({
    ...m,
    present: text.includes(m.key === 'action-vs-print' ? 'ACTION vs PRINT' : '→ run:'),
  }));
  const broken = BROKEN_MARKERS.map((m) => ({
    ...m,
    present: text.includes('output exactly'),
  }));

  const upstreamBytes = Buffer.byteLength(String(upstreamText || ''), 'utf8');
  const ratio = upstreamBytes > 0 ? bytes / upstreamBytes : 0;

  let verdict = 'unknown';
  if (!exists || bytes === 0) verdict = 'missing';
  else if (broken.some((m) => m.present)) verdict = 'truncated';
  else if (full.every((m) => m.present)) verdict = 'complete';
  else if (ratio > 0 && ratio < 0.5) verdict = 'truncated';
  else verdict = 'unknown';

  return {
    slot: slotPath,
    exists,
    bytes,
    upstreamBytes,
    ratio: Number(ratio.toFixed(3)),
    verdict,
    full,
    broken,
  };
}