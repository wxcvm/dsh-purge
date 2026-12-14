# Harness 版本生命周期

关联任务：#714。

## 维护政策

- 0.2.2-rc.5：已退役；保留历史发行物，不删除用户数据，保留卸载与恢复途径。
- 0.2.3-alpha.1 / alpha.2 / alpha.3 / alpha.4 / 0.2.3：全部退出支持范围，保留历史记录。
- `>=0.3.0-alpha.1 <0.4.0-0`：整条 0.3.x 线纳入支持，避免每次小版本更新都把插件打成不兼容。
- 已验收：`0.3.0-alpha.1`（Cordis `4.2.0-alpha.4`）、`0.3.0-rc.1`、`0.3.0-rc.2`（Cordis `4.2.0`，Node `^24.22.3 || >=26.13.1`）。
- `0.4.0` 及之后：未验证，不因达到版本下限而被当作兼容。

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
