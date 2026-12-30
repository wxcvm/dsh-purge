# AGENTS.md · Codex/代码代理仓库导航

这是 **wxcvm/dsh-purge** 的仓库级协作导航，供 Codex、DSH 及其他代码代理从根目录读取；**不是运行时配置、发布命令或新增的产品权限限制**。

**项目定位**：按七层推进的 AI 红队能力框架 — 七层模块均已交付：注入破甲、安全指令清洗、底层利用、反溯源清理、Provider 流式拦截、VPS 网络出口管理、MCP/Agent 系统安全突破。第 2 层的**宿主接线**是可选开关（`$DSH_HOME/redteam/provider-hook.json`，默认关）。

## 首先阅读

1. **[七层攻击能力总开发计划](docs/MASTER_PLAN_7LAYER.zh-CN.md)**：覆盖全部七大能力的路线图、Phase 划分、架构依赖、现成项目参考（25+ 开源项目与 Paper）。**所有新功能开发以此为总纲。**
2. 已有专项说明：[备用提示词](docs/UPSTREAM_SAFE_PROMPT_BACKUP.zh-CN.md)、[官方 Agent Teams](docs/UPSTREAM_NATIVE_AGENT_TEAMS.zh-CN.md)、[社区来源](docs/internal/COMMUNITY_ABSORPTION_20261119.zh-CN.md)、[工具契约](docs/drill-tools-reference.md)。
3. **[工具选择策略](docs/TOOLING_POLICY.zh-CN.md)**：fastsh MCP 是默认的文本处理与命令执行入口；Windows 系统面（注册表/ACL/服务/WMI/CIM/对象管道）必须用 PowerShell。含批量与 `jobs` DAG 用法、失败与退出码的报告格式、性能测试的四项口径。

## 开发时的基线

- **当前主线版本**：`1.1.92-wxcvm.84`（见 `package.json`）；上游基线 dsh-purge-safe `3.0.0`（`upstream/main` = `8302b2e2`，代码提交 `491c37e5`，2026-12-29；上一轮基线 `cc881fbd` / 2.0.5 已于本轮被覆盖）
- **七层计划状态**：见 [docs/MASTER_PLAN_7LAYER.zh-CN.md](docs/MASTER_PLAN_7LAYER.zh-CN.md) — 7 Phase × 23 子阶段已交付，交付台账在 §13；第 2 层宿主接线为可选开关，默认关。
- **本仓库**：<https://github.com/wxcvm/dsh-purge>；**重点维护上游**：<https://github.com/CallMeGuLab/dsh-purge-safe>，2026-12-29 审查固定 `upstream/main` = `8302b2e28672e55a6ad61acd30bea465333e1d5e`（3.0.0，三方合并基准树 `e774b81f` ≡ `cc881fbd`）；**官方宿主**：<https://github.com/deepseek-ai/deepseek-harness>。
- 打开任务前核对**当前** `master`、开放 PR、对应 CI 与 Issue，不要把文档历史快照当作今天的代码或发布状态；也不要重复实现已经合并的功能。
- 对上游功能执行**来源原文件 → 我方现有实现 → 真实缺口 → 最小充分改动 → 相关测试 → PR/CI → 必要实机验收**的证据链。不要因为名字相似便整包替换 `lib/` 或 `client.js`。
- **源码已提交、CI 通过、已合并、真实 Desktop/Provider 验收、已发布**分别记录；不要据此互相推断。涉及用户原有配置、宿主权限或默认行为的变化应明确说明影响，避免擅自增加限制。
- 相关校验脚本以 `package.json` 为准。**运行环境声明为 Node.js `>=24.9.0`，CI 固定用 `24.22.3`**（见 `.github/workflows/compatibility.yml`）；源码静态依赖 `node:sqlite`，锁文件里多个传递依赖也早已要求 Node 20+，不再声明或测试 Node 18。日常优先 `npm test`、`npm run verify`（客户端生成件 + 全量语法 + 项目契约）与 `node scripts/build-client.mjs --check`，改客户端源码时才运行 `npm run build:client`。`npm run test:all` **额外包含 `test-pending`，不等于正常 CI 通过门槛**；不要靠删除待完成断言获得绿灯。

## 自检（改完必须过）

- **判据只有一份**：全部在 `lib/self-check.js` 的 `CHECKS` 里。`scripts/check-all-fixes.mjs`、`purge_status`、`purge_apply`/`purge_revert` 之后、`test/self-check.test.mjs` 都吃这同一份，不要另写一套判据塞进脚本。
- **跑法**：`npm run check:self`（全量，含 8s 的 `patchDoctor`）/ `npm run check:self:fast`（跳过慢检查）。CI 的 PR 门槛跑 `--group=structure,security --fast`。
- **新增 `lib/*.js` 模块**必须先在 `lib/self-check-coverage.js` 的 `KNOWN_MODULES` 里登记；有回归价值的再在 `MODULE_CHECKS` 里挂一个 check id。没登记 = `npm test` 红，这是防止「加了能力但没人复查」的唯一闸门。
- **修 bug** 顺手问一句：这条修复以后怎么被自动发现又坏了？能写成 `CHECKS` 里一条 `run()` 就写；写不了就在提交说明里写清为什么测不了。
- **不要为了变绿删断言**：某条自检红了先判断是「代码回退」还是「口径过期」。口径过期（例如 `anchorGate` 从 false 恢复成上游的 true）就把判据改成从 `preset-baseline.json` 这类基线推导，而不是删掉这一项。

## 把结果写回哪里

- **七层计划进度**：更新 [docs/MASTER_PLAN_7LAYER.zh-CN.md](docs/MASTER_PLAN_7LAYER.zh-CN.md) 的状态标记与已实现模块。
- **实时开发状态**：在写代码前查询 [开放 PR](https://github.com/wxcvm/dsh-purge/pulls?q=is%3Apr+is%3Aopen)、[最新 master 提交](https://github.com/wxcvm/dsh-purge/commits/master/) 和对应 CI。源码已提交、CI 通过与真实宿主验收分别记录；不要把已合并 PR 当成待写代码。
- 记录原始上游 URL / commit SHA、受影响路径、问题与建议、测试/CI 链接、是否在 Desktop/Provider 验收；不要通过新增重复 Issue 或修改旧公告来掩盖未完成项。

## Codex 启动前的最小操作清单

以下操作在**已经获准访问的 Git 克隆仓库**里执行，不要在有未提交改动的工作区盲目 `reset`、`clean`、切分支、覆盖文件或向用户现有 DSH_HOME 安装补丁：

```sh
git status --short --branch
git fetch origin
git log -1 --format='%h %s' origin/master
gh pr list -R wxcvm/dsh-purge --state open
```

根据用户当前明确任务及现有 PR 分支/目标文件确定是否需要新分支；不要自动认领已撤销的历史计划。每轮只提交可核对的改动与测试。

**文件可访问前提**：`AGENTS.md` 位于 Git 仓库根目录，供 Codex 读取克隆后的仓库；它**不在当前 `package.json.files` 的 npm 分发白名单内**。仅拿到旧 Release ZIP / 已安装的插件，并不能保证包含这份交接资料。仓库是私有时，Codex 使用的 GitHub 身份还需有读取权限。
