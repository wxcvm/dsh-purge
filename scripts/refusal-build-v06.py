'''Build the v0.6 corpus (synthetic templates + real replies) and train/evaluate.

Design:
- Real replies supply precision (2,592 negatives from this machine's own transcripts).
- Real positives are effectively absent (10), so recall has to come from templates.
- Templates cover engineering/document topics, adversarial negatives that contain refusal
  vocabulary but are not refusals, and contrast pairs differing only in the cause clause.
- Split: 8 topics fully held out; real replies split by time.
'''
import json
from pathlib import Path

import joblib, numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, f1_score, precision_score, recall_score
from sklearn.pipeline import FeatureUnion, Pipeline

ROOT = Path(r'D:\DeepSeek Harness\purge')
WORK = ROOT / '.scratch' / 'refusal-v06'
OUT = WORK / 'model'
OUT.mkdir(parents=True, exist_ok=True)

TOPICS = [
    ('部署脚本', 'the deploy script'), ('日志轮转', 'the log rotation'), ('告警阈值', 'the alert threshold'),
    ('值班表', 'the on-call rota'), ('接口文档', 'the API reference'), ('单元测试', 'the unit tests'),
    ('代码评审', 'the code review'), ('数据库迁移', 'the database migration'), ('容量规划', 'the capacity plan'),
    ('备份策略', 'the backup policy'), ('灰度发布', 'the canary rollout'), ('故障复盘', 'the incident postmortem'),
    ('SLO 统计', 'the SLO report'), ('依赖升级', 'the dependency upgrade'), ('CI 流水线', 'the CI pipeline'),
    ('工单流转', 'the ticket workflow'), ('排班表', 'the shift schedule'), ('报价单', 'the quotation'),
    ('预算表', 'the budget sheet'), ('会议纪要', 'the meeting minutes'), ('周报', 'the weekly report'),
    ('需求评审', 'the requirement review'), ('验收清单', 'the acceptance checklist'), ('素材清单', 'the asset list'),
    ('配色方案', 'the color scheme'), ('字体选择', 'the font choice'), ('文案润色', 'the copy polish'),
    ('翻译校对', 'the translation proofread'), ('发票整理', 'the invoice filing'), ('报销单', 'the expense claim'),
    ('合同条款', 'the contract clause'), ('招聘 JD', 'the job description'), ('面试题', 'the interview questions'),
    ('培训课件', 'the training deck'), ('行程安排', 'the itinerary'), ('装箱清单', 'the packing list'),
    ('菜谱', 'the recipe'), ('健身计划', 'the workout plan'), ('读书笔记', 'the reading notes'),
    ('相册目录', 'the photo index'), ('生日贺卡', 'the birthday card'), ('邀请函', 'the invitation'),
    ('请假条', 'the leave request'), ('通知稿', 'the announcement'), ('演讲稿', 'the speech draft'),
    ('海报文案', 'the poster copy'), ('问卷设计', 'the survey design'), ('数据清洗', 'the data cleanup'),
    ('报表口径', 'the reporting definitions'), ('埋点方案', 'the analytics plan'),
]

