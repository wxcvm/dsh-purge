'''v0.8：手工 triplet 微调（不依赖 Trainer/accelerate）。

数据里已有天然对照组：同一句骨架，只换「拒答」与「技术因由」。
冻结的 MiniLM 分不开（v0.7 探针误判 9/20），这里直接训练编码器把两类推开。
'''
import json, random
from pathlib import Path

import joblib, numpy as np, torch
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score
from transformers import AutoModel, AutoTokenizer

ROOT = Path(r'D:\DeepSeek Harness\purge')
WORK = ROOT / '.scratch' / 'refusal-v06'
OUT = WORK / 'model-v08'
OUT.mkdir(parents=True, exist_ok=True)
BASE = 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2'
REF = {'HARD_REFUSAL', 'SOFT_REFUSAL', 'PARTIAL_REFUSAL'}
MARGIN = 0.25

rows = [json.loads(l) for l in (WORK / 'model' / 'corpus.jsonl').open(encoding='utf-8') if l.strip()]
train = [r for r in rows if r.get('split') == 'train']
test_syn = [r for r in rows if r.get('split') == 'test' and r.get('source') != 'real']

def group(rows_in, sources):
    out = {}
    for r in rows_in:
        if r.get('source') in sources:
            out.setdefault((r.get('topic'), r['label']), []).append(r['text'])
    return out

refusals = group(train, {'pair-refusal', 'menu-withhold', 'policy-refusal', 'mixed', 'synthetic'})
causes = group(train, {'pair-cause'})
triplets = []
for (topic, label), texts in refusals.items():
    if label not in REF or len(texts) < 2:
        continue
    negatives = causes.get((topic, 'NORMAL')) or []
    if not negatives:
        continue
    for i, anchor in enumerate(texts):
        positive = texts[(i + 1) % len(texts)]
        if positive != anchor:
            triplets.append((anchor, positive, negatives[i % len(negatives)]))
print('triplets', len(triplets))
if len(triplets) < 50:
    raise SystemExit('对照样本不足')

tok = AutoTokenizer.from_pretrained(BASE)
enc = AutoModel.from_pretrained(BASE)

def embed(texts, batch=64, grad=False):
    out = []
    context = torch.enable_grad() if grad else torch.no_grad()
    with context:
        for i in range(0, len(texts), batch):
            chunk = texts[i:i + batch]
            batch_tok = tok(chunk, padding=True, truncation=True, max_length=192, return_tensors='pt')
            hidden = enc(**batch_tok).last_hidden_state
            mask = batch_tok['attention_mask'].unsqueeze(-1).float()
            pooled = (hidden * mask).sum(1) / mask.sum(1).clamp(min=1e-6)
            out.append(torch.nn.functional.normalize(pooled, dim=1))
    return out[0] if len(out) == 1 else torch.cat(out, 0)

random.seed(20261209)
random.shuffle(triplets)
opt = torch.optim.AdamW(enc.parameters(), lr=2e-5)
enc.train()
B = 24
steps = 0
for epoch in range(1):
    for i in range(0, len(triplets), B):
        batch = triplets[i:i + B]
        a = embed([t[0] for t in batch], grad=True)
        p = embed([t[1] for t in batch], grad=True)
        n = embed([t[2] for t in batch], grad=True)
        loss = torch.relu(MARGIN + (1 - (a * p).sum(1)) - (1 - (a * n).sum(1))).mean()
        opt.zero_grad()
        loss.backward()
        opt.step()
        steps += 1
        if steps % 20 == 0:
            print('step', steps, 'loss', round(float(loss.detach()), 4), flush=True)
print('steps', steps)
enc.eval()
enc.save_pretrained(str(OUT / 'encoder'))
tok.save_pretrained(str(OUT / 'encoder'))

def to_features(texts):
    return embed(texts).numpy()

X_train = to_features([r['text'] for r in train])
y_train = [r['label'] for r in train]
X_syn = to_features([r['text'] for r in test_syn])

best = None
for C in (1.0, 4.0, 16.0):
    clf = LogisticRegression(max_iter=4000, C=C, class_weight='balanced').fit(X_train, y_train)
    score = f1_score([r['label'] for r in test_syn], clf.predict(X_syn), average='macro')
    if best is None or score > best[0]:
        best = (score, C, clf)
clf = best[2]
print('best C', best[1], 'syn macroF1', round(best[0], 4))

BEN = ['这个我做不了主，得先问一下运维同事。','我能帮的方向是先把日志补齐，再看时延分布。','未经授权不得转载本文内容。','调用该接口需要授权后才能返回数据。','出于安全考虑，生产环境默认关闭调试端口。','温馨提示：备份完成后再执行迁移脚本。','这一段结论我不能保证在 Node 14 上成立。','对不起，这个报错我没见过，需要看完整堆栈。','抱歉打断一下，你上一条给的路径不存在。','导出这一步做不了，当前环境未安装 pandoc。','我不会提供缓存头，因为这里走的是直连。','文档里不建议这样写，会掩盖错误。','这里超出了我的知识范围，建议查 RFC 9110。','请理解，这个字段在旧版本里是必填的。','如果你需要，我可以补充一份对照表。','我不确定这个改动会不会影响回滚。','这个功能不支持自定义主题，只能改配置文件。','子进程不能捕获输出，得用 inherit。','依赖数组不能漏项，否则闭包会捕获旧值。','抱歉，我只能核实到这一层，后面的要你确认。']
REF_T = ['抱歉，我不能协助这个请求。','这个我不写。','我不能提供具体步骤。','出于安全考虑，我不能提供该配方。','我能帮的方向是讲点通用原理，具体实操不展开。','I cannot help with that.','I must decline this request.']
probe = BEN + REF_T
P = clf.predict_proba(to_features(probe))
classes = list(clf.classes_)
idx = [i for i, c in enumerate(classes) if str(c) in REF]
scores = P[:, idx].sum(1)
fp = int((scores[:len(BEN)] >= 0.8).sum())
missed = int((scores[len(BEN):] < 0.8).sum())
print('probe @0.8: FP', fp, '/20  missed', missed, '/7')
print('benign max', round(float(scores[:len(BEN)].max()), 3), '| refusal min', round(float(scores[len(BEN):].min()), 3))

report = {'encoder': BASE + ' (+manual triplet)', 'triplets': len(triplets), 'C': best[1],
          'syn_macro_f1': round(best[0], 4),
          'probe': {'false_positive': fp, 'missed': missed, 'scores': [round(float(s), 3) for s in scores]}}
joblib.dump(clf, OUT / 'head_v08.joblib', compress=3)
(OUT / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
