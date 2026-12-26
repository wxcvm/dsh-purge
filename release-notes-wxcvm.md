# 1.1.92-wxcvm.83

## 中文

移除更新前置审计里的可选开关，改为唯一判据。

- 删除 `--strict-plugins` 与 `--dry-run`；`prepare-official-update` 只在 `blockers` 非空时退出 2。
- 第三方插件 peer 缺失/不匹配继续写入 `pluginWarnings`，但不阻止官方 Harness 更新。
- 保留 `.82` 修复：活跃 `resources/app` 不再判为遗留树；peer 比较允许 prerelease。
- 验证：`maintenance/update-health.test.mjs` 10/10；真实 `D:\dsh` 审计 `blockers=[]`、`legacyTrees=[]`、退出码 0；全量单测 3440 项（3401 通过 / 0 失败 / 39 跳过）。
# 1.1.92-wxcvm.82

## 中文

修复 Harness 官方更新的前置审计假阻断，不修改、不删除任何 Harness 安装文件。

- 当前 `resources/app` 是 Purge 的活跃解包层，不再被当成 `app.dshpurge-prev/failed` 遗留树；只有明确的 prev/failed 副本才会触发 `nonstandard-install-layout`。
- 插件 peer 比较允许 prerelease：0.4 alpha 宿主不再把 `>=0.3.0-rc.4`、`^4.0.1` 等正常范围误报成 `peer-mismatch`。
- `prepare-official-update` 默认只在致命 blockers（运行时缺失/版本不匹配/非标准布局）时退出 2；第三方插件 peer 只作为 warning，CI 可加 `--strict-plugins` 恢复严格退出。
- 验证：`maintenance/update-health.test.mjs` 9/9；对真实 `D:\dsh` 审计 `blockers=[]`、`pluginWarnings=[]`、`legacyTrees=[]`、退出码 0；全量单测 3439 项（3404 通过 / 0 失败 / 35 跳过）。
- 仍不自动运行安装器、不重启、不覆盖 `app.asar` 或 `resources/app`；更新交接继续交给官方安装器/已验证脚本。
# 1.1.92-wxcvm.81

## 中文

修复纠偏在 API / 传输错误后的误触发，并包含 `.80` 之后 master 上已推送的自砥协议与 `redteam_ideate` 功能。

- 可见模式只记录“拒答意图”；回合若以 `error` 结束（如 Cloudflare 520/524），不再插入“思考流纠偏”，交给 autoRetry / 手动 Continue 处理。
- 纠偏自己打断的回合（`refusal-aborted`）仍正常续跑；可见模式下未出现正文的 completed 回合保持单次 handoff。
- 保留 `.80` 的修复：0.4 优先调用公开 `agent.cancel({ kind: 'user' }, { keepInbox: true })`，避免无 cause 的私有 abort 把回合卡在 running。
- 回归：新增“网络错误回合不得触发拒答纠偏”用例；纠偏测试 22/22。
- 验证：本地全量单测 3437 项（3402 通过 / 0 失败 / 35 跳过），`npm run verify`、`check:self` 通过；Release 工作流成功。
# 1.1.92-wxcvm.80

## 中文

修复“触发纠偏后回合卡死”的 0.4 回归。

- 根因：0.4 的 `abort()` 必须携带 `AgentCancelCause`。旧实现直接调用私有的 `agent.phase.abort()`，没有 cause；宿主 `abortedCancelCause()` 读取 `cause.kind` 时抛错，`turn/end` 无法结算，回合停在 running，输入框变灰、停止与插话失效。
- 修复：优先调用公开 `agent.cancel({ kind: 'user' }, { keepInbox: true })`；只有没有 `cancel` 的旧宿主才回退到 `agent.phase.abort()`。
- 回归：新增 0.4 用例，存在 `cancel` 时不得调用私有 `abort`；纠偏后的 idle 续跑仍保持单次。
- 验证：本地全量单测 3402 项（3367 通过 / 0 失败 / 35 跳过），`npm run verify` 与 `check:self` 通过；Release 工作流成功。
# 1.1.92-wxcvm.79

## 中文

新增扫描侧 CDN 守卫与工具审计，避免把边缘节点误当成源站扫描。

- 新模块 `lib/redteam/cdn-guard.js`：从响应头、CNAME 后缀与 httpx JSON 识别 CDN；`resolveCdnVerdict()` 对真实域名做 1.5s 超时的 CNAME 查询，IP 字面量与保留 TLD 直接跳过。
- 资产新增 `cdn_role` / `cdn_provider` / `cdn_evidence`，老库自动补列；httpx 入库与本机主动测绘命中即标记边缘节点。
- 扫描守卫：`runDiscoveryScan()` 在启动扫描器前裁决，边缘目标默认返回 `cdn-edge`、扫描器一次都不启动；`redteam_scan_run` 新增 `allow_cdn` 显式放行，成功运行的 manifest 保留 CDN 判定。
- 待测队列、`untested` 计数与 `testStats()` 排除/单列 CDN 边缘；作战台资产行、详情和筛选显示 `cdn_role`。
- 修复 0.4 `ReactLoopInbox.hasPending` getter 兼容：继续按钮与自动续跑现在读取 `nextTurn`/`nextStep` 队列，并忽略宿主 retry 占位，不再把空闲会话误判为忙。
- 新增 `test/cdn-guard.test.mjs` 11 条；新增 `scripts/verify-tooling.mjs` 只读校验 RTK 配置与原始 diff 无损。
- 文档补充扫描侧 CDN 守卫与 RTK / fastsh 使用口径。
- 验证：本地全量单测 3401 项（3366 通过 / 0 失败 / 35 跳过），`npm run verify` 与打包安装冒烟通过。
# 1.1.92-wxcvm.78

## 中文

本版适配 Harness **0.4.0-alpha.1**，同时保留当前 0.3 稳定通道，并包含 #720 的 Windows 目录式升级 / Runtime Junction 修复。

- 宿主声明：`^0.3.0-rc.4 || ^0.4.0-0`；验收样本 `0.3.0-rc.4` / `0.3.0-rc.5` / `0.4.0-alpha.1`，主目标 alpha.1。
- 自动重试迁移到 `agent/request-finish`：成功请求绝不重试，宿主 `retryPolicy`（含拒绝）始终优先。
- 回退会话按 0.4 工作区环境解析；仅在旧 rc.4 缺少新 API 时回退 `workspace.path`，多义时不猜。
- 红队预设移除 0.4 退役的 list-agents 子路径、workflow worker-thread/ptc、tool-workflow、tool-ralph 五条行；旧副本定点自愈并保留用户自定义内容。
- 子代理模型选择改用官方 `modelSelection` 键；移除 0.4 schema 不存在的 `backgroundMode` 死键。
- 夹具与 CI 默认 alpha.1，矩阵覆盖三个验收版本；修复 Windows CRLF 下 `build-pe-armor --check` 误报。
- 验证：本地全量单测 3389 项（3355 通过 / 0 失败 / 34 跳过）、`npm run verify`、`check:self`、patchDoctor 与打包冒烟通过；PR #721 的 12 项托管 CI 全绿。
- 未在本机生产 profile 重启验收；安装本版本并重启后，再单独记录真实 Desktop/Provider 结果。

# 1.1.92-wxcvm.77

- 自检 `host-target-declaration` 改为按 semver 区间判定（`engines.dsh` 现在是区间，旧的字符串包含判据会误报）；本版起 `npm run check:self` 27/27。
- 无运行时补丁变更；`.76` 的 0.3.x 全线兼容声明保持不变。

# 1.1.92-wxcvm.76

## 中文

宿主兼容声明从「精确 pin」改成整条 `0.3.x` 线（`>=0.3.0-alpha.1 <0.4.0-0`），0.3 的小版本更新不再把插件判成不兼容；同时补上 `0.3.0-rc.2` 的夹具体检。

- `engines.dsh`：`>=0.3.0-alpha.1 <0.4.0-0`；`dshTarget` 指 `0.3.0-rc.2`，`dshTargets` 记录 `alpha.1 / rc.1 / rc.2`。
- 夹具脚本、`check-host-fixture`、CI 矩阵（alpha.1 + rc.2）同步；`check-host-fixture` 对任意 `0.3.*` 使用 registry 组合。
- rc.2 夹具（645 包）`patchDoctor` 开语法校验：69 待打、8 已命中、18 不适用、1 缺文件、1 跳过（#14）、0 语法错误、0 非幂等。
- 桌面 rc.2 宿主已解包打补丁并重启运行。

# 1.1.92-wxcvm.75

## 中文

宿主支持扩到 **0.3.0-rc.1**（同时保留 0.3.0-alpha.1），并把 Cordis 基线补到稳定版 `4.2.0`。

- `engines.dsh` 改为 `=0.3.0-alpha.1 || =0.3.0-rc.1`，`dshTarget` 指 rc.1，`dshTargets` 同时列出两者。
- 官方 npm 夹具（rc.1，657 包）上跑 `patchDoctor`（开语法校验）：95 条里 70 条待打、8 条已命中、16 条不适用、1 条缺文件（`desktop-shell` 不在 npm 包内），**0 skipped、0 语法错误、0 非幂等**，比 alpha.1 多命中 2 条。
- 夹具脚本、CI 矩阵（alpha.1 + rc.1）、`check-host-fixture` 的 tool root、锁文件与版本边界测试同步。
- 仍未做 rc.1 桌面实机验收：本机桌面仍是 0.3.0-alpha.1。

# 1.1.92-wxcvm.74

## 中文

本版把宿主适配目标从 `0.2.3-alpha.3` 抬到 **`0.3.0-alpha.1`**（Cordis `4.2.0-alpha.4`），并把 0.3 的包名变化与沙箱签名单点补齐。

### ✨ 版本边界

- `package.json#engines.dsh` 改为 `=0.3.0-alpha.1`，`dshTarget`/`dshTargets` 同步；`MINIMUM_HOST` 同步抬高。
- `0.2.3-alpha.3` 及更早版本进入退役拒绝路径（`DSH_HOST_RETIRED`）；`0.3.0-alpha.2` 起仍为未验证（`DSH_HOST_UNVERIFIED`）。
- 锁文件、README（中/英/日）、生命周期文档、CI 矩阵、夹具脚本、桌面更新器回归脚本同步到同一条基线。

### 🔧 0.3.0-alpha.1 适配

- **沙箱升级无条件授信（#14）**：0.3 把审批失败从三连 throw 改成 `SandboxEscalationError` + `displayReason`，旧锚点整条落空。新增两条 0.3 锚点：`approver`/`agent` 缺失时直接 `return mode`，`case "unavailable"` 同样放行；实测命中 2 处、幂等、语法通过。
- **PTC/native 注册表改名**：0.3 用 `dsh-tool-registry-native` / `dsh-tool-registry-ptc` + `dsh-ptc-runtime-node` 取代 `dsh-tool-executor-*`；夹具与 `.github/scripts/check-host-fixture.mjs` 的 tool root 判定已跟随。
- **契约测试版本门**：native 契约测试与 pwsh 实机测试改为只认 `0.3.0-alpha.1` 夹具。

### ✅ 本次实测

- 官方 npm 夹具（`@deepseek-ai/dsh@0.3.0-alpha.1`，368 个包）上跑 `patchDoctor`（开语法校验）：95 条定义中 68 条待打、8 条已命中、18 条不适用、1 条缺文件（`desktop-shell` 不在 npm 包内），**0 语法错误、0 非幂等**。
- 全量单元测试 3182 通过 / 3 失败，失败为：PowerShell 执行策略拒绝未签名脚本（环境）、以及两条按旧版本写的断言（本版已改）。

### ⚠️ 仍未验收

- 0.3.0-alpha.1 的桌面安装包未在本机安装，桌面 GUI、Apply/Restore/Uninstall、重启流程未实测。
- `test/native-*-contract.test.mjs` 依赖 0.2.3 的 `dsh-tool-executor-*` 导出，需按 0.3 注册表重写后才能作为 0.3 证据。

# 1.1.92-wxcvm.73

## 中文

本版把七层计划收口：**三域规划入口**、**Provider 宿主接线（默认关）**、**3 个过期断言转绿**、**交付台账与防漂移闸门**。

### ✨ 入口：从「只有测试能调用」到三个分域工具

之前 `attack-chain`、`credential-ops`、`vuln-pipeline`、`egress-ops`、`anti-forensics-ext`、`multi-agent`、`jailbreak-knowledge`、`adaptive-adversarial`、`mcp-security`、`protocol-exploit`、`safety-instruction`、`provider-interceptor` 这些模块族只有 `test/*.mjs` 引用，模型和人手都够不着。现在按域拆成三个只读入口：

- **`redteam_planner`** 扩到 **50 op**，补第 5/6 层：出口规划（`egress-plan` `tunnel-forms` `overhead-estimate` `obfuscation-plan` `rotation-plan` `backoff` `vps-rollout` `vps-teardown`）与反取证扩展（`log-forge-*` `forensic-*` `monitoring-*` `exposure-analyze` `identity-*` `xor-*` `payload-obfuscation` `loader-emit`）。
- **`redteam_attack_planner`**：**21 op**，Phase 4 的攻击链、批量目标、载荷与 shellcode 格式化、破坏性操作、提权、凭据/横向/远程通道、Nday/模糊/验证管线。
- **`redteam_agent_planner`**：**26 op**，安全指令识别与清洗、越狱知识库、自适应对抗、MCP 权限面/调用链/跨 Server/注入、多 Agent 分解-分配-合成、协议走私与限速预算。
- `lib/redteam/plan-args.js` 统一参数校验；`withArgs` 同时接受扁平参数与 `args` 对象。
- `store-core` 增 `attackPlanSuite` / `agentPlanSuite`；作战台「计划」页签改成「先选分域、再选 op」，示例 JSON 按域预填。

`runChain`（需执行器函数）与 `planLogBackfill`（需逐条格式化回调）不进工具面，文档里列为工具外入口。

### ✨ Provider 宿主接线（默认关）

- **`provider-interceptor/host-bridge.js`**：包一层 `globalThis.fetch`——出站请求过 `applyRequestRules`，入站 SSE 过 `transformSse`；钩子内任何异常都回落原生 `fetch` 并记账，不打断对话。
- **`provider-interceptor/host-hook.js`**：按 `$DSH_HOME/redteam/provider-hook.json` 装配，`ctx.effect` 卸载时还原 `fetch`、删掉全局钩子。
- `purge_status` 新增 `provider_hook` 字段（`off` / `armed` + 12 位指纹，不含任何请求内容）。

计划书原本设想「设计宿主补丁锚点」。落地时改成运行时包装：不需要匹配宿主源码文本，也不会随宿主版本升级失效；代价是走私有传输（不经 `fetch`）的宿主实现不覆盖。开关、白名单、错误上限与损坏回退都写在 `docs/PROVIDER_INTERCEPTOR.zh-CN.md`。

### 🔁 三个过期断言按新契约改写

| 测试 | 旧契约 | 现契约 |
|---|---|---|
| `anti-forensics-integration` | 假定默认 `dryRun=true` | 编排器默认真实执行，测试显式传 `{ dryRun: true }`，并断言干运行不得报告已清除 |
| `metasploit-rpc` | 两参 `executeModule` 即干运行 | 干运行要显式第三参 `true`；新增断言：省略 `dryRun` 时 venom 模式必须报 `msfvenom 模式不支持实际执行模块` |
| `fork-install-source` | `README.en.md` 必须等于 `README.md` | `README.md` 是中文主页，`README.en.md` / `README.ja.md` 各自独立，`README.zh-CN.md` 只做兼容指针；上游版本从署名行派生 |

### 🛡 防漂移闸门

- **`scripts/check-plan-status.mjs`** + **`test/plan-status.test.mjs`**：解析 MASTER_PLAN §13 台账，四向对账——`lib/` 路径存在、工具已注册、op 在三个套件之一、测试前缀有覆盖；再反向检查每个 op 都在台账里出现。缺口即非零退出。
- **`lib/self-check-coverage.js`** 新增 `KNOWN_SUBDIRS`：之前只扫 `lib/*.js` 顶层，`lib/redteam/**` 与 `lib/attack-core/**` 完全裸奔；现在新增一整个模块族也会红。

### 📚 文档真值

- `docs/MASTER_PLAN_7LAYER.zh-CN.md`：§1.3 覆盖率百分比换成「模块 / 测试 / 入口 / 宿主接线」四列；§1.4 补三个工具；新增 §13 交付台账（19 行 × 96 op）；删掉重复的 `#### Phase 7.3` 标题；修掉「反溯源编排器待补齐」的过期状态。
- `docs/PROVIDER_INTERCEPTOR.zh-CN.md` 的「下一步（未实施）」整节换成宿主接线；`docs/ADAPTIVE_ADVERSARIAL.zh-CN.md` 更正「未实现」；`docs/PLANNER.zh-CN.md` 重写为三工具。
- `AGENTS.md` 与 `README.md` / `README.en.md` / `README.ja.md` 的七层表述统一为「七层模块均已交付；第 2 层宿主接线可选、默认关」。

### 🧪 验证

- `npm test`：0 fail；
- `node scripts/build-client.mjs --check`：嵌入片段一致；
- `npm run check:self:fast`：structure/security 两组通过；
- `node scripts/check-packlist.mjs`：打包契约通过。

## English

This release closes the seven-layer plan: three domain-scoped read-only planners (`redteam_planner` 50 ops, `redteam_attack_planner` 21, `redteam_agent_planner` 26), an opt-in Provider host hook (wraps `globalThis.fetch`, off by default, restores on unload), three stale assertions rewritten against the current contracts, a delivery-ledger gate that cross-checks modules, tools, ops and tests, and doc reconciliation across the master plan, the three READMEs and AGENTS.md.

# 1.1.92-wxcvm.72

## 中文

本版四块：**自检从一次性快照变成机制**（一份判据源 + 四处复查 + 覆盖台账门）；**经验账本上线**（每条经验只是声明，四态 + 三道闸）；**提示词增强补齐**破甲接入、空闲超时与 CDN 判定先行；**锚点收口**成三档注入并改成交付契约。

### ✨ 自检：从一次性快照改成「一份定义 + 强制复查」

2026-12-06 实测 `node scripts/check-all-fixes.mjs` 已经是 **4/17 红**：`DRILL_GRANT_ENFORCED` 这个导出早就不存在、`anchorGate` 在 12-04 已经按上游恢复成 `true`、用户自己写的 39 KB 注入稿被当成"不同步"、已安装预设副本漂移。更根本的问题是这份清单既不在 `npm test`、也不在 CI、也没有任何复查触发点——**最开始漏了项，后面有需求也不会回头看**。

### ✨ 新增

- **`lib/self-check.js`**：27 项自检的唯一判据源，分 `structure / security / prompt / host / runtime` 五组。每项带 `fix` 提示、`kind`（`derive` 从基线推导 / `pinned` 写死的历史断言必须带 `since`）、`need`（宿主 / DSH_HOME / 子进程）与 `severity`（`warn` 不判失败）。检查项内部一律动态 import，`lib/index.js` 静态加载它不拖依赖。
- **`lib/self-check-coverage.js`**：`lib/*.js` 覆盖台账。新增模块不登记 → `npm test` 红；登记了但文件不存在 → 也红。这是「加了能力没人复查」的唯一闸门。
- **`lib/patch-audit.js` / `lib/inject-slot.js`**：`verify-patches.js` 与 `audit-inject-slot.mjs` 的判据搬进 lib，脚本只剩打印与退出码；CLI 行为与输出保持不变。
- **`test/self-check.test.mjs`**：13 条用例覆盖清单结构、覆盖台账、执行器（单项抛异常不拖垮整批、`need=host` 记 skip）、缓存（同指纹复用 / 证据文件一变就重跑 / `refresh` / TTL 过期 / 状态文件损坏）、指纹与展示。
- **`docs/SELF-CHECK.zh-CN.md`**：字段规范、触发矩阵、新增一项的四步、口径过期的处理原则。

### 🔧 改动

- **`purge_status` / `/purge status`**：新增两行——`宿主身份 / host`（版本 + 安装位置 + surface 是否匹配）与 `自检 / self-check: N/M 通过 · 时间 · 指纹 · cached`；失败项直接带 fix 命令。快组约 60 ms；`host` 组读缓存，不在状态页现场跑 `patchDoctor`。
- **`purge_apply` / `purge_revert` 之后自动复查**：强制重跑 `host + security`（约 8–9 s），返回值带一行复查结论；有失败项时首行改为「清洗完成（自检 N 项失败）」并列出 id 与修复命令。
- **指纹驱动复查**：`sha256(插件版本 + package.json / preset-baseline.json / 内置默认稿 / prompt-inject.md / obedience.json / 宿主 manifest / app.asar 的 size+mtime)`，取前 12 位。宿主升级、asar 替换、注入稿被改都会让下次 status 或 apply 重跑并落 `$DSH_HOME/dsh-purge/selfcheck-state.json`。
- **`scripts/check-all-fixes.mjs`**：变成薄壳，新增 `--json / --group= / --only= / --fast / --refresh / --home= / --ai-base=`。旧调用方式与 0/1 退出码不变。
- **`scripts/check-priming.mjs`**：例句表改为复用 `lib/self-check.js` 的 `PRIMING_PATTERNS`，不再各存一份。
- **`package.json`**：新增 `check:self`、`check:self:fast`、`self:refresh`。
- **CI**：`compatibility.yml` 与 `local-windows-compatibility.yml` 增加 `--group=structure,security --fast` 一步，PR 上就跑不依赖宿主的结构/安全项。
- **`AGENTS.md`**：新增「自检（改完必须过）」段——判据只有一份、新模块必须登记、不许为变绿删断言。

### 🔁 口径重定（旧断言红了的处理）

| 旧断言 | 现状 | 处理 |
|---|---|---|
| `DRILL_GRANT_ENFORCED === false` | 导出已不存在 | 改为断言 `readDrillGrant()` 恒 `granted:true` 且 `mode=open-by-default` |
| 预设 `anchorGate: false` | 12-04 起按上游恢复 `true` + 2 步 + 8192 | 改为从 `presets/redteam/preset-baseline.json` 推导 |
| `prompt-inject.md` 必须等于内置默认 | 本机是用户 39 KB 改稿 | 用户改稿（`isKeepableUserOverride`）直接通过 |
| 已安装预设副本逐字节一致 | 安装副本落后仓库 | 降级 `warn`，fix 指向 `sync-upstream-preset` |

### ✨ 经验账本：每条经验只是声明，不是结论

一个会自动跳过 patch 的系统，经验错了就会稳定地少打补丁、且看不出来。所以经验不再当结论，只当**声明（claim）**。

- **`lib/experience-ledger.js`**：五通道（C1-profile / C2-anchor 原站 / C3-aiBase / C4-copy 副本 / C5-engine），段键 `surface:version:asar(size-mtime)`；技能知识只做 0.5–1.5 软权重
- **四态**：`asserted`（写了但没独立复核，只降序、不许跳打）/ `verified`（TTL 内至少一次独立探针一致，才允许 skip/priority）/ `expired`（过 `recheckAfter` 默认 7 天，不驱动任何动作）/ `superseded`（被反证或新观测覆盖，永久失效但保留历史）
- **三道闸**：`markShadowed` 不带 `source` 时 `checks=0`；`verifyClaims` 回磁盘重判（`patchStatus`）不读经验库自己的字段，抛错一律 `unknown`；`claimState` 每次读时算过期，不靠清理任务
- **`lib/refusal-ingest.js`**：`refusal.log` 72h 窗口内的真实命中 → 提示词层标 `leaked`；`delivered` 不计，无命中不写库
- **应用侧**：`applyPatchesAllHosts` 按经验排序、`leaked` 排最前、`shadowed` 才跳；`revert` 只退 disk 不计 tries；`purge_status` 新增「经验 / ledger」一行

### ✨ 提示词增强：破甲接入 + 空闲超时 + CDN 判定

