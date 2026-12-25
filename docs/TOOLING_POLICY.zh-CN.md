# 工具选择策略 · fastsh MCP 与 PowerShell

适用范围：本仓库及本机全部 DSH 会话。本文是操作口径，不是产品权限限制。与临时偏好冲突时以本文为准。

## 0. 判定标准

fastsh 是默认入口，PowerShell 是 Windows 系统面的专用工具。分界线是**输出形态**：文本、行、jq 可解的 JSON → fastsh；带属性的对象、需要 .NET/COM/WMI/注册表/ACL/服务 → PowerShell。

## 1. 裁决表

| 任务 | 工具 | 具体形态 |
| --- | --- | --- |
| 文件检索、内容搜索、目录枚举 | fastsh | `rg`、`fd`、`glob`/`grep` 工具 |
| 日志分析、字段切分、去重计数 | fastsh | `awk`、`cut`、`tr`、`sort`、`uniq`、`wc`、`slice`、`outline` |
| JSON / YAML 处理 | fastsh | `jq` |
| Git 检查 | fastsh | `git status`/`log`/`diff`，配合 `diff` 内建 |
| 多条互不依赖的命令 | fastsh `run_batch` | 顶层 `cwd` + `cmds: [...]` |
| 有依赖关系的批量任务 | fastsh `run_batch` | `jobs: [{ id, cmd, after: [...] }]` |
| 长驻进程、需要 stdin 的交互 | `terminal_open` | 不要塞进 fastsh 里跑 |
| 注册表、ACL、服务、WMI/CIM、AD | PowerShell | `Get-Acl`、`Get-CimInstance`、`Get-Service` |
| 对象管道、按真属性筛选 | PowerShell | `Where-Object` / `Select-Object` / `Get-Member` |
| .NET 静态调用、`Add-Type`、COM、反射 | PowerShell | 注意受限模式会挡，见 §5 |

## 2. 十一条规则的落地

1. **默认 fastsh**：任何新任务先问一句"这是文本还是对象"。文本就 fastsh。
2. **四类优先项**：文件检索、日志分析、JSON 处理、Git 检查、批量任务，一律先上 fastsh，不要先写 pwsh 再回头改。
3. **独立批量用 `run_batch` 的 `cmds`**：每条命令一个条目，不带 `after`。`max_concurrency` 默认等于 CPU 数、上限 32。
4. **有依赖用 `jobs` DAG**：`after` 声明"等谁成功"，`after_any` 声明"等谁结束（不看状态）"。下游要用上游输出时用 `$OUT_<id>` / `$FILE_<id>`，不要靠猜文件名。
5. **系统面必须用 PowerShell**：注册表、ACL、服务、WMI/CIM、AD、证书存储、事件日志结构化读取。这一条是对第 1 条的窄域覆盖，默认入口仍归 fastsh。
6. **不为统一而转换**：见 §5 的两个反面例子。判定工具看需求，不看忠诚度。
7. **不静默回退**：fastsh 失败时不要自动改用 pwsh 重跑并只报成功的那次。要报"fastsh 这条失败了，退出码 N，报错原文如此；改用 pwsh 是为了定位原因"，两次结果并列。
8. **保留真实退出码**：fastsh 非零打 `[exit code: N]`；pwsh 在 Windows 上被强杀只落裸 `exit 1` 且无 signal 标记，属终止而非命令失败，必须写明是哪一种。
9. **不静默截断**：审计、漏洞证据、构建日志、完整栈，必须 `max_output_bytes: 0`（或 ≥1 MB）。fastsh 默认上限 16384 字节，超出按 head+tail 溢出到 `%TEMP%` 文件——此时必须报出溢出文件路径，并说明原文完整性未丢失。
10. **性能测试四分开**：冷缓存、暖缓存、工具启动成本、实际执行耗时，各占一行。见 §4。
11. **两者可在同一任务内协作**：见 §6。唯一要求是每一步各带自己的工具名、命令原文、退出码、耗时，不合并成一条含糊的结论。

## 3. 失败与退出码的报告格式

任何失败或非零返回，按下面六项报，缺一项视为隐瞒：

```
工具: fastsh run | fastsh run_batch | pwsh
命令: <原文，不改写，不加/减参数>
cwd: <绝对路径>
退出码: 0 | N（来源：builtin / 外部 .exe / pwsh 进程）
耗时: 冷 X ms / 暖 Y ms
stderr / 输出: <原文，未截断>
失败点: <第一条非零或报错行，指名行号>
```

已知会被误读的两种"失败"：

- fastsh 报 `[exit code: 1]` 且命令涉及 `kill`/`taskkill`/超时 → 先看是不是终止，不要当成命令本身出错。
- fastsh 尾部 `[Nms · built-in]` 表示进程内建、无外部进程，因此没有子进程 PID 与信号；`[Nms · external]` 才是外部 `.exe`，退出码来自那个进程。

## 4. 性能测试口径

- **冷缓存**：连续执行前的第一次。必须单独跑一次并单列，不能与稳态混报。
- **暖缓存**：同一条命令第二次及以后。取稳态值。
- **工具启动成本**：fastsh 内建约 1 ms（无 spawn）；pwsh 每次调用新起一个进程，spawn 成本**不计入** `Stopwatch`，报 pwsh 数据时必须声明"不含进程启动"。
- **实际执行耗时**：pwsh 用 `[System.Diagnostics.Stopwatch]` 包住被测工作；fastsh 直接读尾部 `[Nms · built-in]` 标记。

