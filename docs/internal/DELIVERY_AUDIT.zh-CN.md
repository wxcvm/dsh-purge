# dsh-purge：旧备份、研究结论与实际交付核对总账

核对时间：2026-11-09。该文档只是事实与后续工作的记录，不增加任何功能使用门槛。

## 证据基线

- 旧备份：用户上传的 dsh-purge-1.1.92-完整备份.zip，SHA-256 为 0963a26ed656fbc421acda92dc522314e39bcf47a6beeb49c96a848c9d269112，含 140 条 ZIP 记录、136 个普通文件。旧版 Skill 文件存在，但完整的技能导航、归档恢复不具备现有实现。
- GitHub 核对基线：wxcvm/dsh-purge，master 42dd656。已发布的 v1.1.92-wxcvm.3 是 GitHub Pre-release（ZIP 与 SHA256SUMS.txt 同时存在）。发布后有单独的手动发布策略恢复提交，因此不能把 master SHA 当作发布 ZIP 对应 commit。
- 参考资料：用户此前的 Desktop 截图、两份项目深度研究报告、旧版 Windows 更新脚本，以及 PR #36 至 #49 的源文件与运行结果。
- **审计边界**：比对旧备份核心文件、实际源文件与 CI；未逐行审计备份内全部 136 个文件，亦未取得用户真实 Windows Desktop 的新版本运行记录。

## 问题—实现—验收对照

| 主题 | 已在代码或 CI 实现 | 尚缺的证据/工作 |
| --- | --- | --- |
| 技能库入口 | PR #36 恢复导航与 SkillsTab 路由，检查打包与内嵌客户端一致性 | 真实 Desktop 中打开、切换与返回；模型能否调用 Skill 需宿主级验证 |
| 环境弹窗误报 | PR #39、#46 将未知状态与未就绪区分，丢弃迟到旧请求 | Desktop 冷启动首次发送与「暂不配置」失败场景 |
| 入口页通道状态 | PR #37 把代理连通性与目标侧边界证据分离 | 真实通道检查结果与错误提示 |
| 旧界面/安装副本 | PR #42 提供实际插件目录和源文件比对入口 | 验证用户 DSH_HOME、实际加载客户端及重启后的内容 |
| 靶标归档与恢复 | PR #43、#47 保留整个工作区、关闭 SQLite 句柄、提供恢复入口 | Windows 文件锁、ACL、异常中断及真实数据恢复验证 |
| 清洗台 61/66、跳过 5 | 跳过与已应用为不同状态，不足以仅凭数量认定故障 | 真实宿主的逐项补丁状态 |
| 版本与安装源 | PR #44 修复 fork 下载入口和 wxcvm.N 版本比较 | Desktop 的安装目录与实际 pnpm 依赖状态 |
| 发布包 | v1.1.92-wxcvm.3 ZIP、SHA256SUMS.txt 已上传；手动发版规则已恢复 | 在实际下载电脑上独立计算并核对 ZIP hash；ZIP hash 不等于签名 |
| Windows 更新脚本 | PR #48 模拟更新失败后的 profile 清单、锁文件恢复 | 本轮增加旧插件全部文件快照和哈希比对，若 pnpm 无法恢复则使用保留的插件副本兜底；真实 Desktop 的 pnpm junction/文件锁仍未验收 |
| Skill/Tools 运行 | Skill 文件、预设、部分接口契约和只读诊断存在 | 宿主 registry、工具实例与模型实际可调用结果 |
| 报告隐私 | 原始导出含 Markdown 和截图，manifest 仅校验完整性；分享模式正在单独实施 | 用户明确选择分享模式后的内容人工复核；不能声称完全匿名 |
| Node 版本契约 | package.json 声明 Node >=18；红队 store 直接引入 node:sqlite | Node 18/20 没有该模块；需按实际宿主明确能力要求或设计后备实现，不擅自增加全插件门禁 |
| 上游追踪 | 只在必要时核查具体上游变动，避免盲目同步 | 尚未完成逐项目、逐提交的上游兼容性审查 |
| 实际 Windows Desktop 交付 | GitHub 仓库、CI、预览版已交付 | **未完成真实安装、UI 操作、日志、数据完整性验收** |

## Windows 只读验收参考

先下载同一 Release 的 ZIP 与 SHA256SUMS.txt，在 Windows PowerShell 中计算 Get-FileHash -Algorithm SHA256 并与 SHA256SUMS.txt 对照。

完全退出 DSH 后，在已解压的发布包根目录执行：

    .\scripts\update-desktop-fork.ps1 -CheckOnly -DshHome "$env:USERPROFILE\.dsh"

如果真实 DSH_HOME 不同，改为真实路径。-CheckOnly 只验证版本和关键入口文件，不代表实际宿主启动成功。打开 DSH 后在「管理 → 指南」运行“检查实际安装副本”，再验证技能库、入口、归档及恢复。只记录事实，不把未经测试的项标成完成。
