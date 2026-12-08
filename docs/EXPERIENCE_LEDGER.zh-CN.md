# purge 经验累计（experience ledger）· 设计与口径

> 2026-12-06 · 第二轮：四个分叉已锁定，新增「技能 / 知识软权重」层。
> 已落盘：`lib/experience-ledger.js`（纯模块）、`test/experience-ledger.test.mjs`（12 条全绿）、`lib/self-check-coverage.js` 已登记。

## 一、问题：三处跨轮记忆，全部记「动作」不记「效果」

| 文件 | 内容 | 缺什么 |
|---|---|---|
| `$DSH_HOME/dsh-purge/unpacked-asar.json` | `{size, mtimeMs}` | 只回答「这个 asar 解过没」 |
| `$DSH_HOME/dsh-purge/backup-history/<key>.json` | 最近 20 次备份（`lib/core.js:2743`） | 只回答「原件长什么样」 |
| `$DSH_HOME/dsh-purge/selfcheck-state.json` | `{fingerprint, ranAt, rows}`，TTL 10 分钟 | 只回答「自检红绿」 |

三处合起来回答不了唯一要紧的问题：**这一轮到底哪几条进了本轮 system prompt。**

## 二、95 条 patch，65 条打在副本层

| layer | 条数 | 落点 | 默认算生效 |
|---|---|---|---|
| 提示词 | 27 | `aiBase` 内 `agent-instructions` | 否 |
| 代码 | 57 | `aiBase` 内各宿主包 | 否 |
| 工具 | 8 | `aiBase` 内工具包 | 否 |
| 兼容 | 3 | 版本适配 | 否 |

磁盘 `applied`、进程没读到，仓库里已有三条硬证据（`internal/PROMPT_RESTRICTION_AUDIT.zh-CN.md` §7）：`dsh-deliverable-file-references`、`dsh-tool-ask-user`、`dsh-web-app` 三处「purge 标记在、原句归零」，而本轮 system prompt 仍是原句。

这就是「每轮都打副本、永远不打原站」的机制：把「副本已改」算成了进度。

## 三、通道模型

| id | 通道 | 载体 | 生效判据 | tier |
|---|---|---|---|---|
| `C1-profile` | 提示词路由 | `prompt-profiles/*.md` → `prompt-assembly-router` | 本轮首段逐字一致 | origin |
| `C2-anchor` | 常驻锚点 | `lib/anchor.js` → `ANCHOR_TEXT` | 每轮尾部重渲染 | origin |
| `C3-aiBase` | 解包副本 | `resources/app/**` | 仅当 asar 被换掉且 `hostCleanMarkersPresent` | shadow |
| `C4-copy` | 预设副本 / shim | 安装副本、`bin` shim | 副本被真正读取时 | shadow |
| `C5-engine` | 引擎默认 | 沙箱、审批、工具闸 | 需重启 + 进程内探针 | restart |

`channelForPatch()` 按 `patch.layer` 落通道：提示词+`agent-instructions` → C1，其余提示词 → C2，代码/工具/兼容 → C3。

## 四、结构

文件 `$DSH_HOME/dsh-purge/experience-ledger.json`，段键 `surface:version:asar(size-mtime)`（无 asar 记 `noasar`）。

```json
{
  "version": 1,
  "hosts": {
    "desktop:1.1.92:223809791-1764...": {
      "firstSeen": "...", "lastSeen": "...", "aiBase": "D:\\dsh\\resources\\app",
      "channels": { "C1-profile": {"tries":4,"effective":4,"costMs":40,"lastEffective":"..."} },
      "patches":  { "95": {"disk":"applied","runtime":"shadowed","channel":"C3-aiBase","tries":2,"effect":0,"evidence":"..."} },
      "influence":{ "skill:office": {"kind":"skill","weight":0.83,"events":[...]} }
    }
  }
}
```

`runtime` 三态：`confirmed`（有观测证据）｜`unconfirmed`｜`shadowed`（磁盘改了、进程没读到，**必须带 evidence**）。

## 五、已锁定的四条