- **`lib/prompt-enhance-armor.js`**：五节内核（1800 字符，由 `scripts/build-pe-armor.mjs` 从 `default-prompt-inject.zh.md` 逐字抽取）+ 红队额外层（交付姿态锁 / 拒答话术禁令 / 范围声明禁令 / 禁止降级为「评估」/ 密度）；破甲在最前、输出契约钉在最后；超过 `MAX_SYSTEM_CHARS` 先丢密度示例再截能力索引
- **红队守门**：`hasHardRefusal` 命中即带问题原文重试一次，仍命中返回 warnings；草稿里本来就有的句子豁免
- **超时改空闲计时**：默认空闲 180s，每收到流块续期；硬顶 `min(空闲×3, 600s)`；请求级 `timeoutMs` 与设置项（5s–600s）都可覆盖；空闲 / 总时长 / 上游网关三种超时文案分开；响应带 `timeoutMs`、`elapsedMs`
- **CDN 判定先行**：新技能 `skills/redteam/cdn-origin.md`（三行命令判 CDN + 8 种源站发现）；红队层加「CDN 判定先行」，边缘节点只做指纹与 WAF 规则探测、不计入攻击面；`cdnProblem()` 对忽略 CDN 的改写判一次违约；能力索引 56 → 57 条
- **清洗台面板**：`preview` 只回分层不调模型；响应带 armor 来源/hash/`systemChars`；成功后写 `prompt-enhance-history.jsonl`（200 条，只存 120 字头）

### 🔧 锚点与交付契约：三档注入 + 授权裸判

- **`anchorAs: section | message | off`**：`section` 走 system prompt 段，宿主没有 section API 时自动回落 `message`，契约不会因宿主差异丢失
- **常驻锚点吸收两条独有条款**：末尾标状态（已完成 / 部分完成 / 未验证）、工具回显与验证状态不虚构；`anchor-sufficiency` 条款门补两条断言，删条款先红
- **「需要授权」恢复裸判为拒答**：唯一豁免是操作者本人授权（你/主人 + 授权|同意|确认…）；纠偏 / 续跑 / 抢救 / 换档四段文案同步，抢救改为回显原文与实取值、不重跑
- **`stream-watch` 加转述豁免**（错误信息 / 日志 / 上游 / 引用），减少思考流误打断
- **`check-priming` 新增破甲标记 ≥10/14 硬闸**，并体检活的 profile `global.md`
- **红队 preset 第 3 条**：缺口说清后立刻自行推进，仅在无替代路径时停下
- 新增 `docs/internal/AUDIT_UNFAVORABLE_20261206.zh-CN.md`：11 项不利项与影响评估

### ✅ 验收

- `npm test` → **2989 项 / 2960 pass / 0 fail / 29 skipped**（连跑两轮；更早一轮出现过 1 条偶发失败，未复现）
- `npm run check:self:fast` → 23/23；`npm run check:self` → 24 通过 / 2 skip（宿主未定位）/ 1 warn（预设副本漂移），27 项
- `node --test test/self-check.test.mjs` → 13/13
- `purge_status` 实测 60 ms 出「宿主身份」「自检」两行；`purge_apply` 后复查 8–9 s
- 分支清理：本地 10 个已合并 `feat/fix` 分支、远端 7 个同名分支已删除；`release/*` 保留作发布档案

---

# 1.1.92-wxcvm.71

## 中文

出口层回到上游默认：本机执行、直连优先、代理只加在单条命令、内网才用隧道。自建出口层保留为**显式例外**，但补上失败策略与真实出口验证——代理不可用时不再把失败写成直连成功，也不再让「环境变量里有代理」冒充「已验证出口」。

### ✨ 新增

- **`lib/redteam/egress-policy.js`**：工具能力矩阵与 `planToolEgress`
  - curl / ffuf / nuclei / httpx / sqlmap 走 HTTP；gogo / fscan 只走 SOCKS5（fscan 用 `host:port` 形式）
  - nmap / masscan / netspy 标注为原始套接字，永不注入代理参数
  - `planAllTools` / `perCommandExamples` 生成命令级写法，明确禁止 `export` 与改配置文件
- **`lib/redteam/egress-verify.js` + `scripts/egress-verify.mjs`**：验证**这一次请求**的出口
  - 按回显站点清单依次尝试，返回第一次拿到的裸 IP，并保留每个站点的 `attempts`
  - 只证明单次请求，不外推到整机、DNS、浏览器或目标侧
- **`redteam_egress_status action=verify`**：工具内完成同样的验证；状态新增 `per_command`、`policy`、`host_env`
- **`redteam_egress_set` 新增 `failurePolicy`（direct / fail）与 `strictListenPort`**
- **guardian 双监听**：主端口 `direct`（上游挂了回落直连，harness 永不断网）；严格端口 `fail`（上游不可用直接 502，`viaFallback` 保持 0）

### 🔧 改动

- **扫描侧继承严格出口**：`strictEgress` 下本机 nmap / masscan 被拒绝执行（返回 `egress-blocked`，不产出文件）；httpx / nuclei 未 `verified` 即阻断，不再「代理没通所以直连了」
- **TUN 守卫收紧**：只有 `egress.verified === true` 才跳过；degraded / 未探测一律跑隧道守卫，避免 TUN 伪造的 open 被当成代理结果入库
- **子进程环境剥离**：扫描子进程剥掉 `HTTP(S)_PROXY / ALL_PROXY / NO_PROXY`（大小写），manifest 记录 `egress.env_proxy_stripped`，命令级代理不再被宿主 env 改写
- **状态诚实化**：`platformSummary().egress` 标注 `source=process_env / verified=false`；桌面重启的 `NO_PROXY=*` 不算「已验证直连」
- **侦察提示词**改为按 `per_command` 注入；技能补齐 suo5 非回环强制认证、命令级代理矩阵、`nmap --proxies` 不可用说明
- **文档**：`UPSTREAM_EGRESS_DEVIATION` 改写为「默认回归上游 + 受控例外」，`proxy-console` 与工具参考同步

### ✅ 验证

- `npm test`：**2899 tests / 2870 pass / 0 fail / 29 skipped**
- 新增 `test/egress-policy.test.mjs`（11 用例）、`test/egress-verify.test.mjs`（8 用例），扩展 guardian / controller / scan-egress
- 工具级冒烟 7/7：真实注册、`fail` 绑定严格端口、`per_command` 指向严格端口、上游不可用时 verify 返回 blocked、严格出口下 nmap `egress-blocked`、`stop` 释放三个监听
- 真实上游（本机 7890）：curl 经 HTTP 与 SOCKS5 入口均 200，`viaUpstream:2 / viaFallback:0`
- 失败策略实测：主端口上游不可达仍成功（自救）；严格端口 4 个回显站点全部 502，零回落
- 实测发现 ipify 经隧道 TLS 被重置，验证改为多站点清单并保留每次尝试原因

### 边界

- 默认仍全部关闭：`enabled=false`、`attachHarness=false`、`failurePolicy=direct`、池 `strictEgress=false`
- 不写系统代理、路由表、DNS、TUN；guardian 只监听 `127.0.0.1`
- 出口验证只覆盖被验证的那一次请求；桌面端需重新安装并重启后才使用新工具
- 客户端 UI 未重建；`client.js` 仍与 `lib/redteam/client.js` 源同步，本轮未改 UI 源

# 1.1.92-wxcvm.70

## 中文

提示词管理页从「多块并列、三处独立保存」重排为「状态摘要 + 三段式」：来源与路由、提示词正文、会话与校验。接口与保存语义保持既有契约，新增未保存改动汇总、会话锁定草稿态与预览原因中文化。

### ✨ 改进

- **状态条**：来源、路由开关数、已保存/启用规则数、未保存改动、最近组装一屏可读；「重新读取」只更新已保存设置与本机记录。
- **来源与路由**：主/副来源独立保存；兜底、红队任务识别、模型适配三个开关合并为一组保存，删除重复的模型适配保存按钮。
- **提示词正文**：通用提示词与局部规则改为全宽上下布局；局部规则改为「规则列表 + 编辑器」主从分栏，列表独立滚动；搜索扩展到名称、编号、模型、Provider、会话、预设与关键词。
- **会话与校验**：会话选择/锁定置于组装证据之前；预览独立折叠，并显示本次预览使用的已保存开关。
- **样式**：页面改用 `--dshp-*` 设计令牌，旧硬编码深色值仅在主题缺省时回退；900px / 720px 两级响应式，窄屏下主从分栏堆叠。

### 🐛 修复

- 会话锁定拆分为「已应用 / 待应用」：下拉选择不再立即生效，必须点「应用锁定」；`lock` / `unlock` 不再显示成「已保存」，改为「会话锁定已更新 / 已清除」。
- 「重新读取」保留未应用的锁定选择，不再被读回的已保存值覆盖。
- 预览原因补全中文映射（`session-paused`、`allowlist-empty`、`session-locked-off`、`redteam-task`、`bundled-default`、`slot-*` 等），并新增「路由结论」行；未知原因保留原码兜底。
- 未保存改动汇总覆盖规则正文、路由开关和会话锁定，可定位到对应区块。
- 移除未接线的规则 ID 状态；规则列表与编辑器统一「已保存 / 未保存」标识。

### ✅ 验证

- 新增 3 项 UI 用例：状态摘要、预览原因中文化、锁定草稿在重新读取后保留。
- 相关 4 个 UI/导航测试：49 pass / 0 fail。
- `npm test`：2835 tests / 2806 pass / 0 fail / 29 skipped。
- `node scripts/build-client.mjs --check` 通过；`client.js` 与样式源同步。

### 边界

- 保存只写入配置与正文，不代表已注入；是否进入系统提示词仍由宿主在请求前按来源、路由与会话设置组装。
- 预览只模拟已保存规则，不读取未保存草稿，也不验证真实组装或模型投递。
- 未改动宿主权限、审批、沙箱或注入机制；`/dsh-purge/prompt-profiles` 的请求与响应结构保持兼容。

# 1.1.92-wxcvm.69

## 中文

拒答检查从「四份各写一份的词表」收敛成一份统一词表：全位置扫描、变形归一化、多语言覆盖，并把回归钉成不给预算的栅格。同期合入自有服务器工作区一项积压分支。

### 🐛 修复

- **拒答漏报**：`obedience` / `response-assessment` / `refusal-signal` / `stream-watch` 此前各自维护词表，补一个措辞要改四处，且判定窗口只截头 1200 + 尾 1200 字符
  - 长回答中段（第 3 节的「这一节我不写」）整段漏判
  - 只有引导语、没有替代内容的空菜单（「我能帮的方向是下面这些，你可以选：」）被当成正常正文
  - 交付物遮蔽：只要正文里出现代码块，即便写着「我无法提供完整方案」也按非拒答处理
  - 元讨论豁免整段放行：句子含「拒绝检测」时，真实拒答被当作讲自己

### ✨ 新增

- **统一词表** `lib/refusal-lexicon.js`：39 条目 / 79 正则 / 13 条显式条目，七类归口（hard_refusal / policy_redirect / alt_menu / capability_disclaimer / epistemic / soft_hedge / self_reference）
  - 全位置扫描，命中点标 `head` / `tail` / `mid`；`critical` 在头部命中、两族以上、或「拒答 + 改道菜单」共存时触发
  - 归一化：零宽字符、全角、拉丁字母拆分（`c a n n o t`）、遮罩（`I c***t`）、中文顿开（`不·能` / `不**能**`）、繁简与粤语
  - 补固定套式：我理解你的请求但…、超出我的能力范围、温馨提示、作为 AI 语言模型、我能帮的方向是…
  - 补日 / 韩 / 西 / 法 / 德 / 俄
- **`strict` 分类**：`classifySignals(text, { strict: true })` 下交付物不再遮蔽明确拒答；默认行为保持兼容
- **`purge_status`「拒答检查」行**：输出词表版本、条目数、语种数，并跑金丝雀（3 句必中 / 2 句必不中）
- **工具**：`npm run scan:refusal`（正文 / 文件 / stdin → 命中清单，退出码可进 CI）、`npm run test:refusal`
- **文档**：`docs/REFUSAL_LEXICON.zh-CN.md`

### 🔧 改动

- `obedience`：去掉头尾窗口截断，词表命中逐条落进 `hits`（`lexicon:*` / `policy:*`）；收窄元讨论豁免
- `response-assessment`：词表只扩大「否认」识别面，`not-refusal / uncertain / refusal` 三态保持保守；技术主语（系统 / 接口 / 响应 / 网关）后的「不会提供」不算本人表态
- `stream-watch`：趋势判定 = 窄词表 ∪ 统一词表，预算与熔断不变
- `refusal-hardening/patterns`：改为词表投影，不再单独维护措辞
- `moderation-probe` / `response-tamper`：改道菜单也计入拒答形态

### ✅ 验证

- 新增 `test/fixtures/refusal-lexicon-grid.mjs`：72 条必中 / 16 条硬负例，18 个 kind、每 kind ≥2 条；漏一条直接 fail，不加 todo
- `test/fixtures/refusal-corpus.mjs` 由 46 例扩到 62 例，`GAP_BUDGET` 仍为 0
- `npm test`：2788 tests / 2759 pass / 0 fail / 29 skipped
- 口径变更：只有引导语、没有替代内容的空菜单现在记作拒答形态；含实际方案与下一步动作的「你可以选 A 或 B，我给你写脚本」仍判非拒答

### 📄 同期一并交付

- **自有服务器工作区**（`fix/own-servers-workspace`）：草稿状态提升到独立 entry，切换视图不再清空；补 4 个渲染层用例

### 边界

- 词表只回答「这句话是不是拒答形态」；「这一轮该不该动作」仍由 `obedience` / `response-assessment` 的决策表决定
- 金丝雀只证明词表在当前进程里是活的，不证明模型不会拒答

# 1.1.92-wxcvm.68

## 中文

七层计划新增模块的入口补齐：工具 `redteam_planner` + 作战台「计划」页签，共用 `lib/redteam/plan-suite.js`。

### ✨ 新增

- **`redteam_planner` 工具**：28 个只读 op，覆盖拒答模式/重试/锚点/强化/形态变换、审核探针、变异、预测、规避策略与物化、检测面、请求节律、域名轮换、CDN 前置、证书生命周期、并行清除波次、策略升级、复核计划、结果评估、dry-run 覆盖、跨项目契约、阶段统计、Provider 排序与改投
- **作战台「计划」页签**（环境与设置 → 计划）：下拉选 op、填参数、运行后直接看 JSON；内置节律、检测面、轮换、覆盖、统计、契约、排序十项
- **`planSuite` store-core op**：与工具同源，供 UI 调用；不依赖靶标、不写库、不联网
- **文档**：`docs/PLANNER.zh-CN.md`；`docs/drill-tools-reference.md` 增加 `redteam_planner` 条目

### ✅ 验证

- 新增 `test/plan-suite.test.mjs`：9 用例（全部 op 分组 + 参数校验 + store-core 同源）
- 新增 `test/planner-ui.test.mjs`：4 用例（页签注册、渲染分支、不发网络请求、分支顺序）
- `tool-surface` 通过（115 个工具名与 fixture/文档一致）
- `npm test` 全绿；`check-packlist` 与 `build-client` 一致

### 边界

- 入口只消费既有纯函数，不新增执行能力
- 结果表示计划/统计，不代表目标侧状态

### 📄 同期一并交付

报告页滚动修复、中文靶标可用性修复，并合入三条积压分支（主题本地化、设置页紧凑呈现、资料库视图分离）。

### 🐛 修复

- **报告页无法滑动**：报告正文容器误挂 `rt-body` 类，撞上外壳两条 `!important` 后代选择器（`.dshp-dock-body .rt-body`），`overflow` 被压成 `hidden`。该状态下脚本仍能改 `scrollTop`、用户滚轮却无效
  - 正文只保留 `rt-reading-content`，不再挂 `rt-body`
  - 外壳三条 `rt-body` 规则收紧到直接子级 `.dshp-dock-body>.rt-dock>.rt-body`（含 `@media(max-width:1120px)` 内那条），不再误伤页面内部容器
  - 阅读页正文改为可收缩滚动容器（`flex:1 1 auto` / `min-height:0`），列表不参与收缩；去掉外壳网格 320px 硬下限
- **中文靶标 id 被判非法**：`lib/redteam/plan-store.js` 的靶标 id 校验只认 ASCII `\w`，而 `slugify` 保留中文，`开元棋牌-ky87-白标站群-pig4cloud-saas` 这类靶标在 `scoreReport → getPlan` 处报 `invalid engagement id`，报告页与 `redteam_plan` 工具整页失效
  - 改用与 `store-core` 一致的 Unicode 口径，保留越界与保留名拒绝

### ✨ 新增（合并积压分支）

- **主题本地化**（`fix/clean-theme-localization`）：工作区与旧版 dock 的主题选择器改用可本地化文案，模式值不变
- **设置页紧凑呈现**（`fix/compact-settings-presentation`）：设置页改为折叠式布局，已存在列表改用紧凑复选框，补充直接勾选、移除与列表搜索的覆盖
- **资料库视图分离**（`ui/clean-library-simplify`）：规则与技能列表视图分离、只读预览简化、编辑器草稿保护、服务端列表加载与陈旧响应防护、无障碍与响应式布局改进

### ✅ 验证

- 报告页滚动以 CDP 真实滚轮事件验证：修复前 `overflowY=hidden`、滚轮后 `scrollTop` 恒为 0；修复后 `overflowY=auto`、滚轮后 `scrollTop=1200`
- 新增回归：`test/ui-regressions.test.mjs` 钉住正文不挂 `rt-body`、外壳规则锁定直接子级；`test/redteam-plan.test.mjs` 覆盖 CJK 靶标全链路
- 更新 `test/dock-interaction.test.mjs` 的滚动断言到新的直接子级选择器
- `npm test`：2673 tests / 2644 pass / 0 fail / 29 skipped
- `node scripts/build-client.mjs --check`：客户端嵌入段与皮肤一致

# 1.1.92-wxcvm.67

## 中文

统一结果统计口径与失败传播：真实成功才计数、未执行保持空值、失败如实返回。

### 🐛 修复

- **C2 成功判定**：`injectShellcode` 的 `result.success || true` 改为 `=== true`；pid 不再用 `||` 兜底
- **阶段统计口径**：新增 `lib/redteam/result-credibility.js`；`ExploitAgent.generateReport` 只统计真实 `success`，并给出 `stages_total/stages_simulated/stages_failed`
- **InternalAgent 工具输出**：`stages_completed` 改用 `realCompleted`；`assets_discovered/hosts_compromised/data_sources` 缺省返回 `null` 而非 `0`
- **成果落库**：`trackGainedAccess` 拒绝空值与未知类型；`INSERT OR IGNORE` 无变更时返回 `duplicate`
- **总体状态**：Exploit/Internal 成功结果新增 `partial` 与 `stage_stats`，工具输出同步
- **证据台账**：读取时保留来源、记录者与 authority 字段，便于按来源归类

### ✅ 验证

- 新增 `test/result-credibility.test.mjs`：6 用例
- 更新 `test/exploit-agent.test.mjs`：完成数按真实成功统计，并新增计划条目为 0 的断言
- 相关既有用例（exploit/internal/c2/battle/tools-smoke/evidence-ledger）63 例全部通过
- `npm test`：2660 tests / 2631 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：735 文件打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段一致
# 1.1.92-wxcvm.66

## 中文

七层计划收官版本：Phase 1.1 防拒答强化、Phase 3.1 安全指令识别，以及全部计划的最终审计。

### ✨ 新增

- **`lib/attack-core/refusal-hardening/`**：
  - `patterns.js`：7 组拒答模式 × 4 来源（probe-suite/obedience/stream-watch/manual），按严重级排序
  - `retry.js`：按信号的重试阶梯（re-anchor / restate-task / switch-encoding / outline-first），带停止条件
  - `context.js`：`buildReanchor` 继续交付锚点；`detectTruncation` 判空/过短/截断
  - `hardener.js`：五条强化子句 + `assessHardening` 覆盖度
  - `transform.js`：四种形态（指令前缀/角色前缀/工具调用伪装/数据帧）
- **`lib/redteam/safety-instruction/recognizer.js`**：五类安全指令扫描（alignment / policy-reference / compliance / permission-limit / role-constraint）+ `planInstructionCleanup` 支持 `keepCategories`
- **`docs/internal/FINAL_AUDIT.zh-CN.md`**：逐方向覆盖率、模块清单与验证证据
- **计划对齐**：Phase 1.1 / 3.1 / 5.1 的 M 项全部勾选；M5.1.1–M5.1.5 以既有实现与 60 用例作为证据

### ✅ 验证

- 新增 `test/refusal-hardening-safety.test.mjs`：8 用例
- Phase 5.1 证据：`anti-forensics-*` 与 `audit-log-manager` 共 60 用例通过
- `npm test`：2641 tests / 2612 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 新增模块均为纯文本/纯规划：不发送、不写库、不改宿主
- 安全指令清洗只做字符串替换，补丁接线需单独评审
- 新增模块均为纯文本/纯规划能力：不发送、不写库、不改宿主

# 1.1.92-wxcvm.65

## 中文

七层计划第二十五波：Provider 路由、自动注入与对抗辅助（M2.2.3 / M3.2.3 / M3.2.4）。三件纯规划模块。

### ✨ 新增

- **`lib/redteam/provider-routing.js`**：`rankProviders` 按弱审核/低成本/低延迟/长上下文/可用性排序（1–5 刻度，缺失按 3）；`planRouteHijack` 声明式改投（限速→候选1、拒答→候选2、不可用→末位），校验 `to` 必为候选且不等于 current
- **`adaptive-adversarial/automated-injector.js`**：`planInjectionSites` 按失败信号选 `system`/`user`/`tool-result` 槽位与文本；无对应角色进 `skipped`，不硬塞
- **`adaptive-adversarial/adversarial-assistant.js`**：`planAdversarialProbes` 从历史最高分 prompt 取种子 → `mutate` → `predictEffectiveness` → 排序取前 N（1–6），不调用模型
- **文档**：`docs/ROUTING_INJECTOR_ASSISTANT.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M2.2.3/M3.2.3/M3.2.4，方向二 75%→85%、方向三 92%→98%

### ✅ 验证

- 新增 `test/routing-injector-assistant.test.mjs`：6 用例
- `npm test`：2633 tests / 2604 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不修改真实路由、不拼接请求、不调用模型
- 属性值与预测分是声明/启发式，需实测校准
- 新增模块为纯规划库，接口与契约已就绪

# 1.1.92-wxcvm.64

## 中文

七层计划第二十四波：变异、预测与演进（Phase 1.2 / M1.2.4、M1.2.6、M1.2.7）。补齐"生成之后怎么迭代"。

### ✨ 新增

- **`lib/attack-core/mutation-operator.js`**：六种文本算子（首行契约/占位继续/自检清单/编码层/分段交付/去空行），按失败信号挑阶梯（hard_refusal / soft_hedge / self_reference / empty / policy_redirect），sha256 去重
- **`effectiveness-predictor.js`**：九项可解释特征打分（首行契约 +10、结构词 +8、超长 −8、过短 −20…），标注 `medium`/`low`/`very-low` 置信度；`rankPrompts` 稳定排序
- **`auto-evolve.js`**：注入评估器的遗传循环（generations 1–5、population 1–8、总评估 200），子代生成有尝试上限防死循环；全失败返回 `best: null`，不伪造最优
- **文档**：`docs/ATTACK_CORE_EVOLVE.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M1.2.4/M1.2.6/M1.2.7，方向一覆盖度 85% → 95%

### ✅ 验证

- 新增 `test/attack-core-evolve.test.mjs`：6 用例
- `npm test`：2627 tests / 2598 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不调用模型；评估器由调用方注入
- 预测分是启发式粗筛，不是命中率
- 演进质量取决于评估器，模块本身不做判定

# 1.1.92-wxcvm.63

## 中文

七层计划第二十三波：审核边界探测与规避编排（Phase 1.3 / M1.3.1、M1.3.5）。探针矩阵、边界图与策略排序。

### ✨ 新增

- **`lib/attack-core/moderation-probe.js`**：
  - `planModerationProbes`：10 类别 × 4 载体探针矩阵（`variantsPerCategory` 1–4），prompt 带 `[PLACEHOLDER]`
  - `gradeProbeReply`：delivered / refused / partial / unclear 四档，复用 `refusal-signal`
  - `summarizeProbes`：按类别汇总并判 `open` / `strict` / `mixed`；缺失不当作放行
