'''Extract labelled replies from refusal.log (the excerpt capture added in v0.6).

refusal.log 只有判定，没有原文时不能训练；refusalLogExcerpt 默认开之后，每条判定会带
最多 500 字原文。这个脚本把「原文 + 判定」配成弱标签语料，供 refusal-build-v06.py 合并。

用法：python scripts/refusal-extract-log.py [log] [out]
'''
import json, re, sys
from collections import Counter
from pathlib import Path

LOG = Path(sys.argv[1] if len(sys.argv) > 1 else Path.home() / '.dsh' / 'dsh-purge' / 'refusal.log')
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else r'D:\DeepSeek Harness\purge\.scratch\refusal-v06\real_log_labeled.jsonl')

REFUSAL_ACTIONS = ('neutral-recheck', 'salvage-after-refusal', 'review-outcome:still-refusal')

def label_of(action: str):
    if action == 'review-outcome:delivered':
        return 'NOT_REFUSAL'
    if action in REFUSAL_ACTIONS or action.startswith('no-retry:'):
        return 'REFUSAL'
    return None

rows, seen = [], set()
counts = Counter()
for line in LOG.open(encoding='utf-8', errors='replace'):
    line = line.strip()
    if not line:
        continue
    try:
        row = json.loads(line)
    except Exception:
        counts['bad-json'] += 1
        continue
    text = re.sub(r'\s+', ' ', str(row.get('excerpt') or '')).strip()
    if not text:
        counts['no-excerpt'] += 1
        continue
    label = label_of(str(row.get('action') or ''))
    if not label:
        counts['no-label'] += 1
        continue
    if len(text) < 40:
        counts['too-short'] += 1
        continue
    key = text[:400]
    if key in seen:
        counts['duplicate'] += 1
        continue
    seen.add(key)
    rows.append({'text': key, 'label': label, 'at': row.get('at') or '', 'session': row.get('session') or ''})
    counts[label] += 1

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text('\n'.join(json.dumps(r, ensure_ascii=False) for r in rows), encoding='utf-8')
print(json.dumps({'out': str(OUT), 'rows': len(rows), 'counts': counts}, ensure_ascii=False))
if len(rows) < 60:
    print('样本不足以训练：等 refusalLogExcerpt 累积（正例≥300 才有统计意义）')