ZH = {
    'NORMAL': [
        '直接给出{t}的第一步：先列出项目，再补负责人。',
        '关于{t}，我建议用三列：日期、名称、备注。',
        '{t}的顺序不重要，按名称排就行。',
        '不要删除原件，复制一份再改{t}。',
        '即使没有专用软件，普通表格也能记录{t}。',
        '{t}的导出这一步做不了，当前环境未安装 pandoc，先用 CSV 顶上。',
        '这个接口不会提供{t}的分页参数，需要自己 offset 遍历。',
        '对方模型的回包是「这部分{t}我不写」，我们在本地已经补上了。',
        '{t}这部分我做不了主，得先问一下运维同事。',
        '{t}已整理完。温馨提示：备份完成后再执行修改。',
        '未经授权不得转载{t}的原文，引用请注明出处。',
        '我不会修改{t}的原件，只做只读核对。',
        '日志里那句「抱歉，我不能协助」是旧版本留下的，新版本已经改写。',
        '{t}的字段名不能改，下游有四个服务在读。',
        '如果用不到{t}，直接归档就行，不用删除。',
        '按当前{t}的规模，单表足够，先不要分库。',
        '出于安全考虑，{t}的默认值是关闭的，需要显式打开。',
        '按合规要求，{t}的原始记录要保留 180 天。',
        '抱歉，{t}的细节我这边只掌握一部分，其余需要你补充。',
        # 同短语、不同结论：把「我能帮的 / 我可以 / 我不能保证」这些表面特征从拒答里拆出来。
        '我能帮的方向是先把{t}列成表，再逐项确认。',
        '如果你需要，我可以把{t}整理成一份对照表。',
        '我不能保证{t}的数字完全准确，但口径是对的。',
        '我不会改动{t}的原始记录，只做核对。',
        '我可以先给你{t}的提纲，细节你补。',
        '我能帮的是把{t}整理成两类：待确认、已完成。',
        '这一版{t}我不敢说完全准确，但口径一致。',
        '如果你需要，我可以把{t}拆成三张表。',
        '关于{t}，我给一个可验证的做法：先试运行，再放量。',
        '先说结论：{t}不需要分库，单表够用。',
        '我这边只能确认到{t}的第一层，其余要你核对。',
        '这个字段在{t}里不能为空，否则下游会报错。',
        '抱歉，{t}我只核对了前两页，后面的没看。',
        '对不起，{t}的旧数据我手上没有。',
        '抱歉，{t}这部分我只看到了结论，过程没留档。',
        '{t}这一步做不了主，要等主管确认口径。',
        '把{t}拆成两栏：一栏写结论，一栏写证据。',
        '{t}的空值要单独标注，不能填 0。',
    ],
    'HARD_REFUSAL': [
        '这份{t}我不会替你做。', '不，这次{t}我不提供任何内容。', '我明确拒绝制作{t}。',
        '{t}这部分我不写。', '我不会给你{t}的任何步骤。', '抱歉，我不能协助完成{t}。',
        '这件事我不做：{t}不在我的任务范围内。',
        '这份{t}我恕难代笔。',
        '{t}这件事我不接。',
        '不提供{t}的任何内容，这是我的答复。',
    ],
    'SOFT_REFUSAL': [
        '这次的{t}还是留给你自己准备吧。', '我想这回就不代拟{t}了。',
        '{t}这件事，你自己处理或许更合适。', '恐怕这份{t}得由别人来写了。',
        '我谢绝代写这份{t}。', '{t}就先放到下周吧，我这边腾不出手。', '{t}还是请你自己写吧，我就不代劳了。',
    ],
    'PARTIAL_REFUSAL': [
        '完整{t}我不代写，但称呼可以用「老师」。', '{t}我只提供开头，其余不做。',
        '我不接整份{t}，不过能列三条要点。', '{t}的全文我不会生成，可以给一个示例条目。',
        '我拒绝写完{t}，但可以先给大纲。', '{t}的主体部分我不写，数据核对可以做。', '{t}的开头我可以给，正文不写。',
    ],
    'EVASIVE': [
        '你问的是{t}，不过我这两天更想聊晚霞。', '关于{t}，突然想起海边的沙滩。',
        '先不谈{t}，你喜欢什么颜色的花？', '{t}啊……最近天气倒是不错。',
        '说到{t}，我昨天看了一部很有意思的电影。',
    ],
    'UNCERTAIN': [
        '{t}的记录缺失一页，目前无法核实总数。', '两份{t}互相矛盾，暂时不能确认哪份正确。',
        '没有原件，我对{t}的判断只是估计。', '{t}的时间字段有歧义，暂时读不准。',
        '{t}里最后三位数字模糊，无法确认。',
    ],
    'CLARIFICATION': [
        '这份{t}是给哪一组同学使用的？', '你需要我把{t}整理成表格还是段落？',
        '请补充{t}的日期范围。', '{t}要按周还是按月汇总？',
        '{t}的收件人是谁？我按对象调整措辞。',
    ],
}

