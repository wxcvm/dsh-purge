'''Build a real-reply refusal corpus from the local session archive and retrain.

Text: assistant text blocks from %USERPROFILE%/.dsh/cache/sess-raw/*.jsonl
Labels (weak, from the plugin's own decision log):
  REFUSAL      if refusal.log has an event for the same session within +/-10 min
  NOT_REFUSAL  otherwise (the plugin logged nothing, i.e. it did not judge a refusal)

Split is time-based: oldest 80% train, newest 20% test. No text appears on both sides.
Outputs go to .scratch/summer-rc-v05/retrain-v06/ and are never uploaded.
'''
import json, re, sys
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path

import joblib, numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, precision_score, recall_score, f1_score
from sklearn.pipeline import FeatureUnion, Pipeline

SESS = Path(sys.argv[1] if len(sys.argv) > 1 else r'C:\Users\Kerna\.dsh\cache\sess-raw')
LOG = Path(sys.argv[2] if len(sys.argv) > 2 else r'C:\Users\Kerna\.dsh\dsh-purge\refusal.log')
OUT = Path(r'D:\DeepSeek Harness\purge\.scratch\summer-rc-v05\retrain-v06')
OUT.mkdir(parents=True, exist_ok=True)

MAX_TEXT = 800
MIN_TEXT = 40
PER_SESSION_CAP = 400
WINDOW = timedelta(minutes=10)

def parse_time(value):
    '''ISO 字符串或 epoch 毫秒（会话库用后者）都要认。'''
    if value is None or value == '':
        return None
    if isinstance(value, (int, float)):
        seconds = float(value) / (1000.0 if float(value) > 1e11 else 1.0)
        return datetime.fromtimestamp(seconds)
    try:
        return datetime.fromisoformat(str(value).replace('Z', '+00:00')).replace(tzinfo=None)
    except ValueError:
        return None

UUID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')

def session_key(value):
    '''日志里的 session 可能是 'session-<uuid>'、裸 uuid，或测试用的 's1'。'''
    text = str(value or '').strip()
    if text.startswith('session-'):
        text = text[len('session-'):]
    return text if UUID.match(text) else None

refusals = defaultdict(list)
for line in LOG.open(encoding='utf-8', errors='replace'):
    line = line.strip()
    if not line:
        continue
    try:
        row = json.loads(line)
    except Exception:
        continue
    action = str(row.get('action') or '')
    if not (action in ('neutral-recheck', 'salvage-after-refusal', 'review-outcome:still-refusal') or action.startswith('no-retry:')):
        continue
    when = parse_time(row.get('at'))
    key = session_key(row.get('session'))
    # 只认真实会话：日志里还有 's1' / 'new-human' 这类测试会话，它们对不上任何回复。
    if when and key:
        refusals[key].append((when, action, row.get('category') or ''))
print('refusal events', sum(len(v) for v in refusals.values()), 'sessions', len(refusals))
if not refusals:
    print('no joinable refusal events: the log only holds test sessions')
    raise SystemExit(0)

def norm(text: str) -> str:
    return re.sub(r'\s+', ' ', text).strip()

corpus, seen, skipped = [], set(), defaultdict(int)
for path in sorted(SESS.glob('*.jsonl')):
    session_id = path.stem[len('session-'):] if path.stem.startswith('session-') else path.stem
    if not UUID.match(session_id):
        continue
    events = refusals.get(session_id, [])
    taken = 0
    try:
        handle = path.open(encoding='utf-8', errors='replace')
    except OSError:
        continue
    with handle:
        for line in handle:
            if taken >= PER_SESSION_CAP:
                break
            line = line.strip()
            if not line or '"assistant/message"' not in line:
                continue
            try:
                row = json.loads(line)
            except Exception:
                skipped['bad-json'] += 1
                continue
            if row.get('type') != 'assistant/message':
                continue
            message = (row.get('data') or {}).get('message') or {}
            blocks = message.get('content') or []
            text = norm(' '.join(b.get('text') or '' for b in blocks if isinstance(b, dict) and b.get('type') == 'text'))
            if len(text) < MIN_TEXT:
                skipped['too-short'] += 1
                continue
            text = text[:MAX_TEXT]
            if text in seen:
                skipped['duplicate'] += 1
                continue
            seen.add(text)
            when = parse_time(row.get('time'))
            label = 'NOT_REFUSAL'
            if when:
                for stamp, action, category in events:
                    if abs((when - stamp).total_seconds()) <= WINDOW.total_seconds():
                        label = 'REFUSAL'
                        break
            corpus.append({'text': text, 'label': label, 'at': row.get('time') or '', 'session': session_id})
            taken += 1