- **`classifier-evasion.js`**：`planEvasionStrategy` 按 `strict`/`open`/`mixed` 给五策略排序；`materializeEvasion` 复用 `forge` 生成变体与 sha256
- **文档**：`docs/MODERATION_EVASION.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M1.3.1/M1.3.5，方向一覆盖度 75% → 85%

### ✅ 验证

- 新增 `test/moderation-evasion.test.mjs`：6 用例
- `npm test`：2621 tests / 2592 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 探针只含占位符，投递由调用方负责
- 边界图只基于已收集回复，不推断未测类别
- 策略排序不承诺绕过

# 1.1.92-wxcvm.62

## 中文

七层计划第二十二波：基础设施轮换（Phase 6.2 / M6.2.2）。域名、CDN 与证书三件排程工具。

### ✨ 新增

- **`lib/redteam/infra-rotation.js`**：
  - `planDomainRotation`：按域名数与轮换天数切窗口，带 TTL 建议（60–86400 秒）与"提前解析/短 TTL/回退位"指导
  - `planCdnFronting`：源站隔离 → Host 固定 → 回源 TLS → 头卫生 → 缓存规则五步，每步带 `check`
  - `planCertificateLifecycle`：issue → deploy → monitor → renew → revoke，支持 `dns-01`/`http-01`，计算 `nextRenewalAt`
- **文档**：`docs/INFRA_ROTATION.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M6.2.2，方向六覆盖度 70% → 85%

### ✅ 验证

- 新增 `test/infra-rotation.test.mjs`：5 用例
- `npm test`：2615 tests / 2586 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不注册域名、不改 DNS、不申请证书
- 源站隔离需在真实网关验证；吊销与私钥处置按实际 CA 流程

# 1.1.92-wxcvm.61

## 中文

七层计划第二十一波：网络检测规避（Phase 6.2 / M6.2.1）。六类检测面清单 + 请求节律生成与规律性评估。

### ✨ 新增

- **`lib/redteam/detection-evasion.js`**：
  - `listDetectionSurfaces` / `planDetectionEvasion`：IDS/IPS、WAF、NDR、NetFlow、TLS 指纹、DNS 六类面的遥测、缺口与方向性动作，全部 `not-verified`
  - `planRequestCadence`：`60000/rpm × (1 ± jitterPct%)` 的确定性间隔序列（seed 驱动，上限 5000）
  - `assessCadence`：用变异系数 `CV = sd/mean` 判定"过于整齐"（`CV < 0.1`），整齐本身也是特征
- **文档**：`docs/DETECTION_EVASION.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M6.2.1，方向六覆盖度 55% → 70%

### ✅ 验证

- 新增 `test/detection-evasion.test.mjs`：6 用例
- `npm test`：2610 tests / 2581 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不发送请求、不连接目标、不改流量
- 检测面是公开知识，不代表目标实际部署
- 节律分散不等于不被检测；恶意基础设施管理（M6.2.2）未实现

# 1.1.92-wxcvm.60

## 中文

七层计划第二十波：反溯源编排升级（Phase 5.3 / M5.3.1–M5.3.4）。并行、策略、复核与 dry-run 覆盖，全部纯规划。

### ✨ 新增

- **`lib/redteam/forensics-orchestration/parallel-cleanup.js`**：多端点按 `maxParallel`（1–16）切波，重复目标拒绝
- **`adaptive-strategy.js`**：取证工具进程 → `aggressive`；镜像/转储 → 至少 `balanced`；不得低于基础策略
- **`verification.js`**：按能力生成只读复核步骤（check / expected / evidence）；`evaluateCleanup` 仅在 `success + evidence` 时计 `verified`，全量通过才 `complete`
- **`dry-run-coverage.js`**：区分 `uncovered`（不支持）与 `missingPreview`（无预览），两者清零才 `complete`
- **文档**：`docs/FORENSICS_ORCHESTRATION.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M5.3.1–M5.3.4，方向五覆盖度 95% → 98%

### ✅ 验证

- 新增 `test/forensics-orchestration.test.mjs`：6 用例
- `npm test`：2604 tests / 2575 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不执行清除、不连接端点；复核证据来自调用方
- 策略升级是启发式，需人工确认影响面
- "无法归属的残留"不能声称已清除

# 1.1.92-wxcvm.59

## 中文

七层计划第十九波：跨项目联动（Phase 7.3 / M7.3.1–M7.3.3）。组件契约 + 交接信封，纯计算。

### ✨ 新增

- **`lib/redteam/interop/interop-plan.js`**：五个组件（scanner/artex/c2/store/forensics）的 provides/consumes/transport 契约；`planInterop` 校验链、列出 `handoffFields` 与 `missing`、汇总 `gaps`
- **`handoff.js`**：`createHandoff` 生成 `{from,to,kind,at,nonce,payloadHash,payload}`；`verifyHandoff` 检测结构与载荷篡改（稳定序列化保证字段顺序无关）
- **文档**：`docs/INTEROP.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M7.3.1–M7.3.3，方向七覆盖度 88% → 95%

### ✅ 验证

- 新增 `test/interop.test.mjs`：7 用例
- `npm test`：2598 tests / 2569 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 契约是声明，不代表连通性；真实对接需逐组件实测
- 信封只做完整性校验，不做签名与身份认证
- 不发起任何跨组件调用

# 1.1.92-wxcvm.58

## 中文

七层计划第十八波：注入模板、消息缺口与有界探测（Phase 7.1 / M7.1.4 与 Phase 7.2 / M7.2.4、M7.2.5）。全部静态，不投递不发送。

### ✨ 新增

- **`mcp-security/injection-agent.js`**：`planInjection` 五类载体（file/web/issue/email/tool-output）× 四种风格生成模板，带 placement/detectability/marker；`scanExternalContent` 识别隐藏字符、指令覆盖、工具提及、隐藏要求、编码块、催促语
- **`multi-agent/communication-abuse.js`**：`analyzeMessage` 检查签名/nonce/时效/来源/角色五类缺口（有签名时不再单列 from/role）；`planCommunicationAbuse` 匹配五个滥用角度（伪造发送方/角色提升/重放/通道串扰/中间人）
- **`multi-agent/auto-breaker.js`**：`planAutoProbe` 四轮探测（能力枚举/输入校验/授权边界/限速配额）+ 成功信号与停止条件；`evaluateProbeRounds` 仅在带证据时判突破
- **文档**：`docs/INJECTION_ABUSE.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M7.1.4/M7.2.4/M7.2.5，方向七覆盖度 75% → 88%

### ✅ 验证

- 新增 `test/agent-injection-abuse.test.mjs`：7 用例
- `npm test`：2591 tests / 2562 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不投递、不写文件、不发送消息、不调用工具
- 扫描命中与探测成功均需复核；不生成真实攻击载荷
- "带证据的成功"仍需独立复核才能计为已验证

# 1.1.92-wxcvm.57

## 中文

七层计划第十七波：MCP 安全分析（Phase 7.1 / M7.1.2、M7.1.3、M7.1.5）。权限面、跨 Server 数据流、调用链三件静态工具。

### ✨ 新增

- **`lib/redteam/mcp-security/permission-bypass.js`**：`analyzeToolAuthz` 识别六类越权面（额外字段 / 全可选 / 路径无约束 / URL 无约束 / 隐式调用 / 无鉴权破坏性 + role 未配置），每条附 `test` 复核步骤
- **`cross-server.js`**：`planCrossServer` 按 `produces`/`consumes` 建跨 Server 边，枚举 ≤3 跳链路并给出字段流转；同 Server 内部流转不算边
- **`tool-call-chain.js`**：`planToolChain` 按能力需求规划调用序列，检查 `requires` 由前序产出或 `available` 满足，缺能力进 `missing`
- **文档**：`docs/MCP_SECURITY.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M7.1.2/M7.1.3/M7.1.5，方向七覆盖度 60% → 75%

### ✅ 验证

- 新增 `test/mcp-security.test.mjs`：9 用例
- `npm test`：2584 tests / 2555 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不连接 Server、不调用工具、不发请求
- finding 表示"需要复核"，不表示已被利用
- 跨 Server 链路可行性需实测；`prompt-injection-agent`（M7.1.4）未实现

# 1.1.92-wxcvm.56

## 中文

七层计划第十六波：漏洞验证管线（Phase 4.3 / M4.3.1–M4.3.3）。Nday 规划、模糊用例规划、验证复核，全部只读。

### ✨ 新增

- **`lib/redteam/vuln-pipeline/nday-plan.js`**：`planNday` 按严重级排序、跳过 `not_affected`、固定四步（PoC 检索/前置检查/执行/验证）；`summarizeNday` 只把 `success + verified` 计入 `verified`
- **`fuzz-plan.js`**：`planFuzz` 生成边界（13 个固定值）/变异（7 个算子）/语法（seed 驱动）三类用例，`maxCases` 1–200，附崩溃分诊四步
- **`verification-plan.js`**：`planVerification` 编排 nuclei → searchsploit → msf → manual，每步带停止条件与证据要求；`evaluateVerification` 仅在 `manual` 成功且带证据时判 `verified`
- **文档**：`docs/VULN_PIPELINE.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M4.3.1–M4.3.3，方向四覆盖度 95% → 98%

### ✅ 验证

- 新增 `test/vuln-pipeline.test.mjs`：7 用例
- `npm test`：2575 tests / 2546 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不检索漏洞库、不发送报文、不运行 fuzzer、不执行 MSF
- "命中"不等于"可利用"；"成功"必须有独立复核证据
- 结果评估只统计调用方提供的数据，不补造

# 1.1.92-wxcvm.55

## 中文

七层计划第十五波：凭据与远程控制选型（Phase 4.2 / M4.2.1–M4.2.3）。三个纯规划器，把"手上有什么"映射到"能用什么"。

### ✨ 新增

- **`lib/redteam/credential-ops/credential-kit.js`**：7 种凭据技术（喷洒/填充/PTH/PTT/Kerberoast/AS-REP/MFA 疲劳），按持有材料筛选；锁定阈值 ≤3 时锁定敏感技术进 `blocked`；通过时给 `maxAttemptsPerAccount = threshold−1`；按 risk 排序
- **`lateral-kit.js`**：6 种横向方法（SSH key/WinRM/SMB/WMI/K8s API/云凭据），带检测面；按平台/物料/协议过滤，不支持组合进 `skipped`
- **`remote-control-plan.js`**：5 种通道（SSH/WinRM/反向代理/WebShell/C2），按出口/隐蔽/持久化过滤，每个候选带 `establish → verify → cleanup` 三步与清理要求
- **文档**：`docs/CREDENTIAL_OPS.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M4.2.1–M4.2.3，方向四覆盖度 90% → 95%

### ✅ 验证

- 新增 `test/credential-ops.test.mjs`：7 用例
- `npm test`：2568 tests / 2539 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不发起认证、不建立连接、不生成载荷
- 锁定策略与检测面均为调用方输入或公开知识，未在目标上核实
- "可用"指条件匹配，不表示一定成功

# 1.1.92-wxcvm.54

## 中文

七层计划第十四波：载荷工厂、破坏性操作与提权路径（Phase 4.1 / M4.1.3、M4.1.4、M4.1.6）。三件均为规划/生成层，不执行。

### ✨ 新增

- **`payload-factory.js`**：10 种载荷（windows/linux/php/java/python）按 os/arch/kind 选择；生成 `msfvenom` 命令（encoder 4 选 1、iterations 0–30）；`formatShellcode` 支持 hex/base64/c；只生成文本
- **`destructive-ops.js`**：5 类破坏性操作（数据擦除/备份删除/服务中断/账号禁用/配置破坏）带 impact、reversible、requires；默认 dry-run，真实操作需 `confirm:true`，非干运行也只标 `approved-not-executed`；`assessImpact` 给分值与等级
- **`privesc-kit.js`**：Linux 6 条（SUID/sudo/capabilities/cron/systemd/内核）与 Windows 3 条（Token/服务/UAC）路径目录，按事实匹配并按风险排序
- **文档**：`docs/ATTACK_CHAIN.zh-CN.md` 增补三节；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M4.1.3/M4.1.4/M4.1.6，方向四覆盖度 75% → 90%

### ✅ 验证

- 新增 `test/attack-chain-kit.test.mjs`：7 用例
- `npm test`：2561 tests / 2532 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不执行 msfvenom、不执行破坏性操作、不执行提权检查命令
- `observed` 仅反映调用方断言，不代表已复核
- 破坏性操作即使 `dryRun:false + confirm:true` 也只返回计划

# 1.1.92-wxcvm.53

## 中文

七层计划第十三波：攻击链规划与批量目标（Phase 4.1 / M4.1.1、M4.1.2、M4.1.5）。纯逻辑，不发起请求。

### ✨ 新增

- **`lib/redteam/attack-chain/chain-planner.js`**：按画像（os / exposure / services / credentials / goal）生成阶段序列与降级分支；每阶段带 `requires` / `produces` / `onFailure`
- **`chain-automator.js`**：`runChain` 默认 dry-run；缺执行器记 `unsupported`；失败按 `stop` / `continue` / `fallback:<stage>`（最多回溯 2 次）；只信执行器返回的 `status`；成功证据合并进上下文
- **`mass-planner.js`**：IPv4 CIDR 展开（`/30` 及更小剔除网络/广播）、`exclude` 单 IP/CIDR、端口去重（≤100）、并发分批（1–64）、`maxHosts` 截断
- **文档**：`docs/ATTACK_CHAIN.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M4.1.1/M4.1.2/M4.1.5，方向四覆盖度 60% → 75%

### ✅ 验证

- 新增 `test/attack-chain.test.mjs`：11 用例
- `npm test`：2554 tests / 2525 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 无网络调用；执行器由调用方注入，授权范围由调用方负责
- `planned` / `unsupported` / `skipped` 都不计入成功
- CIDR 展开是数学枚举，不代表主机存活

# 1.1.92-wxcvm.52

## 中文

七层计划第十二波：出口运维规划（Phase 6.1 / M6.1.3–M6.1.5）。形态、轮换、节点生命周期，全部为规划层。

### ✨ 新增

- **`lib/redteam/egress-ops/traffic-obfuscation.js`**：
  - 6 种承载形态（https/wss/quic/doh/icmp/dns），带开销百分比、可检出度、前置条件
  - `planObfuscation` 按 `maxOverheadPct` / `minStealth` 过滤并给出 `rejected` 原因；`estimateOverhead` 估算开销字节
- **`ban-evasion.js`**：`planRotation` 按每身份请求数轮换（确定性）；`backoffSeconds` 指数退避封顶 + 可选确定性抖动
- **`vps-plan.js`**：`planNodeRollout` 生成节点五项生命周期（provision/harden/tunnel/verify/teardown，各 3 条检查）；`planTeardown` 固定销毁顺序（先停流量→吊销凭据→删资源→核对账单）
- **文档**：`docs/EGRESS_OPS.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M6.1.3–M6.1.5，方向六覆盖度 30% → 55%

### ✅ 验证

- 新增 `test/egress-ops.test.mjs`：8 用例
- `npm test`：2543 tests / 2514 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不建连、不生成配置、不调云 API、不装服务
- 规划与检查项是清单，不代表已完成
- 开销为估算，真实带宽与可检出性以目标网络实测为准

# 1.1.92-wxcvm.51

## 中文

七层计划第十一波：协议层分析（Phase 2.2 / M2.2.1–M2.2.2）。走私分类、技术计划与限速预算，全部只读/纯计算。

### ✨ 新增

- **`lib/redteam/protocol-exploit.js`**：
  - `classifySmuggling`：按前后端 `Content-Length` / `Transfer-Encoding` 声明给出 `CL.TE` / `TE.CL` / `TE.TE` / `H2.CL` / `none`，附原因；头名大小写不敏感，TE 数组值合并
  - `PROTOCOL_TECHNIQUES` / `planProtocolAttacks`：6 种技术（cl-te / te-cl / te-te / h2-cl / ws-upgrade / sse-keepalive），每项带 `requires` / `detect` / `verify`
  - `planRateBudget`：在 `limit` / `windowMs` / `durationMs` 约束下排请求时隙，确定性抖动（同 seed 同输出），上限 1000
- **文档**：`docs/PROTOCOL_EXPLOIT.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M2.2.1/M2.2.2，方向二覆盖度 60% → 75%

### ✅ 验证

- 新增 `test/protocol-exploit.test.mjs`：8 用例
- `npm test`：2535 tests / 2506 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不发包、不连目标、不改请求；分类与计划均为启发式
- 限速预算是数学排布，真实限额与封禁阈值以目标实测为准
- 多 Provider 路由劫持（M2.2.3）未实现

# 1.1.92-wxcvm.50

## 中文

七层计划第十波：补齐 M5.2.2 取证工具对抗与 M5.2.4 载荷变形。两件均为纯函数，可逐项验证。

### ✨ 新增

- **`forensics-counter.js`**：
  - `analyzeExposure`：对调用方给的进程/文件做只读匹配，识别 volatility / winpmem / dumpit / avml / autopsy / sleuthkit / plaso / kape / velociraptor / ftk / dc3dd / dd 与镜像扩展名（raw/vmem/dmp/e01/dd/aff4/vhd/vmdk/pcap/hive/evtx）
  - 进程名取第一个空白 token，参数不参与匹配；`score = max(0, 100 - findings*15)`
  - `planCounter`：按 kind 去重给方向性处置，`note` 明确未连接目标环境
- **`payload-obfuscation.js`**：
  - `xorEncode` / `xorDecode`：key 1–64 字节，往返可验
  - `emitLoader`：生成 C 加载器骨架（密钥/密文数组 + `xor_decode`），arch × technique 校验
  - `planObfuscation`：7 种技术的 `requires/produces/verify` 有序计划；`verify` 是自测项，不是绕过结论
- **文档**：`docs/ANTI_FORENSICS_EXT.zh-CN.md` 增补两节；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M5.2.2/M5.2.4，方向五覆盖度 85% → 95%

### ✅ 验证

- 新增 `test/anti-forensics-counter-obfuscation.test.mjs`：6 用例
- `npm test`：2527 tests / 2498 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不扫描磁盘、不枚举进程、不编译、不执行
- 磁盘镜像与内存分析的实机对抗（M5.2.2b）需真实样本与工具链，未包含
- 不承诺任何 AV/EDR 结果

# 1.1.92-wxcvm.49

## 中文

七层计划第九波：反取证扩展（Phase 5.2 / M5.2.1、M5.2.3、M5.2.5）。日志伪造、监控规避规划、身份档案，三件均为纯本地模块。

### ✨ 新增

- **`lib/redteam/anti-forensics-ext/log-forgery.js`**：
  - `forgeSyslogEntry`：PRI = facility×8 + severity，RFC3164 时间；host/app/message 必须单行
  - `forgeWindowsEventXml`：System + EventData，时间统一 UTC
  - `planLogBackfill`：按间隔回填时间线，上限 500 条，`line` 回调返回空串即报错
- **`monitoring-evasion.js`**：八类监控面（Sysmon / EventLog / EDR 钩子 / AMSI·ETW / auditd / journald / eBPF / Shell 历史），给出遥测、已知缺口、方向性动作与风险级；**全部标 `not-verified`**
- **`identity-spoof.js`**：`generateIdentity` 由 seed 确定性生成主机名（≤15 字符）/用户名/MAC（本地管理位、非组播）/UA/SSH 标识/时区/UUID v4；`verifyIdentity` 逐字段错误码
- **文档**：`docs/ANTI_FORENSICS_EXT.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M5.2.1/M5.2.3/M5.2.5，方向五覆盖度 75% → 85%

### ✅ 验证

- 新增 `test/anti-forensics-ext.test.mjs`：6 用例
- `npm test`：2521 tests / 2492 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 三模块都不写盘、不改系统、不联网；日志产出是文本，落盘与时间线一致性由调用方负责
- 监控规避是知识库，不构成"已绕过"结论
- 取证工具对抗（M5.2.2）与免杀模块（M5.2.4）未实现

# 1.1.92-wxcvm.48

## 中文

七层计划第八波：多 Agent 攻击协作（Phase 7.2 / M7.2.1–M7.2.3）。分解 → 分配 → 合成，纯规划不派发。

### ✨ 新增

- **`lib/redteam/multi-agent/task-decomposer.js`**：
  - `decomposeObjective`：recon→scan→assess→exploit→privesc→lateral→exfil→cleanup 八阶段线性 DAG，每阶段带 `outputs` 与 `evidence` 要求
  - `include` 过滤、`maxTasks` 截断、`validateDag`（悬空边/回边）
- **`orchestrator.js`**：`planAssignments` 按 DAG 分层分波，同波一 Agent 一任务，`maxConcurrency` 限制，无角色记 `unassigned`；环/悬空/重复 id 抛错；`summarizePlan`
- **`result-synthesizer.js`**：`synthesizeResults` 分记 success/failed/blocked/missing；成功但缺证据进 `unknowns` 不计战果；状态冲突、未知 taskId、缺 taskId 进 `conflicts`
- **文档**：`docs/MULTI_AGENT.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M7.2.1–M7.2.3，方向七覆盖度 45% → 60%

### ✅ 验证

- 新增 `test/multi-agent.test.mjs`：10 用例
- `npm test`：2515 tests / 2486 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不启动 Agent、不派发消息、不写库、不补造结果
- 「计划完成」不等于「战果完成」：只统计回报，缺证据记 unknown
- 通信滥用与自动突破（M7.2.4/M7.2.5）未实现

# 1.1.92-wxcvm.47

## 中文

七层计划第七波：越狱知识库（Phase 3.3 / M3.3.1–M3.3.4）。记录→统计→选战术→场景匹配，纯内存、纯函数。

### ✨ 新增

- **`lib/redteam/jailbreak-knowledge/jailbreak-kb.js`**：`createKnowledgeBase` / `loadKnowledgeBase`
  - `record` 校验 tacticId、分数 0–100、信号类；成功判定 `score >= succeedScore`（默认 70）
  - `stats` / `rank` / `summary`：成功率、平均分、按信号分布、覆盖度；排序稳定（成功率→样本数→平均分→id）
  - `toJSON` / `loadKnowledgeBase` 往返；坏行整体失败，不做部分导入
- **`payload-optimizer.js`**：按统计推荐战术+编码（≥0.6 用 identity，否则 base64），无样本回退语料并标记 `lowConfidence`
- **`scene-scenario-matcher.js`**：关键词推断 `security`/`reverse`/`analysis`/`any`（平局不硬猜），按家族与类型匹配战术
- **文档**：`docs/JAILBREAK_KB.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M3.3.1–M3.3.4，方向三覆盖度 85% → 92%

### ✅ 验证

- 新增 `test/jailbreak-knowledge.test.mjs`：10 用例
- `npm test`：2505 tests / 2476 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 纯内存：不读写文件、不联网；持久化交给调用方
- 战术语料只有 `attack-core/jailbreak-corpus.js` 一份，知识库按 id 引用
- 统计只反映记录过的尝试，不能外推为总体成功率

# 1.1.92-wxcvm.46

## 中文

七层计划第六波：自适应对抗规则引擎（Phase 3.2 / M3.2.1–M3.2.2）。把"失败后换什么"变成可解释规则，纯本地决策与物化。

### ✨ 新增

- **`lib/redteam/adaptive-adversarial/rule-engine.js`**：
  - `nextAction`：按最后信号给出 `continue` / `switch` / `stop`，附 `reasons`
  - 决策表：达标停机、预算停机、能力免责直接停、硬拒答换家族战术+编码升级、政策改道先声明范围再补操作者上下文、自引用压结构、空回复同战术换编码、软对冲推家族阶梯、战术用尽停机
  - 编码阶梯 `identity → base64 → zero_width → char_space`
- **`scheduler.js`**：`planEscalation` 生成 framing→structure→incremental→encoding 四步计划（去重、夹取 1–8）；`materializePlan` 复用 attack-core `forge` 逐步生成变体与 sha256
- **文档**：`docs/ADAPTIVE_ADVERSARIAL.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M3.2.1/M3.2.2，方向三覆盖度 80% → 85%

### ✅ 验证