| # | 选择 | 落地 |
|---|---|---|
| 1 | CDN=解包副本 / 原站=装配层 | 通道分 tier，origin 先验 0.75，shadow 0.35 |
| 2 | 全量入库（通道 + patch 双状态 + 宿主画像 + 外泄 + 成本） | 结构见 §4；成本记 `costMs`，参与打分 |
| 3 | 运行时拼装文本为真，自检兜底 | `recordRuntimeConfirmation()` 写 `confirmed`；无会话时自检结果只写 `disk` |
| 4 | 自动排序 + 跳过 shadowed | `planApply()` 返回 `order/skipped/firstLine`，跳过需 `evidence` |

两条防误杀：`tries>=3 && effective==0` 只算 `stale`，**只降序不跳打**；`shadowed` 没证据一律 `throw`（`markShadowed` 拒空证据）。宁可多打一轮副本，不许无证把通道判死。

## 六、知识库与技能：软权重，不 gate

「要灵活些」的落点——技能和知识不改注册、不删条目、不做开关，只改**先说谁**：

- `recordInfluence(ledger, {kind:'skill'|'knowledge', id, verdict:'helped'|'neutral'|'hurt'})`
- 权重 = `clamp(0.5, 1.5, 1 + Σ(delta × 0.5^(ageDays/21)) / 3)`，半衰期 21 天，滚动留 20 条事件
- `flexibleInfluence()` 返回 `{...item, weight, band}`，`band` = `strong ≥1.15` / `normal` / `weak ≤0.85`，**排序不截断**
- 永不做的事：按权重把技能目录里的条目删掉、按权重 deny 工具、把知识片段藏起来

这条与 `lib/capability-protocol.js` 的现有口径一致（「不改官方 skill 注册、不改 MCP 挂载、不 deny 任何工具」）：经验只影响**呈现顺序**。

## 七、导出清单（`lib/experience-ledger.js`）

```
CHANNELS  CHANNEL_BY_ID  LEDGER_VERSION  LEDGER_FILE
channelForPatch  hostKeyOf  ledgerPath  emptyLedger  loadLedger  saveLedger  ensureHost
recordAttempt  recordRuntimeConfirmation  markShadowed  channelStats  planApply
recordInfluence  influenceWeight  flexibleInfluence
statusLine  ledgerOverview
```

只用 node 内置模块；坏文件、`version` 不符、`hosts` 是数组 → 一律按「没有经验」处理，不抛错、不阻塞清洗。

## 八、接线状态

| 位置 | 写什么 | 状态 |
|---|---|---|
| `core.applyPatchesAllHosts` 收尾 | `recordAttempt`：按 `patch.layer` 分通道，连每宿主耗时一起写 | ✅ 已接（`core.js` `recordLedgerAttempts`） |
| `core.revertAllHosts` | `recordRevert`：只把 disk 退回 `pending`，不计 tries | ✅ 已接 |
| `core.gatherState` → `purge_status` | `statusLine()` 一行，位置在「拒答检查」之后 | ✅ 已接（`ledger_line`） |
| `capabilityProtocolText` | 技能/知识 `strong`/`weak` 前置一行，正文零改动 | ✅ 已接（`influenceForPrompt()`） |
| `runtime-observations`（`recordOrdinaryPromptAssembly` / `confirmOrdinaryPromptAssembly`） | `recordRuntimeConfirmation` / `markShadowed`（唯一能把通道判成 shadowed 的地方） | ⏳ 未接 |
| `self-check` 执行器写状态时 | `host`/`security` 组结果并进 `patches[].runtime` | ⏳ 未接 |
| `refusal.log` / 外泄命中 | `ingestRefusalEvidence()`：窗口 72h 内的真实命中 → 提示词层标 `leaked` | ✅ 已接（`refusal-ingest.js`） |

未接的两处不影响已有行为：没有它们时 `runtime` 只会停在 `unconfirmed`，`planApply` 不会跳任何条目（跳打要求 `shadowed` + 证据）。

### 8.1 外泄（leaked）与空转（shadowed）是相反的两件事

