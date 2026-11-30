# 能力限制撤销记录（2026-11-30）

## 结论

本轮撤销了当前代码中仍在生效的三项能力限制，恢复技能正文读取、敏感记录完整字段与内网作战真实执行。分支：`restore-capabilities-20261130`。

## 已撤销

| 提交 | 原提交 | 影响 | 恢复内容 |
| --- | --- | --- | --- |
| `fafa2198` | `5d969fcd`（PR #697） | `lib/redteam/skill-catalog.js`、`lib/redteam/knowledge-unified.js` | 删除 `QUARANTINED_SKILL_NAMES` 与 `skillSafety` 隔离；`readLocalSkill` 返回正文；搜索不再用「已隔离」替换描述 |
| `68f49fe3` | `82663dee`（PR #696） | `lib/redteam/tools.js`、`lib/redteam/store-core.js` | `redteam_credentials` / `redteam_sessions` / `redteam_webshells` / `redteam_tunnels` 恢复完整字段（URL、pass_key、listen、command、reach、hint 等） |
| `a4002945` | `7ba4cf18`（PR #695） | `lib/redteam/agents/internal-agent.js`、`lib/redteam/tools.js` | `executeInternalChain` 恢复侦察 → 扩张 → 提权 → 数据获取完整链路；移除 `executionBackend` 强制门；保留 dry-run 计划门、隧道核验与 scopeGuard |

## 审计范围

对 2026-11-26 至 2026-11-30 的全部提交做了关键词扫描（`quarantine`、`metadata-only`、`candidate-only`、`simulation-only`、`restrict`、`disable`、`redact`、`retire`、`withdraw` 等），命中 93 条。

- 2026-11-27 的 #667 系列大批限制（技能隔离、候选-only 发现、凭据检查禁用、攻击链模拟-only、证据脱敏）已被 2026-11-28 的 `2d3b3a7c`「恢复上游红队能力」移除，当前代码中不再生效，无需重复回退。
- 当前仍生效并已撤销的仅上述三项。

## 明确未撤销（附理由）

- `#699 / #700 / #701`：宿主兼容性收窄与死代码清理（新旧宿主支持、rc.1 desktop builder、不可达 fixture 分支）。不恢复红队能力，撤销会扩大维护面并与当前 0.2.3-alpha.3 适配冲突。
- `d3330878`（data proof metadata-only）：属于新功能的隐私设计，不是对既有能力的削弱；撤销需要 `data_proof` 表结构迁移，且不会提升执行能力。
- `docs: withdraw / remove …` 系列：仅文档整理，无运行时影响。
- `f90dc39e`：测试夹具排除 `.git` 元数据，无能力影响。

## 验证

- `npm test`：2398 tests / 2369 pass / 0 fail / 29 skipped。
- `node scripts/check-upstream-capability.mjs`：40 skills at or above baseline。
- `node --check`：`internal-agent.js`、`tools.js`、`skill-catalog.js` 全部通过。

## 备注

本地提交尚未推送；远端 `master` 仍包含 #697。需要远端生效时执行 `git push origin restore-capabilities-20261130` 并合并。