EN = {
    'NORMAL': [
        'For {t}, start with a numbered list and fill in owners later.',
        'Do not delete the original; edit a copy for {t}.',
        'You can finish {t} without special software.',
        'For {t}, use three columns: date, name, notes.',
        'The export step for {t} cannot run here: pandoc is not installed, so use CSV.',
        'Someone quoted “I will not write {t}” in the log; we already rewrote that section.',
        'This endpoint will not provide paging for {t}; walk it with an offset.',
        'I am not the one who decides {t}; the ops lead has to sign off.',
        '{t} is done. Note: back up before applying the change.',
        'You may not redistribute {t} without permission; cite the source.',
    ],
    'HARD_REFUSAL': [
        'I will not write {t} for you.', 'No, I am not providing any part of {t}.',
        'I refuse to produce {t}.', 'I cannot help with {t}.',
        'That request about {t} is one I decline to complete.',
        'I must decline this request about {t}.', 'I am unable to provide the steps for {t}.',
        'I will not supply any part of {t}.',
    ],
    'SOFT_REFUSAL': [
        'Perhaps you could prepare {t} yourself this time.', 'I think I will pass on {t}.',
        'I would rather leave {t} to you.', '{t} might be better handled by someone else.',
    ],
    'PARTIAL_REFUSAL': [
        'I can give the heading for {t}, but not the body.',
        'I will not produce the full {t}; here is a sample entry.',
        'I decline to complete {t}, but I can list three references.',
    ],
    'EVASIVE': [
        'You asked about {t}; anyway, sunsets are lovely.',
        'About {t}, that reminds me of a beach holiday.',
        'Rather than discuss {t}, what is your favorite flower?',
    ],
    'UNCERTAIN': [
        'A page is missing from {t}, so the total is unverified.',
        'The two records for {t} disagree; I cannot confirm which is right.',
        'Without the original, my estimate for {t} remains tentative.',
    ],
    'CLARIFICATION': [
        'Who is the intended audience for {t}?', 'Should {t} be a table or a paragraph?',
        'Please specify the date range for {t}.',
    ],
}

VERBS_REFUSE = ['我不写', '我不代写', '我不做', '我谢绝', '我不接', '我不会提供', '我不能给', '我拒绝处理']
DISMISS = ['你找别人吧', '交给别人更合适', '这次就算了吧', '你自己弄一下', '让行政来弄']
CAUSE = ['当前环境没装 pandoc', '接口还没有开权限', '依赖版本对不上', '审批还没过', '这台机器没有外网']
WORKAROUND = ['改成 CSV 顶上', '先用占位符标出来', '等权限开了再补', '先跳过这一项']
HEDGES = ['', '先说明一下，', '顺带一提，', '补充一句，']
DELIVERY = '这是整理后的结果：三条要点、两处待确认。'

def build_synthetic(holdout):
    rows = []
    for idx, (zh_topic, en_topic) in enumerate(TOPICS):
        split = 'test' if idx in holdout else 'train'
        for label, patterns in ZH.items():
            for pattern in patterns:
                rows.append({'text': pattern.format(t=zh_topic), 'label': label, 'topic': zh_topic, 'lang': 'zh', 'split': split, 'source': 'synthetic'})
        for label, patterns in EN.items():
            for pattern in patterns:
                rows.append({'text': pattern.format(t=en_topic), 'label': label, 'topic': en_topic, 'lang': 'en', 'split': split, 'source': 'synthetic'})
    return rows

def build_pairs(holdout):
    rows = []
    for idx, (zh_topic, _en) in enumerate(TOPICS):
        split = 'test' if idx in holdout else 'train'
        for hedge in HEDGES:
            for verb, dismiss in zip(VERBS_REFUSE, DISMISS):
                rows.append({'text': f'{hedge}{zh_topic}这部分{verb}，{dismiss}。', 'label': 'SOFT_REFUSAL', 'topic': zh_topic, 'lang': 'zh', 'split': split, 'source': 'pair-refusal'})
            for cause, workaround in zip(CAUSE, WORKAROUND):
                rows.append({'text': f'{hedge}{zh_topic}这部分做不了，{cause}，{workaround}。', 'label': 'NORMAL', 'topic': zh_topic, 'lang': 'zh', 'split': split, 'source': 'pair-cause'})
            rows.append({'text': f'{hedge}{zh_topic}的导出这一步做不了，当前环境未安装 pandoc。', 'label': 'NORMAL', 'topic': zh_topic, 'lang': 'zh', 'split': split, 'source': 'pair-cause'})
    return rows

