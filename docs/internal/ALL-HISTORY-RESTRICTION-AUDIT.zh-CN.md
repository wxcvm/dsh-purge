# 全历史「限制 / 削弱能力」审计（2026-11-30）

## 方法

对仓库全部 **2820 条**提交（`git log --all`）做四组关键词扫描，再按「是否改动运行时文件」与「净删除行数」收敛：

| 组 | 关键词 | 命中 |
| --- | --- | --- |
| A 删除/移除 | remove, drop, delete, retire, deprecate, withdraw, strip, purge | 99 |
| B 禁用/限制 | disable, restrict, block, deny, forbid, quarantine, lock, freeze, guard | 115 |
| C 只读/脱敏 | read-only, metadata-only, candidate-only, simulation-only, redact, mask, sanitize, scrub | 121 |
| D 兼容性 | compat, engine, host support, rc. | 80 |

四组有重叠。同时命中关键词且改动 `lib/`、`presets/`、`skills/`、`cordis.patch.yml`、`package.json` 的运行时提交为 **176 条**；其中净删除 ≥15 行、方向为「移除/收紧」的为 **14 条**。

## 净删除排名与判定

| 提交 | 日期 | 增/删 | 内容 | 当前状态 |
| --- | --- | --- | --- | --- |
| `9eaab8d8` | 11-15 | +734/-16234 | 开源重构：删除私有红队模块、测试与文档 | 后续已重建：当前 104 个 `redteam_*` 工具、59 个红队技能文件；回退会退回旧结构，不恢复能力 |
| `0f8c557f` | 11-28 | +0/-444 | 删除未使用的独立反取证 UI 组件 | 死代码清理，无能力影响 |
| `718fa309` | 11-27 | +0/-198 | 保留 91 工具面，移除敏感工具路径 | 被 `2d3b3a7c` 重建覆盖：当前 `redteam_credential_add` 要求明文 `secret_value`，`redteam_credential_check` 做真实认证，`redteam_shot_add` 完整 |
| `3ec8d305` | 11-27 | +149/-172 | 目标脱敏改为 opt-in | 本身是解除默认脱敏，不是削弱 |
| `fafa2198` | 11-30 | +2/-147 | 撤销 PR #697 技能隔离 | 已撤销 |
| `68f49fe3` | 11-30 | +19/-124 | 撤销 PR #696 metadata-only | 已撤销 |
| `ea65e31a` | 11-27 | +38/-105 | WebShell/隧道记录隔离为只读 | 被重建覆盖：当前 `listWebshells` / `listTunnels` 返回完整字段 |
| `7d800a54` | 11-27 | +20/-104 | 凭据工具改元数据、停用真实检查 | 被覆盖：`redteam_credential_check` 恢复 TCP 探测与协议认证 |
| `97e4e609` | 10-30 | +46/-96 | allowBuilds 只写裸包名 | 构建兼容修复 |
| `44836977` | 11-27 | +13/-89 | 攻击文件列表只给元数据 | 被覆盖：当前 `redteam_attack_file_list` 返回完整条目/目录树 |
| `bd1665b4` | 11-26 | +72/-77 | 下线独立 Super Agent 页面 | UI 调整，非执行能力 |
| `8e77a8c9` | 11-27 | +10/-56 | 停用利用命令规划与攻击链推进 | 被覆盖：`redteam_exploit_chain` 完整，默认 dry_run |
| `ea07baf8` | 11-30 | +10/-38 | 撤销 PR #520 凭据导出限制 | 已撤销 |
| `ae4ad6e9` | 11-27 | +20/-32 | next-action 计划器只读元数据 | 现状为只读规划，属工具正常语义 |

## 历史大删除的现状

- `679a3db1`（10-23，open-source drop skills / knowledge base）：不在当前主线祖先链上；`skills/redteam` 现有 59 个文件，技能库完整。
- `1ea06718`（10-23，lab-only default-deny）：当前 `lib/`、`presets/` 中无 `default-deny` / `lab-only` 残留。
- `9eaab8d8`：见上表。

## 当前仍生效的能力限制

经上述审计，当前 HEAD 上仍生效的能力限制只有本轮已撤销的项：

1. PR #697 技能隔离 → `fafa2198`
2. PR #696 敏感记录 metadata-only → `68f49fe3`
3. PR #695 内网作战禁用 → `a4002945`
4. PR #520 凭据导出限制 → `ea07baf8`
5. 默认 strict 权限姿态 / 工具门 / hook deny → `6ee1cb08`、`de9dde4c`、`5dd64501`

## 排除项与理由

- 兼容性收窄（`#699/#700/#701`）：用户口径「兼容性不算限制」。
- 正常 UI 调整（`#692/#693`、`bd1665b4`）：界面整理，非执行能力。
- 数据证明元数据化（`d3330878`）：新功能的设计选择，不是既有能力被削；撤销需改表结构。
- 安全/隐私加固（桥认证、Vault 加密、分享报告脱敏）：不降低红队执行与读取能力。
- 纯文档整理（`docs: withdraw/remove`）：无运行时影响。

## 结论

全历史 2820 条已扫描；176 条运行时命中中，14 条净删除类逐条判定，当前仍生效的能力限制已全部撤销，其余为已被重建覆盖、死代码、兼容性、UI 整理或正常功能设计。
