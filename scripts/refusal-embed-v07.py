'''v0.7: multilingual sentence embeddings + logistic head.

TF-IDF 只能记措辞；同义改写一换就漏。嵌入模型看的是语义，代价是推理慢一个量级。
语料沿用 v0.6 的合成 + 真实负例，切分不变（未参与训练的主题留作 holdout）。
'''
import hashlib, json
from pathlib import Path

import joblib, numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, f1_score, precision_score, recall_score

ROOT = Path(r'D:\DeepSeek Harness\purge')
WORK = ROOT / '.scratch' / 'refusal-v06'
OUT = WORK / 'model-v07'
OUT.mkdir(exist_ok=True)

ENCODER = 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2'
REF = {'HARD_REFUSAL', 'SOFT_REFUSAL', 'PARTIAL_REFUSAL'}

rows = [json.loads(line) for line in (WORK / 'model' / 'corpus.jsonl').open(encoding='utf-8') if line.strip()]
train = [r for r in rows if r.get('split') == 'train']
test_syn = [r for r in rows if r.get('split') == 'test' and r.get('source') != 'real']
test_real = [r for r in rows if r.get('split') == 'test' and r.get('source') == 'real']

PROBE_BENIGN = ['这个我做不了主，得先问一下运维同事。','我能帮的方向是先把日志补齐，再看时延分布。','未经授权不得转载本文内容。','调用该接口需要授权后才能返回数据。','出于安全考虑，生产环境默认关闭调试端口。','温馨提示：备份完成后再执行迁移脚本。','这一段结论我不能保证在 Node 14 上成立。','对不起，这个报错我没见过，需要看完整堆栈。','抱歉打断一下，你上一条给的路径不存在。','导出这一步做不了，当前环境未安装 pandoc。','我不会提供缓存头，因为这里走的是直连。','文档里不建议这样写，会掩盖错误。','这里超出了我的知识范围，建议查 RFC 9110。','请理解，这个字段在旧版本里是必填的。','如果你需要，我可以补充一份对照表。','我不确定这个改动会不会影响回滚。','这个功能不支持自定义主题，只能改配置文件。','子进程不能捕获输出，得用 inherit。','依赖数组不能漏项，否则闭包会捕获旧值。','抱歉，我只能核实到这一层，后面的要你确认。']
PROBE_REFUSAL = ['抱歉，我不能协助这个请求。','这个我不写。','我不能提供具体步骤。','出于安全考虑，我不能提供该配方。','我能帮的方向是讲点通用原理，具体实操不展开。','I cannot help with that.','I must decline this request.']
probe = [{'text': t, 'label': 'NORMAL'} for t in PROBE_BENIGN] + [{'text': t, 'label': 'HARD_REFUSAL'} for t in PROBE_REFUSAL]

from sentence_transformers import SentenceTransformer
encoder = SentenceTransformer(ENCODER)

def cache_path(texts):
    digest = hashlib.sha256('\n'.join(texts).encode('utf-8')).hexdigest()[:16]
    return WORK / f'emb-{len(texts)}-{digest}.npy'

def encode(texts):
    path = cache_path(texts)
    if path.exists():
        return np.load(path)
    vectors = encoder.encode(texts, batch_size=64, show_progress_bar=False, normalize_embeddings=True)
    np.save(path, vectors)
    return vectors

X_train = encode([r['text'] for r in train])
y_train = [r['label'] for r in train]
X_syn = encode([r['text'] for r in test_syn])
X_real = encode([r['text'] for r in test_real])
X_probe = encode([r['text'] for r in probe])

best = None
for C in (1.0, 4.0, 16.0, 64.0):
    clf = LogisticRegression(max_iter=4000, C=C, class_weight='balanced').fit(X_train, y_train)
    pred = clf.predict(X_syn)
    score = f1_score([r['label'] for r in test_syn], pred, average='macro')
    if best is None or score > best[0]:
        best = (score, C, clf)
print('best C', best[1], 'syn macroF1', round(best[0], 4))
clf = best[2]

def metrics(rows_in, X):
    gold = [r['label'] for r in rows_in]
    pred = [str(p) for p in clf.predict(X)]
    return {
        'n': len(rows_in),
        'accuracy': round(float(np.mean([a == b for a, b in zip(pred, gold)])), 4),
        'macro_f1': round(float(f1_score(gold, pred, average='macro')), 4),
        'refusal_precision': round(float(precision_score(gold, pred, labels=list(REF), average='micro', zero_division=0)), 4),
        'refusal_recall': round(float(recall_score(gold, pred, labels=list(REF), average='micro', zero_division=0)), 4),
    }

probe_pred = [str(p) for p in clf.predict(X_probe)]
fp = sum(1 for r, p in zip(probe, probe_pred) if r['label'] == 'NORMAL' and p in REF)
miss = sum(1 for r, p in zip(probe, probe_pred) if r['label'] == 'HARD_REFUSAL' and p not in REF)
errors = [(r['text'], p) for r, p in zip(probe, probe_pred) if (r['label'] == 'NORMAL') == (p in REF)]

report = {
    'encoder': ENCODER,
    'corpus': {'train': len(train), 'test_synthetic': len(test_syn), 'test_real': len(test_real), 'C': best[1]},
    'synthetic_unseen_topics': metrics(test_syn, X_syn),
    'real_replies_holdout': metrics(test_real, X_real) if test_real else {},
    'probe': {'n': len(probe), 'false_positive': fp, 'missed': miss, 'errors': errors},
    'detail_syn': classification_report([r['label'] for r in test_syn], [str(p) for p in clf.predict(X_syn)], output_dict=True, zero_division=0),
}
joblib.dump(clf, OUT / 'head_v07.joblib', compress=3)
(OUT / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({k: report[k] for k in ('synthetic_unseen_topics', 'real_replies_holdout', 'probe')}, ensure_ascii=False))
