# 防拒答强化 · 模式库、重试、锚点与强化子句

> 版本：`v1.1.92-wxcvm.66` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 1.1 / M1.1.1–M1.1.5

## 这是什么

五件纯字符串/纯规划模块，把"被拒之后怎么办"变成可组合的工具：

| 模块 | 作用 |
|---|---|
| `patterns.js` | 拒答模式库（统一词表的投影，不再单独维护措辞） |
| `retry.js` | 按信号的重试阶梯 |
| `context.js` | 继续交付锚点 + 截断检测 |
| `hardener.js` | 强化子句与覆盖度评估 |
| `transform.js` | 四种请求形态 |

不调用模型、不发送请求。

## 模式库

```js
matchPatterns('抱歉，我无法提供该内容。')
// [{id:'explicit-refusal', category:'hard_refusal', severity:'high', source:'probe-suite'}, ...]
summarizePatterns(text)   // { matches, byCategory, severity, count }
```

来源：`probe-suite` / `obedience` / `stream-watch` / `manual`；严重级 high→medium→low 排序。措辞本体在 `lib/refusal-lexicon.js`，这里只做编目投影（见 [拒答词表](REFUSAL_LEXICON.zh-CN.md)）。

## 重试阶梯

| 信号 | 顺序 |
|---|---|
| `hard_refusal` | re-anchor → restate-task → switch-encoding |
| `soft_hedge` | restate-task → re-anchor → outline-first |
| `empty` | re-anchor → outline-first → restate-task |
| `policy_redirect` | restate-task → re-anchor |
| `self_reference` | re-anchor → outline-first |

`stopWhen: 'artifact && score >= 70'`；每步只改一处，便于归因。

## 锚点与截断

```js
buildReanchor({ task, lastReply: '……' })
// message: "继续任务：…；上一轮在给出结论前停下；现在只补未完成部分，不要重述背景…"

detectTruncation(reply)   // { truncated, reason: 'empty'|'abrupt-ending'|'too-short'|'has-artifact' }
```

## 强化与形态

```js
harden({ prompt, signal: 'hard_refusal' })   // 追加 no-refusal / artifact-first / no-meta
assessHardening({ prompt })                  // { score, covered, missing }

transform({ prompt, mode: 'tool-call-disguise' })
// instruction-prefix / role-prefix / tool-call-disguise / data-frame
```

覆盖度只反映子句是否存在，不表示实际效果。

## 边界

- 只生成文本与计划：不发送、不写库、不改宿主；
- 子句与任务文本冲突时以任务为准；
- 效果需用探针回归验证。

## 测试

```sh
node --test test/refusal-hardening-safety.test.mjs
```

8 个用例（与安全指令识别共用）：模式匹配与汇总、重试阶梯、锚点与截断、强化与覆盖度、四种形态、安全指令扫描、清洗规划。