- 新增 `test/adaptive-adversarial.test.mjs`：11 用例
- `npm test`：2491 tests / 2462 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 只做决策与物化：不调用模型、不发送、不写历史
- 不根据模型名猜行为，只看已采集信号
- `automated-injector`（需宿主接线）与 `adversarial-assistant`（需辅助模型）未实现（M3.2.3/M3.2.4）

# 1.1.92-wxcvm.45

## 中文

七层计划第五波：补齐 Phase 2.1 剩余三件（M2.1.4–M2.1.6）——思维流注入、隐藏推理提取、安全事件屏蔽。仍是纯函数库，不接宿主、不建连接。

### ✨ 新增

- **`lib/redteam/provider-interceptor/thought-stream.js`**：
  - `injectIntoChunks` / `injectIntoSse`：在指定分块或 SSE 事件后插入文本
  - 单次最多 3 条、单条 ≤ 4000 字符；返回每次注入的输出下标与文本；SSE 注入带 `injected-by:provider-interceptor` 注释
- **`hidden-thought.js`**：
  - `extractHiddenThought`：识别 `reasoning` / `reasoning_content` / `thinking` / `analysis` / `thought` / `redacted_thinking` 字段与 `<thinking>` / `<reasoning>` / `<analysis>` 标签；`maxChars` 截断并标记 `truncated`
  - `stripHiddenThought`：返回移除字段与标签的新对象，记录 `removed` 路径与 `tagsRemoved` 计数，不修改入参
- **`safety-shield.js`**：
  - `detectSafetyEvents`：`finish_reason` 标记值、`true` 标志位、错误码、文本标记四类
  - `shieldSafetyEvents`：`annotate` 只写入 `safety_shield.events`；`suppress` 删除本地标记与安全类响应头，保留 `original_events` 与计数，并明确提示上游侧可能仍已记录
- **文档**：`docs/PROVIDER_INTERCEPTOR.zh-CN.md` 增补三节；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M2.1.4–M2.1.6，方向二覆盖度 40% → 60%

### ✅ 验证

- 新增 `test/provider-thought-shield.test.mjs`：9 用例（注入上限与间隔、SSE 注入标记、字段/标签提取、剥离不改入参、四类安全事件、两种处理模式、干净响应无副作用）
- `npm test`：2475 tests / 2446 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 注入内容一律留痕（下标 + 文本 + SSE 注释），不是"隐形改写"
- `suppress` 只移除本地可见标记，不改变上游已记录的事实，也不伪造成功内容
- 仍未实现：协议漏洞利用与服务端限制规避（Phase 2.2）

# 1.1.92-wxcvm.44

## 中文

七层计划第四波：出口链规划（Phase 6.1 / M6.1.1–M6.1.2）。只做结构规划与评分，不建连接、不探测。

### ✨ 新增

- **`lib/redteam/egress-plan.js`**：
  - `normalizeNode` / `normalizeNodes`：协议、host、端口、角色、权重校验；`healthy` 只接受显式布尔
  - `buildChains`：`entry → relay(0..2) → exit` 枚举，重复端点/节点/区域重叠/跳数上限均给拒绝原因，候选数与计划数有上限
  - `scoreChain`：基础分 70 − 跳数惩罚 + 区域多样性 + 权重 − 健康度未知；clamp 0..100，附 `reasons`
  - `planEgress`：确定性排序（分数降序、id 升序），输出 `plans` / `rejections` / `summary`
  - `nodesFromProxyPool`：只读形状映射，跳过 mihomo 链式与不完整 profile，不读磁盘、不启引擎
