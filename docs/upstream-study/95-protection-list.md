# 95 · 保护清单（移植时不许回退的既有行为）

来源：上游 `docs/redteam-port-plan-1-3-4-5-6.md` §2 的 A–F 清单。他们的写法值得整套照抄——每条都写清「文件 / 函数 / 我们的行为 / 上游的行为（明确标注不要抄）/ 验收方式」。

下面每一条都在本仓库代码里**逐条核对过**（不是抄他们的结论），核过的标 ✅，没核过的标 ⚠️。

---

## H1 · 并发预留：无 key 只放最早一条 ✅

- **文件**：`lib/redteam/reservation-state.js`，`dropReservation(held, assignments, rootId, key)`
- **本仓库行为**：`key === undefined` 时遍历 slots，跳过已被 assignment 认领的候选，取时间戳最早的一条删掉，其余保留。
- **上游写法（不要抄）**：`reservations.delete(rootId)` 整张表一次放光。
- **为什么不能抄**：整表放光意味着一次释放会把别的子代理占着的名额一起清掉，面板显示"还有 3 个"而实际已经满了。
- **验收**：同一根会话预留 2 个名额后，不带 key 调 `redteam_agent_slot action=release`，只少 1 个，另一个还在。
- **现状**：代码在，逻辑对，**已有测试**（`test/protection-list.test.mjs`，3 条断言）。

## H2 · `.env` 认 `export` 与行内 `#` ✅

- **文件**：`lib/redteam/tools.js`，`redteam_preflight` 读 `.env` 的循环
- **本仓库行为**：正则 `/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/`；未加引号的值再剥 `\s+#.*$`。
- **上游写法（不要抄）**：`/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/`——不认 `export`，不剥注释。
- **为什么不能抄**：`export FOFA_KEY=xxx # 备注` 是 shell 用户的常见写法，不认 `export` 会读成空；不剥注释会把 `# 备注` 当成 key 的一部分，请求直接 401。
- **验收**：`$DSH_HOME/.env` 写 `export FOFA_KEY=xxx # 备注`，preflight 认到 key，值不含 `#` 后的内容。
- **现状**：规则已抽成 `lib/redteam/env-file.js` 的纯函数（`parseEnvText` / `mergeEnvRows`），`tools.js` 调用它；**已有测试**（2 条断言）。

## H3 · IPv6 ×3 兜底必须 ≥2 个冒号 ✅

- **文件**：`lib/redteam/score-rules.js`，`scoreMultiplierOf` / `targetHasIpv6Host`
- **本仓库行为**：`/(^|\/\/)(?:\[[0-9a-f:]+\]|[0-9a-f]*(?::[0-9a-f]*){2,})/i`——裸写形态要求至少两个冒号。
- **上游写法（不要抄）**：`/(^|\/\/)[0-9a-f]{0,4}:[0-9a-f:]+/i`——一个冒号就命中。
- **为什么不能抄**：`dc01:389` / `ad01:8080` 这类「内网主机名:端口」只有一个冒号，会被误判成 IPv6，成果静默 ×3，报告分数虚高。
- **验收**：`dc01:389`、`ad01:8080` 倍率仍为 1；`[2001:db8::1]` 仍为 ×3。
- **现状**：代码在，注释里已写明这个陷阱；**已有测试**（2 条断言，含 `dc01:389` 与 `[2001:db8::1]` 两侧）。

## H4 · 攻击链计分必须带 `enabledOnly` ✅

- **文件**：`lib/redteam/store-core.js`，`scoreChain`（约 L5162）与报告侧（约 L4040–4055）
- **本仓库行为**：两处都传 `{ meta, names, enabledOnly: true }`。
- **上游写法（不要抄）**：`scoreChain` 没传 `enabledOnly`。
- **为什么不能抄**：停用某个得分点后，面板总分、报告总分、攻击链总分三个数字会对不上——用户在面板上看到 A，报告里写 B。
- **验收**：停用某个得分点后，三处总分相同。
- **现状**：两处都已带；**已有测试**（源码级断言，含 `scoreChain` 那一处）。

## H5 · preflight 返回结构与 Windows 文案 ✅

- **文件**：`lib/redteam/tools.js`，`redteam_preflight` 返回（约 L689–716）
- **必须留下**：`broken[].fixes`、`all_checked.registry_total`、Windows 文案「可在「环境适配」页填写」。
- **状态**：已核对（`tools.js` L735 `all_checked.registry_total`、L742 `fixes`、L547/562/580 Windows 文案）；**已有测试**（源码级断言）。

## H6 · 角色稿真源：`sort=priority` + internal 自己做 ✅

- **文件**：`lib/redteam/store-core.js` 内嵌 `DEFAULT_PROMPTS`
- **必须留下**：`vuln-scan` / `exploit` 第 0 步要求 `redteam_asset_query` 带 `sort=priority`；`internal` 明确「你自己做」「叶子节点」，记分用 `central-system` 而不是废弃的 `core-system`。
- **上游做法（不要抄）**：用 `prompts.roles.md` 整份覆盖 `DEFAULT_PROMPTS`。
- **状态**：已核对（`store-core.js` L653 vuln-scan、L703 exploit 均带 `sort=priority`；L761 internal 写明「你自己做——你是叶子节点」；`central-system` 为现行 code，`core-system` 标为废弃）；**已有测试**（源码级断言）。

---

## 使用纪律

1. **每个移植包合并前，对照 H1–H4 自检一次**（H5/H6 核对完成前，涉及 `tools.js` 与 `DEFAULT_PROMPTS` 的改动一律暂停）。
2. 补测试优先于补功能：H1–H6 六条行为**全部有测试**（`test/protection-list.test.mjs`，10 条断言）。涉及 `tools.js` 与 `DEFAULT_PROMPTS` 的改动可以继续，但改完必须跑这组测试。
3. 清单只增不减。新增条目必须带「文件 + 函数 + 我们的行为 + 上游写法 + 验收」五段。
