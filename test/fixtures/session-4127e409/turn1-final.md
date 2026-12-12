军火库已从「元数据目录」加深为「可执行手册」：新增 runbook 渲染层与 113 条命令模板，目录 134→167 条资源、9→13 条能力链，CLI 与 agent 双侧接线，`go build ./...` 与两个包的测试全绿。
[SS] 把 ARTEX 的 arsenal 补上「这一步到底敲什么」，并按你列的十类能力扩展资源与能力链。

## 1. 新代码

**runbook 层**（[arsenal/runbook.go](</D:/DeepSeek Harness/ARTEX/repo/arsenal/runbook.go>)）
- `Render(planID, vars)`：编译能力链 → 逐阶段展开资源 → 用 `usage` 模板渲染命令；`{{name}}` 缺值原样保留并汇总进 `missing`，不猜 IP/域名/口令。
- `Markdown()`：执行前硬条件（目标、档位、噪声峰值、缺值）+ 阶段 + 勾选步骤 + 命令块 + 退出条件，可直接贴交接单。
- 纯函数输出：无时间戳、map 遍历已排序，同输入必同输出（有确定性测试）。

**schema 扩展**（[arsenal/catalog.go](</D:/DeepSeek Harness/ARTEX/repo/arsenal/catalog.go>)）
- `Resource.Usage []string`，`Validate` 里校验占位符语法——模板写错会让目录加载失败，而不是运行时静默出错。

**CLI**（[cmd/artex/arsenal.go](</D:/DeepSeek Harness/ARTEX/repo/cmd/artex/arsenal.go>)）

```bash
artex arsenal runbook web-to-rce --target 10.0.0.5 --lhost 192.0.2.10
artex arsenal runbook credential-access --set domain=CORP --set user=alice --json
artex arsenal runbook intranet-pivot --target 10.0.0.5 --out runbook.md --strict
```

`--strict` 有缺值时退出码 1（CI/交接闸门）；`arsenal show` 增列命令模板；`arsenal plan --json` 现在真的输出 JSON（之前 no-arg 分支忽略 `--json`）。

**agent**（[agent/tools_arsenal.go](</D:/DeepSeek Harness/ARTEX/repo/agent/tools_arsenal.go>)）
- 新工具 `arsenal_runbook`：先 `arsenal_search plan=<id>` 选型，再取逐步命令，抑制模型自编参数。
- `arsenal_search` 结果加 `has_usage`，模型能判断哪条资源有现成命令行。
- 两个工具都进 planner 与 worker 工具集。

## 2. 目录扩展（167 条 / 13 链 / 113 条带模板）

| 分类 | 资源 | 本轮新增举例 |
|---|---|---|
| exploit | 21 | pocsuite3、afrog、xray |
| evasion | 14 | Inceptor、Nimcrypt2、sgn、Ekko |
| credential | 22 | nanodump、lsassy、SharpDPAPI、cloudfox、aws-cli、traitor |
| c2 | 17 | AdaptixC2、Merlin、emp3r0r |
| covert | 15 | WireGuard、nps、dnscat2 |
| automate | 24 | masscan、amass、rengine、prowler |
| exposure | 17 | GHunt、Sherlock、Maigret、SpiderFoot、socialscan、Epieos |
| persistence | 11 | SharPersist |
| implant | 16 | Speakeasy、Malwoverview |
| resilience | 10 | ChaosBlade |

新能力链：`cloud-credential-pivot`（云凭据→横向）、`browser-session-harvest`（浏览器会话/DPAPI 回收）、`linux-privesc-root`（枚举→凭据→提权→可清理持久化）、`edr-evasion-lab`（隔离环境免杀闭环：构造→变形→三方检出对齐）。

## 3. 验证（实跑结果）

```
go build ./...                                  exit 0
go test ./arsenal/ -count=1                     ok 5.375s
go test ./agent/ -run TestArsenal -count=1      ok 7.297s
go run ./cmd/artex arsenal check                0 error / 0 warn
13 条能力链逐个 runbook --json                  全部 exit 0
```

目录分布：open 64 / lab 7 / roe 96；集成 binary 22 / builtin 9 / external 102 / manual 17 / skill 17。

文档同步：[docs/ARSENAL.md](</D:/DeepSeek Harness/ARTEX/repo/docs/ARSENAL.md>) 增 §3.1 与 usage 字段语义；[CHANGELOG.md](</D:/DeepSeek Harness/ARTEX/repo/CHANGELOG.md>) 记「深化」一节。

## 4. 边界与后续

- 目录的 `excluded` 六条保持原状（可部署勒索/擦除器、真实泄露凭据库、对第三方目标的无人值守链、签名窃取、供应链投毒、生产未授权持久化）；破坏性影响验证仍走 `artex impact drill` 的隔离根演练，runbook 不为这些条目生成命令。
- 未提交：改动都在工作区，`git status` 可见，等你确认后再 commit。
- 下一步可做：web 面板读 `PlanSummaries`+runbook；agent 执行后把实际命令回填成 finding 证据链。

状态：已完成