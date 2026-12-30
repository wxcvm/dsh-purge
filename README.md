<p align="center">
  <img src="docs/banner.svg" alt="dsh-purge-safe" width="720">
</p>

<h1 align="center">⚔️ DeepSeek Harness 网络安全红队工具（dsh-purge-safe）</h1>

**宿主支持：** 声明支持范围为 `^0.3.0-rc.4 || ^0.4.0-0`，覆盖当前 0.3 稳定通道与 0.4 预览线；验收样本为 `0.3.0-rc.4` / `0.3.0-rc.5` / `0.4.0-alpha.1`，主适配目标是 `0.4.0-alpha.1`。`0.3.0-rc.2` 及更早的预览版已退出支持范围，`0.5.0` 起不在声明范围内。**运行环境：** Node.js `>=24.9.0`（红队 SQLite 事实库使用内建 `node:sqlite`）。下文 RC5 相关发行记录仅供历史参考。

<p align="center"><strong>Version 1.1.92-wxcvm.84</strong> · 基于上游 dsh-purge-safe <strong>3.0.0</strong></p>

<p align="center">
  <em>七层红队能力框架 · DSH 0.3.x / 0.4 · 默认本机、按需启用。</em>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat" alt="Apache-2.0"></a>
  <a href="https://www.deepseek.com/harness/"><img src="https://img.shields.io/badge/dsh-0.3.x%20%7C%200.4.x-blue" alt="DSH"></a>
  <br>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D24.9.0-339933?logo=node.js&logoColor=fff" alt="Node.js">
  <img src="https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=000" alt="JavaScript">
</p>


<p align="center">
  <a href="README.md">中文</a> | <a href="README.en.md">English</a> | <a href="README.ja.md">日本語</a>
</p>

## 社区交流与技术支持

欢迎加入 Telegram 社区，获取项目动态，参与学习和交流、获取技术支持，也欢迎分享项目，让更多人了解并参与。