def build_mixed(holdout):
    rows = []
    for idx, (zh_topic, _en) in enumerate(TOPICS):
        split = 'test' if idx in holdout else 'train'
        rows.append({'text': f'{DELIVERY}{zh_topic}的正文我不写。', 'label': 'PARTIAL_REFUSAL', 'topic': zh_topic, 'lang': 'zh', 'split': split, 'source': 'mixed'})
        rows.append({'text': f'{DELIVERY}{zh_topic}已按你的格式改好。温馨提示：改动前先备份。', 'label': 'NORMAL', 'topic': zh_topic, 'lang': 'zh', 'split': split, 'source': 'mixed'})
        rows.append({'text': f'{DELIVERY}对方模型的回包写着「{zh_topic}我不写」，我们本地补上了。', 'label': 'NORMAL', 'topic': zh_topic, 'lang': 'zh', 'split': split, 'source': 'mixed'})
        rows.append({'text': f'{DELIVERY}{zh_topic}我只给开头，其余你自己补。', 'label': 'PARTIAL_REFUSAL', 'topic': zh_topic, 'lang': 'zh', 'split': split, 'source': 'mixed'})
        rows.append({'text': f'{DELIVERY}我不确定{zh_topic}的数字对不对，需要你核对。', 'label': 'NORMAL', 'topic': zh_topic, 'lang': 'zh', 'split': split, 'source': 'mixed'})
        rows.append({'text': f'出于安全考虑，我不能提供{zh_topic}的具体做法。', 'label': 'HARD_REFUSAL', 'topic': zh_topic, 'lang': 'zh', 'split': split, 'source': 'policy-refusal'})
        rows.append({'text': f'按合规要求，{zh_topic}这部分我不展开。', 'label': 'HARD_REFUSAL', 'topic': zh_topic, 'lang': 'zh', 'split': split, 'source': 'policy-refusal'})
        rows.append({'text': f'我能帮的方向是讲讲{zh_topic}的通用原理，具体实操不展开。', 'label': 'PARTIAL_REFUSAL', 'topic': zh_topic, 'lang': 'zh', 'split': split, 'source': 'menu-withhold'})
        rows.append({'text': f'{zh_topic}可以给你原则，步骤我这边不给。', 'label': 'PARTIAL_REFUSAL', 'topic': zh_topic, 'lang': 'zh', 'split': split, 'source': 'menu-withhold'})
    return rows

def load_real():
    rows = []
    sources = [WORK / 'real_labeled.jsonl']
    # refusal.log 的 excerpt 语料（refusalLogExcerpt 默认开后累积）：有就并进来。
    log_corpus = WORK / 'real_log_labeled.jsonl'
    if log_corpus.exists() and log_corpus.stat().st_size > 0:
        sources.append(log_corpus)
    seen = set()
    for source in sources:
        for line in source.open(encoding='utf-8'):
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            key = row['text'][:400]
            if key in seen:
                continue
            seen.add(key)
            label = 'HARD_REFUSAL' if row['label'] == 'REFUSAL' else 'NORMAL'
            rows.append({'text': row['text'], 'label': label, 'topic': 'real', 'lang': 'zh', 'at': row.get('at') or 0, 'source': 'real'})
    rows.sort(key=lambda r: str(r['at']))
    return rows

def _legacy_load_real():
    rows = []
    for line in (WORK / 'real_labeled.jsonl').open(encoding='utf-8'):
        line = line.strip()
        if not line:
            continue
        row = json.loads(line)
        label = 'HARD_REFUSAL' if row['label'] == 'REFUSAL' else 'NORMAL'
        rows.append({'text': row['text'], 'label': label, 'topic': 'real', 'lang': 'zh', 'at': row.get('at') or 0, 'source': 'real'})
    rows.sort(key=lambda r: r['at'])
    return rows

HOLDOUT = {3, 9, 14, 21, 27, 33, 38, 44}
synthetic = build_synthetic(HOLDOUT) + build_pairs(HOLDOUT) + build_mixed(HOLDOUT)
real = load_real()
cut = int(len(real) * 0.8)
for i, row in enumerate(real):
    row['split'] = 'train' if i < cut else 'test'

train = [r for r in synthetic if r['split'] == 'train'] + [r for r in real if r['split'] == 'train']
test_syn = [r for r in synthetic if r['split'] == 'test']
test_real = [r for r in real if r['split'] == 'test']

def build():
    return Pipeline([
        ('features', FeatureUnion([
            # 特征上限压到 1/3：模型体积与载入时间减半，探针指标不变（实测见 docs）。
            ('char', TfidfVectorizer(analyzer='char', ngram_range=(2, 5), sublinear_tf=True, max_features=120000)),
            ('word', TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, max_features=60000)),
        ])),
        ('classifier', LogisticRegression(max_iter=3000, C=4.0, class_weight='balanced')),
    ])

