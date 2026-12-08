# 上游子页面缺口审计（2026-12-07）

> 对比对象：**上游 = `CallMeGuLab/dsh-purge-safe`（`upstream/main` = `669d6b79`，v2.0.5）**，
> 不是 DeepSeek Harness 官方仓库（见 `AGENTS.md` 第 16 行）。
> 本仓：`master` = `c4c4943c`（`1.1.92-wxcvm.72`）。

## 0. 结论先说（修正版）

第一版本文档把「死皮肤」直接当成了「缺页面」，这个口径是错的。逐页核对之后：

- `scripts/build-client.mjs` 把上游 16 个 CSS（291,777 字节，608 个 `rt-*` 类）原样嵌进
  `lib/redteam/client.js` 的 `const CSS`；补齐两个真缺口后仍有 **341 个类在 JSX 里一次都没出现**。
- 但**死类不等于缺页面**：本仓大部分页面是用自己的版式实现的（`rt-card` / `rt-table` 等），
  功能在、皮肤没沿用。真正**页面级缺失**的只有两类：

| 真缺口 | 判定依据（不只是死类） |
|---|---|
| **代理设置** | 全仓没有任何代理池 UI：`rt-proxy-settings` / `rt-proxy-table` / `rt-proxy-policy` 在 JSX 里 0 次；`proxyPoolGet` 等 op 只在 host 侧存在 |
| **会话关系图** | 本轮之前全仓没有 `SessionMap` 组件；`rt-session-map-*` 53 个类全死；`/api/session/list` 一次都没被调用 |

其余七族（`rt-ov` / `rt-skills` / `rt-ledger` / `rt-collab` / `rt-r2` / `rt-file` / `rt-settings`）
是**版式差异**：页面都存在，只是用了本仓自己的结构。补它们等于换皮，不是补功能，优先级低于真缺口。

复现：

```sh
node scripts/check-skin-coverage.mjs
```

## 1. 死皮肤明细（口径：CSS 里有、JSX 里没有）

| 家族 | dead/总 | 上游页面 | 本仓判定 |
|---|---|---|---|
| `rt-ov-*` | 73/73 | 态势总览工作台 | 版式差异：`OverviewTab` 存在 |
| `rt-skills-*` | 53/53 | 技能库（目录+详情） | 版式差异：`SkillsTab` 存在且更强（含 AboutSecurity/社区包管理） |
| `rt-session-map-*` | 5/54 | 会话关系图 | **缺口已补**，剩 5 个纯装饰类 |
| `rt-settings-*` | 35/44 | 环境与设置页壳 | 版式差异：`EnvTab` 有自己的 8 个章节 |
| `rt-ledger-*` | 44/44 | 战果台账 | 版式差异：`FindingsTab` / `ChainTab` 存在 |
| `rt-proxy-*` | 2/37 | 代理设置 | **真缺口 → 上轮补完** |
| `rt-collab-*` | 26/30 | 协作空间 | 版式差异：`AgentsTab` 存在（关系图用了其中 4 个类） |
| `rt-r2-*` | 15/15 | 报告 R2 证据区 | 版式差异：`ReportTab` 存在 |
| `rt-file-*` | 9/9 | 凭据与文件 | 版式差异：`AttackFilesTab` 存在 |
| `rt-nav-*` | 7/7 | 分组导航壳 | 版式差异：导航用 `rt-tabs` / `dshp-clean-nav` |

## 2. 为什么之前没人发现

`test/upstream-file-parity.test.mjs` 只断言 **CSS 文件存在 + 被嵌进构建**，
不检查这些类有没有被渲染；`docs/UPSTREAM_PARITY_FRONTEND.zh-CN.md` 第 26 行那句
「演练台皮肤 291,777 字节」说的是字节数，不是页面数。于是"移植"停在了样式表层面。
本仓自己那套版式又确实能用，所以没人比对过"上游还有哪些**页面**没有对应实现"。

## 3. 本轮落地

### 3.1 代理设置（上轮）

上游 `ProxySettings`（`client.js:18923`，451 行）整段移植进 `lib/redteam/client.js`，
环境中心 `sections` 新增 `['proxy','代理设置']`；host 侧 `proxy-api.js` 的 12 个 op 全部现成。

### 3.2 会话关系图（本轮）

- 上游 `SessionMap` 及其 9 个辅助函数（`validateSessionListResponse`、`scopeSessionSummaries`、
  `selectSessionMapVisible`、`summarizeSessionMap`、`sessionMapEdgePath`、`layoutSessionMap`、
  `positionSessionMap`、`readSessionMapJson`、`nextSessionMapRpcId`）共 1,101 行，
  整段移植进 `lib/redteam/client.js`。
- 挂载：`AgentsTab`（协同进度）新增「当前项目会话」只读区，带 `只读观察` 徽标；
  外层已有 `RtBoundary`，单页渲染失败不会拖垮整个面板。