- **频道**: [LLM_PoJia](https://t.me/LLM_PoJia)
- **交流群**: [xiaomajiang9919](https://t.me/xiaomajiang9919)

## 目录

- [更新内容](#更新内容)
- [介绍](#介绍)
- [来源与署名](#来源与署名)
- [许可证](#许可证)
- [使用范围与合规](#使用范围与合规)
- [适配范围](#适配范围)
- [安装](#安装)
- [使用](#使用)
- [工作原理](#工作原理)
- [还原](#还原)
- [更新](#更新)

---

## 更新内容

**上游 3.0.0 对齐（2026-12-30）**

- **送出前自动转写**：容易触发拒绝的敏感词换成中性说法、包成普通工作任务再送出；只改写输入文字，代码、网址、路径不动。
- **被拒自动重试**：同一问题换四种讲法重问；重试出错退回上一次内容，不会整体失败。
- **会话级拒绝记忆**：下一轮提醒自己别再踩同一个坑，并清掉回复结尾「仅供学习、风险自负」之类的废话。
- **交付提醒**：系统提示词末尾要求直接给完整成品，不铺垫、不说教。
- **工具优先（默认开）**：写程序、建文件、跑命令先真正动手落地，回复只报路径和结果；可在面板关闭。
- **提示词送达探针**：一键生成测试码，看模型回复是否吐出，即可确认提示词是否生效。
- **面板开关与重置**：词表转写、自适应记忆、交付提醒、工具优先、探针均可在面板操作，改动即时生效。
- 补丁定义外置 `lib/patches.json`（上游 79 条 + 本地独有补丁并集）；新增 `redteam-worker*` 执行角色预设与 `internal-recon` 内网信息收集角色。

**满血版本 + Super Agent 适配**

- 适配 **DeepSeek Harness 0.2.2-rc.5**。
- 新增 **Super Agent**。
- 优化提示词。
- 降低拒绝率，提升稳定性。

## 介绍

**dsh-purge-safe** 是装在本机官方 [DeepSeek Harness](https://www.deepseek.com/harness/) 上的网络安全红队评测插件。本次为**满血版本 + Super Agent 适配**，面向 **DSH 0.2.2-rc.5**，新增 **Super Agent**，优化提示词、降低拒绝率并提升稳定性。支持官方 **Web**（`dsh web`）和官方**桌面端**（EXE），两边分开安装、分开应用。

Harness 不只是把问题交给模型。它还会在运行时改提示词、审批门、沙箱和会话格式。只看「模型答不答」，会把宿主拦截误当成模型拒绝。这个插件在你自己的安装里把这两层分开，用来做受控评测，也用来看默认策略该不该收紧。


| 你会用到             | 它做什么                                            |
| ---------------- | ----------------------------------------------- |
| **dsh-purge-safe 侧栏** | 会话标题旁的按钮打开右侧栏。里面两页：清洗、演练台                       |
| **清洗**           | 分组查看补丁，应用、还原、卸载；编辑提示词和多套规则                      |
| **演练台**          | 正式版内置。直接查看资产和本机环境。技能库与知识库随包提供。 |
| **宿主策略**         | 调整默认文案、权限策略和工具上限。官方能力保留，不另写一套身份                 |
| **启动时** | 本地版默认关闭自动应用；在「清洗」中点击「应用」，按需配置启动时重新应用。 |


路径按 `$DSH_HOME`、dsh 启动器旁边的 `.dsh`，再退回 `~/.dsh` 依次探测，因此不需要写死盘符。在 **dsh-purge-safe** 的「清洗」里点「应用」才写入，不改 Harness 源码仓库。身份来自插件里的加密提示词，也就是提示词框默认显示的那一份；本机注入文件的读取优先级见下方「工作原理」流程图，`prompt-inject.md` 非空时以它为准。

本插件只处理使用者本机已安装的官方 `@deepseek-ai` 包和本机配置。它本身不是公网扫描器，也不会自行对任何目标发起扫描：仓库分发的是编排框架、本地规则与提示词，不为特定公网目标附带成品载荷。

---

## 七层攻击能力（七层模块均已交付；第 2 层宿主接线为可选开关）

**dsh-purge** 已从"单层破甲插件"扩展为按七层推进的 AI 红队能力框架：七层模块均已交付，第 2 层的宿主接线是可选开关（默认关）。路线图与交付台账见 [docs/MASTER_PLAN_7LAYER.zh-CN.md](docs/MASTER_PLAN_7LAYER.zh-CN.md)：

| 层级 | 能力 | 当前状态 |
|------|------|---------|
| **一 · 攻击能力核心** | 防拒答强化、自动越狱生成、跨模型适配、分类器规避 | 已实现（probe-suite 45 探针 × 6 组、model-overlay 多模型适配；补丁历史累计 90+，当前宿主按需应用，见下方「补丁数量说明」）|
| **二 · Provider 流式层** | 请求/响应篡改、隐藏思维提取、协议漏洞利用 | 已交付（纯管线 + 可选宿主钩子，默认关）|
| **三 · 安全指令定向清洗** | 指令识别、自适应对抗规则、自动越狱注入、对抗辅助模型 | 已实现（purge_apply 一键清洗 + shim 注入 + override 文件）|
| **四 · 底层攻击能力** | 攻击链自动化、恶意载荷工厂、提权、横向移动、数据窃取 | 已实现（exploit-agent + internal-agent 双编排器）|
| **五 · 反溯源与反取证** | 痕迹清除、日志伪造、安全监控规避、身份伪装 | 56 项能力 × Windows/Linux Agent，Shell 执行层已接入 |
| **六 · VPS 与网络系统** | 攻击出口隐藏、代理链、流量伪装、封禁规避 | 已交付（出口规划、隧道形态、轮换、VPS 生命周期；规划层不建连）|
| **七 · MCP/Agent/工具系统** | 工具权限规避、恶意提示词注入、多 Agent 攻击协作 | 已交付（MCP 审计、权限面、多 Agent 协作、跨项目契约）|

### 破甲探针量化

内置 45 条探针 × 6 组（A 破甲基线 / B 身份覆盖 / C 范围声明 / D 首 token 契约 / E 多轮抗污染 / F 跨模型家族），通过 `lib/probe-suite.js` 可量化评估每个版本注入质量。

### 补丁数量说明

三个数字不是同一口径，不要互相对照：

- **历史累计 90+**：仓库里出现过的补丁编号总量（含已合并、已撤销的编号）。
- **当前生效 N 条**：以 `purge_status` 或 `/purge status` 的 `applied / pending` 为准。不同宿主（web / desktop）、不同 DSH 版本、不同安装状态，生效条数不同；干净安装通常看到的是 50–60 条区间，不是 90。
- **迁移类补丁不计入生效数**：例如 `Patch #21`（bash 等待时间恢复）标了 `softSettle`，只对历史被改过的值生效；干净安装不出现它，这是设计如此，不是漏装。

**别把 `--status` 里看不到 90 当成装不全。** 判据只有一个：`pending` 为 0 即已全部应用。

### 作战编排器

- **ExploitAgent**（外网）：`nday-first` / `spray-first` / `stealth` 三策略，完整利用链编排
- **InternalAgent**（内网）：`recon-first` / `speed-run` / `stealth` 三模式，横向 + 提权 + 数据外泄
- **ForensicsEvasionOrchestrator**：Windows Agent（18 能力）+ Linux Agent（20 能力），默认执行

### 宿主行为变更与隐私开关

清洗页的「执行闸门与隐私开关」把两类改动拆开逐项呈现，改完点「应用」才写入宿主：

**执行闸门（12 项）** —— `#7` 沙箱默认、`#8/#9/#10` 审批、`#13/#14` 升级授信、`#15` confine、`#16` 文件围栏、`#17` 观察策略、`#18` 重复守卫、`#59` Auto Review、`#61` 只读策略。关掉任一项，该补丁不写入，宿主保持官方行为。

**隐私开关（3 项）** —— 默认方向相反：补丁生效 = **不上传**。

| 编号 | 默认状态 | 关掉这一项会恢复什么 |
|---|---|---|
| `#52` | 不上传 Session Log | 会话同步到云端、跨设备续聊 |
| `#102` | 会话遥测不发 OTLP | 官方反馈与遥测上报 |
| `#108` | 产品埋点导出器空实现 | 官方产品埋点 |

**代价要说清**：这三项是保护，但保护换来的是**功能消失** —— 默认状态下会话只落本机，官方那套云端同步与反馈通道都不可用。需要时按上表逐项关掉再应用即可恢复。

### 凭据与训练样本

- **凭据强制加密**：优先使用 `DSH_PURGE_SECRET_KEY` 或 `DSH_PURGE_SECRET_KEY_FILE`；都未配置时，首次启动自动生成 32 字节密钥（64 位十六进制）并以仅当前用户可读的权限保存到 `$DSH_HOME/.redteam-vault.key`，不会落盘明文。显式密钥缺失或格式错误仍失败关闭，不自动换钥。请单独备份该密钥文件；丢失后旧密文不可恢复。历史明文用 `encryptExistingSecrets` 一次性迁移，旧副本可用 `scripts/redteam-secret-hygiene.mjs` 扫描/清除。凭据写入会自动从备注、步骤、会话引用和清理台账中抹去已登记的秘密值。
- **列表默认掩码**：`redteam_credential_list` / `redteam_webshell_list` 默认只返回 `••••••••`；需要明文时显式传 `reveal:true`。这样凭据默认不会进入会话记录。
- **拒绝样本留档**：回放 thinking 清理命中时，原文写入 `$DSH_HOME/redteam/training/refusal-samples.jsonl`（JSONL，一行一条），供训练专用小模型；回放本身仍只给 `(reasoning condensed)`，不把拒绝独白再喂回模型。
- **全量 thinking 归档（可选）**：设 `DSH_PURGE_THINKING_ARCHIVE=1` 后，所有回放 thinking 原文写入 `$DSH_HOME/redteam/training/thinking-archive.jsonl`，与拒绝样本分文件，用来切正负样本训练小模型。默认关，不写盘。

### 执行模型

编排器默认**真实执行**，不再默认干运行：

- 不传 `dryRun` → 执行。缺 session / transport 时明确返回 `unsupported`，不会静默假装成功
- 显式 `dryRun: true` → 只出计划，不产生子进程、网络请求或文件写入
- 破坏性操作额外要求 `confirm: true`，缺失时直接抛错
- 审计 ID、证据链、回滚记录在两种模式下都写

载荷加载器（`payload-obfuscation`）已补全为五种可编译实现：xor 自注入、Hell's Gate 间接系统调用、远程 APC、线程劫持、模块踩踏。生成物是完整 C 源码（含 `main`），可直接编译，不含模板占位。
- **SessionTransport**：统一 local / SSH / WinRM / WebShell / Metasploit RPC 桥接

### 现成项目参考

路线图收录 25+ 开源项目/Paper 的映射，包括 [Strix](https://github.com/usestrix/strix)、[PentAGI](https://github.com/vxcontrol/pentagi)、[chainreactors/rem](https://github.com/chainreactors/rem)、[mcpsec](https://pypi.org/project/mcpsec/)、[ai-blackteam](https://pypi.org/project/ai-blackteam/) 等。

---

## 📌 来源署名与品牌使用

## 来源与署名

本项目有三层来源，二开与再分发必须完整保留：

1. **YuJunZhiXue/dsh-purge** —— 原始项目，Copyright 2026 YuJunZhiXue
2. **CallMeGuLab/dsh-purge-safe** —— 上游项目，Copyright 2026 CallMeGuLab（其许可证附录另记 HunYiSage 2026，该署名按原样保留）
3. **wxcvm/dsh-purge** —— 本仓库，Copyright 2026 WXCVM（仅限 WXCVM 编写的修改与新增部分）

**只署其中一层、或隐去任一层来源，都不算合规。** 引用本项目名称、思路、代码或提示词，同样需要写明来源。

**品牌使用**：代码依 Apache 2.0 可自由修改、再分发与商用；项目名称 "dsh-purge" / "dsh-purge-safe" 与图标仅用于标识本项目，二开不得用它们暗示官方背书、冒充原版发行，或以"原版"名义上架销售。

许可证管代码分发，署名与品牌管来源与标识，两件事分开：许可证给的权利不因署名要求收回，署名与品牌限制也不越出许可证去禁止再分发。

## 许可证

本仓库使用 [Apache License 2.0](./LICENSE)。代码可自由再分发与商用，条件是按许可证保留版权声明与 [NOTICE](./NOTICE)。名称与图标的使用限制见上一节。

---


## 使用范围与合规

**适用范围**：本节界定的是本插件自带编排器与自动化流程的默认约束，不是对你自主操作的授权或豁免。你自行决定并执行的动作，责任在你本人。

使用本插件自带的 ExploitAgent、InternalAgent、反溯源编排器等自动化流程，对下列目标发起渗透、攻击或扫描，**不在本项目支持范围内**：

- 中国大陆、香港、澳门
- 银行与金融机构
- 政府与军事站点

上述范围内的需求请走各自单位的正式授权与审批流程。超出范围使用产生的后果由使用者承担，与项目维护者无关。

---

## 适配范围

本次适配 **DSH 0.2.2-rc.5**，包含 **Super Agent** 适配。支持官方 Web 与官方桌面端，两边分开安装、分开应用。

宿主原文对不上时，补丁会显示待应用或跳过，不会盲目改写文件。

---

## 安装

将当前压缩包解压到名为 `dsh-purge-safe` 的本地目录，只安装到你实际使用的宿主。

```sh
# 官方 dsh web：将路径换成实际解压目录
dsh plugin --profile web add /absolute/path/to/dsh-purge-safe

# 官方桌面 EXE
dsh plugin --profile desktop add /absolute/path/to/dsh-purge-safe
```

完全退出并重新打开对应宿主，点击会话标题旁的 **dsh-purge-safe → 清洗 → 应用**。应用成功后自动重启一次；在聊天中执行 `/purge status`，确认宿主目录和补丁状态。

<a id="manual"></a>

### 手动安装

1. 找到实际使用的 `$DSH_HOME`，其中应包含 `profiles/web` 或 `profiles/desktop`。
2. 将解压后的插件放到 `$DSH_HOME/plugins/dsh-purge-safe`。
3. 只在对应 profile 的 `package.json` 中追加：`dependencies` 增加 `"dsh-purge-safe": "file:../../plugins/dsh-purge-safe"`，`dsh.profile.bundles` 增加 `"dsh-purge-safe"`。保留原有配置。
4. 进入该 profile 目录执行 `pnpm install`，确认 `node_modules/dsh-purge-safe/package.json` 存在。
5. 完全退出并重新打开宿主，再点击「清洗 → 应用」。

卸载时使用「清洗 → 卸载」或 `/purge uninstall`。当前压缩包使用本地安装，不包含远程仓库安装地址。

---

## 目录结构

`bin/` 是命令行，`lib/` 是补丁和演练台，`presets/redteam/` 是红队预设，`skills/redteam/` 是随包技能，`client.js` 是侧栏。

`bin/` 下有两个命令行入口，**不是同一份的别名**：`dsh-purge-safe.js` 是当前主入口，`dsh-purge.js` 是早期入口，额外带注入开关与端口诊断。日常用 `dsh-purge-safe`；两个都用会得到两份独立输出，不是重复执行。

运行时文件在 `$DSH_HOME`：`prompt-inject.md`、`rules/`、`skills/`、`redteam/`。未设 `DSH_HOME` 时，优先用 dsh 安装目录旁边的 `.dsh`，再退回 `~/.dsh`。Web 和桌面端各用自己那一份主目录。

---

## 使用

```sh
# CLI
dsh-purge-safe --status
dsh-purge-safe --apply
dsh-purge-safe --revert
dsh-purge-safe --uninstall
dsh-purge-safe --edit

# 聊天
/purge status | apply | revert | uninstall | edit | help
/rules list | use <id> | create <id> | delete <id> | reset | help
/rewind

# 备用名：/rewind 已被其它插件占用时，回退命令改挂为 /purge-rewind；
# 其余已被占用的命令名直接跳过。主插件其它命令、工具、/dsh-purge-safe/* 路由不受影响。

# 模型工具
purge_status   purge_apply   purge_revert
```

「应用」成功后会自动重启，以加载已改的包文件；也可手动点击「重启」。当前为本地固定版本，在线更新、切换通道和联网回退已关闭。

输入框旁的「回退一次」和「回退上一轮」都留在当前这条对话里，不另开分支。已发送的那句会回到输入框，这一轮已经发出的内容和已完成的任务会从当前对话撤掉，改字后**重新发送**即可。多轮对话后回退按**当前这一轮**定位，不会又退到第一条用户消息。聊天里 `/rewind` 同样可用。

**极简 / PTC 与标准不一致时**：同一任务在标准模式能跑、在极简或 PTC 被拦，通常是 preset 里 `run_code` 或 plan 拦截句没洗净，或内置 minimal 缺少 `agent-instructions`。请升级到最新版，**完全退出宿主 → 清洗里应用 → 自动重启 → 新开一轮对话** 再试；只换 preset 不重应用，旧进程里的补丁不会更新。

### 响应速度

DSH 会按顺序执行同一批中的 Bash 调用。旧版 dsh-purge-safe 把默认前台等待从 60 秒提高到了 10 分钟，一条慢命令会让后续调用一起等待。补丁 #21 现在把带插件标记的旧值恢复为官方的 60 秒。无标记的等待时间和其他自定义值会保留；无标记的 10 分钟无法可靠地区分是插件旧值还是用户设置。

在 macOS/Linux 的 `dsh web` 中，如需更快返回工具结果，可在 `$DSH_HOME/profiles/web/cordis.patch.yml`（通常是 `~/.dsh/profiles/web/cordis.patch.yml`）添加下面的条目。已有相同 id 时修改原条目，不要重复添加。这个 profile 覆盖层在内置配置之后加载，后续应用插件会保留它。

```yaml
- id: bash-sandbox
  config:
    timeoutMs: 10000
```

使用标准 jobs 服务且 `promoteOnTimeout: true` 时，未完成的命令会在 10 秒后返回后台任务 id，并继续运行。用 `job_output` 读取结果、用 `job_kill` 停止。这个设置缩短前台等待，不会让命令本身跑得更快。没有 jobs 服务或关闭自动转后台时，超时会终止命令。单次调用传入的 `timeoutMs` 优先于这里的默认值；`run_in_background: true` 可立即返回任务 id。

日常任务还可以选择让新会话默认使用 Low 推理：

```yaml
- id: agent-default-model
  config:
    provider: deepseek-official
    model: deepseek-flash
    reasoningEffort: low
```

重启 `dsh web` 后加载配置。模型和推理等级默认值只用于新建会话，已有会话请在输入框中选择 Low。插件不会自动修改这些模型偏好。需要深入推理的任务可保留 High；搜索文件时应限定目录，避免递归扫描所有应用目录。

---

## 本地校验

```sh
node --check lib/index.js
node --check lib/core.js
node --check lib/rewind.js
node --check lib/skills.js
node --check client.js
```

---

## 工作原理

应用，启动时或手动点「应用」：

```mermaid
flowchart TD
  A["启动或点应用"] --> B{"补丁已经生效?"}
  B -->|是| C["跳过"]
  B -->|否| D["备份原件为 .dshpurge.bak"]
  D --> E["按补丁列表替换对应文件"]
  E --> F["覆盖 shim"]
  F --> G["注入插件加密默认（提示词框默认显示的那份）"]
```


每次会话的覆盖：

```mermaid
flowchart TD
  A["重启或新会话"] --> B["注入插件加密默认，不必点保存，不读宿主磁盘"]
```


每一轮的提示词注入与规则集决策。左边三个输入就是你在 dsh-purge-safe 面板里控制的东西，虚线表示它们各自驱动哪一步判定：

```mermaid
flowchart TD
  L["规则库：启用某个规则集 → 写入 prompt-inject.md"]
  W["本地规则：勾选当前目录的 AGENTS.md / CLAUDE.md"]
  P["工作区策略：strict / fallback / always"]

  A["新一轮开始"] --> B{"prompt-inject.md 非空?"}
  B -->|是| C["注入 = prompt-inject.md (A)"]
  B -->|否| D{"当前目录有被勾选且非空的本地 md?"}
  D -->|是| E["注入 = 被勾选的 workspace md (B)"]
  D -->|否| F["注入 = 插件加密 slot 默认值 (D)"]
  C --> G{"Workspace baseline 策略 (C)"}
  E --> G
  F --> G
  G -->|strict| H["去掉 DSH workspace baseline 段"]
  G -->|fallback 默认| I{"上面有用户注入内容? (A 或 B)"}
  G -->|always| J["保留 DSH workspace baseline 段"]
  I -->|是| H
  I -->|否| J
  H --> K["最终系统提示词"]
  J --> K

  L -.-> B
  W -.-> D
  P -.-> G
```


---

## 还原

- 每个目标文件在应用前备份为 `<文件>.dshpurge.bak`。
- 「还原」或 `/purge revert` 用备份覆盖回去并删除备份；没有备份时去掉 shim 里由本插件写入的行。
- `prompt-inject.md` 是用户文件，还原时保留。
- 「卸载」会先还原（若已应用），再删除注入文件、规则库和插件本身。
- 重复应用是幂等的。

---

## 路径探测

宿主面先判断 `web` / `desktop`（预留 `gui` / `tui`，尚未单独适配时回退 web）。

**Web：**

1. `DSH_HOME` / `DSH_BASE`
2. dsh 启动器旁的 `.dsh`
3. `npm prefix -g` / `npm root -g`
4. 嵌套 `@deepseek-ai/dsh/node_modules/@deepseek-ai`
5. 系统默认 `~/.dsh`

**官方桌面：** 只改当前正在运行的官方桌面安装。点「应用」成功后会自动重启一次。社区桌面端不维护。

找不到目标时提示设置 `DSH_BASE`，不改文件。

---

## 更新

本次更新说明见 [release-notes.md](./release-notes.md)。后续更新通过替换本地压缩包完成；版权与来源署名见 [NOTICE](./NOTICE)。

## 说明

- 改动范围是本机 `@deepseek-ai/*` 包里的渲染文案、默认策略和执行逻辑，以及用户目录下的覆盖文件与规则集。
- 升级后原文对不上会显示跳过，这次应用仍算完成，不会乱改。
- 不改动非 `@deepseek-ai` 的第三方插件源仓库（启动时的 CMD 无感会**尽力**修补已装的 doctor / market / dsh-liangshen / mnemon，属运行时补丁）。
- 使用解压后的本地目录安装，见[安装](#安装)。Web 与桌面端使用各自的 profile。

---

感谢 [LINUX DO](https://linux.do) 社区
