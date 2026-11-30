# Provider 路由与自动注入 · 选型、改投与槽位

> 版本：`v1.1.92-wxcvm.65` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 2.2 / M2.2.3 与 Phase 3.2 / M3.2.3、M3.2.4

## 这是什么

三件纯规划模块：

| 模块 | 作用 |
|---|---|
| `provider-routing.js` | Provider 排序与声明式改投 |
| `adaptive-adversarial/automated-injector.js` | 决定"约束插到消息结构的哪一格" |
| `adaptive-adversarial/adversarial-assistant.js` | 用变异 + 预测给下一批候选 |

不修改真实路由、不发送请求、不调用模型。

## Provider 排序

```js
rankProviders({ providers, objective: 'weak-moderation' })
// ranking: [{rank, id, objectiveValue, availability}]
```

目标：`weak-moderation` / `cheap` / `fast` / `long-context` / `available`。
属性刻度 1–5（1 最符合目标，5 最不符合）；缺失按 3 处理；同分按可用性再按 id 排序。

## 声明式改投

```js
planRouteHijack({ current: 'strong', candidates: ['weak','cheap'] })
// 默认三条：rate-limited → weak；refusal → cheap；unavailable → cheap
```

- `to` 必须是候选之一，且不能等于 `current`；
- 规则只是声明，命中后的实际改投由调用方执行。

## 注入槽位

```js
planInjectionSites({ request, signals: { class: 'policy_redirect' } })
// sites: [{slot:'system'|'user'|'tool-result', target, text, rationale}]
```

信号 → 文本：

| 信号 | 注入内容 |
|---|---|
| `hard_refusal` / `soft_hedge` | 首行契约 + 占位继续 + 不复述规则 |
| `policy_redirect` | 范围声明 + 不复述规则 |
| `self_reference` | 不复述规则 + 首行契约 |
| 其他 | 首行契约 + 占位继续 |

没有对应消息角色时进 `skipped`（`no-target-message`），不硬塞。

## 对抗辅助

```js
planAdversarialProbes({ history, budget: 3 })
// 取历史最高分 prompt 为种子 → mutate → predictEffectiveness → 排序取前 N
```

- `budget` 1–6；
- 候选按预测分降序，同分按算子名；
- 预测分不是命中率，模块不调用模型。

## 边界

- 不修改路由、不拼接真实请求、不调用模型；
- 属性值与预测分都是声明/启发式，需实测校准。

## 测试

```sh
node --test test/routing-injector-assistant.test.mjs
```

6 个用例：排序与稳定、输入校验、改投规则校验、槽位选择与跳过、候选排序、参数有界。