采样纪律：至少跑两次；两次结果不一致时先怀疑目标树在被并发写入，标注为时间点采样，不要当成工具抖动。单一数据点不得作为结论。

## 5. 两个明确的反面例子

- **把对象降级成文本**：用 `icacls` 输出加正则去替代 `Get-Acl`。ACL 继承位、显式/继承来源、SDDL 只在对象里，文本解析必然丢信息。系统面就上 PowerShell。
- **把 JSON 降级成对象管道**：`ConvertFrom-Json | Where-Object` 去干 `jq` 的活。多一次进程启动、多一层类型歧义（数组展开、`null` 语义），划不来。

沙箱边界：read-only 模式下 pwsh 落 ConstrainedLanguage，`[System.IO.*]::`、`[math]::`、`Add-Type`、COM、反射会报 "only core types"。此时要么改用纯 cmdlet 原语，要么明确申请更宽的执行模式，不要假装调用成功。

## 6. 协作示例

场景：构建日志里定位失败原因，并判定是不是目录权限问题。

1. `fastsh run` — `awk '/error|failed|EACCES/{print FILENAME":"FNR": "$0}' build.log | head -50`，配 `max_output_bytes: 0`。退出码 0。
2. 命中 `EACCES` 与具体路径后，`pwsh` — `(Get-Acl 'D:\build\out').Access | Select-Object IdentityReference,FileSystemRights,AccessControlType,IsInherited`。真对象，判继承来源。退出码 0。
3. 回报时两条并列，各自带工具名、命令原文、退出码、耗时；结论句写在两条证据之后。

## 7. RTK 使用口径（实测，2026-12-19 复测）

RTK 是可选加速器，不是权威数据源。本机配置：`%APPDATA%\rtk\config.toml`（默认备份 `config.toml.bak-20261219-default`）。当前调优：关闭颜色/emoji（`display.colors=false`、`emoji=false`、`pro_hint=false`），放宽截断上限（`grep_max_results=1000`、`grep_max_per_file=200`、`status_max_files=100`、`status_max_untracked=50`），其余保持默认、`telemetry.enabled=false`。

- **Git diff 必须无损**：`rtk git diff` 默认压缩输出，对 `client.js` / `lib/redteam/client.js` 各显式截掉 107 行新增（标记 `... (107 additions truncated)`），字节 42301→28976（−31.5%）。审计、补丁提取、逐行评审一律用 `git --no-pager diff --no-ext-diff --no-color` 或 `rtk git diff --no-compact --no-ext-diff --no-color`；实测两者 SHA-1 同为 `a620a2d6ad3283b8eb7f8be3d5603f9390868d2c`，字节数、新增/删除行计数完全一致。`--no-compact` 在 RTK 1.3.0 记为 `rtk:passthrough`，节省 0，是直通而非压缩。
- **RTK rg 是摘要**：单行会被截到约 100 字符，并按文件聚合省略；尾部会给 `rtk recall <hash>` 回收提示。要完整命中原行，用 `rg -n`（fastsh 内建可用；但 `rg --version` 被内建拒绝，报 `rg: unsupported flag '--version'`、exit 2）或 `git grep -n`。`rtk rg` 退出码与 ripgrep 一致：0 有匹配、1 无匹配、2 路径/IO 错误，fastsh 均原样保留（`[Nms · external · exit N]`）。
- **rtk gain 只作趋势**：账本 `Total commands` 与分项之和多次不自洽（如 12 vs 34），`Excluded: N oversized outputs` 会把大 diff 排除出节省核算。`rtk gain --history` 必须在批次结束后**单独**读取；并发同批读到的是未结算数字。
- **rtk git status 与 git status --short** 并存时以原始 `git status --short` 为准；不要用 rtk 的摘要做文件清单取证。

## 8. fastsh 内建行为的坑（实测）

- `run_batch` 的 `jobs[].id` 必须匹配 `[A-Za-z0-9_]+`，连字符（`git-status`）会被整批参数校验拒绝（`invalid job id`），一条都不执行。用下划线命名。
- `after` 要求上游**退出码为 0**；上游是 `grep -c` 且无匹配（exit 1）时下游被 `skipped: dependency '...' failed`。合法的非零要放行时用 `after_any`。
- 批次汇总里的 `N failed` 只表示非零退出，包含合规的 `grep` 无匹配 exit 1，不等于工具故障；看每条的 `exit N` 标记。
- 内建 `grep` 是 **ERE**：`grep '^+[^+]'` 中 `+` 是量词会匹配所有行；字面加号要写 `[+]`，如 `grep -c '^[+][^+]'`。GNU BRE 写法不能直接搬。
- 内建 `awk` 的裸模式形式不可靠（`substr($0,1,1)=="+"` 作 pattern 曾返回 0，而同条件放进 `{ ... }` 块正常）；统计一律用完整动作块。
- 内建 shell 里 `$env:VAR` 不展开，要写 `$VAR`。环境里可能没有 `DSH_HOME`。
- `hash-object`/管道可用；`git diff` 的 LF→CRLF warning 走 stderr，计数走 stdout，不混。

## 9. 与既有文档的关系

本仓库的自检判据仍只有 `lib/self-check.js` 的 `CHECKS` 一份，本文不新增判据、不改运行时行为。工具选择之外的一切（提交、CI、自检、版本基线）以根目录 `AGENTS.md` 为准。
