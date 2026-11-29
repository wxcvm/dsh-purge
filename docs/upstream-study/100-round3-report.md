# 100 · 第三轮落地报告

第二轮（`7dc08b52`）把决策矩阵里"该做"的六项做完。这一轮清掉剩下的四项，
并把保护清单里最后两条未核对项钉住。

## 一、`orchestrator-clock`：停摆观察

`lib/redteam/orchestrator-clock.js`：

- `taskIdentity(root, id)`：任务 id 只在根会话内唯一，身份必须带 root（`root\0id`）。
- `clockConfig(settings)`：默认 20 分钟，钳在 1–240，非法值等于关闭。
- `sweepStalled(tasks, config, now)`：只观察**完整快照**——上次出现、这次没出现的任务
  会从账本删掉，否则旧会话的时间戳会永远留着。有 `reportAt` 的任务清掉时间戳。
- `stalledTasks(tasks, config, now)`：只读，返回超过阈值的任务与分钟数。
- `startClock(ctx, collect, config)`：进程内单例定时器，`unref()`，dispose 清账本。

边界写死在文件头：**不派活、不发消息、不写盘**。阶段判定归 `ticket-stage`。

状态词汇按本仓库映射：`running/waiting/ready/blocked/failed/interrupted` 都算 in_progress，
`queued/done/dropped` 不算。为此在 `ticket-stage.js` 里导出了 `normalizeTaskStatus()` 复用。

`test/orchestrator-clock.test.mjs` 8 条断言。

## 二、`bootstrap-runtime`：只铺目录，默认 dry-run

`lib/redteam/bootstrap-runtime.js`：

- `RUNTIME_DIRS`：`kb / skills / tools / engagements / exports`。
- `ensureRedteamRuntime({ root, dryRun })`：**`dryRun` 默认 true**，只返回计划不写盘；
  要真建必须显式传 `false`。返回 `{ created, kept, plan }`。
- `isInsideRoot(root, target)`：防 `../` 与绝对路径逃逸，且不做前缀误判
  （`redteam-evil` 不算在 `redteam` 内）。
- `templatesStatus(root)`：只读统计，不下载。
- `refreshTemplatesIfStale()`：**默认拒绝**。上游在这里直接下载解压；本仓库要求
  「显式开关 + 校验器」同时具备，否则返回 `DISABLED` 并说明原因。

刻意没做的三件事（文件头写明了理由）：联网下载、`execFileSync` 调外部命令、
`node:sqlite` 建库（我们 `engines.node >= 18` 且已依赖 `better-sqlite3`，
两套 SQLite 运行时并存只会制造版本地狱）。

`test/bootstrap-runtime.test.mjs` 7 条断言，含"默认调用不写盘""第二次运行 created 为空"。

## 三、H5 / H6 核对完成

| 项 | 结论 | 证据 |
| --- | --- | --- |
| H5 preflight 返回结构 | ✅ 在 | `tools.js` L735 `all_checked.registry_total`、L742 `fixes`、L547/562/580 Windows 文案 |
| H6 角色稿真源 | ✅ 在 | `store-core.js` L653 vuln-scan、L703 exploit 均带 `sort=priority`；L761 internal「你自己做——你是叶子节点」；`central-system` 为现行 code，`core-system` 标废弃 |

两条都补了源码级断言，`test/protection-list.test.mjs` 现在 10 条断言覆盖 H1–H6。
保护清单文档里 H5/H6 从 ⚠️ 改成 ✅。

## 四、`prompt-enhance` 客户端逻辑

`lib/redteam/prompt-enhance-client.js`：

- `enhanceReducer(state, action)`：四态 `idle / busy / undo / error` 的纯状态机。
- `requestEnhance({ fetchImpl, baseUrl, draft, sessionId, mode, signal })`：
  - 404（宿主没 `llm`，路由没装）→ **本地机械扩写**，返回 `degraded: true`；
  - 200 + `unchanged` → 回 idle，草稿不动；
  - 其它失败 → error 态 + 失败码，**绝不静默改写草稿**；
  - 网络错误 / 中断 / 坏 JSON / 空结果各有独立码。
- `localFallbackRewrite(draft)`：按六维骨架摊开，不调模型。

`test/prompt-enhance-client.test.mjs` 9 条断言。

**没做的**：把按钮挂到宿主输入框。`client.js` 是从 `lib/redteam/client.js` 抽出来嵌进
ModuleLoader 的生成物（`scripts/build-client.mjs`），宿主输入框属于槽位贡献，
与演练台面板是两个面。状态机与降级已经可测，挂载是机械工作，但需要能看界面才能验收，
不在本轮盲改。

## 五、情报数据策略

`docs/upstream-study/41-intel-data-policy.md`：把"数据不随包发"这件事写死——
协议四条硬规则（无默认 base / 默认关 / 只升不降 / 下载后校验）、构建链要补的三件事
（可复现 / 可校验 / 可离线）、访问层契约（`PRAGMA user_version = 4` 与三张表）、
以及与靶标库 `poc` 表的边界（不合并）。

构建链本身仍未实现：它需要联网拉四个源、产出 55 MB，且必须先支持"从本地原始文件构建"
才能在内网复现。这是下一轮的第一件事。

## 六、验证

```
npm test        2240 tests / 2210 pass / 0 fail / 30 skipped
新增测试文件     3 个（orchestrator-clock / bootstrap-runtime / prompt-enhance-client）
新增断言         24 条（另加 H5/H6 两条源码级断言）
```

## 七、下一轮

1. `scripts/build-cve-db.mjs`：先支持本地原始文件构建，再支持联网抓取；产出 manifest。
2. `scripts/check-cve-db.mjs`：用 `validateCveDbFile` 校验产物，进 CI。
3. 提示词增强按钮：宿主输入框槽位贡献 + 四态图标（需要界面验收）。
4. `bootstrap-runtime` 接入启动流程（默认 dry-run，面板上给"预览将创建哪些目录"）。
5. 依赖漏洞：`npm audit` 清单逐条看（GitHub 报 1 high / 2 moderate）。
