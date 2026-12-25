# Harness 版本生命周期

关联任务：#714。

## 维护政策

- 0.2.2-rc.5：已退役；保留历史发行物，不删除用户数据，保留卸载与恢复途径。
- 0.2.3-alpha.1 / alpha.2 / alpha.3 / alpha.4 / 0.2.3：全部退出支持范围，保留历史记录。
- `^0.3.0-rc.4 || ^0.4.0-0`：保留当前 0.3 稳定通道并纳入 0.4 预览线，避免同一小版本线的补丁更新被误判为不兼容。
- 验收样本：`0.3.0-rc.4` / `0.3.0-rc.5`（Cordis 4.2.1）与 `0.4.0-alpha.1`（Cordis `4.2.2-alpha.3`）。主适配目标为正在运行的 `0.4.0-alpha.1`。三个样本进入托管 CI 矩阵；夹具通过不等同于桌面或 Provider 验收。
- `0.3.0-rc.2` 及更早预览版已退出支持范围；`0.5.0` 及之后不在声明范围内。下文旧版本适配记录均为历史快照。

## 0.4.0-alpha.1 适配记录

| 项目 | 状态 |
| --- | --- |
| 宿主声明 | `^0.3.0-rc.4 || ^0.4.0-0`；保留 0.3 稳定通道并纳入 0.4 预览线，主目标 `0.4.0-alpha.1`。 |
| 官方 npm 夹具（alpha.1） | 644 个包安装成功；`check-host-fixture` 41 条 exact pin 通过，Cordis `4.2.2-alpha.3`。 |
| 自动重试 | 监听 `agent/request-finish`：只对 `error` / `aborted` 进入重试；成功请求只透传，宿主 `retryPolicy`（含拒绝）始终优先。 |
| 回退工作区 | 0.4 用 `sessionIds` 与 `environments/mainDirectory` 解析；仅在旧 rc.4 无新 API 时回退 `workspace.path`，多义时不猜。 |
| 红队预设 | 移除 `list-agents` 子路径、workflow worker-thread/ptc、tool-workflow、tool-ralph 五条退役行；旧副本定点清理并保留用户自定义行。 |
| 补丁体检（0.4 alpha.1，开语法） | 95 条：8 已命中、66 待打、19 不适用、2 按既有策略跳过、0 缺文件、0 语法错误、0 非幂等。 |
| 单测与自检 | `npm test` 3389 项：3355 通过、0 失败、34 跳过；`npm run verify` 通过；`npm run check:self` 29 通过、4 项宿主未定位跳过。 |
| 托管 CI | PR #721 的 12 项检查全部通过（Windows/Ubuntu、rc.4/rc.5/alpha.1、实际打包安装、UI/API）。 |
| 真实桌面 / Provider | 本轮未切换生产 profile；需重新安装/加载候选包并重启后再验收，不能由夹具测试替代。 |

## 本次适配记录（0.2.3-alpha.3 → 0.3.0-alpha.1）

| 项目 | 状态 |
| --- | --- |
| 版本声明、最低版本检查、锁文件 | 已改为 `=0.3.0-alpha.1` |
| 官方 npm 夹具补丁体检（`patchDoctor`，语法校验开启） | 95 条定义：68 待打、8 已命中、18 不适用、1 缺文件（desktop-shell 不在 npm 包内）、0 语法错误、0 非幂等 |
| `ESCALATION_GRANT_UNCONDITIONAL`（#14）0.3 锚点 | 已补 `displayReason` 版沙箱升级分支，实测命中 2 处 |
| 宿主包改名（`dsh-tool-executor-*` → `dsh-tool-registry-*`） | 夹具与 CI 检查脚本已跟随 |
| 单元/契约测试版本门 | native 契约测试改指 0.3.0-alpha.1 |
| 真实桌面宿主（`D:\dsh`，当前 0.2.3-alpha.3） | 尚未升级到 0.3，未做桌面实机验收 |

## 0.3.0-rc.2 适配记录

| 项目 | 状态 |
| --- | --- |
| 兼容声明 | 由精确 pin 改为 `>=0.3.0-alpha.1 <0.4.0-0`：0.3.x 小版本更新不再触发 incompatible-version |
| 官方 npm 夹具（rc.2，645 包） | `check-host-fixture` 41 条 exact pin 通过；`patchDoctor`：69 待打、8 已命中、18 不适用、1 缺文件（`desktop-shell`）、1 跳过（#14，按安全断言撤除）、0 语法错误、0 非幂等 |
| 真实桌面宿主（0.3.0-rc.2） | 已解包 app.asar 并打补丁，重启后运行 |

## 0.3.0-rc.1 适配记录

| 项目 | 状态 |
| --- | --- |
| 版本声明 | `=0.3.0-alpha.1 || =0.3.0-rc.1`（两个精确版本），`dshTarget = 0.3.0-rc.1` |
| 官方 npm 夹具补丁体检（`patchDoctor`，开语法校验） | 95 条：70 待打、8 已命中、16 不适用、1 缺文件（`desktop-shell` 不在 npm 包内）、**0 skipped、0 语法错误、0 非幂等**（比 alpha.1 多命中 2 条） |
| Cordis 基线 | rc.1 用 `4.2.0`，插件 peer 已加入 `=4.2.0` |
| 真实桌面宿主 | 仍是 0.3.0-alpha.1，未做 rc.1 桌面验收 |

## 仍未验收

- 0.3.0-alpha.1 桌面安装包未发布/未安装，桌面 GUI、Apply/Restore/Uninstall 与重启流程未实测。
- 原生 PTC / native 注册表契约测试（`test/native-*-contract.test.mjs`）依赖 0.2.3 的 `dsh-tool-executor-*` 导出，0.3 已改为 `dsh-tool-registry-*` + `dsh-ptc-runtime-node`，需按新注册表重写后才能作为 0.3 证据。
- 全部旧补丁在 0.3.0-alpha.1 上的**逐条语义**复核只做到「锚点命中 + 语法通过 + 幂等」，未逐条跑真实会话。
- 9 条宿主参考契约测试（`native-approval` / `native-child-activation` / `native-model-facing-subagent` / `native-parallel-subagent` / `native-ptc-denial` / `pwsh-real-tool-host` / `prompt-real-request-boundary` / `runtime-observations-host` / `prompt-host-boundary`）在 0.3 夹具上显式 skip：它们构造的是 0.2.3 的 Session/SystemPrompt/PTC 装配（`sessions.create`、`systemPrompt.section`、`dsh-tool-executor-*`），0.3 已分别改成 `sessions.prepare`、分层 SystemPrompt 与 `dsh-tool-registry-*`。跳过是显式的，重写后才会重新计入证据。
- 夹具改为整包 `@deepseek-ai/dsh@0.3.0-alpha.1` + 自动解析 peer（不再用 `--legacy-peer-deps` 装夹具），否则 0.3 的 `dsh-session-store` 等传递依赖缺失。

来源：[官方发行记录](https://github.com/deepseek-ai/deepseek-harness/releases)。
