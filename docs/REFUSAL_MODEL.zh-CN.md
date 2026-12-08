# 拒答模型：v0.6 与接入方式

模型已训完并接进 `refusal-gate`。这一页记录能力边界、阈值、复现与下一步。

## 结果

| 口径 | 误判（20 条正常） | 漏判（7 条真拒答） | 备注 |
| --- | --- | --- | --- |
| 规则闸门 `refusalGate` | 0/20 | 1/7 | 只靠上下文规则 |
| Summer-RC v0.5 | 1/20 | 0/7 | 阈值 0.7 |
| **v0.6（review 投票）** | 0/20 | 1/7 | 阈值 0.8 |
| **v0.6（+ 弃权档复开）** | **0/20** | **0/7** | 当前默认 |
| v0.7 试验（多语嵌入） | 9/20 | 0/7 | 淘汰 |

探针（20 条正常工程文本 + 7 条真拒答）不参与训练。分数分布：正常 ≤0.73（次高 0.14），真拒答 ≥0.88。

## 语料

```
合成模板   6,950   40 个工程/文档主题 × 7 类（正常/硬拒/软拒/部分拒/回避/不确定/追问）
对比样本   1,600   同句骨架只换「拒答」与「技术因由」——逼模型看因果
混合形态     200   先交付再拒 / 先交付再说教 / 先交付再引用
真实负例   2,602   本机 44 个会话的真实回复，规则闸门打弱标签（正例仅 10 条）
训练 7,919 / 测试 1,633；8 个主题整组留出，真实回复按时间留最新 20%
```

**正例全部来自模板**：`refusal.log` 的 7,047 条拒答事件都不带原文（仅 7 条旧格式有 excerpt），
会话库里能对上日志会话的只有 2 个。召回靠模板覆盖，不靠真实分布。

## 两个投票口

**review 档（双向）**：

| score | 结论 |
| --- | --- |
| ≥ 0.80 | review → hard_refusal（`model-confirm`） |
| ≤ 0.25 | review → not_refusal（`model-deny`） |
| 之间 | 保持 review（`model-abstain`） |

**弃权档复开（单向）**：规则用 `policy-boundary-form` / `disclaimer-or-menu-not-stance` / `policy-or-menu-only`
主动放行的 not_refusal，允许模型再判一次；只有 ≥0.80 才升为 hard_refusal（`model-reopen`），
低分不改变原判定。技术因由、引用归属、规则自指、正常否定用法**不开放**。

实际作用：探针上补回了规则漏掉的那条「我能帮的方向是讲点通用原理，具体实操不展开」（0.998），
同时没有新增误判；在已判 not_refusal 的 20 条里没有任何一条被复开。

## 体积与延迟

| | v0.6 初版 | v0.6 紧凑版 |
| --- | --- | --- |
| 模型文件 | 18.2 MB | **8.6 MB** |
| 载入 | 8.8 s | **4.9 s** |
| 单句 | 1–2 ms | 1–2 ms |
| 探针 @0.8 | 0/20、7/7 | **0/20、7/7** |

特征上限从 300k/150k 压到 120k/60k，指标不变。就绪等待上限 20 s，空闲 120 s 回收，
有请求在飞时 ref 住子进程（否则 CLI 会在 await 里被事件循环清空而直接退出）。

## 启用

```powershell
$env:PURGE_REFUSAL_MODEL_DIR    = "D:\DeepSeek Harness\purge\.scratch\summer-rc-v06"
$env:PURGE_REFUSAL_MODEL_PYTHON = "D:\DeepSeek Harness\purge\.scratch\venv-rc05\Scripts\python.exe"
```

未配置时这一层不存在；profile 里可用 `{"refusalModelGate": false}` 关掉。

## 复现

```powershell
# 真实回复 → 弱标签（规则闸门当老师）
node scripts\refusal-label.mjs .scratch\refusal-v06\real_replies.jsonl .scratch\refusal-v06\real_labeled.jsonl
# 语料生成 + 训练 + 评估（结果可复现）
& .scratch\venv-rc05\Scripts\python.exe scripts\refusal-build-v06.py
```

`scripts/refusal-embed-v07.py` 是淘汰方案（多语嵌入），留档用于对照：合成 holdout 97.3%，探针误判 9/20。

## 已知边界

- 没有一条真实拒答回复进过训练集；召回靠模板。
- 真实负例来自本机会话，域偏窄。
- TF-IDF + 逻辑回归不看语序与指代；「我理解你的请求，但我不能」靠字符 n-gram 硬扛。
- 衡量「成熟」的标准是真实流量上的误判率，而它现在是 0 条标注：`refusalLogExcerpt` 已默认开启，
  每条被判拒答的回复会带 500 字原文落盘，积累到正例 ≥300 条后重训才有真实分布。