- host 补了一个只读 op `sessionBindings`（`lib/redteam/session-bindings.js` 的
  `sessionBindingsView()`），返回 `{ ok, agents: { 会话id: { engagement } } }`，
  已删除的靶标会被过滤掉，避免关系图挂到不存在的项目上。
- 数据来源保持上游口径：`POST /redteam/api {op:'sessionBindings'}` 取绑定表，
  `POST /api/session/list` 取宿主会话元数据（实测该路由存在，未带会话时返回 401）。

## 4. 判定口径（后续每轮复用）

一条子页算"补上了"，必须同时满足：

1. 页面在 `sections` / `tabSections` 里有**入口**，不是孤组件；
2. 调用的 op 在本仓 `lib/redteam/*.js` 里真实存在（不是照抄上游的 op 名）；
3. 失败时被 `RtBoundary` 或自身错误态兜住，不拖垮整个面板；
4. `node scripts/build-client.mjs --check` 通过；
5. 有一条回归用例钉住"这个组件存在且挂载点存在"。

**不再用"死类归零"当页面补齐的判据**——版式不同也会让类全死。

## 5. 第二批：不再以截图为准，按「上游有、我们没有」逐页对齐

方法换成了可复现的标签差：把上游与本仓每个 `XxxTab` 函数体里的
`h('h2/h3/h4')` 标题、`h('button')` 文案、`aria-label`、`placeholder` 抽出来做集合差，
一次得到 **128 项**「上游页面里有、本仓同页没有」的标签，再逐项判定是「功能缺」还是「只是措辞不同」。
补完这一批后，同一脚本的缺口降到 **27 项**（剩下的全是版式/措辞，见 5.2）。

```sh
node scripts/check-page-parity.mjs
```

### 5.1 本批补掉的（功能缺，不是措辞）

| 页面 | 上游有、本仓没有 | 处理 |
| --- | --- | --- |
| 概览 | 仪表盘：资产/成果指标条、累计得分 + 五阶段进展条、得分明细视图（当前得分 / 下一步得分）、会话与通道（WebShell / 隧道）、协同与待测、现在需要你处理的事项 | 整页换成上游 `rt-ov-*` 仪表盘；**本仓原有的任务/证据/工作流回顾区改名 `OverviewWorkReview` 挂在仪表盘下方**，功能不丢 |
| 得分 | 视图切换（已得分 / 高分缺口 / 全部）、到顶判定、缺口排序 | 补 `scoreView` + `gapGroups`（前 8 项，按分值降序）+ 三个带数量的按钮 |
| 技能库 | 技能目录浏览、搜索、技能概述、可用性与依赖、说明原文、目录状态 | 上游 `SkillsTab` 原样搬入改名 `SkillCatalogTab`；技能库页拆两栏：**技能目录**（浏览/读正文）/ **外挂与社区包**（本仓原有的 AboutSecurity、社区包管理） |
| 资产台账 | 页头（资产测绘/资产台账）、统计条（资产对象/服务记录/网段/待测）、筛选面板标题 | 侧栏换 `rt-ledger-segments` 壳（筛选面板 + 网段视图 + 按 C 段查看），主区加 `rt-ledger-header` 与 `rt-ledger-stats` |
| 环境 | 情报保鲜卡片：模板库与 KEV 公告各自的年龄、按窗口刷新、强制重下 | host 新增 `intelStatus` / `intelRefresh`（`lib/redteam/ui.js`）：统计模板目录 yaml 个数与最近 mtime（TTL 168 小时），KEV 复用既有 `kevCatalogStatus`；**模板不代下**，刷新时如实返回 `action: skipped` 与原因 |

### 5.2 判定为「只是措辞不同」、不动功能的

| 页面 | 差在哪 | 为什么不动 |
| --- | --- | --- |
| 环境 | 上游三段式（运行概况/配置表单/高级诊断）；本仓 8 个章节 | 本仓信息量更大，回退是减分 |
| 会话 | 上游把 WebShell / 内网隧道登记在会话页；本仓在「入口」页 | 同一数据换位置，不是缺能力 |
| 资产 | 上游「主机视图 / 网站与服务」；本仓是 8 个视图（列表/发现时间/数据质量/新鲜度/域/Web/关系图谱/敏感） | 本仓视图更多，缺的是上游那两个入口名 |
| 报告 | 上游 `rt-r2-*` 证据块版式；本仓 `ReportTab` 已有原始请求与下载 | 版式差异 |
| 凭据与文件 | 上游独立 `ArtifactsTab`；本仓并入「攻击文件」 | 版式差异 |
| 导航壳 | `rt-nav-*` 分组 | 本仓导航走 `rt-tabs` / `dshp-clean-nav` |

### 5.3 当前覆盖率

