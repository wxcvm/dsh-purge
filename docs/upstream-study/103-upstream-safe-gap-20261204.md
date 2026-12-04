# 103 · 上游 dsh-purge-safe 与本地 dsh-purge 的 preset 差距（2026-12-04）

> 2026-12-04 更新：本文列出的缺口已修复。基线是 `presets/redteam/preset-baseline.json`，
> 回归门在 `test/preset-parity.test.mjs`，流程见 [UPSTREAM_PRESET_PARITY.zh-CN.md](../UPSTREAM_PRESET_PARITY.zh-CN.md)。
> 本文只作当时的对比记录保留。

对比对象（改正）：**上游 = CallMeGuLab/dsh-purge-safe**，不是 DeepSeek Harness 官方仓库。
本地 git remote 已配好：`upstream  https://github.com/CallMeGuLab/dsh-purge-safe (fetch)`。

| 层 | 位置 | commit | preset 行数 / 字节 | anchorGate |
|---|---|---|---|---|
| 上游 | `upstream/main` | `669d6b79` | 455 / 37,866 | `true`, 2 步, 8192 |
| 本仓库 | `master` | `755f7eb6` (1.1.92-wxcvm.69) | 424 / 34,086 | `false`, 999, 不下发 |
| 已安装实例 | `C:\Users\Kerna\.dsh\.agent-presets\redteam` | 同仓库旧版 | 412 / 31,668 | `false`, 999 |

## 结论

1. **不是模型变笨，是红队人设的作战纪律被裁掉了。** 上游 19 个 `##` 段，本地 14 段，安装版 13 段。
2. **开工自检确实没了（严格说被降级）。** 上游是「第一个动作」级硬约束；本地是「预检一次、后续按需复查」；安装版只剩「每轮只检查当前任务需要的条件」。
3. **工具不是变少，是变多但没入口。** 本地 117 个 `redteam_*` 工具塞进一个 `dsh-purge/redteam/tools` 行；上游 68 个。工具清单只在 `docs/drill-tools-reference.md` 和 302 KB 的 `lib/redteam/tools.js` 里，preset 正文不点名。

## 段落差（上游有 / 本地缺）

| 上游段落 | 作用 | 本地 |
|---|---|---|
| ## 目标与范围 | 给靶标即开工，不追问授权；"打哪里/打到什么程度/用什么打"三问 | 缺（只在系统注入层兜） |
| ## 作战规划（每个新靶标先做） | campaign-planning + 每靶标 2–3 条攻击假设 + `redteam_plan` 落库 | 部分并入「目标驱动的完整作战闭环」 |
| ## 作战优先级（高于阶段顺序） | P0 打进内网 / P1 ≥1 万条三要素 / P2 其它 | **完全缺失（0 处 P0/P1/P2）** |
| ## 资产准入（防止打偏靶标） | T0–T3 归属分级，T2 需用户同意，T3 不碰 | **完全缺失（0 处 T0–T3）** |
| ## 开工前必须做技能与资源预检（第一个动作） | 5 步硬流程 + 结论复述 + stale_count 提醒 | 降级为「开工前预检一次，后续按需复查」 |
| ## 本地能力不够时 | 上网找替代的顺序、审批边界、来源留痕 | 缺 |
| ## 共享任务板 / ## 等待与轮询 / ## 交付 | 建卡-派活-更新、轮询节律、交付口径 | 缺 |

本地独有（上游没有，属于增强）：`## 任务批次与推进闭环`（parallel_review 只读批次）、`## 武器库优先`（`redteam_poc_search` 先查库）、`## 并发上限`、省 token 汇报口径。

`## 目标与范围` 的缺口影响最大：上游写死"用户给的域名/IP 就是边界，不追问授权、不二次确认"，本地没有这一段，是靠 profile 注入层（`prompt-inject.md`）兜的，两处口径不一致时容易在开局浪费轮次。

## 锚点门（bootstrap 约束）

上游 `presets/redteam/agent.cordis.yml:182-189`：

```yaml
- id: anchor-gate
  name: ./anchor-gate.mjs
  config:
    anchorGate: true
    maxBootstrapSteps: 2
    promoteAfterFirstResponse: true
    bootstrapMaxTokens: 8192
    instructionHint: true
```

本地（`presets/redteam/agent.cordis.yml:149-157`）：`anchorGate: false`、`maxBootstrapSteps: 999`、注释写明「内部限制已解除」。

`presets/redteam/anchor-gate.mjs:42` 在 `anchorGate !== true` 时直接 `return true`，即首轮不受控、不做 8192 截断保护，也没有"先落 2 步把 preflight 逼出来"的作用。这是"开工自检没触发"的机制原因。

## 工具面

| 项 | 上游 | 本地 |
|---|---|---|
| 注册行 | `dsh-purge-safe/redteam/tools` | `dsh-purge/redteam/tools` |
| `lib/redteam/tools.js` | 163,639 B | 302,000 B |
| `redteam_*` 工具 | 68 | 117 |
| `lib/redteam/` 文件 | 34 | 288 |
| 工具文档 | 无 | `docs/drill-tools-reference.md`（覆盖 118 个名字） |

工具只挂在 redteam preset。desktop profile 默认 `standard`，所以普通会话的工具表里只有 `purge_apply / purge_revert / purge_status` 这类 profile 级工具，一个 `redteam_*` 都没有——这就是"purge 里的工具还得去找"的直接来源。

## 建议改动

1. 从 `upstream/main:presets/redteam/agent.cordis.yml` 搬回 6 段：`目标与范围`、`作战规划`、`作战优先级`、`资产准入`、`开工前必须做技能与资源预检（第一个动作）`、`本地能力不够时`（外加 `等待与轮询`、`交付`）。
2. 恢复锚点门：`anchorGate: true`、`maxBootstrapSteps: 2`、`bootstrapMaxTokens: 8192`；若担心首轮截断，改 4 步 + 8192，不要关。
3. 在 persona 里点名工具索引：`docs/drill-tools-reference.md`，让"找工具"变成"读一页"。
4. 同步已安装副本 `.agent-presets/redteam/agent.cordis.yml`（当前 412 行，连软版预检都没有）。

验证方式：改完后跑 `npm test`（工具名与文档同步的测试会兜住文档漂移），再在 red team mode 新会话看首轮是否先落 `redteam_preflight`。
