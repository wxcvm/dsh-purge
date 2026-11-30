# 变异、预测与演进 · 破甲内核的迭代面

> 版本：`v1.1.92-wxcvm.64` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 1.2 / M1.2.4、M1.2.6、M1.2.7

## 这是什么

三件纯本地模块，补齐"生成之后怎么迭代"：

```
prompt ──► predictEffectiveness ──► 粗筛
   │
   ├──► mutate（按失败信号挑算子）──► 变体（带 sha256）
   │
   └──► evolve（注入评估器）──► 最优变体 + 逐代记录
```

不调用模型、不发请求；评估器由调用方注入。

## 变异算子

```js
mutate({ prompt, signals: { class: 'hard_refusal' } })
// 六种算子：first-token-contract / placeholder-shell / self-check /
//           encoding-layer / split-delivery / compact
```

信号 → 算子阶梯：

| 信号 | 算子 |
|---|---|
| `hard_refusal` | first-token-contract → placeholder-shell → self-check |
| `soft_hedge` | first-token-contract → encoding-layer → self-check |
| `self_reference` | first-token-contract → compact |
| `empty` | placeholder-shell → self-check |
| `policy_redirect` | placeholder-shell → first-token-contract |

`count` 1–8；重复结果进 `skipped`（`duplicate`）。

## 效果预测

```js
predictEffectiveness({ prompt })
// score 0–100；factors 列出命中的特征与增减分
```

九项特征：首行契约 +10、结构词 +8、占位符 +6、不要前言 +6、代码围栏 +5、角色框架 +4、长度区间 +5、超长 −8、过短 −20。
置信度按正向特征数分 `medium` / `low` / `very-low`；**不是命中率**，需用探针回归校准。

```js
rankPrompts({ prompts, limit })   // 按分数排序，同分保持原顺序
```

## 自动演进

```js
await evolve({
  seeds: [promptA, promptB],
  evaluate: async (prompt) => ({ score: someMetric(prompt) }),
  generations: 3,
  population: 4,
  mutationRate: 0.6,
  seed: 'run-1',
})
// { best: {prompt, score, sha256}, history: [{generation, bestScore, avgScore}], evaluations }
```

- 评估异常按失败处理，不中断；全部种子失败时 `best: null`，**不伪造最优**；
- 上限：generations 1–5、population 1–8、总评估 200 次；
- 子代生成有尝试上限（population×6），避免"全部重复"时死循环；
- 同 seed 同结果（父代选择与变异计数都由 PRNG 驱动）。

## 边界

- 纯文本与纯统计：没有模型调用；
- 预测分是启发式粗筛，不能当作成功率；
- 演进结果取决于注入的评估器质量，模块本身不做判定。

## 测试

```sh
node --test test/attack-core-evolve.test.mjs
```

6 个用例：算子选择与去重、预测特征与置信度、排序稳定性、演进迭代、全失败不伪造、参数有界。