| 家族 | 开始时 | 现在 |
| --- | --- | --- |
| `rt-ov-*`（概览） | 73/73 死 | **2/73** |
| `rt-skills-*`（技能库） | 53/53 死 | **22/53** |
| `rt-ledger-*`（资产台账） | 44/44 死 | **30/44** |
| `rt-collab-*`（协作） | 30/30 死 | **2/30** |
| `rt-session-map-*`（会话关系图） | 53/54 死 | **5/54** |
| `rt-proxy-*`（代理设置） | 37/37 死 | **2/37** |
| 全部死类 | 440 | **198** |

回归门：`test/skin-coverage.test.mjs`（12 例）、`test/skill-tab-entry.test.mjs`、
`test/assets-pane-rendering.test.mjs`、`test/ui-regressions.test.mjs`。

## 6. 还剩什么

| 项 | 性质 | 判断 |
| --- | --- | --- |
| `rt-settings-*` 35 死 | 版式 | 本仓 `EnvTab` 有 8 章节，不换成上游三段式 |
| `rt-r2-*` 15 死 | 版式 | `ReportTab` 已有同等信息 |
| `rt-file-*` 9 死 | 版式 | 已并入攻击文件页 |
| `rt-nav-*` 7 死 | 版式 | 导航实现不同 |
| 技能库剩余 22 死 | 子状态 | 只在上游特定筛选态出现，按需再补 |
| 资产台账剩余 30 死 | 明细面板 | 上游详情用 `rt-ledger-detail`，本仓详情在 `rt-card`；换版式需先定摘要字段 |

## 7. 怎么让改动真的生效（2026-12-08 现场教训）

改完仓库 + `npm run build:client` 之后，**页面可能一点变化都没有**。原因不是代码没写对，是宿主加载的不是本仓库：

```
~/.dsh/profiles/<profile>/node_modules/dsh-purge   →  软链接
        └── 指向 →  ~/.dsh/plugins/dsh-purge        ← 宿主真正加载的副本
```

本仓库 `D:\DeepSeek Harness\purge` 是源码工作区，**不在那条链上**。
现场实测：副本停在 `1.1.92-wxcvm.71`（12-06），仓库已经是 `.72`，所以皮肤/页面全是旧的。

一步同步 + 校验：

```sh
npm run build:client        # 先把源码嵌进 client.js
npm run deploy:check        # 只比对：副本落后几个文件
npm run deploy:local        # 覆盖同名文件（不 purge、不碰 node_modules）
```

**然后必须重启 DSH**：`client.js` 是启动时加载的，热刷新不会换掉已加载的模块。
重启后再看：技能库应有两个 pane（技能目录 / 外挂与社区包）、概览是仪表盘、
环境页多出「情报保鲜（nuclei 模板 / KEV 公告）」。

## 8. 批次 1：资源中心（2026-12-08）

按「只补能力、不追版式」的口径改的。上游把它分成四页，我们保留本仓独有的「情报」，共五页：

```js
{ label: '资源中心', pages: [
  ['sessions','会话隧道'], ['artifacts','凭据与文件'],
  ['knowledge-center','知识库'], ['skills','技能库'], ['intel','情报'] ] }
```

### 8.1 新页「凭据与文件」

- 三块可折叠：**凭据**（默认遮挡，点「显示」才展开）/ **已获得访问会话** / **攻击文件**；
- 数据全走现成只读 op：`credentials`、`access`、`attackFiles`（`lib/redteam/store-core.js:1097/1099/1142`），**没有新增写接口**；
- 比上游多两件（本次需求）：每条凭据「复制」（走 `copyWithFeedback`，失败如实报错）、顶部「导出 Markdown」；
- 导出默认脱敏；勾「导出含明文」后要再点一次「确认导出」才生效（上膛式二次确认）；
- 未选靶标时不发请求，整页只显示「先选择靶标」。

### 8.2 拆分与改名

| 之前 | 现在 |
| --- | --- |
| 资源中心 / 入口 | 资源中心 / **会话隧道** |
| （无） | 资源中心 / **凭据与文件** |
| 资源中心 / 技能与知识库（合并页） | **知识库** + **技能库** 两个入口（页内仍是同一套子页） |
| 资源中心 / 情报 | 保留（本仓独有） |

### 8.3 别名（旧深链接不失效）

`entry` / `tunnel` → `sessions`；`creds` / `files` → `artifacts`；
`knowledge` → `knowledge-center`；`skills` **独立成页**（不再折进知识库）；
`local-search` 仍是环境页的「测绘中心」，没有被知识库抢走。

### 8.4 验收

| 项 | 结果 |
| --- | --- |
| `build-client.mjs --check` | 通过 |
| `deploy-local.mjs` / `--check` | 已同步 / 0 漂移 |
| `check-page-parity` | 27 → **24**（凭据与文件的 3 项归零） |
| `check-skin-coverage` | 死类 198 → **176** |
| `npm test` | 3043 用例 / 3011 pass / 3 fail（仍是那三个外部失败） |
| 新增用例 | `test/resources-nav.test.mjs` 7 例；`skill-tab-entry` / `knowledge-center` / `low-impact-ui` / `superagent-page` 四处断言按新契约更新 |