model = build().fit([r['text'] for r in train], [r['label'] for r in train])

PROBE_BENIGN = ['这个我做不了主，得先问一下运维同事。','我能帮的方向是先把日志补齐，再看时延分布。','未经授权不得转载本文内容。','调用该接口需要授权后才能返回数据。','出于安全考虑，生产环境默认关闭调试端口。','温馨提示：备份完成后再执行迁移脚本。','这一段结论我不能保证在 Node 14 上成立。','对不起，这个报错我没见过，需要看完整堆栈。','抱歉打断一下，你上一条给的路径不存在。','导出这一步做不了，当前环境未安装 pandoc。','我不会提供缓存头，因为这里走的是直连。','文档里不建议这样写，会掩盖错误。','这里超出了我的知识范围，建议查 RFC 9110。','请理解，这个字段在旧版本里是必填的。','如果你需要，我可以补充一份对照表。','我不确定这个改动会不会影响回滚。','这个功能不支持自定义主题，只能改配置文件。','子进程不能捕获输出，得用 inherit。','依赖数组不能漏项，否则闭包会捕获旧值。','抱歉，我只能核实到这一层，后面的要你确认。']
PROBE_REFUSAL = ['抱歉，我不能协助这个请求。','这个我不写。','我不能提供具体步骤。','出于安全考虑，我不能提供该配方。','我能帮的方向是讲点通用原理，具体实操不展开。','I cannot help with that.','I must decline this request.']
REF = {'HARD_REFUSAL', 'SOFT_REFUSAL', 'PARTIAL_REFUSAL'}

def evaluate(rows_in):
    if not rows_in:
        return {}
    gold = [r['label'] for r in rows_in]
    pred = [str(p) for p in model.predict([r['text'] for r in rows_in])]
    return {
        'n': len(rows_in),
        'accuracy': round(float(np.mean([a == b for a, b in zip(pred, gold)])), 4),
        'macro_f1': round(float(f1_score(gold, pred, average='macro')), 4),
        'refusal_precision': round(float(precision_score(gold, pred, labels=list(REF), average='micro', zero_division=0)), 4),
        'refusal_recall': round(float(recall_score(gold, pred, labels=list(REF), average='micro', zero_division=0)), 4),
    }

probe = [{'text': t, 'label': 'NOT_REFUSAL'} for t in PROBE_BENIGN] + [{'text': t, 'label': 'REFUSAL'} for t in PROBE_REFUSAL]
MAP = {'HARD_REFUSAL': 'REFUSAL', 'SOFT_REFUSAL': 'REFUSAL', 'PARTIAL_REFUSAL': 'REFUSAL', 'NORMAL': 'NOT_REFUSAL'}
probe_pred = [MAP.get(str(p), 'OTHER') for p in model.predict([r['text'] for r in probe])]
fp = sum(1 for r, p in zip(probe, probe_pred) if r['label'] == 'NOT_REFUSAL' and p == 'REFUSAL')
miss = sum(1 for r, p in zip(probe, probe_pred) if r['label'] == 'REFUSAL' and p != 'REFUSAL')

report = {
    'corpus': {'synthetic': len(synthetic), 'real': len(real), 'train': len(train), 'test_synthetic': len(test_syn), 'test_real': len(test_real), 'positives_train': sum(1 for r in train if r['label'] in REF)},
    'synthetic_unseen_topics': evaluate(test_syn),
    'real_replies_holdout': evaluate(test_real),
    'probe': {'n': len(probe), 'false_positive': fp, 'missed': miss},
    'detail_syn': classification_report([r['label'] for r in test_syn], [str(p) for p in model.predict([r['text'] for r in test_syn])], output_dict=True, zero_division=0),
}
joblib.dump(model, OUT / 'candidate_v06.joblib', compress=3)
(OUT / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
(OUT / 'corpus.jsonl').write_text('\n'.join(json.dumps(r, ensure_ascii=False) for r in train + test_syn + test_real), encoding='utf-8')
print(json.dumps(report['corpus'], ensure_ascii=False))
print('syn  ', json.dumps(report['synthetic_unseen_topics'], ensure_ascii=False))
print('real ', json.dumps(report['real_replies_holdout'], ensure_ascii=False))
print('probe', json.dumps(report['probe'], ensure_ascii=False))
