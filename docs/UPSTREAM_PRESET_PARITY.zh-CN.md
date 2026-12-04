# 上游 preset 正文的回归门（2026-12-04）

## 为什么会有这个门

红队 preset 的正文（`presets/redteam/agent.cordis.yml` 里 `- id: persona` 的
`prefix` 块）此前**没有任何断言**：

- `scripts/check-redteam-preset.mjs` 只验"包能不能解析、导入图缺不缺文件"；
- `test/tool-surface.test.mjs` 只验工具名与 `docs/drill-tools-reference.md` 同步；
- CI 不跑 `check-redteam-preset`，也不监听 `presets/**`。

于是 2026-11-29 → 12-04 这段里，上游 `CallMeGuLab/dsh-purge-safe` 的
「作战优先级（P0/P1/P2）」「资产准入（T0–T3）」「开工前必须做技能与资源预检
（第一个动作）」「等待与轮询」「交付」被删掉，锚点门从 `true/2/8192` 改成
`false/999`，没有任何东西变红。同时 `installPreset`（`lib/redteam/index.js`）
**刻意不覆盖已安装正文**，机器上那份副本停在 412 行（仓库 424 行 / 上游 455 行）。

两条仓库没有共同祖先（`git merge-base HEAD upstream/main` 为空），没有 merge
语义，只能按段落移植 —— 所以必须把"哪些段不能少"落成机器可检的数据。

## 四个文件

| 文件 | 职责 |
| --- | --- |
| `presets/redteam/preset-baseline.json` | 单一事实源：上游段 / 本地增强段、每段必含 token、锚点门期望值、工具导航、`upstreamAliases` |
| `lib/redteam/preset-parity.js` | 纯函数：`personaRangeOf` / `extractPersona` / `splitSections` / `anchorGateOf` / `measurePreset` / `comparePresetWithBaseline` / `listUpstreamSections` / `sectionBodyOf` |
| `scripts/check-preset-parity.mjs` | CLI：仓库 / `--installed` / `--upstream` / `--strict` / `--write-baseline` |
| `scripts/sync-upstream-preset.mjs` | 同步：上游 → 仓库（只补缺段，需人工本地化）、仓库 → 安装副本（补段 + 替换失效段 + 锚点块，写前备份） |
| `test/preset-parity.test.mjs` | 断言当前正文；含**检删**（删段/删 token）与**检回退**（关锚点门）用例 |

`preset-baseline.json` 只存标题与必含 token，**不存上游正文**——正文由
`sync-upstream-preset.mjs` 现取 `git show`，避免仓库里出现第二份上游文本。

## 改 preset 的固定流程

```sh
# 1. 先看现状（仓库 + 安装副本）
node scripts/check-preset-parity.mjs
node scripts/check-preset-parity.mjs --installed

# 2. 上游有没有新段（只看提示，不联网；先 git fetch upstream）
node scripts/check-preset-parity.mjs --upstream
#    严格模式：上游新增段没登记也算失败
node scripts/check-preset-parity.mjs --strict

# 3. 上游 → 仓库：dry-run 看要插什么，再写
node scripts/sync-upstream-preset.mjs
node scripts/sync-upstream-preset.mjs --write
#    插入的是上游原文，入仓前人工本地化：dsh-purge-safe → dsh-purge、
#    删掉本地没有的 prompts.stale_count 等

# 4. 仓库 → 安装副本（带 .bak-<时间戳> 备份）
node scripts/sync-upstream-preset.mjs --installed --write

# 5. 回归
node --test test/preset-parity.test.mjs
npm test
node scripts/check-redteam-preset.mjs
```

`npm run check:preset` / `npm run sync:preset` 是上面两条命令的快捷方式。

## 明确不搬的段

| 上游段 | 处置 | 原因 |
| --- | --- | --- |
| `## 共享任务板（Agent Teams，红队默认开启）` | 不搬（`upstreamAliases` 里记为 `null`） | 本地 `team_task_*` 在 `lib/redteam/tools.js` 里 0 命中；搬了会指向不存在的工具 |
| `## 并发硬约束（最多 3 个，默认顺序派）` | 映射到本地 `## 并发上限（按当前设置）` | 语义相同，本地用 `redteam_agent_slot` 的 `max` 表达 |

其余上游段按表合并；本地增强段（`任务批次与推进闭环`、`武器库优先`、`工具导航`）
登记为 `source: "local"`，同样受"不可删"保护。

## 与既有自检的分工

- `check-redteam-preset.mjs`：**装载面**——包能否解析、导入图缺不缺文件、preset-declare 状态。
- `check-preset-parity.mjs`：**内容面**——关键段、关键词、锚点门配置。
- `test/tool-surface.test.mjs`：**工具文档面**——117 个工具名必须写进 `docs/drill-tools-reference.md`。

三者互不替代。CI 里 `compatibility.yml` 新增了 parity 测试；`ui-integration-smoke.yml`
的 `paths` 补了 `presets/**`，改 preset 也会触发。

## 验收

- `node scripts/check-preset-parity.mjs` → PASS（21 段 / 21 段登记）
- `node scripts/check-preset-parity.mjs --installed` → sync 后 PASS
- `node --test test/preset-parity.test.mjs` → 7/7
- `npm test` 全绿；`check-redteam-preset.mjs` HEALTHY；`verify:patches` 通过
