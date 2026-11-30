# AGENTS.md · Codex/代码代理仓库导航

这是 **wxcvm/dsh-purge** 的仓库级协作导航，供 Codex、DSH 及其他代码代理从根目录读取；**不是运行时配置、发布命令或新增的产品权限限制**。

**项目定位**：七层全栈 AI 红队攻击能力平台 — 从注入破甲到 Provider 流式拦截、安全指令清洗、底层利用、反溯源清理、VPS 网络出口管理，到 MCP/Agent 系统安全突破。

## 同步与吸收的执行要求

接手任务先读当前工作树实际生效的 AGENTS.md，区分本地工作树、远端目标和历史快照。只读分析和实际移植分开记账；下列规则是协作验收要求，不改变产品权限。

1. **执行前披露**：动手同步、修改或合并前，列明来源分支与版本、目标范围、限制和排除项。执行中发现范围变化要说明，不擅自缩小范围后仍按原任务汇报。
2. **全面对账**：检查源码、功能、UI 页面、设置项、依赖、接口和测试覆盖。逐项列出上游来源、我方现状和差异；不移植也照样入账。不适用、未核实和确实缺失分别标记。
3. **区分排除原因**：逐项说明是安全限制、技术不兼容还是工程取舍，不混淆；只记录存在和影响而不展开某些细节的项目，也要明标该边界。
4. **真实验证**：分别记录代码存在、入口可见、功能接通、实际运行成功；静态检查、模拟测试、CI 与实际环境验收不互相代替。
5. **提交可核查证据**：对应项目附具体文件路径、来源与目标 Commit、PR 或可核对的测试结果；证据只支持实际验证过的层级。
6. **准确汇报完成度**：缺失、未核实、未接通、未实测都明列；部分吸收不称为全部吸收。
7. **保留差异记录**：把来源、差异、处置理由和证据写入现有项目台账；保留未吸收、未核实和待验收项，下一轮同步从这些记录继续逐项对账。

## 首先阅读

1. **[七层攻击能力总开发计划](docs/MASTER_PLAN_7LAYER.zh-CN.md)**：覆盖全部七大能力的路线图、Phase 划分、架构依赖、现成项目参考（25+ 开源项目与 Paper）。**所有新功能开发以此为总纲。**
2. 已有专项说明：[备用提示词](docs/UPSTREAM_SAFE_PROMPT_BACKUP.zh-CN.md)、[官方 Agent Teams](docs/UPSTREAM_NATIVE_AGENT_TEAMS.zh-CN.md)、[社区来源](docs/COMMUNITY_ABSORPTION_20261119.zh-CN.md)、[工具契约](docs/drill-tools-reference.md)。

## 开发时的基线

- **当前主线版本**：`1.1.92-wxcvm.40`（见 `package.json`）
- **七层计划状态**：见 [docs/MASTER_PLAN_7LAYER.zh-CN.md](docs/MASTER_PLAN_7LAYER.zh-CN.md) — 已拆分 7 Phase × 23 子阶段，正在实施中。
- **本仓库**：<https://github.com/wxcvm/dsh-purge>；**重点维护上游**：<https://github.com/CallMeGuLab/dsh-purge-safe>，2026-11-20 审查固定提交 `cc881fbd68b891772330c6b0d275b0c971794e00`；**官方宿主**：<https://github.com/deepseek-ai/deepseek-harness>。
- 打开任务前核对**当前** `master`、开放 PR、对应 CI 与 Issue，不要把文档历史快照当作今天的代码或发布状态；也不要重复实现已经合并的功能。
- 对上游功能执行**来源原文件 → 我方现有实现 → 真实缺口 → 最小充分改动 → 相关测试 → PR/CI → 必要实机验收**的证据链。不要因为名字相似便整包替换 `lib/` 或 `client.js`。
- **源码已提交、CI 通过、已合并、真实 Desktop/Provider 验收、已发布**分别记录；不要据此互相推断。涉及用户原有配置、宿主权限或默认行为的变化应明确说明影响，避免擅自增加限制。
- 相关校验脚本以 `package.json` 为准。**CI 用 Node 24**（见 `.github/workflows/compatibility.yml`），源码里有 `node:sqlite`，不要凭 `engines: >=18` 就在 Node 18 上判断测试是否应成功。日常优先 `npm test` 与 `node scripts/build-client.mjs --check`，改客户端源码时才运行 `npm run build:client`。`npm run test:all` **额外包含 `test-pending`，不等于正常 CI 通过门槛**；不要靠删除待完成断言获得绿灯。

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