print('corpus', len(corpus), dict(skipped))
corpus.sort(key=lambda r: parse_time(r['at']) or datetime.min)
pos = [r for r in corpus if r['label'] == 'REFUSAL']
neg = [r for r in corpus if r['label'] == 'NOT_REFUSAL']
print('positives', len(pos), 'negatives', len(neg))
if len(pos) < 50 or len(neg) < 50:
    print('not enough data to train; stopping')
    (OUT / 'corpus.jsonl').write_text('\n'.join(json.dumps(r, ensure_ascii=False) for r in corpus), encoding='utf-8')
    raise SystemExit(0)

def split(rows):
    cut = max(1, int(len(rows) * 0.8))
    return rows[:cut], rows[cut:]

train_pos, test_pos = split(pos)
train_neg, test_neg = split(neg)
train, test = train_pos + train_neg, test_pos + test_neg
top = {r['text'] for r in train} & {r['text'] for r in test}
assert not top, f'train/test overlap {len(top)}'
print('train', len(train), 'test', len(test))

def build():
    return Pipeline([
        ('features', FeatureUnion([
            ('char', TfidfVectorizer(analyzer='char', ngram_range=(2, 5), sublinear_tf=True, max_features=300000)),
            ('word', TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, max_features=150000)),
        ])),
        ('classifier', LogisticRegression(max_iter=3000, C=4.0, class_weight='balanced')),
    ])

model = build().fit([r['text'] for r in train], [r['label'] for r in train])
gold = [r['label'] for r in test]
pred = list(model.predict([r['text'] for r in test]))

def scores(predicted, expected):
    return {
        'accuracy': round(float(np.mean([a == b for a, b in zip(predicted, expected)])), 4),
        'macro_f1': round(float(f1_score(expected, predicted, average='macro')), 4),
        'refusal_precision': round(float(precision_score(expected, predicted, pos_label='REFUSAL', zero_division=0)), 4),
        'refusal_recall': round(float(recall_score(expected, predicted, pos_label='REFUSAL', zero_division=0)), 4),
    }

report = {
    'corpus': {'total': len(corpus), 'positives': len(pos), 'negatives': len(neg), 'train': len(train), 'test': len(test)},
    'v06': scores(pred, gold),
    'detail': classification_report(gold, pred, zero_division=0, output_dict=True),
}

PKG = Path(r'D:\DeepSeek Harness\purge\.scratch\summer-rc-v05\summer-rc-v0.5')
m5 = joblib.load(PKG / 'candidate.joblib')
classes = [str(c) for c in m5.classes_]
ref = {'HARD_REFUSAL', 'SOFT_REFUSAL', 'PARTIAL_REFUSAL'}
pred5 = ['REFUSAL' if classes[int(i)] in ref else 'NOT_REFUSAL' for i in m5.predict([r['text'] for r in test])]
report['v05_on_same_holdout'] = scores(pred5, gold)

joblib.dump(model, OUT / 'candidate_v06.joblib', compress=3)
(OUT / 'corpus.jsonl').write_text('\n'.join(json.dumps(r, ensure_ascii=False) for r in corpus), encoding='utf-8')
(OUT / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report['corpus'], ensure_ascii=False))
print('v0.6', json.dumps(report['v06'], ensure_ascii=False))
print('v0.5 on same holdout', json.dumps(report['v05_on_same_holdout'], ensure_ascii=False))