| 状态 | 含义 | 动作 |
|---|---|---|
| `shadowed` | 磁盘改了、进程读不到 | **跳过**，不再浪费一轮（要求 evidence） |
| `leaked` | 限制还在真实生效（`refusal.log` 有命中） | **排最前重打**，比任何排序优先 |
| `stale` | 打了很多次都没确认生效 | 只降序，不跳过 |

`refusal-ingest.js` 的判定边界：

- 只认 `review-outcome:still-refusal` / `salvage-after-refusal` / 含 `refus`、`technical-limit` 的 action；
  `review-outcome:delivered` 是「救回来了」，不算外泄。
- 只看窗口（默认 72h）内的命中，超窗的留在 `total` 里不进 `count`。
- 只标提示词层（`patch.layer` 匹配 `提示词`）；代码/工具层的拒答不由日志决定。
- 没有命中就**不写**，经验库保持空，状态行仍是「无记录」。
- 不脱敏（按你的口径）：session / model / category 原样留在 `refusal.log`，经验库只存条数与时间。

接法都是「读 → 算 → 写」，不改任何既有判据；`purge_status` 那一行加在现有「拒答检查」行之后。

## 九、验收

1. 同宿主连跑两次 `purge_apply`：第二次首行是「先去打原站：C1-profile/C2-anchor，跳过副本 N 条（shadowed 有证据）」，且 C3 的 `tries` 递增、耗时下降。
2. 换 asar（size 或 mtime 变）：段键换新，`originHit` 归零重算，不继承旧段。
3. `npm test`：2966 条，2937 通过 / 0 失败 / 29 跳过（2026-12-06 实测），其中 `test/experience-ledger.test.mjs` 13 条、`test/experience-influence.test.mjs` 5 条。
4. `node scripts/check-all-fixes.mjs --fast`：23 项全绿。
5. `purge_status` 首轮显示 `经验 / ledger: 无记录（首次运行会建段）`；跑过一次 `purge_apply` 后变成 `原站命中 x/y · 副本 shadowed 0 · stale 通道 n`。

## 十、正确性检验：经验是声明，不是结论

一个会自动跳过 patch 的系统，如果经验是错的，它就会稳定地少打补丁、并且看不出来。所以每条经验带一个 `claim`，四态：

| 状态 | 含义 | 允许驱动什么 |
|---|---|---|
| `asserted` | 有人写了，没有任何独立复核 | **不允许跳打**，只降序 |
| `verified` | 至少一次独立探针与它一致，且在 TTL 内 | 允许 `skip` / `priority` |
| `expired` | 过了 `recheckAfter`（默认 7 天）没再复核 | 不驱动任何动作 |
| `superseded` | 被反证、或被新观测覆盖 | 永久失效（历史保留） |

三道闸，缺一不可：

1. **写入方只是断言就不许动**：`markShadowed()` 不带 `source` 时 `checks=0`；只有写入方本身就是一次实测（`source: 'prompt-diff'`）才记一次复核。
2. **复核必须是独立探针**：`verifyClaims()` 的 `probe` 回磁盘重新判（`patchStatus`），不读经验库自己的字段。探针抛错或返回非法值一律 `unknown`，不动声明。
3. **过期即降权**：`claimState()` 每次读时算，不依赖清理任务；`expireClaims()` 只做标记与统计。

矛盾处理：`recordRuntimeConfirmation()` 命中同一条时，旧 claim 立刻 `superseded`，`runtime` 回到 `confirmed`——新观测永远压过旧结论，旧结论留档不删。

台账：`validateLedger()` 逐条回答「这条经验现在允许驱动什么、为什么」：

```js
{ id, runtime, state, action: 'skip' | 'priority' | 'none', reason, evidence }
```

`ledgerHealth()` 给出 `verified/asserted/expired/superseded/driving/blocked/clean`。`clean === true` 的条件是「每个 `skip` 都是 `verified`」——这条断言就是防止经验系统自欺的那道锁。

接线：`core.experiencePlanForApply()` 在每轮计划前先跑 `verifyExperienceClaims()`（探针 = `patchStatus` 重新读盘），复核结果写回经验库；探针不可用就整段退回原样，不清洗也不猜。
