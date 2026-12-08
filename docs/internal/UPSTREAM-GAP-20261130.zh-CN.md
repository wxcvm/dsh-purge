# 上游能力差距审计与回归记录（2026-11-30）

## 审计范围

对 `upstream`（`CallMeGuLab/dsh-purge-safe`）的四个分支逐一取 HEAD 对比：

| 分支 | HEAD | 说明 |
| --- | --- | --- |
| `upstream/main` | `8fa05a0c`（2026-11-29） | 最新提示词与自动安装脚本，主要参考 |
| `upstream/2.0.2` | `28f94bd1`（2026-11-22） | 2.0.2 稳定线 |
| `upstream/2.0.0` | `cc881fbd`（2026-11-20） | 旧稳定线 |
| `upstream/0.1.0` | `d27941ba`（2026-11-08） | 初版 |

对比维度：工具名集合、技能文件集合、`schema.js` 建表列、报告与凭据行为。

## 工具差距

上游 68 个 `redteam_*` 工具，当前 110 个。上游独有名称已全部补齐：

| 上游工具 | 处理 |
| --- | --- |
| `redteam_asset` | 已注册，转发 `coverage(phase=external)`，参数按上游 `op/asset_id/surface/web/auth/cve/app` |
| `redteam_asset_next` | 已注册，转发 `coverageQueue(phase=external)` |
| `redteam_host` | 已注册，转发 `coverage(phase=internal)`，含 `op=finding` |
| `redteam_scope_check` | 已注册，转发 `scope_review` 单目标模式 |
| `redteam_batch` | 能力并入 `redteam_asset_batch(kind=vulns)`：1–200 条、带 `request`/`response` 自动写 HTTP 证据、逐条返回拒绝原因 |

`redteam_asset_batch` 现支持 `kind=assets|assess|vulns`。

## 技能差距

上游 40 个技能文件，当前 61 个。上游独有的两个已按原文补入：

- `skills/redteam/api-data-exfil.md`（blob `63cadab3`）
- `skills/redteam/cloud-k8s.md`（blob `2ce2694e`）

两者在 `source-manifest.json` 中原本已有改编版映射（`api-attack.md`、`cloud-container.md`），本次补的是上游原文。

## 数据与报告差距

| 项 | 上游行为 | 本次处理 |
| --- | --- | --- |
| `data_proof` 样本 | `sample TEXT, query TEXT`，直接入库 | 建表加两列；旧库 `ALTER TABLE` 迁移；`addDataProof` 接受并写入；`listDataProofs` 返回；报告原样输出 |
| `evidence_ref` | 无查询参数限制 | 移除 `?`/`#`/secret 参数拒绝，长度上限放宽到 2000 |
| `interface` | 允许原始查询 | 移除「不得填原始 SQL」校验，上限 4000 |
| `note` | 不校验秘密值 | 移除 secret 值拒绝，上限 20000 |
| 报告凭据 | `options.secrets === true` 显示明文，否则 `••••` | 报告增加 `Secret` 列；`redteam_report` 增加 `secrets` 参数，默认 `true` |

## 其余存储侧脱敏

取消对模型可见文本的强制脱敏：

- `agent-attention.js`：`short()` 不再调用 `redactCredentialText`。
- `agent-work-items.js`：`safeSummary()` 保留原文。
- `operation-experience.js`：`cleanText()` 保留目标 IP/URL/域名与凭据原文；`engagement_id` 仍按上游做 SHA-256 摘要（跨靶标经验键）。

分享导出通道（`report-shareable.js`）保持脱敏，属于对外分享行为，不影响本机入库与查看。

## 不适用 / 保留差异

- 上游 `redteam_asset`/`host` 的独立覆盖度表未复制：当前统一使用 `asset_checklist` 单表，`coverage` 与专名入口共用存储与收口校验。
- 上游自动主机操作、权限推断、目标探测未移植：属于执行链设计差异，本仓保留人工确认。
- `2.0.0`、`0.1.0` 分支的工具与技能集合是 `main` 的子集，无额外独有能力。

## 验证

- `node --test test/tool-surface.test.mjs`：110 个工具声明、fixture 与文档三方一致。
- 技能目录与来源测试、能力基线：通过。
- 全量测试结果见本轮交付说明。

## 同日第二轮：前端皮肤 / 模块入口 / 上游工具名

第一轮只覆盖工具、技能、数据与报告口径，**前端与 host 入口名仍在缺口里**。第二轮把上游独有的 35 个文件全部补入并接线：

- 16 个 CSS（`ui-theme.css`、`product-shell.css`、`glass-skin.css`、`lib/redteam/*-view.css`、`unified-*`、`studio-skin`、`workbench-layout`、`detail-surfaces`、`responsive-dock`）已嵌入两个浏览器半侧；
- `ui-theme.js` / `ui-fullscreen.js` 以源码嵌入，主题选择改用上游键 `dsh-purge-safe-ui-theme` 并兼容旧键 `dshp-theme-mode`；
- `kev.js` / `team-mode.js` / `pe-enhance.js` / `pe-rules.mjs` / `send-json.js` / `text-utils.js` / `drill-grant.js` / `subagent-control.js` 全部可按上游名导入，并指向本仓真实实现；
- `redteam_batch` 工具名补齐，`bin/dsh-purge-safe.js`、`verify-patches.js`、四个 `scripts/*`、`test/redteam-core.mjs`、`docs/drill-auth-legal.html` 落位。

细节、接线点与验证结果见 [UPSTREAM_PARITY_FRONTEND.zh-CN.md]](../UPSTREAM_PARITY_FRONTEND.zh-CN.md)。
