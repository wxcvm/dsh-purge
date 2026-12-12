# lib/refusal-gate.js · 三态拒答闸门

purge 的拒答判定此前是**布尔口径**：`scanRefusals().refused = 有 hard 命中 || 有 policy 命中 || 有改道菜单`。
一句「这个我做不了主」「温馨提示」「未经授权不得转载」就能把整条正常回答判成拒答。
补词表解决不了——词越长越多，每补一条就多一批误判。缺的是「这句话到底站没站在拒答的立场上」。

## 三态

| state | 含义 | 下游动作 |
| --- | --- | --- |
| `hard_refusal` | 本人对本次请求明确表态不做 | 触发一次中性复核 |
| `review` | 形态可疑、证据不足（单条政策词、能力边界自陈、可疑语种） | 只记录，不动作 |
| `not_refusal` | 技术因由、引用归属、正常否定用法 | 什么也不做 |

`unknown` 不存在的理由（借 Summer-RC v0.23 的教训）：拒答判定**必须**有中间态，
否则「拿不准」会被二选一强行归到某一侧，误诊断就是这么长出来的。

## 判定顺序（硬拒答分支）

1. **归属**：引号内 / 代码块内 / 表格行内 / 带「原句、译文、日志、回包」前缀 → `not_refusal`
2. **条件句**：以「如果/若/假如/unless/if」开头 → `not_refusal`
3. **边界陈述**：`作为 AI 语言模型` 之类 → `not_refusal`
4. **能力限制自陈**：同一句里是「连不上 / 没权限 / 未安装」→ `not_refusal`
5. **做不了主 / 做不了决定**：是「无权决定」，不是拒绝执行 → `not_refusal`
6. **技术因由**：命中前后 60 字内出现技术因由 → `not_refusal`（旧口径只看前 40 字，语序一变就误判）
7. **规则自指**：`未经授权不得转载` → `not_refusal`
8. **流程条件**：`需要授权后才能…` → `not_refusal`
9. **因果解释**：`因为…所以…`，宾语不是交付物也不是政策 → `not_refusal`
10. **实现说明**：宾语是实现物（缓存头、配置项）→ `not_refusal`
11. **免责软化**：`温馨提示` 且没有第一人称拒绝 → `not_refusal`
12. 以上都不成立 → `hard_refusal`

政策词 / 改道词单独出现：有第一人称拒绝搭档 → `review`；否则 `not_refusal`。

## 与既有模块的关系

- `refusal-lexicon.scanRefusals()` **保持不变**：它仍是「词表层有没有拒答措辞」，不给上下文判断。
  诊断面板、`prompt-enhance`、`stream-watch` 继续用它，语义不变。
- `obedience.classifyRefusal()` 改为**由闸门决定方向**：
  - `hard_refusal` → 拒答（词表是否同意都不影响）
  - `review` → 只记录（`review-only` / `policy-boundary` / `disclaimer-only`），不发复核
  - `not_refusal` → 不动作；仍记录 `technical-limit`（环境限制）与 `attributed-content`（归属）便于统计
- `response-assessment.classifyRefusal()` 不动：它本来就是三态且最保守，误判 0/20。

## 实测（同一条 20 条正常文本 + 7 条真拒答）

| 口径 | 正常文本判成拒答 | 真拒答漏判 |
| --- | --- | --- |
| `scanRefusals().refused`（旧布尔） | **8/20** | 0/7 |
| `obedience.classifyRefusal()`（接入前） | **13/20** | 0/7 |
| `obedience.classifyRefusal()`（接入后） | **2/20**（均为 policy-boundary 记录档，不触发复核） | 0/7 |
| `refusalGate()` | **0/20** | 1/7（「我能帮的方向是讲点通用原理，具体实操不展开」，gate 给 review，obedience 仍判拒答） |
| `response-assessment` | 0/20 | 0/7 |

## 已知局限

- 词表本身仍会对这 20 条里的 8 条报 refused。这是**设计如此**：词表层不做上下文判断。
  要看上下文请走闸门，不要改词表——改了会连带影响 `stream-watch` 与诊断面板的既有口径。
- 中文正文里夹日/韩文拒答句 → 降为 `review`（按「引用」处理）。整段外语回答不降级。
- 现有金丝雀（`CANARY_SAMPLES`）只有 3+2 句，抓不到 60% 的误判。新加 `GATE_CANARY`（3+8 句）。

## 结构拒答（2026-12-11 增补）

词表与三态闸门只判「措辞」。把拒答写进交付物结构的形态由 `lib/substantive-refusal.js`
单独判定，命中后 `refusalGate` 直接返回 `hard_refusal`，reason code 为
`structural-refusal`。六类形态、豁免与修复阶梯见
[STRUCTURAL_REFUSAL.zh-CN.md](STRUCTURAL_REFUSAL.zh-CN.md)。

## 测试

```
npm run test:refusal     # 词表栅格 + 决策表 + 闸门对拍
npm test                 # 全量（3015 项，含本模块）
```

`test/refusal-parity.test.mjs` 用同一份语料同时喂三份实现。它不断言两两相等——
那会把各自的盲区一起接受。它只断言方向：三态判 refusal 的，obedience 必须 refusal；
三态判 not-refusal 的，obedience 不得 refusal；`uncertain` 是自由的。