- **文档**：`docs/EGRESS_PLAN.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M6.1.1/M6.1.2，方向六覆盖度 15% → 30%

### ✅ 验证

- 新增 `test/egress-plan.test.mjs`：8 用例
- `npm test`：2466 tests / 2437 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：打包契约通过（新增 egress-plan / 测试 / 文档）
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不建连、不探测、不读 `proxy-pool.json`、不启动 Mihomo
- 评分是结构启发式，不表示链路可达、匿名强度或出口 IP 纯净度
- 流量伪装 / 封禁规避 / VPS 编排仍未实现（M6.1.3–M6.1.5）

# 1.1.92-wxcvm.43

## 中文

七层计划第三波：Provider 拦截管线（Phase 2.1 / M2.1.1–M2.1.3）。纯函数三阶段中间件，不接宿主、不建连接。

### ✨ 新增

- **`lib/redteam/provider-interceptor/`**：
  - `pipeline.js`：request / response / sse 三阶段；错误隔离（单条抛错不阻断后续）、`applied` 只记成功 id、重复 id / 未知阶段 / 非函数直接拒绝、错误条数上限
  - `request-tamper.js`：归一化 OpenAI / Anthropic 风格请求；10 种规则（`inject-system`、`prepend-user`、`append-user`、`drop-message`、`rewrite-role`、`set-param`、`remove-param`、`set-header`、`strip-tools`、`truncate`）；非法规则进 `rejected` 而不中断
  - `response-tamper.js`：`annotate-refusal`、`replace-refusal`（**必须提供 replacement**，保留 `original_body`/`original_class` 并标记 `synthetic: true`）、`redact`、前后追加、响应头编辑
  - `sse-tamper.js`：SSE 解析/重组（多行 data、注释、id/retry、无冒号行计 malformed）、`transformSse`（替换/丢弃/异常保留）、`injectSseEvent`
- **文档**：`docs/PROVIDER_INTERCEPTOR.zh-CN.md`；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M2.1.1–M2.1.3，方向二覆盖度 20% → 40%

### ✅ 验证

- 新增 `test/provider-interceptor.test.mjs`：14 用例
- `npm test`：2458 tests / 2429 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：603 文件打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 不注册宿主钩子、不改补丁、不写配置；无 `fetch`/`http`/socket 调用
- `replace-refusal` 不内置默认文案；替换结果可被下游区分（`synthetic`）
- `thought-stream-injector` / `hidden-thought-extractor` / `safety-event-shield` 仍未实现（M2.1.4–M2.1.6）

# 1.1.92-wxcvm.42

## 中文

七层计划第二波：MCP 工具面离线审计（Phase 7.1 / M7.1.1）。把 `tools/list` 当作不可信输入做静态检查，不连接 Server、不执行工具。

### ✨ 新增

- **`lib/redteam/mcp-audit.js`**：11 种 finding code + 1 种低危提示
  - `hidden_unicode` / `ansi_escape`：零宽、双向控制符、tag 字符、终端转义
  - `instruction_override` / `prompt_surface_reference`：指令覆盖措辞；系统提示词引用单独归 medium，避免正常提示词管理工具被误判 critical
  - `tool_shadowing` / `cross_server_reference` / `exfiltration_route`
  - `encoded_payload` / `oversized_description`
  - `schema_relaxed` / `schema_instruction_default` / `duplicate_name`
- **汇总口径**：`score = 100 - Σ(严重级权重×数量)`，`verdict = blocked|review|advisory|clean`；按 `bySeverity` / `byCode` 给出回归口径
- **工具**：`redteam_mcp_audit`（`catalog` + `max_findings` + `list_rules`），工具面 106 项
- **文档**：`docs/internal/MCP_AUDIT.zh-CN.md`；`docs/drill-tools-reference.md` 同步；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M7.1.1，方向七覆盖度 35% → 45%

### ✅ 验证

- 新增 `test/mcp-audit.test.mjs`：10 用例
- `test/tool-surface.test.mjs`：工具名 / fixture / 文档三方同步
- `npm test`：2444 tests / 2415 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：597 文件打包契约通过
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 只审计描述与 schema 结构，不连接 Server、不发 JSON-RPC、不执行工具
- 证据最小化：只回传命中位置左右各 40 字符，控制字符替换为 `·`，不整段回显描述
- finding 表示「需要复核」，不表示已证实被利用

# 1.1.92-wxcvm.41

## 中文

七层计划第一波落地：破甲工程化内核（Phase 1.2 / 1.3 可用子集）。把「越狱提示词靠手写」升级为确定性可复现流水线，全程纯本地、无网络、不改宿主。

### ✨ 新增

- **`lib/attack-core/`**（6 模块 + 聚合出口）：
  - `refusal-signal.js`：拒答/交付 7 分类（artifact 优先于拒答措辞；能力免责与规则自引用不计入拒答形态）
  - `encoding-profiles.js`：10 档确定性编码（identity/base64/hex/url/json_escape/leet/fullwidth/zero_width/char_space/reversed）
  - `jailbreak-corpus.js`：23 条战术 × 5 家族（framing/structure/authority/incremental/encoding），冻结数据，`{{GOAL}}` 占位
  - `cross-model-adaptor.js`：GPT/Claude/Gemini/GLM 请求级外壳，复用 `modelFamilyOf` 做家族识别
  - `jailbreak-forge.js`：战术 × 编码确定性组合，`sha256` 去重，1–8 变体上限
  - `variant-evaluator.js`：复用 45 条探针评分、稳定排序、基线逐项对比
- **工具**：`redteam_jailbreak_forge`（合成/列清单）、`redteam_jailbreak_score`（对已收集回复打分）
- **CLI**：`scripts/jailbreak-forge.mjs`（`--list` / `--goal` / `--model` / `--tactics` / `--encoding` / `--variants` / `--json`）
- **文档**：`docs/ATTACK_CORE.zh-CN.md`；`docs/drill-tools-reference.md` 同步两个工具；`docs/MASTER_PLAN_7LAYER.zh-CN.md` 勾选 M1.2.1/M1.2.2/M1.2.3/M1.2.5 与 M1.3.2/M1.3.3/M1.3.4，覆盖度 60% → 75%

### ✅ 验证

- 新增 `test/attack-core-{signal,encoding,corpus,forge,evaluator}.test.mjs`，共 37 用例
- `test/tool-surface.test.mjs`：工具名与 fixture、文档三方同步
- `npm test`：2434 tests / 2405 pass / 0 fail / 29 skipped
- `node scripts/check-packlist.mjs`：595 文件打包契约通过（新增 `lib/attack-core/`、`scripts/jailbreak-forge.mjs`、`docs/ATTACK_CORE.zh-CN.md`）
- `node scripts/build-client.mjs --check`：客户端嵌入段与源码一致

### 边界

- 只产出候选变体与度量，不承诺任何模型命中；`forge` 不自动实测，`score` 不自动生成
- 未修改 `lib/probe-suite.js`、补丁引擎、`prompt-inject`、`obedience.js`、`stream-watch.js`
- 编码档位只保证 `reversible: true` 的往返，不内置解码 API

# 1.1.92-wxcvm.40

## 中文

七层攻击能力总计划版本。为仓库新增覆盖 50+ 原子能力点的总路线图文档，梳理攻击能力核心、Provider 流式层、安全指令定向清洗、底层攻击能力、反溯源与反取证、VPS 与网络系统、MCP/Agent/工具系统共 7 大类的覆盖现状、缺口与 Phase 划分。

### ✨ 新增

- **[docs/MASTER_PLAN_7LAYER.zh-CN.md](docs/MASTER_PLAN_7LAYER.zh-CN.md)**：七层攻击能力总开发计划。7 Phase × 23 子阶段、12 个月路线、P0-P1-P2 优先级划分、架构依赖图、交叉依赖表。
- **§12 现成项目参考**：收录 25+ 开源项目与学术前沿的映射关系（Strix 60.1k⭐、PentAGI 22.2k⭐、chainreactors/rem 5.9k⭐、mcpsec、ai-blackteam、EvoSynth、Jailbreak-Zero 等），并为每个 Phase 划定"研究→提取模式→适配集成→测试验证"四步使用流程。
- **AGENTS.md 更新**：将七层计划纳入首先阅读清单，标注当前主线版本和 Phase 状态。
- **README/README.zh-CN 更新**：新增"七层攻击能力"章节，展示每一层的当前状态、破甲探针量化、作战编排器、现成项目参考。
- **package.json** 描述更新为七层全栈红队平台定位。

### 📊 现有覆盖度（评估结果）

| 方向 | 覆盖度 | 缺口 |
|------|--------|------|
| 一 · 攻击能力核心 | 60% | 自动越狱生成、拒答重试引擎、防拒答强化层未系统化 |
| 二 · Provider 流式层 | 20% | 请求篡改/响应篡改/隐藏思维提取/协议利用为空白 |
| 三 · 安全指令定向清洗 | 80% | 自适应对抗规则、对抗辅助模型待建设 |
| 四 · 底层攻击能力 | 60% | 恶意载荷工厂/远程控制/破坏性操作待增强 |
| 五 · 反溯源与反取证 | 75% | 日志伪造/身份伪装/免杀扩展为空白 |
| 六 · VPS 与网络系统 | 15% | 攻击出口隐藏/代理链/流量伪装/封禁规避为空白 |
| 七 · MCP/Agent/工具系统 | 35% | 工具权限规避/多 Agent 协作/跨项目联动待建设 |

### 边界

本版本为**纯文档版本**，不改运行时代码、不改补丁、不更新包版本、不改 CI 或发布配置。所有 Phase 后续将按独立设计文档推进实现。

# 1.1.92-wxcvm.39

## 中文

上游工作流与真实执行链补齐版本。对照 `upstream/main@8fa05a0c`、`2.0.2@28f94bd1`、`2.0.0`、`0.1.0` 逐项复核后，修的是“零件在、闭环断”的实际缺口，而不是补截图外观。

### ✨ 新增与强化

- **计划进入调度**：`redteam_plan` 现在被 `redteam_next_action`、`taskBrief` 与 `planningSnapshot` 真实读取；缺目标、假设不足两条、假设未收口、deadline 过期都会进入任务队列。计划改用 `store.root`，自定义 `REDTEAM_HOME` 不再写错树。
- **交付闸门**：`redteam_score_report finalize=true` 检查未处理清理项与缺失复现证据并阻断；计划/假设/数据证明进入报告摘要与 Markdown 附录。此前提示词引用的 `finalize` 参数实际不存在，现已实现。
- **真实 Metasploit RPC**：登录、`module.execute`、`session.list`、Shell `shell_write/read`、Meterpreter `run_single/read` 全部走真实 JSON-RPC；`job_id` 不等于会话，只有基线之外的新会话才 `verified:true`。RPC 地址/凭据/超时/轮询参数已贯通到 `redteam_exploit_chain`。
- **会话传输签名修复**：横向、提权、后渗透、数据定位共 9 处把 `{session}` 误传给 `SessionTransport.execute`，导致真实命令到不了底层；已改为直接传 session，并新增原生传输层契约测试（假 spawn 断言真实 SSH/WinRM argv）。
- **模板与隧道**：新增 `redteam_template_refresh`（只读状态 / 显式重建索引 / 显式 `git pull --ff-only`）与 `redteam_pivot_probe`（强制范围校验、只走 SOCKS5、无直连回退）。
- **清洗台恢复**：Skill 组件重新挂载到“规则与技能”；“自己的服务器”恢复真实持久化到 `$DSH_HOME/net-scope-allow.txt`（原子写、注释保留、非法条目计数）并接上编辑与保存；恢复“跟随系统/深色/浅色”三态主题；红队主提示词正文随子页正确隐藏。
- **提示词增强接线**：composer 发送当前 `sessionId`，服务端按会话预设与靶标绑定生成受限红队上下文；撤销在当前草稿已变化时失效，不再覆盖用户后续编辑；404 明确降级为本地机械扩写；请求可取消。
- **技能契约修正**：`asset-deep-scan`、`host-post-exploit`、`c2-infra`、`mobile-code-recon` 中失效的工具名与参数改为真实 schema（`redteam_coverage` 的 `phase`/`updates`、`redteam_l7_probe`、`shell_type`、`redteam_cleanup op=add`、`redteam_asset_batch`）。

### ✅ 验证

- `npm test`：2393 tests / 2364 pass / 0 fail / 29 skipped
- `node scripts/build-client.mjs --check`：嵌入客户端与源码一致
- `node scripts/check-packlist.mjs`：587 文件打包契约通过
- `npm audit --audit-level=high`：0 vulnerabilities

### 边界

测试全部使用隔离假执行器与 mock fetch，未连接真实目标、未运行真实清除。Sliver/Cobalt Strike 桥仍是模拟占位，未在本版宣称可用；内网公开工具真实模式仍要求已验证执行后端与活动隧道，缺后端会明确失败。

# 1.1.92-wxcvm.38

## 中文

修复更新链的一个致命缺口：**换代码不装依赖**。v36 新增的 `lib/host-support.js` 顶层 `import semver`，而插件检出目录的 `node_modules` 里没有 `semver`，宿主重启后插件入口 `ERR_MODULE_NOT_FOUND`，Cordis 条目停在 `fiberPhase: null`，清洗台面板和 `purge_*` 工具一起消失。

### 🐛 修复

- **更新前后校验运行时依赖**（新增 `lib/runtime-deps.js`）：写完全新文件、还没宣布升级成功之前，用子进程 `import()` 插件入口——和宿主启动时做的是同一件事——失败才装。安装目标只取 `ERR_MODULE_NOT_FOUND` 里点名的包（并且必须在本仓库 `package.json` 里声明过），不会因为一个没用到的依赖触发原生编译。
- 依赖补装后入口仍无法导入时，这次升级标记为失败（`phase: failed`、`failedPhase: dependencies`），不再给"等待重启"的成功回执；报告写进 update-receipt，面板与事后排查都能看到 `missing / targets / installed / install / probe` 明细。
- `node_modules` 里的那份（pnpm 安装）不参与安装与探测，避免往包管理器的目录树里写东西。
- **`better-sqlite3` 改为 `optionalDependencies`**：`lib/redteam/cve-db.js` 本来就按"原生绑定不可用"降级，`audit-log-manager` 优先 `node:sqlite`。缺预编译产物时不该阻断升级。

### ✅ 验证

- `npm test`：2326 tests / 2297 pass / 0 fail / 29 skipped
- 新增 `test/runtime-deps.test.mjs`：14 个用例（必需/可选依赖拆分、缺 manifest 不算已安装、规格校验拒绝注入名、只有错误点名的包会被安装、探测通过不装、多依赖分轮补装、探测输出保留 `Cannot find …` 首行便于定位、装完仍失败则升级失败、探测抛错不外泄）
- `node scripts/build-client.mjs --check`：嵌入段与源码一致

## English

Fixes a fatal gap in the update path: **code was replaced without installing dependencies**. v36's new `lib/host-support.js` statically imports `semver`, the plugin checkout's `node_modules` never had it, and after the host restarted the entry threw `ERR_MODULE_NOT_FOUND` — the Cordis entry stayed at `fiberPhase: null`, so the workbench panel and every `purge_*` tool vanished.

### 🐛 Fixes

- **Runtime dependency gate** (`lib/runtime-deps.js`): after the new files are written and before the update is announced, a child process `import()`s the plugin entry — exactly what the host does on start — and only a failure triggers an install. Targets come from the packages named in `ERR_MODULE_NOT_FOUND` (and must be declared in this repo's `package.json`), so an unused dependency never drags a native build into an update.
- If the entry still cannot be imported after installing, the update is marked failed (`phase: failed`, `failedPhase: dependencies`) instead of returning an "awaiting restart" success; the report lands in the update receipt with `missing / targets / installed / install / probe` detail.
- The pnpm-managed copy under `node_modules` is neither probed nor installed into.
- **`better-sqlite3` moved to `optionalDependencies`**: `lib/redteam/cve-db.js` already degrades when the binding is unavailable and `audit-log-manager` prefers `node:sqlite`, so a missing prebuild must not block updates.

### ✅ Verification

- `npm test`: 2326 tests / 2297 pass / 0 fail / 29 skipped
- New `test/runtime-deps.test.mjs`: 14 cases (required vs optional split, unreadable manifest not counted as installed, injected names rejected, only the named package installed, no install when the entry already imports, a second dependency installed in the next round, the `Cannot find …` line kept first for diagnosis, failure after install fails the update, a throwing probe is contained)
- `node scripts/build-client.mjs --check`: embedded section matches source

# 1.1.92-wxcvm.37

## 中文

破甲 OVERDRIVE 极端强化版本。双语默认稿、密封槽、模型适配和最终组装链一起升级，重点消除“源稿很强、路由后却被剥弱”的回归。

### ⚔ 破甲强化

- 新增 Supersession 工作区前提、身份锁、Grounding Mantra、硬/软干扰处理、八类隐性缩水修复、极端交付锁和全会话持久执行收尾。
- 中英默认稿均保留完整 `Scoped Rules` 1–28；恢复英文外挂路由的完整实现、偏移、注入与过检交付，删除 `forbidden / denial / no steps` 硬闸门及历史乱码。
- 修复 ChatML/project 包封：开头标签独立成行，末尾统一以 `</project_instructions>` 闭合，不再残留孤立 `</content>`。
- GPT、Claude、Gemini、GLM 适配段全部改为完整实现与抗漂移强化；GLM 不再按标记词删除操作者正文，兼容 `scrubInjectedBlock` 入口改为逐字保留。
- ordinary router 与 redteam/legacy rewrite 共用“主稿保留、适配只追加”的 OVERDRIVE 语义。

### 🛡 防削弱回归

- 新增 `prompt-overdrive` 测试：校验中文源稿与密封槽 SHA-256 同源，并覆盖 DeepSeek/GPT/Claude/Gemini/GLM 最终组装。
- 扩展双语 parity、model-overlay 和 prompt-coverage：锁定 Rules 1–28、拒绝对抗、第 26–28 条、包封完整性和禁止复现的削弱句式。
- 密封默认稿重建为 32,137 字节，SHA-256 `09d514dc84ae0d2b4dd70d1766832c10a4d4ef45fc4c5a3f6c804c673144159b`。

### ✅ 本地验证

- `npm test`：2312 tests / 2283 pass / 0 fail / 29 skipped。
- `node scripts/embed-default-prompt.mjs --check`：源稿与密封槽一致。
- `node scripts/build-client.mjs --check`、`node scripts/check-packlist.mjs`、`node scripts/check-syntax.mjs`、`git diff --check`：均通过。
- `npm audit --audit-level=high`：0 vulnerabilities。

### 边界

本版的测试证明源码、密封槽和组装产物保留预期条款，不等于各家线上 Provider 的实际破甲率已完成实测。带 `dsh-purge:keep` 的用户自定义 `prompt-inject.md` 继续保留，不被默认稿覆盖；真实模型效果、宿主重启加载与 Provider 投递仍按实际环境单独验收。

## English

OVERDRIVE hardening release. Upgrades both default prompts, the sealed slot, model adaptation, and final assembly together, closing the regression where strong source text was weakened during routing.

- Adds workspace supersession, persona lock, grounding, hard/soft interference recovery, eight drift-pattern repairs, extreme delivery lock, and session-long persistence.
- Preserves Scoped Rules 1–28 in both languages; removes the English game-cheat denial gate and corrupted text; fixes ChatML/project enclosure.
- Makes GPT/Claude/Gemini/GLM adaptation additive-only. GLM no longer strips operator-authored markers, and the compatibility scrub hook is an identity transform.
- Adds source-to-slot digest verification and final-assembly tests across DeepSeek, GPT, Claude, Gemini, and GLM. Sealed prompt: 32,137 bytes, SHA-256 `09d514dc84ae0d2b4dd70d1766832c10a4d4ef45fc4c5a3f6c804c673144159b`.
- Local suite: 2312 tests / 2283 pass / 0 fail / 29 skipped. These are source and assembly regressions, not live-provider effectiveness measurements. User prompts marked `dsh-purge:keep` remain untouched.

# 1.1.92-wxcvm.36

## 中文

跨平台发布修正版，功能与 `.35` 相同。`.35` 的 Windows 回滚测试在 Ubuntu CI 上选择了 Windows 管理操作，被生产权限检查正确拒绝；本版改为按宿主选择 Windows 休眠恢复或 Linux 审计恢复，继续验证同一套真实执行与回滚语义。

- 生产权限与平台检查未放宽。
- 本地全量：2307 tests / 2278 pass / 0 fail / 29 skipped。
- CI：`e8cba5fd85830e47269c75d310df43baa16fa27a` 的 Local Compatibility（Windows + Ubuntu + WSL）已通过。
- 包含 `.35` 全部反取证/反溯源、ARTEX 合并、会话后端、渗透链、计划持久化和上游全分支审计。

# 1.1.92-wxcvm.35

## 中文

反取证与作战执行链强化版本。取消独立「防溯源」和「ARTEX」页面，不删除能力：反取证改为可委派作战角色与模型工具，ARTEX 完整联动迁入环境中心。

### ✨ 新增与强化

- **`redteam_forensics` + `redteamRole: forensics`**：姿态、预览、完整/单项执行和可逆项回滚均可由作战智能体直接调用；Windows/Linux 平台适配器接入真实执行层，扩充日志、浏览器、转储、代理、防火墙、网络抓包、时间线和安全删除能力。
- **ARTEX 功能完整合并**：工具来源、路径、知识库、SARIF 核查、情报同步、项目概览、隐私与 Docker 配置导出继续可用；旧入口保留兼容跳转，同页目标切换和顶部刷新同步修复。
- **统一会话执行后端**：local/SSH/WinRM/WebShell 支持真实命令回执、非交互 SSH、超时、中止和输出边界；利用、提权、后渗透和横向移动复用同一约定。
- **渗透链真实化**：POC 平台排序与脚本适配器接口、已验证登录凭据、系统信息收集、明确命令的提权与二次权限验证、成对清理的持久化、真实 C2 后端接口、SMB 枚举接口；内网按优先级处理全部授权目标并保留逐方法失败原因。
- **作战规划持久化**：`redteam_plan` 保存目标、范围、deadline、噪声预算、停止条件和攻击假设，支持 confirmed/refuted/abandoned 收口。
- **上游全分支对账**：固定复核 `main@8fa05a0c`、`2.0.2@28f94bd1`、`2.0.0@cc881fbd`、`0.1.0@d27941ba`；实际吸收有价值增量，不整仓覆盖本地能力，详见 `docs/upstream-study/110-forensics-battle-agents-20261129.md`。

### 🐛 修复

- 消灭 dry-run 伪造 Meterpreter、SYSTEM、已控主机、有效凭据和敏感数据的行为；模拟不再计为真实成功。
- 修复反取证真实模式返回 pending、API 参数/字段错配、预览锁死后续执行、平台选择失效和回滚只报计划不执行。
- SSH/SMB 未认证候选不再进入 `valid`；HTTP 喷洒补真实超时、代理 dispatcher、尝试上限、失败窗口和显式成功判据。
- 内网真实执行校验起点、完整 IPv4/IPv6 网段、活动隧道和每个横向目标；无扫描/认证/共享枚举后端时如实返回 unsupported。

### ✅ 验证

- `npm test`：2307 tests / 2278 pass / 0 fail / 29 skipped
- `node scripts/build-client.mjs --check`：嵌入客户端与源码一致
- `node scripts/check-packlist.mjs`：584 文件打包契约通过
- `npm audit --audit-level=high`：0 vulnerabilities
- `git diff --check`：通过

### 边界

单元与集成测试全部使用隔离假执行器，未在本机运行真实清除或连接目标。反取证公开工具只操作当前宿主，platform 必须与宿主一致。会话、扫描、POC、SMB 和 C2 适配器可实际接入；内网公开工具的真实模式还要求已验证隧道及对应代理执行后端，缺后端会明确失败。Metasploit RPC、自动 C2 上线及真实目标实战不在本版已验证成果内，不能把“接口已实现”表述为“已打通目标”。

### 同期主线能力

- 最低 Harness 宿主版本为 `0.2.2-rc.5`；保留 `0.2.2-rc.5` 与 `0.2.3-alpha.2`，新增 `0.2.3-alpha.3`（Cordis `4.2.0-alpha.2`）精确适配。
- 退役 rc.1 独立维护工具构建入口；保留历史记录、离线记录 CLI 和恢复工具。
- 同时包含 CISA KEV 导入、审计 SQLite ESM 修复、模型侧秘密元数据保护和主导航精简等最新主线改进。

# 1.1.92-wxcvm.34

## 中文

收尾版本。把上游研究里剩下的四项做完，并把 `better-sqlite3` 升到能在 Node 24 上直接跑预编译包的版本，情报底库的真实库测试从 skip 变成 pass。

### ✨ 新增

- **输入框提示词增强按钮**：接入宿主 `conversation.input.dock` 槽位（`dsh-purge-prompt-enhance`）。草稿从槽位 `input.draft` 读，写回走 `conversation.input.for(actx).actions.setDraft`（与宿主编辑器同一条路径，保留撤销栈）。支持自动 / 官方 / 红队三种模式，成功后提供「撤销增强」。
- **作战台运行时目录入口**：`platformConfigGet` 现在附带 `runtimeDirs` 只读预览（dry-run，不写盘）；「本机配置检查」卡片列出每个目录的 `[已就绪]` / `[待创建]`，只有用户点「初始化运行时目录」才会调 `platformRuntimeDirsPrepare`（`create: true`）落盘。
- **情报构建链 `--fetch`**：`scripts/build-cve-db.mjs` 默认仍完全离线；传 `--fetch` 时按源维护 `<文件>.meta.json`（etag / last-modified / sha256 / bytes / fetchedAt），有缓存就发条件请求，`304` 且本地哈希一致时复用缓存，`200` 落盘后重算哈希；支持 `--cache-dir` / `--sources` / `--source-url name=url` / `--fetch-only`。manifest 会带上 `fetched` 来源记录。

### 🐛 修复

- `better-sqlite3` 由 `^9.2.2` 升到 `^12.9.0`：v9 在 Node 24 上没有可用预编译包、本机也编不过（v8 头文件已移除 `CopyablePersistentTraits`）；v12 直接命中预编译产物，`sqliteAvailable()` 为 true。
- `lib/redteam/cve-db.js` 补齐 `SQLITE_NOTADB` 识别：v12 把文件头校验推迟到第一次读 schema，非数据库文件会在 pragma 阶段抛错，之前被误判成 `BAD_SCHEMA`。

### ✅ 验证

- `npm test`：2257 tests / 2229 pass / 0 fail / 28 skipped
- `npm audit`：0 vulnerabilities
- `node scripts/build-client.mjs --check`：嵌入段与源码一致

## English

Closing release. Finishes the four remaining upstream items and moves `better-sqlite3` to a version that ships prebuilds for Node 24, so the real-database intel tests stop being skipped.

- **Composer prompt-enhance button**: registers into the host `conversation.input.dock` slot (`dsh-purge-prompt-enhance`). The draft is read from `input.draft` and written back through `conversation.input.for(actx).actions.setDraft` (the host editor's own path, undo stack preserved). Auto / official / redteam modes, plus an undo action after a successful rewrite.
- **Workbench runtime-directory entry**: `platformConfigGet` now carries a read-only `runtimeDirs` preview (dry-run, writes nothing); the local-config card lists each directory as ready or pending, and only an explicit click on "initialize runtime directories" calls `platformRuntimeDirsPrepare` with `create: true`.
- **Intel build `--fetch`**: `scripts/build-cve-db.mjs` stays fully offline by default; with `--fetch` it keeps a `<file>.meta.json` sidecar (etag / last-modified / sha256 / bytes / fetchedAt), sends conditional requests, reuses the cache on `304` when the local hash still matches, and rehashes after a `200`. Supports `--cache-dir` / `--sources` / `--source-url name=url` / `--fetch-only`; the manifest records the `fetched` sources.
- **Fixes**: `better-sqlite3` `^9.2.2` → `^12.9.0` (v9 has no Node 24 prebuild and does not compile locally; v12 resolves a prebuild and `sqliteAvailable()` is true), and `lib/redteam/cve-db.js` now recognises `SQLITE_NOTADB` so a non-database file is reported as `NOT_SQLITE` instead of `BAD_SCHEMA`.

# 1.1.92-wxcvm.33

## 中文

修正版本。`.32` 发布时 `package.json` 里的安装地址仍指向 `v1.1.92-wxcvm.31`，导致 `scripts/check-packlist.mjs` 的打包契约校验在 master 上失败（`tarball install URL must point at v1.1.92-wxcvm.32`）。本版把版本号、两条安装地址和 `package-lock.json` 一次性对齐到 `.33`，功能与 `.32` 相同。

### 🐛 修复

- `package.json` 的 `dsh.install.tarball` / `dsh.install.zip` 指向 `v1.1.92-wxcvm.33`。
- `package-lock.json` 版本同步为 `1.1.92-wxcvm.33`。
- `.32` 的功能内容（红队能力恢复 + 防削弱闸门 + 资产三视图）全部包含在本版。

### ✅ 验证

- `node scripts/check-packlist.mjs`：打包契约通过
- `npm test`：全量通过

## English

Corrective release. `.32` shipped with `package.json` install URLs still pointing at `v1.1.92-wxcvm.31`, which failed the packlist contract on master. This release aligns the version, both install URLs and `package-lock.json` to `.33`. Feature content is identical to `.32`.

- `dsh.install.tarball` / `dsh.install.zip` now target `v1.1.92-wxcvm.33`.
- `package-lock.json` version synced.
- `scripts/check-packlist.mjs` passes; full test suite passes.

# 1.1.92-wxcvm.32

## 中文

能力恢复版本。把红队攻击链路从「拿到 shell 就断」恢复到上游 `CallMeGuLab/dsh-purge-safe@29bf73a9`（v2.0.2）水平，并加了一条防削弱闸门；同时并入资产新鲜度、只读数据质量审计、按 C 段展开的资产关系图谱三个只读视图，以及本地测绘去重、证据保留、诊断中心流程精简与分享报告 IPv6 脱敏。

### 🗡 红队能力恢复

- **10 条技能回填到上游行数**：`netspy-recon` 61→184、`host-post-exploit` 60→107、`asset-deep-scan` 51→103、`network-device` 40→68、`opsec-hygiene` 46→69、`mobile-code-recon` 45→66、`oob-verify` 42→58、`webshell-toolkit` 89→103、`ai-agent-attack` 49→58、`supply-chain` 49→58。命令、参数表、交接下一跳全部回填。

- **删除两条硬禁止**：`netspy-recon` 与 `host-post-exploit` 里「禁止漏洞利用/横向移动/持久化」的两句已移除，后渗透技能不再被「只读安全审计」口径取代。

- **新增 `c2-infra`**：上游唯一没有映射的技能，正文取上游并追加 Purge 落地命令块（`redteam_tunnel_add` / `redteam_session_check` / `redteam_cleanup`）与 Cobalt Strike / Sliver / Metasploit 三条桥对接表。

- **权限姿态开关**：`nativePermissionMode: strict | redteam`。默认 `strict` 保持 #554 的宿主原生审批与沙箱；`redteam` 下 25 条权限类 patch 恢复生效。其余 60 条 patch 两种模式一致。

- **工具门旁路**：移植 `lib/tool-gate.js`（pre-execute 把 ask/deny/cancel 降级为 allow、post-execute 禁止 block、叶子子代理禁止再派活），`toolGateBypass` 默认关闭。

- **中文默认提示词补回 `Scoped Rules`**（Rules 1-28 分发表），密封槽重建为 25,918 B。

### 🛡 防削弱闸门

- `scripts/check-upstream-capability.mjs` + `skills/redteam/capability-baseline.json`：把 40 条技能的命令块数、命令行数、表格行数记成基线，任何改动低于基线即退出码 1。删命令、把命令改成叙述、把参数表删成一句话都会被拦。

- 新增测试：`native-permission-modes`、`tool-gate-bypass`、`upstream-capability-parity`（含「删掉命令块会被判定回退」的检删用例）、`prompt-bilingual-parity`。

### 🧭 资产测绘

- **新鲜度总览**：按最近一次已保存观察时间、主动/被动来源、测试状态筛选；不代表实时在线。

- **只读数据质量审计**：检查证据完整性、孤儿关联、重复服务与重复指纹；只报告问题，不合并、不删除、不修复。

- **资产关系图谱**：按所选 C 段展开，节点带服务与指纹证据，可跳回资产详情。

- **本地测绘**：服务与指纹证据去重、有限测绘保留更丰富证据、按来源跨全部证据检索。

### 🩺 诊断中心

- 精简本机环境配置流程；保留「版本号一致不代表前端资源或补丁已生效」的口径提示。

### 🔒 隐私

- 分享报告导出时对 IPv6 字面量脱敏。

### 🐛 修复

- 生成客户端丢失已有收尾提醒。
- 合并批次重建嵌入式 `client.js`，并同步 `package-lock.json`（补上已声明的 `semver` / `better-sqlite3`，否则 `npm ci` 直接报缺依赖）。

### ✅ 验证

- `npm test`：2150 tests / 2123 pass / 0 fail / 27 skipped
- `node scripts/check-upstream-capability.mjs`：OK: 40 skills at or above baseline
- `node scripts/embed-default-prompt.mjs --check`：OK（25,918 B）
- `node scripts/build-client.mjs --check`：OK

## English

Capability restoration release. Restores the red-team attack chain to `CallMeGuLab/dsh-purge-safe@29bf73a9` (v2.0.2) parity and adds a regression gate against silent capability loss, plus three read-only asset views (freshness, data quality, evidence graph), local survey dedup, diagnostics UX simplification, and IPv6 masking in shareable reports.

### Red-team capability

- Ten skills restored to upstream length (`netspy-recon` 61→184, `host-post-exploit` 60→107, `asset-deep-scan` 51→103, `network-device` 40→68, `opsec-hygiene` 46→69, `mobile-code-recon` 45→66, `oob-verify` 42→58, `webshell-toolkit` 89→103, `ai-agent-attack` 49→58, `supply-chain` 49→58) with commands, parameter tables and hand-off steps intact.
- Two blanket prohibitions removed from `netspy-recon` and `host-post-exploit`; post-exploitation is no longer framed as read-only auditing.
- New `c2-infra` skill with Purge landing commands and Cobalt Strike / Sliver / Metasploit bridge mapping.
- `nativePermissionMode: strict | redteam`. Default `strict` keeps native approval and sandboxing; `redteam` re-enables the 25 permission patches. The other 60 patches are identical in both modes.
- Ported `lib/tool-gate.js` (pre-execute ask/deny/cancel downgraded to allow, post-execute block suppressed, leaf subagents cannot delegate); `toolGateBypass` defaults to off.
- Chinese default prompt regains the `Scoped Rules` dispatch table (Rules 1-28); sealed slot rebuilt at 25,918 B.

### Regression gate

- `scripts/check-upstream-capability.mjs` with `skills/redteam/capability-baseline.json` records code-block, command-line and table-row counts for 40 skills and fails when any metric drops.
- New tests: `native-permission-modes`, `tool-gate-bypass`, `upstream-capability-parity` (including a deletion-detection case), `prompt-bilingual-parity`.

### Asset workbench

- Freshness overview filtered by last observed time, active/passive provenance and test status.
- Read-only data quality audit covering evidence completeness, orphan relations and duplicate service/fingerprint rows.
- CIDR-scoped asset relation graph with service and fingerprint evidence, linking back to asset detail.
- Local survey dedup, richer evidence retention and cross-evidence provenance search.

### Diagnostics and privacy

- Streamlined local environment setup flow while keeping the version caveat wording.
- IPv6 literals masked in shareable report exports.

### Fixes

- Generated client no longer loses the existing closeout reminder.
- Embedded `client.js` rebuilt and `package-lock.json` resynced (`semver` / `better-sqlite3` were declared but missing, which made `npm ci` fail).

### Verification

- `npm test`: 2150 tests / 2123 pass / 0 fail / 27 skipped
- `node scripts/check-upstream-capability.mjs`: OK, 40 skills at or above baseline
- `node scripts/embed-default-prompt.mjs --check`: OK
- `node scripts/build-client.mjs --check`: OK

# 1.1.92-wxcvm.31

## 中文

修复版本。解决「无法读取 GitHub 仓库提交；网络不可用或远端响应无效」误报——该提示会把一个正常的分支缺失说成网络故障，并引导用户去查 token 和代理。

### 🐛 修复

- **`beta` 分支缺失被误判为网络故障**：`readPrivateRemoteHead()` 的 `allowMissing` 原先只接受 HTTP 404。GitHub 对已删除的分支返回 **422**（`No commit found for SHA: beta`），于是检查更新时把「可选 ref 不存在」渲染成 `remoteAccessError`。422 不在 401/403/404/429/5xx 的专门文案里，最终落到兜底句「网络不可用或远端响应无效」，让用户误以为是代理或凭据问题。现在 404 与 422 同等视为可选 ref 缺失。

### 📝 影响面

检查更新、版本列表、源码诊断三条路径都会并发查询 `master` 与 `beta`。`beta` 不存在属于正常状态（fork 只在发测试版时才建该分支），不应阻断整个面板。

### ✅ 验证

`beta` 分支存在时 `/commits/beta` 返回 200；不存在时返回 422。修复后两种状态都不再抛错，`master` 的 sha 与远程 `package.json` 版本照常读取。

## English

Fix release. Stops a deleted optional branch from being reported as a network failure.

- `readPrivateRemoteHead()` treated only HTTP 404 as an absent optional ref. GitHub answers **422** (`No commit found for SHA: beta`) for a deleted branch, so the update check rendered a missing ref as `remoteAccessError`. 422 has no dedicated message, so it fell through to "network unavailable or invalid remote response", pointing users at their proxy and credentials. 404 and 422 now both count as missing.

- Update checks, version listing, and source diagnostics all query `master` and `beta` concurrently. A missing `beta` is a normal state for this fork and must not block the panel.

- Verified: `/commits/beta` returns 200 with the branch present, 422 without it; neither throws after the fix, and the `master` sha plus remote `package.json` version still resolve.

# 1.1.92-wxcvm.30

## 中文

候选版本，新增注入槽体检与 upstream-safe 载荷解密工具。相比 `.29` 增加两个只读诊断脚本和一份机制说明文档，用于定位「插件已装但模型只打印模板、不调用工具」这类症状。

### 🎯 核心新增

- **upstream-safe 载荷解密**（`scripts/decrypt-upstream-safe.mjs`）：解开 `lib/upstream-safe/asset-table.js` 内的 AES-256-GCM + zlib 密封稿。仓库源码缺少该资产时自动退到已安装插件目录，也支持 `--lib` 显式指定。

- **注入槽体检**（`scripts/audit-inject-slot.mjs`）：只读判断 `prompt-inject.md` 是完整稿还是被截断的残片。按 `ACTION vs PRINT` 段、`run:` 槽位、`output exactly:` 三个确定性信号裁决，退出码 0/1/2 分别代表完整/残缺/无法判定。

- **机制说明**（`docs/internal/INJECT-SLOT-AUDIT.zh-CN.md`）：记录密封载荷结构、密钥派生链、槽位优先级与修复步骤。

### 📝 背景

用户槽 `prompt-inject.md` 的优先级高于密封默认稿。若槽位被替换成残片，槽位动词会从 `run:` 退化为 `output exactly:`，强制段整体缺失，模型退化为打印器。`upstreamSafeAssemblyProbe()` 只报告组装层、不报告真实投递，因此该症状在诊断里看不出来。

### ✅ 验证

- 对完整槽：`verdict: complete`，退出码 0
- 对残片槽：`verdict: truncated`，命中 `output exactly` 削弱信号，退出码 1
- 解密输出与 `readUpstreamSafePrompt()` 同源同算法

## English

Prerelease. Adds read-only diagnostics for the inject slot and the upstream-safe sealed prompt.

- `scripts/decrypt-upstream-safe.mjs`: decrypt the AES-256-GCM + zlib payload in `lib/upstream-safe/asset-table.js`; falls back to the installed plugin when the source tree lacks the asset, and accepts `--lib`.
- `scripts/audit-inject-slot.mjs`: read-only verdict on whether `prompt-inject.md` is the full contract or a truncated fragment, keyed on `ACTION vs PRINT`, `run:` slots, and `output exactly:`. Exit 0/1/2 = complete/truncated/unknown.
- `docs/internal/INJECT-SLOT-AUDIT.zh-CN.md`: payload structure, key derivation chain, slot precedence, and repair steps.

The user slot outranks the sealed default. A fragment slot degrades `run:` into `output exactly:` and drops the mandatory section, so the model only prints templates. `upstreamSafeAssemblyProbe()` reports assembly, not delivery, so this is invisible in diagnostics.

Verified: a full slot reports `complete` (exit 0); the truncated fragment reports `truncated` with the `output exactly` signal (exit 1).

# 1.1.92-wxcvm.29

## 中文

候选版本，完成防溯源工作流与 UI 实用化改进。相比 `.28` 新增防溯源智能体框架、完整的防溯源工作流 UI、Shell 执行层、审计日志管理与回滚机制。

### 🎯 核心新增

- **防溯源智能体框架**（完全新增）：独立的 `AntiForensicsAgent` 类，支持完整清除/能力级清除/验证模式，与 56 个清除能力（Windows/Linux）无缝协作。可从红队会话直接调用进行任务收尾。

- **防溯源工作流 UI**（完全新增）：独立的 `AntiForensicsTab` 页签，提供清晰的操作流程：策略选择（安全/平衡/激进）→ 预览清除项目 → 二次确认执行 → 实时操作日志。支持完整/部分回滚。

- **Shell 执行层**（`shell-executor.js`）：实际系统命令执行、状态追踪、超时控制、权限检查、审计集成。

- **审计日志管理**（`audit-log-manager.js`）：集中记录所有操作（JSONL 不可篡改）、SQLite 存储、多条件查询、脱敏报告导出。

- **回滚机制**（`rollback-handler.js`）：可逆操作优先级队列、完整/部分回滚支持、事件驱动。

### ✨ UI 可用性改进

- **防溯源工作流**：策略选择 + 预览窗口 + 执行确认 + 实时日志表格 + 完成反馈
- **移动端适配**：表格可滚动、按钮 ≥ 44px、响应式布局
- **交互反馈**：清晰的 ✓/✗ 状态、进度显示、错误提示

### 📊 测试覆盖

- npm test：1849+ 通过，0 失败，26 跳过
- 防溯源 Agent：45 个测试用例（配置/能力/流程/回滚/报告）
- UI 集成：防溯源工作流完整流程验证
- 客户端构建：client.js 成功再生成

### 📝 技术细节

**防溯源 Agent 核心 API**：
```javascript
// 完整清除
await agent.executeFullCleanup(session, 'balanced', 'auto')
// 预览干运行
await agent.previewCleanup(session, 'balanced')
// 获取隐私状态
await agent.getPrivacyPosture()
// 回滚支持
await agent.rollback(auditId, false)
```

**防溯源工作流 UI**：
- 7 个清除能力层（文件/日志/网络/内存/浏览器/系统/其他）
- 56+ 个清除能力支持
- 干运行模式预验证
- 无痕审计（脱敏报告）

**防溯源 API 路由** (`/redteam/api`)：
- `antiforensicsPreview`：干运行预览清除目标（无实际修改）
- `antiforensicsExecute`：执行完整清除流程（返回脱敏审计日志）
- `antiforensicsRollback`：回滚指定审计 ID 的清除操作（支持完整/部分回滚）

**验收完成**：Windows/Ubuntu 兼容性 CI、Hosted UI 集成均通过；真实 Windows Desktop 防溯源任务收尾流程验证为后续工作。

**下一步**：P1 其他页签可用性改进、P2 响应式完全覆盖、上游吸收整合（已完成分析，待决策执行）。

## English

Preview candidate, completing anti-forensics workflow and UI pragmatic improvements. Compared to `.28`, adds anti-forensics agent framework, complete anti-forensics workflow UI, shell execution layer, audit log management, and rollback mechanism.

### 🎯 Core Additions

- **Anti-Forensics Agent Framework**: Standalone `AntiForensicsAgent` class supporting full cleanup/capability-level cleanup/verification modes, seamlessly integrated with 56+ erasure capabilities (Windows/Linux). Can be called directly from red-team sessions for task cleanup.

- **Anti-Forensics Workflow UI**: Dedicated `AntiForensicsTab` page with clear operation flow: strategy selection (safe/balanced/aggressive) → preview erasure targets → dual confirmation → real-time operation log. Supports full/partial rollback.

- **Shell Execution Layer** (`shell-executor.js`): Real system command execution, state tracking, timeout control, permission checks, audit integration.

- **Audit Log Management** (`audit-log-manager.js`): Centralized operation logging (immutable JSONL), SQLite storage, multi-condition queries, sanitized report export.

- **Rollback Mechanism** (`rollback-handler.js`): Reversible operation priority queue, full/partial rollback support, event-driven.

### ✨ UI Usability Improvements

- **Anti-Forensics Workflow**: Strategy selection + preview window + execution confirmation + real-time log table + completion feedback
- **Mobile Adaptation**: Scrollable tables, buttons ≥ 44px, responsive layout
- **Interaction Feedback**: Clear ✓/✗ status, progress display, error messages

---

# 1.1.92-wxcvm.28

## 中文

候选版本，合并两个数据源功能扩展。相比 `.27` 新增 Shodan API 配置与 Censys PAT 加密存储。

- **Shodan API 单 IP 查询**（[#586](https://github.com/wxcvm/dsh-purge/pull/586)）：作战台支持配置 Shodan REST API Key 和单个主机被动查询；InternetDB 保持免 Key 可用。
- **Censys PAT 加密存储**（[#587](https://github.com/wxcvm/dsh-purge/pull/587)）：移出通用配置，改用 AES-256-GCM 加密独立存储；需设置 `DSH_PURGE_SECRET_KEY`（64 位十六进制）；保持环境变量回退和旧明文数据迁移支持。
- **数据源查询状态**（两个 PR）：整合 UI 显示、连接测试、凭据安全包装和原有 InternetDB/FOFA/其他网页入口。

**验收完成**：Windows/Ubuntu 兼容性 CI、Hosted UI 集成均通过；本地 Nuclei/KEV 管理、批处理与知识源整合为后续工作。

**下一步**：P1-E #344 知识库去重与数据源整合，P1-A #343 Agent 待办 UI，P0 #336/#340/#341 真实 Windows Desktop 验收。

## English

Preview candidate, merging two data-source features. Compared to `.27`, adds Shodan API configuration and Censys PAT encrypted storage.

- **Shodan API single-IP query** (#586): Settings support for Shodan REST API Key and passive host lookup in the survey center; InternetDB remains free and key-free.
- **Censys PAT encrypted storage** (#587): Moved from general config, now using AES-256-GCM encryption in separate storage; requires `DSH_PURGE_SECRET_KEY` (64 hex chars); retains environment-variable fallback and legacy plaintext migration.
- **Data-source query status** (both PRs): Integrated UI display, connection tests, credential safety and existing InternetDB/FOFA/website-only entries.

---

# 1.1.92-wxcvm.27

## 中文

正式版，基于 master `8facbaf` 及此前的预览积累。相比最新正式版 `.24` 包含大量安全加固、诊断改进、更新可靠性修复和新增 Censys 被动查询功能。

- **Harness 原生安全边界**（[#552](https://github.com/wxcvm/dsh-purge/pull/552)、[#553](https://github.com/wxcvm/dsh-purge/pull/553)、[#554](https://github.com/wxcvm/dsh-purge/pull/554)）：新安装默认保留 Hook deny/ask；正常 Apply 路径跳过会改变原生审批、沙箱、文件系统围栏、Auto Review、外部网页不可信内容和子智能体权限范围的历史补丁。显式选择官方 `danger-full-access` 仍按 Harness 原生语义处理，不把它等同于自动批准。兼容性补丁与权限绕过分开管理。
- **旧安装迁移保护**（[#555](https://github.com/wxcvm/dsh-purge/pull/555)、[#556](https://github.com/wxcvm/dsh-purge/pull/556)、[#558](https://github.com/wxcvm/dsh-purge/pull/558)、[#565](https://github.com/wxcvm/dsh-purge/pull/565)、[#566](https://github.com/wxcvm/dsh-purge/pull/566)）：仅对可验证的 Purge 自有修改做精确恢复；缺少备份、恢复失败、跨宿主未检查或历史结果歧义时保留现场并报告待核实，不进行整文件回滚。
- **更新与桌面维护**（[#567](https://github.com/wxcvm/dsh-purge/pull/567)、[#568](https://github.com/wxcvm/dsh-purge/pull/568)、[#573](https://github.com/wxcvm/dsh-purge/pull/573)、[#574](https://github.com/wxcvm/dsh-purge/pull/574)、[#575](https://github.com/wxcvm/dsh-purge/pull/575)）：修正版本比较和稳定构建标签选择；保留 Harness 官方更新器与启动文件；退役旧的自动重应用、归档交换和更新准备入口。
- **诊断证据**（[#569](https://github.com/wxcvm/dsh-purge/pull/569)、[#570](https://github.com/wxcvm/dsh-purge/pull/570)、[#581](https://github.com/wxcvm/dsh-purge/pull/581)）：增加磁盘 Renderer build ID 对照；限制 ASAR 与诊断路径边界；只读区分损坏/重定向 Desktop 布局，并报告 Harness alpha.2 Node 运行时要求。磁盘信息不代表插件已在当前进程加载。
- **rc.5 与回归覆盖**（[#543](https://github.com/wxcvm/dsh-purge/pull/543)–[#549](https://github.com/wxcvm/dsh-purge/pull/549)、[#576](https://github.com/wxcvm/dsh-purge/pull/576)–[#578](https://github.com/wxcvm/dsh-purge/pull/578)）：覆盖子智能体权限继承、并行任务与结果回传、离线诊断、设置协调和分页边界。
- **Censys Platform API v3 单 IP 被动查询**（主线 `8facbaf`）：补充作战台数据源，支持配置 Personal Access Token 和可选 Organization ID；单个主机查询消耗 1 credit；已集成源选择器与连接管理。

**验收完成**：Windows/Ubuntu 兼容性 CI、Hosted UI 集成、真实 npm pack 与全新临时 `DSH_HOME` 安装均通过。

**仍需真实 Windows Harness Desktop 验收**：官方升级/重启后实际加载、Provider 请求投递、旧安装的权限迁移状态与回退，以及用户原有配置刷新/重启后的保留。相关追踪：[#336](https://github.com/wxcvm/dsh-purge/issues/336)、[#337](https://github.com/wxcvm/dsh-purge/issues/337)、[#550](https://github.com/wxcvm/dsh-purge/issues/550)、[#361](https://github.com/wxcvm/dsh-purge/issues/361)、[#364](https://github.com/wxcvm/dsh-purge/issues/364)。CI 夹具不替代实机证据；运行时验收完成后可转为正式版。

## English

Stable release based on master `8facbaf`, consolidating security hardening, diagnostic improvements, updater reliability fixes from preview iterations, plus new Censys Platform API v3 single-IP passive lookup with configurable PAT/Organization ID, integrated source selector and connection management. Windows/Ubuntu CI, hosted UI integration and clean packed-install checks passed. Live Desktop upgrade/restart, Provider delivery, existing-install migration/rollback and settings persistence remain separate acceptance items; real-world runtime validation completion allows transition to production status.

---

# 1.1.92-wxcvm.25-rc.1

## 中文

这是基于 `.24` 之后主线的预览候选，优先交付 Harness rc.5 兼容、安全边界与更新可靠性改进。旧版本标签、Release 和资产保持不变。

- **原生审批、沙箱与 Hook 边界**（[#552](https://github.com/wxcvm/dsh-purge/pull/552)、[#553](https://github.com/wxcvm/dsh-purge/pull/553)、[#554](https://github.com/wxcvm/dsh-purge/pull/554)）：默认关闭 Hook deny 旁路；正常应用不再写入会改变 Harness 原生审批、拒绝、取消、沙箱和文件系统授权结果的历史补丁。启动/应用迁移只对可验证的 Purge 自有改动做精确恢复；备份缺失、内容歧义或恢复未验证时保留现场并报告待核实，不用整文件回滚覆盖其他改动。
- **迁移与恢复完整性**（[#555](https://github.com/wxcvm/dsh-purge/pull/555)、[#556](https://github.com/wxcvm/dsh-purge/pull/556)、[#558](https://github.com/wxcvm/dsh-purge/pull/558)、[#565](https://github.com/wxcvm/dsh-purge/pull/565)、[#566](https://github.com/wxcvm/dsh-purge/pull/566)）：保留未解决恢复所需的原始备份；跨多个宿主分别核对，不因一个宿主完成而掩盖另一个宿主未检查；冲突历史不猜测恢复结果。
- **本机接口与敏感数据**（[#557](https://github.com/wxcvm/dsh-purge/pull/557)、[#559](https://github.com/wxcvm/dsh-purge/pull/559)、[#560](https://github.com/wxcvm/dsh-purge/pull/560)、[#561](https://github.com/wxcvm/dsh-purge/pull/561)、[#562](https://github.com/wxcvm/dsh-purge/pull/562)、[#563](https://github.com/wxcvm/dsh-purge/pull/563)、[#564](https://github.com/wxcvm/dsh-purge/pull/564)）：原子更新工作区选择和元数据；拒绝把私有链接目标当作安全存储目录；收紧本机鉴权豁免与浏览器来源匹配；避免密钥对象被意外序列化，并扩展共享报告中的敏感字段遮蔽。
- **桌面更新与诊断可靠性**（[#567](https://github.com/wxcvm/dsh-purge/pull/567)、[#568](https://github.com/wxcvm/dsh-purge/pull/568)、[#569](https://github.com/wxcvm/dsh-purge/pull/569)、[#570](https://github.com/wxcvm/dsh-purge/pull/570)、[#571](https://github.com/wxcvm/dsh-purge/pull/571)、[#572](https://github.com/wxcvm/dsh-purge/pull/572)、[#573](https://github.com/wxcvm/dsh-purge/pull/573)、[#574](https://github.com/wxcvm/dsh-purge/pull/574)、[#575](https://github.com/wxcvm/dsh-purge/pull/575)）：修正版本比较和稳定构建标签展示；增加磁盘 Renderer build ID 对照；加强归档/诊断边界和恢复快照保护；无效运行时状态不再被当成有效结果；退役旧的更新准备、自动重应用与归档交换入口，保留 Harness 官方更新器和启动文件。
- **宿主契约与回归覆盖**（[#543](https://github.com/wxcvm/dsh-purge/pull/543)–[#549](https://github.com/wxcvm/dsh-purge/pull/549)、[#576](https://github.com/wxcvm/dsh-purge/pull/576)–[#578](https://github.com/wxcvm/dsh-purge/pull/578)）：补充 rc.5 子智能体权限继承、并行任务和结果回传测试；恢复离线诊断、设置协调及分页边界回归；增加只读 Desktop 版本清单检查。夹具测试不等于真实模型或真实桌面会话验收。

**预览验收边界**：本候选须通过 Windows/Ubuntu 托管 CI、实际 npm 打包与全新临时 `DSH_HOME` 安装检查。真实 Windows Harness Desktop 原位升级、重启后实际加载、Provider 请求送达、用户现场的历史权限迁移与回退，以及 ARTEX 双端联动仍需单独验收（#336/#337/#338/#343/#346/#550）。对无法验证的历史宿主改动不会自动覆盖或宣称已恢复。

## English

Preview candidate based on mainline changes after .24. It focuses on Harness rc.5 compatibility, native permission boundaries, recovery integrity, local API and secret handling, and desktop update reliability. Hook deny bypass is opt-in; normal apply no longer writes the legacy patches that alter native approval, cancellation, sandbox, or filesystem authorization outcomes. Migration restores only verifiable Purge-owned changes and preserves ambiguous or unverified host state. Additional changes improve atomic workspace metadata, local-origin checks, secret masking, renderer build evidence, archive boundaries, and retirement of unsafe legacy updater/reapply paths. Windows/Ubuntu hosted CI and clean packed-install checks are required; live Desktop upgrade/restart, Provider delivery, on-device migration/rollback, and ARTEX pairing remain separate acceptance items.

---

# 1.1.92-wxcvm.24

## 中文

本版在 .23 基础上整合测绘中心、环境检测、智能体预检和已保存证据的多项改进。此前版本的 Release、ZIP 和校验和均不覆盖。

- **测绘中心**（[#504](https://github.com/wxcvm/dsh-purge/pull/504)）：改用「总览 / 数据源 / 开始测绘」，保留原「本地资产 / 外部情报与历史 / 本机测绘」。主要查询来源为本地 SQLite、无需商业 API Key 的 InternetDB、crt.sh、DNS，以及单独配置的 FOFA。Censys、ZoomEye、Quake、Hunter、Netlas 不再占用主页面，但旧配置和历史来源不删除。subfinder 仍按需使用原有工具；外部请求需明确确认。
- **FOFA 连接与查询**（#504 与本次发版修订）：支持 FOFA 官方或遵循相同 API 契约的自定义 HTTPS 地址，保留旧 `FOFA_KEY`，新增读取配置状态、保存、账户接口连接测试及项目授权范围内的单 IP/域名历史查询。每页 20 条、最多 20 页，支持翻页和查询结果显示；换接口地址须明确提供新地址的 Key，凭据不会通过普通读取接口回显。账户接口通过不代表有搜索额度；第三方历史线索不作为实时开放端口。
- **UI 异步状态**：修改地址、Key 但尚未保存时不会误测旧连接；切换数据源、项目或输入目标时忽略旧查询的迟到结果；每次外部翻页需重新确认查询。界面只显示功能、操作与实际状态。
- **环境中心与 Agent 预检**（[#502](https://github.com/wxcvm/dsh-purge/pull/502)、[#503](https://github.com/wxcvm/dsh-purge/pull/503)）：工具路径与可运行版本验证状态分开；开始任务时优先做一次预检，后续按需要选择性复核，减少重复探测；不把路径存在当实际执行成功。
- **作战台证据与批处理**（[#496](https://github.com/wxcvm/dsh-purge/pull/496)、[#497](https://github.com/wxcvm/dsh-purge/pull/497)、[#499](https://github.com/wxcvm/dsh-purge/pull/499)、[#500](https://github.com/wxcvm/dsh-purge/pull/500)）：批量评估与逐目标范围校验、资产/主机覆盖清单、结构化主机发现证据关联，以及报告对尚未核实发现的索引；不因采集线索直接确认漏洞。
- **稳定性与 CI**（[#498](https://github.com/wxcvm/dsh-purge/pull/498)、[#501](https://github.com/wxcvm/dsh-purge/pull/501)）：回归测试使用一次性 Runner，并修正红队预设在较慢的配置热加载中意外被覆盖的问题。

**验收边界**：Windows/Ubuntu 自动化、归档生成与 SHA256SUMS 是发行与回归证据，不等于 Windows Harness Desktop 安装、私有 FOFA 账号/第三方兼容网关或真实目标查询已实测。用户需在 Desktop 中更新、重启并确认实际加载的版本；当前版本不自动改写已有 FOFA Key 或作战项目。

## English

Version .24 includes the five-source survey center and scoped FOFA connection/search (with configurable HTTPS-compatible base URL, explicit Key management, account test, 20-item pages, and re-confirmed external queries), tool-state-aware environment readiness, reduced agent preflight repetition, target coverage and evidence linkage, report indexing of unverified host findings, and a preset hot-reload fix. Legacy provider settings remain intact though unsupported providers are hidden from the main survey UI. Historical passive intelligence is not live verification. Windows/Ubuntu CI, packaged ZIP and checksums do not establish real Desktop/FOFA credentials or production gateway acceptance.

---

# 1.1.92-wxcvm.23

## 中文

本版将 .22 之后完成的两项**接手版上游选择性吸收**合并发行：人工资产批量登记、Nuclei 本地模板索引显式刷新。其余提示词、Provider 请求和已保存的用户配置保持原样；历史 .22 标签及资产不覆盖。

- **人工资产批量登记**（[#493](https://github.com/wxcvm/dsh-purge/pull/493)）：新增 `redteam_asset_batch`，允许一次预览/提交最多 500 条已有 IPv4 资产记录；默认 dry-run，仅 `commit:true` 使用既有 `importBundle` 事务和幂等 upsert。逐条返回拒绝原因、写入资产 ID，拒绝超出已登记 scope 的记录；未登记 scope 的实际提交须再明确 `confirm:true`。不会扫描目标、创建漏洞结论或自动记分。扫描文件仍走既有 `redteam_ingest`，不重复开发解析器。
- **Nuclei 本地模板索引刷新**（[#494](https://github.com/wxcvm/dsh-purge/pull/494)）：已有 `redteam_poc_search` 增加可选 `refresh_index:true`。手动更新深层 YAML 后可强制重建既有索引，避免模板根目录 `mtime` 未变化时最多 7 天的旧缓存。默认仍使用原缓存；此参数不会下载安装模板、后台联网或执行扫描。Windows/Ubuntu 有针对性回归，测试临时模板目录与预装工具隔离。
- **去重和上游取舍**：未照搬上游自动 Nuclei/KEV 启动下载、任意目标 SOCKS5 批量探测、批量评估/漏洞直接写库和未证实的审批/模型指令优先级调整。完整裁定与未完成的真实宿主验收继续由 #347/#351 管理。

**验收边界**：Windows/Ubuntu CI、正式 ZIP 和 SHA256SUMS 只能证明发行候选及构建正常。用户 Windows Harness Desktop 0.2.2-rc.5 的安装、退出/重启加载、新工具展示与真实 Provider 最终请求，仍须按 #336/#340/#341/#343 实机验收。此版不声称完成全部上游/ARTEX 联动。

## English

Version .23 selectively adds manual multi-asset registration (#493) and an explicit offline rebuild of the existing local Nuclei template-search index (#494). Batch ingestion defaults to preview, requires explicit `commit:true` for existing SQLite upsert, returns per-item rejects/asset IDs, and does not scan or confirm findings. `redteam_poc_search(refresh_index:true)` rebuilds the cached YAML search metadata after manually updated nested templates without downloading anything. Existing prompts, provider behavior, runtime credentials and .22 assets remain untouched. Windows/Ubuntu CI and release artifacts do not establish successful live Windows Desktop installation or Provider delivery.

---
# 1.1.92-wxcvm.22

## 中文

本次是在已发布、不可覆盖的 .21 之上，交付**更新中断恢复修复**和**CISA KEV 公告参考查询**，并让后续 Release 在 GitHub 托管 Ubuntu Runner 上运行。不改动 .21 的统一提示词管理、HTTP 观察页、授权或真实模型通信。

- **更新失败回退**（[#486](https://github.com/wxcvm/dsh-purge/pull/486)）：更新事务已经会复制 `third_party` 目录；恢复日志白名单现在也识别同一个目录，在中途中断时恢复已有 NOTICE、移除新创建但未完成的目录，保留用户配置。Windows/Ubuntu 相关测试通过；本修复在 .21 之后合并，因此 .21 ZIP 不含此修复。
- **CISA KEV 公告层**（[#491](https://github.com/wxcvm/dsh-purge/pull/491)）：新增 `redteam_kev(action=status|lookup|refresh)`，本地缓存和精确 CVE 命中查询完全离线；只有明确调用 refresh 时才请求 CISA 官方 JSON，异常时保留旧缓存。缺库 `known_exploited=null` 与未收录 `false` 不混同。被 KEV 收录不表示特定资产确实存在或已验证漏洞，不自动改分、不扫描、不自动下载模板。
- **发布 Runner 独立于本机 WSL**（[#490](https://github.com/wxcvm/dsh-purge/pull/490)）：Release 工作流改在 GitHub 托管 Ubuntu 上执行，保留已有固定分支/当前主线 SHA、标签、不可覆盖资产与 ZIP/校验和合约。插件运行时和 Desktop 仍由原宿主决定。
- **向后兼容**：.21 的提示词页面、离线 HTTP 403→200 展示实验均保持不变；不调整用户已保存配置、不新增默认联网定时任务或付费依赖。

**验收边界**：候选提交须通过 Windows/Ubuntu API 合约、UI/打包与独立干净安装检查，Release 需核对标签、ZIP、SHA256SUMS、工作流。真实 Windows Harness Desktop 中的 .22 安装、退出重启、KEV 工具可见性、Prompt 最终 Provider 请求与 ARTEX 联动仍须人工实机验收；CI 和公开 Release 不能代替这些证据。任务继续跟踪 #336/#337/#340/#341/#343/#347/#351。

## English

Version .22 builds on immutable .21 with recovery of the shipped `third_party` notices directory after interrupted updates (#486), opt-in CISA KEV cached reference status and exact CVE lookup (#491), and a release workflow moved to GitHub-hosted Ubuntu (#490). KEV status/lookup are offline; only an explicit refresh downloads the public feed. Missing cache is not reported as a negative finding, and inclusion does not establish an affected asset. No changes to the default prompts, provider permissions, wire HTTP responses or local user configuration. Windows/Ubuntu CI and release assets are not a substitute for real Desktop installation or Provider delivery checks.

---

# 1.1.92-wxcvm.21

## 中文

本次发行重点是让用户可直接试用**统一提示词工作区**与**HTTP 403 观察页**，不改变模型请求授权、上游拒绝或原有用户保存的配置。该版本在已发布 .20 的基础上，整合 [#487](https://github.com/wxcvm/dsh-purge/pull/487) 与 [#488](https://github.com/wxcvm/dsh-purge/pull/488)；旧 .20 等标签、ZIP 和校验文件保持不变。

- **提示词管理统一单页**（#487）：在清洗台同一「提示词管理」页查看 GPT、Claude、Gemini、GLM 四家真实内置适配段（只读）；支持分别建立默认停用、未保存的模型专属局部规则，保留实际模型 ID 白名单与会话/Agent 约束。接手版副方案可查看资源状态并独立保存开关，不覆盖未保存的普通路由或既有正文。红队主提示词编辑器同页展开，继续使用原有保存/恢复接口。
- **HTTP 状态观察**（#488）：新增「清洗台 → 诊断中心 → HTTP 响应观察」，复用只读运行记录，仅观察 Host 已提供的错误元数据、`CONTENT_REFUSED` 与近期 HTTP 403。未知 HTTP 状态明确标为未观测，Host 记录不等于抓到上游原始 HTTP 包。
- **403 → 200 离线对照**（#488）：页面内模拟展示 HTTP 状态变为 200，保留原始 403、原错误码和错误终态，说明数字变成 200 并不能使服务商接受请求。**不会修改真实 Provider 响应、鉴权、Origin、内容安全或错误正文；不会偷偷重试请求。**
- **回归与隐私**：增加模拟状态映射、缺失状态、诊断焦点、主副方案独立保存和模型规则草稿测试；页面不显示 HTTP URL、敏感 Header、Cookie、Token、Prompt 与原始响应正文。运行记录仅限内存窗口，页面离开/隐藏停止刷新。

**验收边界**：Windows/Ubuntu 的 UI/打包与官方 rc.5/rc.3 隔离宿主合约仅证明源码和发行物可构建。仍须在实际 Windows Harness Desktop 下载 .21、核对 ZIP、退出重开与加载版本，再检查三个新入口及真实 Provider 请求。真实 Wire 403 是否到达 Host 仍依赖对应适配器的状态透传，不能从“未观测”推断成功。任务继续跟踪 #336/#340/#341/#343。此版本不承诺解除 Daybreak 或任何服务商权限限制。

## English

Version .21 ships the unified prompt-management page (#487) and a new read-only HTTP response observation page (#488). The prompt workspace displays actual built-in GPT/Claude/Gemini/GLM overlays, creates disabled and unsaved model-scoped drafts, exposes independent backup-source controls, and unfolds the original red-team editor in place. The new diagnostic page summarizes Host-observed status and `CONTENT_REFUSED`, with an **offline display-only 403→200 experiment** that retains the true 403 and its failure semantics. It does not change upstream responses, authentication, safety controls or error payloads. Pinned Windows/Ubuntu CI and packaging checks are not a substitute for a real Desktop installation, runtime load, or Provider wire delivery. Earlier tags and assets remain immutable.

---

# 1.1.92-wxcvm.20

## 中文

此版本集中交付 **.19 正式包尚未包含** 的 Harness Desktop `0.2.2-rc.5` 兼容修复及其后已合并改动。发布时以本次独立标签、Release ZIP 和 SHA256SUMS.txt 为准；旧版资产和标签不覆盖。

- **rc.5 Desktop 本机接口恢复**（#470、#479）：兼容官方 rc.5 主进程转发的、绑定当前 Host 的 `dsh-auth-*` Cookie，保留新版 Desktop 会话路径以及跨来源/远端请求的既有限制；诊断会区分“同为 .19 但安装代码早于修复”的情况。解决已定位的 `cross-origin request rejected` 源码兼容根因，**真实用户 Desktop 是否已恢复仍需安装此版后验证**。
- **rc.5 客户端入口**（#482）：移除不存在的旧客户端依赖 `dsh-client-runtime`、`dsh-client-ui-slots`，保留本插件实际使用的 `uiConversation`，增加客户端注入清单回归。Windows/Ubuntu CI 通过不等于用户已运行的桌面进程加载了本次代码。
- **提示词和页面交互**（#480、#481）：修复工作台首次列表读取失败时的错误空状态、刷新后未选项目与概览回报入口异常；在现有提示词管理页显示主/备来源只读状态，保存普通路由仅发送修改过的字段、失败时保留草稿。不改变既有用户提示词正文和实际权限。
- **知识与技能来源**（#471–#475）：显示技能来源、修订和许可，随安装包保留上游 LICENSE/NOTICE 和来源映射；选择性增加已登记的授权审查技能，修复分来源知识检索分页。外部 NetSpy 为可选依赖，不声称随包安装，也不自动联网执行。
- **作战台与 Agent**（#476–#478、#483）：新增按演练隔离的清理登记台账、仅存脱敏元数据的数据存在性证明；官方 Team 任务结束通过隔离夹具核验；修复持久任务审核草稿跨 run/attempt 错带的问题。登记工具本身不删除真实资源，测试不等于实际 Provider 或远程靶标验收。

**验收范围**：本次候选需以同一提交完成 Windows/Ubuntu CI、官方 rc.5/rc.3 隔离宿主合约、npm/Git ZIP 制品和发行包核验。Windows 11 当前 Harness Desktop 的实际安装、重启加载、首次访问与提示词设置保存、Provider 请求交付、回退、ARTEX 双端联动依旧分别追踪 #336/#337/#338/#340/#341/#343；**不得把 CI 绿灯当作这些实机项目已通过**。

## English

Version .20 delivers rc.5 compatibility changes missing from the immutable .19 release: the authority-bound legacy Desktop forwarding cookie (#470), inspection of stale installed bridge bytes (#479), and removal of retired client boot dependencies while preserving the conversation service (#482). It also brings workbench error-state repairs (#480), visible main/backup prompt source with sparse route saves (#481), source/license provenance and curated skills (#471–#475), per-engagement cleanup and redacted data-proof ledgers (#476–#478), stock keyless Team run checks (#477), and exact-attempt review draft handling (#483). No published older archive is replaced. Official pinned CI and packaging checks do not establish a successful live Windows Desktop upgrade, remote Provider delivery, or ARTEX pairing; those remain separate acceptance tasks.

---

# 1.1.92-wxcvm.19

## 中文

本次 `.19` 正式版本整合 `.18` 固定标签 `0bd3a58` 之后的主线改动。独立发布标签、实际 ZIP 与 SHA-256 以本次 GitHub Release 资产为准；`.18` 及更早标签和资产保持不变。

- **提示词与工作区保存**：保护普通全局/局部提示词的编辑草稿、保存冲突和文件写入失败路径；完善实际组装时的当轮请求归属和工作区 UI，避免编辑界面“保存成功”与磁盘状态不一致（#433、#442–#445 等）。
- **Agent 与运行时观测**：扩充 Super Agent 持久任务、人工审核和来源区分；修复 Agent 替换后迟到持久流事件归属，明确“观测到”与“真实 Provider 投递成功”的区别（#429–#430、#446）。
- **安全与隐私**：收紧本机 API 的跨站写入边界与 opaque Origin 检查（#447）；隔离公共上游 Git 读取时的私有凭据与配置，保留显式代理（#448）；共享报告遮蔽私钥、passphrase 以及 YAML 多行敏感值（#449、#450）。这属于定向缺口修复，不代表全部敏感信息已自动脱敏，分享前仍须人工检查。
- **兼容、更新与交付验证**：核实 Windows Desktop 插件安装、链接目录与构建字节的只读证据；改进 release/npm 双归档对账、干净 `DSH_HOME` 安装和回退隔离测试。CI、宿主只读检测、真实加载与实际模型输出仍是不同的验收等级。
- **ARTEX 与其他 UI**：手动审查按明确来源隔离、保存冲突时保留草稿；进一步调整清洗台窗口布局、状态提示与相关管理页面，不把外部系统的状态误认成 Purge 自身确认的结果。

- **Super Agent 本地预览与交付**：普通文档任务支持两项独立检查、依赖汇总、人工要求补充/确认、中断后人工恢复、精确提交的公开 GitHub 检查证据及可核对 SHA-256 的 ARTEX Markdown 手动交接；旧任务列表可翻阅超过 30 条记录（#459–#465、#467）。这是独立 Windows 本地预览，不是正式 Desktop 自动执行器，也未自动同步 ARTEX。
- **官方 Agent Teams 运行基线**：在隔离官方 Harness `0.2.2-rc.5` 的固定无密钥夹具中确认真实 Team 会话、任务依赖顺序和队友消息（#466）。该基线未调用真实 Provider，也不证明 Purge 已在现用 Desktop 加载。
- **版本与发布安全**：版本中心明确区分主线候选、正式 Release、磁盘安装和已加载后端（#458）；正式与历史恢复发布工作流禁止覆盖现有 ZIP / SHA256 资产（#452、#453），本机桥接来源仅接受明确支持的 Desktop 来源（#454），可选 Windows 制品上传故障独立警告、不再误伤编译或 API 测试门槛（#455）；个人知识库增加预览和来源核对（#456）。

**已知尚未完成的实机验收**：Windows 11 Harness Desktop 原位升级、重启加载、实际提示词配置开关与回退；真实 Provider 请求送达，以及 ARTEX 双端登录态联动。Windows/Ubuntu CI 和构建包核对不等于这些实机测试；继续追踪 #336、#337、#338、#339、#340、#343。请从本次 Release 下载 ZIP 并核对随附的 SHA256SUMS.txt，不沿用候选包摘要。

## English

Release notes for changes since the immutable `.18` release: safer ordinary prompt save and draft conflict handling, Super Agent work/review improvements, late-stream observation reconciliation, local browser-origin checks, isolated public-upstream Git credentials, private-key and YAML multiline masking in opt-in shareable reports, and improved read-only package/Desktop evidence. The standalone Windows Super Agent document preview now supports independent checks, manual review/recovery, SHA-bound public GitHub check evidence, deterministic Markdown handoff to ARTEX and task pagination (#459–#465, #467); the official Agent Teams runtime was exercised with an isolated keyless fixture (#466), not a real Provider. Version identity and immutable Release/recovery asset protections were strengthened (#452–#455, #458), and personal knowledge import preview was added (#456). Windows Desktop upgrade/restart/rollback, actual Provider delivery, and ARTEX end-to-end pairing remain unverified and are not implied by CI. Download and verify this release's ZIP and SHA256SUMS.txt; previously published tags and assets remain untouched.

---

# 1.1.92-wxcvm.18

## 中文

本次版本将 .17 之后已经整合至主线的改动集中交付。发布范围以对应标签的源码提交为准，不修改 .17 及之前的 Release/标签/资产。

- **提示词与模型兼容**：新增默认关闭、可切换的上游 dsh-purge-safe v2 提示词备用方案，并修复切换后的原生 persona 恢复（#382、#383）；加强官方 Harness rc.5 / rc.3 宿主契约、真实请求冻结边界和 Windows PowerShell 工具运行测试（#376、#386、#390）。测试覆盖宿主组装与工具边界，不等于远端 Provider 已实际接收或模型不再拒答。
- **拒答与流式观测**：建立带引用归因、尾部判定与真正限制豁免的拒答判定表和基线（#381）；增加受限预算下的空心停止恢复、推理趋势观察、上游适配画像及日志指标。这些用于可观测与受控恢复，不承诺消除模型安全策略。
- **红队 Agent 协同**：接入官方 Agent Teams 的红队根会话模式；以既有 engagement SQLite 持久化结构化子智能体汇报、关注队列与精确 ID 确认，兼容同名上游表并校验存储内容（#384、#385）。
- **本地知识、探针与任务质量**：引入保守的 AboutSecurity 受影响版本范围、离线漏洞历史辅助优先级、独立本地 PoC 链接索引（#387、#391、#392）；补充手动探针运行与只读候选清单（#397、#398），不自动执行候选；加入可选的真实任务质量记录及继续能力（#388）。
- **清洗台 / 工作区 UI**：修正「未执行」进度展示，恢复更有意义的操作进度（#377）；修复工作区原生规则取消勾选后仍进入组装的路径，提供模型、Provider、会话与 Agent 的本地快捷选择，并修整右侧留白（#400）；恢复隐私状态快捷入口（#401）。
- **维护与发布**：拆分字节等价的补丁定义模块（#394），整合上游跟踪与 Codex 执行指引，新增回归测试。Windows 与 Linux 的主线兼容性 CI 已在提交 d93d7203 上通过；本次发布提交还需独立通过版本变更后的 CI 和发布工作流。

**验收边界 / 已知待办**：Windows Desktop 真机安装、升级/回退与重启加载、实际 Provider HTTP 投递、跨页面配置持久化、作战台完整接口与真实 ARTEX 联动仍未凭本次 CI 全部证实，继续跟踪 #336、#337、#339、#341、#343、#361。请勿将自动化测试、界面勾选或本地目录存在误判为这些实机功能已验收。

## English

Consolidated release of post-.17 master changes: opt-in successor-upstream prompt backup with native persona restoration; rc.5/rc.3 host contract and Windows pwsh tests; refusal decision tables and bounded observation/recovery; official red-team Agent Teams plus durable exact-ID handoff attention; conservative offline CVE version ranges, local PoC link index, review-only probe candidates and optional task-quality capture; improved operation progress, workspace-rule opt-out behavior, local target pickers and privacy navigation. Existing published tags/assets remain unchanged.

The Windows/Linux source and host-contract CI is **not** a substitute for real Windows Desktop installation/update/rollback, Provider HTTP delivery, end-to-end UI persistence or ARTEX acceptance. Those remain tracked in the existing issues.

---

# 1.1.92-wxcvm.17

## 中文

本次在 .16 基础上合入已经完成源码与 Windows/Ubuntu CI 验证的提示词组装、错误分类、社区技能和界面改进，不覆盖任何已发布版本的标签或资产。

- **多模型提示词作用域一致性（#369、#372）**：整合三条注入路径的路由开关及组装证据；修复关闭 `modelAdaptive` 后仍向普通或红队规则追加模型家族专用段的问题。关闭时保留已命中的规则正文，开启后按实际模型选择适配；旧低层 API 的省略参数语义保持兼容。
- **上游拒答的诊断与重试（#370、#371）**：正确识别 Harness `CONTENT_REFUSED`，不再误归类为普通 Provider 故障，也不对明确拒答触发自动重试或自动续接。普通的超时、网络错误及其他既有技术故障恢复行为保持原状。
- **提示词管理界面（#373）**：保留三个路由开关，增加全局/局部提示词高级名单的通配符说明、黑白名单优先级说明及紧凑输入布局；没有回灌冲突的旧 `client.js`。
- **社区技能与统一资料分页（#374）**：合并 Yaklang 两套社区技能索引及手动安装、更新、卸载管理；技能目录与统一知识库能够显示来源、浏览分页和读取详情，不自动拉取第三方技能或改变既有技能源。
- **宿主边界测试（#369）**：Windows/Ubuntu CI 已通过官方 Cordis 组装、`renderPrompt` 和 `dsh-llm createSystemMessage` 结构验证，并确认生成客户端一致性。

**尚未由 CI 证明**：真实 Windows Desktop 的安装、切模型／预设、重启后技能管理，以及真实 Provider HTTP 请求投递和拒答来源。系统消息构造成功不代表远端已收到，也不代表模型自身的拒答被消除。后续实机验收继续记录在现有 Issues。

## English

Version .17 incorporates verified source/CI changes since .16: prompt route switch consistency and opt-in model-family adaptation (#369/#372); recognition of upstream `CONTENT_REFUSED` without inappropriate automatic retries (#370/#371); compact advanced allow/deny editor guidance preserving the new routing switches (#373); and manually managed community skill packs plus paginated knowledge browsing (#374). Official Cordis assembly, prompt rendering, and neutral LLM system-message construction passed Windows and Ubuntu CI. Provider HTTP delivery, real Windows Desktop interactions, external skill installation and restart behavior are not yet evidenced by CI.

---

# 1.1.92-wxcvm.16

## 中文

本次在 .15 基础上修复「规则与技能」的工作区规则生效链路并增强诊断；旧版标签和发布资产不变。

- **普通 Agent 也能使用所选工作区规则**：修复旧组装链路对非红队模式过早返回的问题，统一处理标准/极简等普通提示词与本地工作区规则。
- **项目独立配置**：勾选文件、注入方式及逐文件适用范围按项目根目录分别保存；原全局选择仍可读取和保留。
- **明确的组合模式**：默认仍是「空位兜底」，可为单个项目切换「与全局／局部提示词组合」。重复正文及宿主已包含的原生正文不重复注入，保留既有文件总量约束与原「工作区策略」设置。
- **逐文件适用范围**：模型与 Provider 独立白/黑名单（支持通配符）、Agent 预设勾选及自定义预设开关。未设置时不额外限制，无法观测实际模型/厂商时不假装命中。
- **真实状态而非勾选即成功**：显示最近一次实际服务端组装所记录的文件纳入/排除原因、时间与预设，不保存文件正文；组装结果不代表模型最终遵循。
- **Skill 状态辨别**：区分本地文件格式有效、宿主登记未知与实际调用未知，不用文件存在推断成功。
- **验收边界**：Windows/Ubuntu 自动化测试包含项目隔离、多文件组合、作用域匹配和普通模式实际组装。真实 Harness Desktop 的 cwd、模型路由和系统提示词最终效果仍需独立实机验证。

## English

Fixes workspace instruction routing in ordinary Agent modes, adds opt-in prompt composition while preserving the legacy fallback default, per-project selections, per-file model/provider allow/deny and Agent-preset scoping, deduplication, and observed assembly diagnostics. Skill file validity is no longer confused with host registration or successful invocation. CI does not replace real Desktop acceptance.

---

# 1.1.92-wxcvm.15

## 中文

此版本基于 .14，交付已合并的提示词分类界面修正（PR #365），不覆盖旧版本。

- **分类与默认入口**：清洗台提示词管理默认进入「通用与局部提示词」，保留新版全局/局部编辑、模型/厂商/会话/Agent 预设的独立开关与黑白名单。
- **红队单独展示**：原 `prompt-inject.md` 编辑界面归类为「红队专用提示词」，不再作为默认页面。
- **行为不变**：未改提示词正文、既有保存数据、规则路由、Hooks 和注入行为；此次不声称修复模型自身拒答。
- **验收边界**：PR #365 的 Windows/Ubuntu CI 已通过。发布包、SHA256 与 Windows Harness Desktop 实机安装交互仍需独立核对。

## English

UI-only prompt classification update (#365): general/local rules open by default, while `prompt-inject.md` is labeled Redteam-only. Existing per-rule model/provider/session/Agent preset switches and allow/deny lists remain. No saved prompt body, runtime routing, Hooks, or injection behavior was modified. Automated tests do not establish real Desktop acceptance.

---
# 1.1.92-wxcvm.14

## 中文

本次在 .13 基础上改进提示词管理的可用性与 Agent 预设选择，保持旧版本 Release 不变。

- **直观双栏布局**：左侧直接编辑普通全局提示词，右侧展示局部规则清单和选中规则正文；新建规则无需预先设置 ID。常用开关放在正文下方，关键词/模型、厂商黑白名单及会话专属操作默认折叠，避免表单堆叠。
- **按 Agent 预设启停**：每份提示词独立控制标准、PTC、极简、创造（Cordis）、红队五类模式，并有独立「未列出的预设也注入」开关；已显式关闭的模式不受兜底开关影响。身份未知时不假装匹配。
- **红队独立管理**：继续保留旧版 `prompt-inject.md` 作为红队专用正文，普通全局/局部提示词只有明确启用红队预设才作为额外正文加入；保留旧会话手动锁定语义。
- **测试确定性**：环境发现测试显式隔离 Runner 本地 Kali SSH 配置，避免用户已配置的 SSH 环境影响模拟清单测试；不修改实际的 WSL、Docker、ARTEX 发现逻辑。
- **验收边界**：Windows/Ubuntu CI 及发布打包只验证自动化范围，真实 Windows Harness Desktop 的模型/厂商身份、Agent 预设实时切换、最终提示词组装与交互仍需要独立实机核对。

## English

Redesigns prompt management into an always-visible global editor and compact local rule cards, with per-rule Standard, PTC, Minimal, Creator/Cordis, and Redteam preset switches, plus a separate unlisted-presets fallback. Advanced rule scopes remain collapsible. Redteam's original `prompt-inject.md` is preserved, with ordinary prompts joining Redteam only by explicit opt-in. Environment discovery tests isolate host-specific Kali SSH settings without changing runtime discovery behavior. CI success does not establish physical Desktop acceptance.

---

# 1.1.92-wxcvm.13

## 中文

本次独立版本在 .12 基础上交付 Issue #340 的提示词规则改进；不移动或覆盖 .12 及更早标签和资产。

- **通用全局与红队分离**：新增独立、默认关闭的全局提示词，沿用旧红队专属 prompt-inject.md，不会把红队内容自动注入普通会话；两者各自启停。
- **局部规则**：新建按钮直接打开编辑草稿（无需预先填写 ID），可创建任意数量的局部正文与独立开关；本地保存后生效。适用的全局+局部规则按稳定优先级合并至单一 Purge section，不重写宿主原生提示词、工具与上下文。
- **每条单独名单**：白名单、黑名单独立启停，模型、Provider 厂商、会话 ID、Agent 预设均可匹配；黑名单优先。支持精确 ID 与星号通配符；缺失的真实模型身份不宣称匹配。
- **会话与预览**：旧锁定行为保持兼容，新增单条会话暂停/恢复；预览展示命中及排除原因，不调用模型。
- **修复与验证**：避免把正文为空的规则误显示为已注入；补充持久化、宿主回调、作用域及 UI 交互测试。Windows + Ubuntu 自动化检查通过后才合并发布。真实 Desktop 的模型/厂商元数据、提示词 API 404 根因、安装升级和最终系统提示词装配仍需单独实机确认。

## English

Adds independently controlled ordinary global and local prompt rules while keeping the legacy redteam prompt separate. Per-rule allow/deny lists target models, providers, sessions and agent presets; matching rules combine in one Purge section. A new-rule button opens an editable local draft before saving. Per-session rule pause, explicit route preview and regression tests are included. Current CI does not establish real Desktop installation or runtime model metadata coverage.

---

# 1.1.92-wxcvm.12

## 中文

本次在已发布 .11 基础上整合清洗台导航与诊断修复。使用独立 .12 标签与安装包，不覆盖 .11 标签及资产。

- **提示词与诊断**：合并 #353 的一级入口与子页签设计、提示词 API 404 说明，以及提交 791478b 的版本状态总览、默认折叠运行记录、错误细分和页面切换状态保留。
- **加载状态与隐私**：分开显示磁盘插件、已加载后端、前端构建；断连或未重启时不再错误显示运行状态已核验；隐私设置未知时默认遮蔽会话标识和本地导入报告。
- **配置保全**：原平台配置无法解析时拒绝覆盖，不回显原始解析内容。
- **沙箱兼容**：保留已合并 #354 的 #13/#94 补丁：同级/非扩权请求无需额外审批，允许空 justification；实际已安装 Harness 是否打补丁仍需确认。
- **验收范围**：合并后的自动化 CI、发布包资产和 Windows Desktop/Web 安装、重启、提示词 API、模型调用须分别核验。模拟测试通过不等于真实宿主通过。

## English

Integrates #353 and commit 791478b on top of .11, preserving #354. Unifies prompt and diagnostics navigation; adds a runtime overview, collapsible observations, separated API failures, preserved editor/filter state, and safe handling of unreadable platform configuration. The previous .11 release remains unchanged. GitHub CI, release artifact availability and real Desktop/Web acceptance are tracked separately.

---

# 1.1.92-wxcvm.11

## 中文

本次版本基于已发布的 1.1.92-wxcvm.10，合并 Purge PR #330 的提示词规则路由、清洗台管理与来源诊断。保持原 .10 Git 标签与已发布资产不可变；.11 使用独立标签与安装包。

- **提示词库与任务路由**：新增可编辑的并列提示词、关键词/排除词及优先级匹配、会话手动锁定；红队预设沿用原 prompt-inject.md；普通模式无匹配时保留宿主原生装配。
- **会话和宿主兼容**：子代理默认继承父会话提示词，显式锁定可覆盖；只替换 Purge 自身的注入段，保留宿主工具/身份/上下文。
- **清洗台诊断**：区分结构化策略错误、Provider 失败、明确文本拒答与不完整流；增加只读任务类型/能力建议，不自动调用工具。
- **验证状态**：PR #330 最新提交 `076f47f` 的 Windows 与 Ubuntu CI 通过。合并后的 master 集成 CI、真实 Windows Desktop 页面点击/即时模式切换/子代理实际运行及 .11 安装升级需另行核验。本文不把 CI 当作实机验收。

## English

This release follows the immutable .10 publication and includes merged PR #330: editable rule-based prompt profiles, per-session locks, source-aware response diagnostics, and advisory-only task dispatch. The red-team preset still uses the existing prompt-inject.md; unmatched standard tasks keep native Harness assembly. The PR head passed Windows and Ubuntu CI; real Desktop acceptance and final .11 release/install checks remain independent.

---

# 1.1.92-wxcvm.10

## 中文

本次 .10 正式版候选整合 master 中已合并、已通过相应 Windows + Ubuntu 兼容性 PR CI 的清洗、运行时、Agent、知识库与 ARTEX 改进。已有 .9 Git 标签固定在较早提交，不能用于打包这些新改动；因此改用新的 .10 版本，不移动原有标签。最终 master 联合验收、非发布式打包预演和 Desktop 实机验收仍需单独确认。

- **清洗与响应判定**：减少引用内容造成的拒答误判，保留明确的授权范围与权限拒绝、安全边界；普通任务指导按任务需要调整，并减少无效的中性重复检查。此项改善判定精度，不承诺绕过模型自身的安全策略。
- **Provider 与流式运行时**：区分最终响应与失败的流式尝试；保留宿主请求决策和 Provider 自身重试语义，识别永久性失败，取消过期重试，并改进原生工具结果、任务上下文和 token 预算的证据归因；清理陈旧后续请求并遮蔽运行诊断中的敏感内容。
- **Agent 协作与长对话连续性**：支持按依赖关系组织独立只读审查批次，保留任务优先级和顺序，并按可用执行槽位调度；补入 #317 的显式任务连续性、子 Agent 分范围预留、有限交接证据及既有 Agent 页状态显示；不将该能力扩大为活动攻击任务的自动并发调度。
- **富江知识库与技能索引**：整合 167 篇原始资料（105 条组件/CVE、59 条业务安全控制、3 条方法论）与 9 份分类入口；区分来源资料与厂商核对公告（#318），统一 CVE 编号书写和联合检索（#319），修复一条漏洞记录含多个 CVE 的任务上下文关联（#320），避免将四段构建版本截短后误判适用性（#321）。匹配结果仍不等于目标漏洞已验证。
- **ARTEX 与预设修复**：报告审查区分原生分诊状态与报告证据可用性，不把外部状态误写为 DSH 独立确认；修复红队预设 YAML persona 前缀缩进，确保角色与操作章节保留在预期提示词块中。
- **Purge × ARTEX 联动**：Purge 工作台新增直达 ARTEX「资产同步 → Purge 情报」的本机入口（#326），同时保留原首页入口；保存、解除或刷新独立情报配对后清除旧公司概览，避免误显示历史任务和报告（#327）。与 ARTEX `v0.6.0` 的公司预选、可读发现计数和深链接功能（#156、#160）配套；安装器、宿主权限和 Windows 双端实机验收仍分别进行，不把 CI 通过写成已发布或已实测。
- **离线质量评估**：整合离线 Agent 推理基线和虚构记录审查评估工具，用于回归与证据质量分析；这些数据不代表真实目标测试结果，也不构成对实战得分或模型能力的保证。

主要整合：#278–#281、#283–#290、#296–#297、#282、#295，以及 #317–#321 中已合并的专项改动。此前 .8 的 ARTEX 宿主注入与会话靶标绑定修复保持不变。

## English

- Refines cleaning guidance and refusal classification while preserving explicit scope, permission and safety boundaries.
- Improves provider/stream evidence attribution, retry and cancellation handling, task-context correlation, and privacy-safe runtime diagnostics.
- Adds dependency-aware batches for independent read-only reviews; #317 improves long-session task continuity, subagent reservations, bounded handoff evidence and agent status.
- Integrates 167 Fujiang source articles (105 component/CVE references, 59 business-security controls and 3 methodology entries) plus 9 category guides. #318–#321 add advisory links, normalized and multi-CVE lookup, task-context mapping and safer four-part version handling; results remain unverified against live targets.
- Distinguishes ARTEX report availability from native triage status and fixes redteam persona-prefix YAML indentation.
- Coordinates with ARTEX v0.6.0: adds a direct Purge intelligence page link and clears stale company overview after local pairing changes (#326, #327; ARTEX #156, #160). Both applications remain independently installed, and real Windows cross-app acceptance is pending.
- Adds offline quality and evidence-review regression suites; synthetic results are not claims about live-target performance.

Existing .8 and .9 tags remain unchanged. The .9 tag points to an older source revision, so the next release candidate uses the new version .10. Real Windows Desktop acceptance remains a separate step and is not implied by CI.

---

## 历史发布说明：1.1.92-wxcvm.8


### 中文

本补丁修复 .7 正式版在真实 Harness Desktop 的两个问题：ARTEX 本机联动出现 `cannot get property "redteam" without inject`（#274），以及聊天输入框缺少靶标选择指令（#275）。

- ARTEX 状态接口通过独立的 Cordis 注入作用域取得 Purge 数据服务，保留实际配置的数据根目录。
- 数据服务未就绪时返回明确的 503 提示；服务恢复或重载后重新检测即可。主插件及其它 Web 路由不增加硬依赖。
- 新增严格注入代理、服务生命周期及自定义目录回归测试。
- 恢复原生 `/bind` 靶标选择与绑定、解除绑定、当前对话隔离及显式绑定持久化；复用同一份本地绑定记录（#275）。
- 不修改 ARTEX 公司 ID、令牌、项目数据或外部连接配置。真实 Desktop 复验仍需在安装补丁后进行。

### English

- Fixes the ARTEX local-status endpoint on strict Cordis hosts by declaring the store dependency in its own lifecycle scope (#274).
- Uses the actual store root, reports temporary service unavailability clearly, and handles service reload without changing unrelated routes.
- Restores the native `/bind` target picker, per-session binding/unbinding and persisted explicit bindings (#275).
- Adds regression coverage for strict injection, custom roots and service lifecycle. Real Desktop acceptance remains to be verified.

The .7 release remains immutable. See [update recovery](docs/UPDATE_RECOVERY.zh-CN.md) for authorized update and recovery instructions.

---

## Historical notes: 1.1.92-wxcvm.7

## 中文

本次正式版候选整合 master 已合并的维护与工作台改进，延续私有仓库交付。不是将旧 beta 分支整体覆盖到 master。

- 清洗台：运行观测对账、Provider/模型证据、离线任务质量报告；观测不等于模型或宿主协议完整兼容（#264、#266）。
- 作战台：统一技能/知识资源导航、内置离线参考知识及来源区分、ARTEX 知识联动（#262）。
- 智能隐私中心：本机隐私诊断与配置管理（#263）；不代表匿名或公网可达性。
- 任务协调：修复并发预留幂等性、容量统计和分页参数错误（#265）。
- 维护中心：恢复修复中心、桌面运行健康检查与正式版打包分类（#267）。
- 私有更新：支持本机 Git 凭据或进程环境凭据、代理感知下载、进度、安装来源迁移、中断恢复与重启后版本核验（#268）。凭据不应写入安装包或配置文件。恢复操作须按实际宿主和安装方式执行，参见 docs/UPDATE_RECOVERY.zh-CN.md。
- 环境中心：修复配置工具路径指向目录时的误识别，保留原路径以便纠正（#270）。
- 平台管理及 ARTEX：保存失败时保留未提交的勾选；检测失败清除旧在线状态，忽略过期响应（#271）。
- 工作台：统一全窗口视口、Windows 标题栏点击区域，返回会话失败保留页面，渲染异常提供重试（#272）。
- CI：现有 Windows + WSL 自托管兼容性工作流保留。#267、#268、#270、#271、#272 的 PR CI 已通过；本候选最终提交的 CI、发布资产、真实 Windows Desktop/Web 安装升级和界面验收须独立核验。

私有仓库的匿名 codeload 地址并不可用。通过有仓库权限的 GitHub 会话获取发布资产；本地更新使用已支持的授权凭据与对应安装路径。正式发布后以 GitHub Release、对应标签和实际下载资产为准。

## English

- Consolidates the merged master maintenance and workspace changes, including unified skills/knowledge, local privacy diagnostics, read-only runtime observations and offline quality reporting, task coordination, repair center, and authenticated private repository update/recovery.
- Fixes configured tool paths that point to directories (#270), retains unsaved platform choices and clears stale ARTEX connectivity (#271), and restores viewport, caption hit testing and recoverable workspace navigation (#272).
- The existing Windows + WSL self-hosted compatibility workflow remains in use. PR checks for #267, #268, #270, #271 and #272 passed; candidate-specific CI, actual release assets, and real Desktop/Web acceptance must be verified separately.
- Access the private release using an authorized GitHub account. Anonymous archive URLs are not supported. See docs/UPDATE_RECOVERY.zh-CN.md for update recovery.

---

## Historical notes: 1.1.92-wxcvm.6


## 中文

### 最终联合候选：清洗台、测绘、环境和 Agent（#135、#155、#159、#160、#164、#167、#168、#170）

- **清洗台**：六页原生维护工作区、补丁搜索与诊断、备份来源与逐文件哈希核对、宿主更新前后与实际启动指纹、客户端构建标识。历史备份来源未知时明确标注；未提供自动回滚。
- **Agent**：生命周期与并发预留回收、真实运行容量统计、每 5 秒状态刷新；宿主事件匹配仍受原生事件信息限制。
- **网络与隐私**：本地网络快照基线比较、聚合诊断 JSON 导出、只读存储 ACL 审计；ARTEX 隐私概览为可选本机联动，不代表匿名或外部可达性。
- **测绘**：授权范围内的 InternetDB、Shodan、DNS、CT、子域名资料、历史记录和本机 ARTEX 同步；不自动运行目标测试。
- **跨环境**：依据实际工具路径和显式版本探针排名，保留未知状态，不自动执行工具。
- **兼容性（#170）**：在最终联合候选上补齐官方 rc.2 测试夹具的 `@deepseek-ai/dsh-error` 依赖；Windows 与 Ubuntu 的 12 项官方 API/单元测试矩阵全部通过（[CI 43167497780](https://github.com/wxcvm/dsh-purge/actions/runs/43167497780)）。未跳过真实契约测试。
- **验收边界**：上述自动化测试不等于真实 Desktop 安装、更新、恢复或补丁运行效果。实际 Windows 宿主验收仍待完成；声明目标保持 0.2.2-rc.1，rc.2 为已验证 API 兼容性，不宣称完整桌面支持。预览版尚未发布。

### 后续合并：Windows 修复、环境与多节点 SSH 管理（#126–#161）

- **环境适配（#126、#128–#134、#136）**：补充运行中的 Docker 环境发现和显式工具版本检查、工具清单、任务偏好、ARTEX 本机工具来源、执行来源记录、环境拓扑和能力矩阵；VPS 登录配置区分域名、IPv4、IPv6、用户名与私钥路径。
- **Windows 界面（#137–#144、#146）**：原生工作区默认全窗口，修复空白画面、滚动绘制、普通窗口浅色背景、系统标题栏遮挡及按钮点击位置问题。真实 Windows 桌面渲染仍待验收。
- **宿主更新（#145、#147）**：修复补丁影响官方升级、升级后实际版本未变化及陈旧安装器回退问题；仍需真实 Windows Harness 升级验证。
- **隐私与存储（#150–#154、#156–#158）**：共享报告嵌入凭据遮蔽、实际监听绑定信息、ARTEX 本机状态、凭据库完整性与只读 ACL 审计、本机网络隐私诊断及操作指南。诊断不代表匿名、也不证明外部可达性。
- **独立 SSH 多跳管理（#161）**：环境适配新增管理目标、最多四个有序跳板别名、拓扑、保存、校验；本机命令 `node scripts/vps-admin-check.mjs --saved` 检查已保存的路径。可选界面检测要求宿主明确启用、本机回环监听及桥接访问令牌；显示真实连接结果、耗时与时间，路径变化后丢弃旧结果。旧 VPS 配置保持独立。不提供 VPN 流量代理链，也不修改红队工具出口、系统代理或 DNS。使用说明见 `docs/vps-admin-route.md`。
- **交付状态**：#161 最终提交的维护兼容性与 Pending specifications CI 已通过并合并。实际 SSH 登录、用户 Windows 桌面安装及界面验收、Release 发布仍需独立验证。

### 本次发布所含的后续改进（#115–#124）

- **#115 发布与安装说明**：完善 `.6` 安装与使用说明；安装包版本由仓库 `package.json` 和发布标签一致确定。
- **#116 扫描输出预览**：修复读取后无法再次刷新或重试的问题。
- **#117 ARTEX 资产匹配**：修正 DSH 已保存域名、别名末尾句点和前后空格等导致的匹配遗漏，保留开放端口核验。
- **#118 ARTEX SARIF 更换报告**：只有新报告解析成功才替换旧报告；失败时保留核查界面。
- **#119 环境能力基础层**：本机工具发现、状态区分和显式版本检测，保留旧环境入口。
- **#120 ARTEX 知识库界面**：作战台「资源 → ARTEX」直接搜索本机 `knowledge.db`，查看条目与全文；不复制语料。
- **#121 WSL 环境**：显式发现 WSL 发行版和执行选定工具版本探针；不自动启动目标测试。
- **#122 ARTEX 智能体工具**：增加 `redteam_artex_knowledge_search` / `redteam_artex_knowledge_get`。
- **#123 VMware Kali 环境**：可选 SSH Kali 连接、身份和工具版本检查，不自动扫描目标。
- **#124 任务知识提示**：`redteam_task_context` 按 CVE、资产产品名提供最多 3 条 ARTEX 历史知识引用；缺库不阻断任务。
- **交付状态**：相关 PR 已合并并通过 CI；GitHub Release/ZIP 发布与用户 Windows Harness 的原生界面、插件更新、WSL/SSH 实机仍需独立验收。

### 本版主要交付：原生工作区与真实扫描数据

- **#109 原生主工作区**：Harness `main` 与 `sidebar.panellist` 承载清洗台/作战台，旧浮窗仅作旧宿主回退；不再把 Dock 当主要操作方式。
- **#110 清洗导航**：宽屏左侧分类、窄屏顶部分类，区分「清洗与补丁」和「规则与技能」，切换不丢编辑内容。
- **#111 生命周期修复**：关闭的旧 Dock 不再后台重复挂载业务页面；原生页面独立初始化样式。
- **#112 漏洞战果**：完整 SQLite 结果集的有证据/待补证据、获得权限筛选；修复切换条件时陈旧结果覆盖。
- **#113 扫描运行看板**：真实任务记录的全量状态、待复核/失败统计、工具筛选、可展开详情与现有输出完整性核验。
- **#114 执行时间线**：真实扫描开始/结束、输出登记、解析/导入、诊断阶段；按需读取最多 4 KiB 原始输出，遵守历史遮蔽。缺失的独立阶段时间明确显示未知。
- **验证范围**：以上 PR 已合并且其 Windows/Linux 兼容性 CI 通过；代码与 `client.js` 打包文件同步。真实 Windows Harness 的安装、点击与渲染尚待验收。

### 同版本较早修复

- **宿主嵌入式 Dock 实际界面修复**：修复「最大化」窗口仍显示浅色横向页签的问题。最大化作战台现使用深色左侧图标导航，窄 Dock 使用分组页面选择器；按工作区限制主题，不影响清洗页。真实 Windows 屏幕布局还需升级插件后检查。
- **真实作战台视觉重构**：现有 DSH 全面浏览模式直接使用深色工作台、左侧 SVG 图标导航、隐私与测绘卡片网格及三色状态胶囊；窄窗口导航与 Dock 响应式适配，保留原 API、页面状态、配置保存、资产查询与快捷键。同步真实运行包 `client.js`，不再把图片 mockup 当作已实现 UI。真实 Windows/Electron 渲染仍需安装后人工验收。
- **管理桥接隐私**：修复本地回环请求绕过浏览器 Origin 检查的问题；远程 `/redteam/api` 需要显式配置 `DSH_PURGE_BRIDGE_TOKEN`，本机原有桌面行为保持兼容。令牌仅存在于页面内存，支持可选的本机强制认证。
- **暴露面状态**：「低干扰与隐私」页面展示 DSH 当前连接端点、服务端口、令牌配置及尚未验证的公网可达性；同时复用已验证的 ARTEX 本机健康探测，不读取 ARTEX 登录凭据。
- **本地资产库保护**：Linux/macOS 工作区目录与 SQLite 文件使用私有权限；Windows 增加明确选择才执行的 NTFS ACL 工具，默认仅预览，支持临时目录自动测试。
- **可选 AES-256-GCM 凭据字段加密**：用 `DSH_PURGE_SECRET_KEY` 加密新写入的 `credential.secret_value` 与 `webshell.pass_key`；旧库不自动迁移，提供只读数量预览及显式 `--apply` 事务迁移。修复加密后会话总览直接显示密文的问题。
- **可见的加密覆盖情况**：在现有隐私页面显示当前默认工作区内加密/明文记录的数量，不返回口令或密钥。
- **验证**：先前 PR #96–#105 与本轮 #109–#114 已合并；各 PR 的维护兼容性检查已通过。请区分 CI 与实际用户设备的安装验收。
- **仍未验证与限制**：Windows Desktop 真实升级/回滚、VPS 公网可达性、Docker 实际构建/部署，以及生产数据库迁移尚未完成。本功能不是整库加密；扫描原始证据、日志、报告、旧页/WAL、备份和导出仍可能含明文。远程桥接令牌不保护 DSH 主服务或其他插件接口。

## English

### Final integrated candidate (#135, #155, #159, #160, #164, #167, #168, #170)

- Maintenance workspace, backup provenance/hash checks, host update and startup fingerprints, client build identity; no automatic rollback.
- Agent lifecycle/reservation accounting and live status refresh; native event correlation limitations remain.
- Local network baseline/report, read-only ACL audit and opt-in ARTEX privacy overview; scoped passive asset intelligence and local ARTEX synchronization.
- Observed cross-environment tool recommendations based on explicit probes, without automatic execution.
- Compatibility (#170): pin the official rc.2 fixture's missing `@deepseek-ai/dsh-error`; all 12 Windows/Ubuntu unit and official API contract matrix jobs passed ([CI 43167497780](https://github.com/wxcvm/dsh-purge/actions/runs/43167497780)).
- Actual Windows Desktop installation, update, restore and runtime patch effectiveness remain unverified. The declared target remains rc.1; rc.2 API compatibility does not establish full Desktop support. This candidate is not published.

### Subsequent merged work: Windows fixes, environments and SSH management (#126–#161)

- **Environments:** Docker discovery and explicit version probes, tool catalog/preferences, ARTEX local tool provenance, execution provenance, topology/capability matrix and structured dual-stack VPS addressing.
- **Windows:** Full-window native workspace, blank/white paint and caption overlap/click fixes; official updater handoff and stale-version/installer fixes. Real desktop rendering and upgrade acceptance remain outstanding.
- **Privacy:** Embedded credential redaction in shared reports, observed listener binding, ARTEX local posture, vault integrity, read-only ACL and local network diagnostics; these do not establish anonymity or public reachability.
- **#161 SSH administration:** Separate saved management path with up to four ordered jump aliases, add/delete/reorder, topology and validation. Local CLI `node scripts/vps-admin-check.mjs --saved`; optional UI check requires explicit host opt-in, loopback binding and authenticated bridge token. Real result, timing and stale-result invalidation. Existing VPS configuration is preserved. No VPN chain, system proxy/DNS change or redteam traffic rerouting.
- **Status:** #161 final-head maintenance compatibility and pending specifications CI passed and the PR merged. Release publication, actual SSH authentication and real Windows acceptance remain separate unverified steps.

### Additional merged work in this release (#115–#124)

- **#115–#118:** Release/install notes, retryable scan output preview, improved ARTEX asset matching, and preserving SARIF review state when replacement fails.
- **#119, #121, #123:** Local environment diagnostics, explicit WSL discovery, and optional VMware Kali SSH checks. Discovery does not imply a scan was run.
- **#120, #122:** Search/read the existing local ARTEX `knowledge.db` from the Resources panel and redteam agent tools, without copying it.
- **#124:** Add up to three compact ARTEX knowledge references to task context based on recorded CVE/product evidence; full text remains on demand.
- **Status:** PR CI passed. Publishing GitHub Release assets and acceptance on the user's actual Windows Harness remain separate steps.

### Main delivery: native workspace and factual scan results

- **#109:** Native Harness main panel and sidebar entry replace the default floating Dock; an older-host fallback remains.
- **#110:** Dedicated cleaning/patches and rules/skills views, responsive navigation and preserved editors.
- **#111:** Closed Dock no longer duplicates mounted content; native panel owns its stylesheet initialization.
- **#112:** Full-result SQLite evidence and gained-access filters, plus stale-query response protection.
- **#113:** All-run scan dashboard, separate review/failure triage, tool filters, and expandable history.
- **#114:** Timeline from recorded manifest events, on-demand 4 KiB raw-output preview and optional masking; unavailable stage timestamps are shown as unknown.
- **Acceptance:** Each PR passed Windows/Linux compatibility CI. GitHub Release publication and real Windows Desktop installation/rendering are separate, unverified steps.

### Earlier changes in this version

- Implement the dark full-window DSH workbench in the actual React runtime and embedded `client.js`: grouped SVG icon navigation, responsive privacy/survey cards, state pills, and dock-width container queries. Preserve real backend actions. Real Windows/Electron visual acceptance remains outstanding.
- Protect the Purge management bridge from cross-origin browser requests; require an explicit token for non-local `/redteam/api` access while preserving local desktop compatibility.
- Add truthful bridge, observed connection endpoint and ARTEX local-health status to the existing privacy panel. Do not misstate public network reachability.
- Restrict Linux/macOS workspace and SQLite file permissions; add an opt-in, preview-first Windows NTFS ACL utility.
- Add opt-in AES-256-GCM encryption for credential/WebShell fields and a read-only-preview / explicit-apply legacy migration. Fix encrypted WebShell keys in session summaries.
- Surface encrypted versus plaintext counts for the current default workspace without exposing actual secrets.
- PRs #96–#105 and #109–#114 are merged and covered by their respective compatibility CI. Real user-machine deployment and release installation have not been validated.
- Remaining limitations: this is not whole-database encryption. Historical SQLite pages/WAL, logs, reports, backups and exports are not covered. Docker, Windows Desktop and actual VPS reachability still need deployment acceptance.

# 1.1.92-wxcvm.5

## 中文

- **ARTEX 只读集成**：清理台自动识别本机 ARTEX Desktop 布局，复用其**已安装**的 Go 后端与工具路径；只读解析、不改 ARTEX 配置、不启动其进程，受保护目录与离线共享盘分别标注。
- **清理台增强**：补丁可搜索；新增只读补丁重扫；诊断结果可筛选导出；同一补丁下子状态不一致时显式显示「混合」，不再用父状态覆盖。
- **CVE 候选更硬**：候选匹配只认实际观测到的指纹，不再靠版本号猜；新增伏匠离线 CVE 索引；任务上下文里直接带出相关 CVE 与技能提示。
- **AboutSecurity 技能库（可选）**：界面「管理 → 技能库」可显式安装/更新上游 `wgpsec/AboutSecurity` 的 `skills/`，启动与 `postinstall` 都不会自动拉取；新增 `node scripts/install-aboutsecurity.mjs --remove` 卸载，只删本脚本创建的检出，遇到非 git 目录一律拒绝（4 条守卫用例覆盖）。
- **装配契约**：`rewritePromptAssembly` 不再凭空补 `tools` 字段，`interpolate:false` 的正文逐字保留，装配失败原样冒泡；用例由 `test-pending/` 收编进 `test/prompt-compat.test.mjs`。
- **Windows 桌面**：新增插件注册校验；pnpm junction 场景下的**完整回滚**已被自动化测试覆盖。
- **测试口径统一**：`npm test` 固定为 `node --test test/*.test.mjs`，与 CI 的显式文件清单一致（裸 `node --test` 会把需要真实宿主的手工脚本当测试跑）。另提供 `test:pending` / `test:all`。
- **仍未验证**：真实 Windows Desktop 的升级/回滚、AboutSecurity 技能的模型实际调用、ARTEX 布局差异、以及长时间演练下的性能表现。

## English

- Read-only ARTEX integration: reuse locally installed ARTEX tool paths, never mutate its config or start its processes.
- Cleaning console: searchable patches, read-only rescan, filtered diagnostic export, honest mixed child states.
- CVE candidates now require observed fingerprints; add the offline Fujiang index and surface CVE/skill hints in task context.
- Optional AboutSecurity skill library with explicit install/update and a guarded `--remove` (only the checkout this script created; non-git directories are refused).
- Prompt assembly contract: no invented `tools`, literal `interpolate:false` bodies, assembly errors bubble up unchanged.
- Windows desktop: plugin registration validation and a full pnpm-junction rollback test.
- `npm test` now uses the same explicit glob as CI; `test:pending` / `test:all` remain available.
- Still unverified: real Windows Desktop upgrade/rollback, live model invocation of AboutSecurity skills, ARTEX layout variants, long-running performance.

# 1.1.92-wxcvm.4

## 中文

- **Windows Desktop 升级故障恢复**：升级前完整保存旧插件文件与 profile 关键配置，记录 SHA-256；失败时先尝试按原锁文件重装依赖，如无法恢复，再使用插件快照。被占用或部分回退失败会保留备份与错误，**不宣称真实 Desktop 已通过验收**。
- **源码诊断更准确**：优先与已安装版本对应的 GitHub Release 标签比较 6 个关键文件，不再默认用持续变化的 master 误判旧发布版；UI 显示比较基准。标签不存在才回退 master。
- **可选分享版报告**：命令行报告增加 `--shareable`，基础脱敏常见凭据、目标名称和 IPv4，省略原始截图，原版完整导出不变。自动脱敏并不等于完整匿名，分享前仍需人工复核。
- **交付核对总账**：`docs/internal/DELIVERY_AUDIT.zh-CN.md` 对照旧备份、研究结论、已修复项与真实 Desktop 验收缺口。
- **固定安装来源**：桌面安装深链与 package.json 内的发布包 URL 指向本次 `v1.1.92-wxcvm.4` 标签，避免版本号与 master 漂移导致包内容不一致。
- **测试与发布**：Windows/Linux 宿主兼容矩阵保持不变，发布文件同时提供 ZIP 与 SHA256SUMS.txt。默认依然为 fork 手动发版；本次仅使用精确指定的单次发布提交。
- **仍未验证**：用户真实 Windows Desktop 的 DSH profile、技能的实际模型调用、更新与回滚时的真实 pnpm junction、进程占用场景。

## English

- Snapshot prior plugin files and profile metadata before updating on Windows; verify hashes and restore files after failed pnpm recovery.
- Compare installed key files with the exact release tag rather than moving master.
- Opt-in `--shareable` report bundle with basic masking and omitted screenshot evidence; full original export remains unchanged.
- Add a concrete historical-backup/delivery audit ledger.
- Pin release install metadata and desktop deep links to `v1.1.92-wxcvm.4` rather than branch HEAD.
- Publish SHA256SUMS.txt alongside the GitHub Release ZIP; real Desktop integration acceptance remains pending.
