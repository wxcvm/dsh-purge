# 2026-12-15 全面优化记录

## 范围与基线

- 以远端 `wxcvm/dsh-purge` 的 `master`（`b9e2fb4c`，1.1.92-wxcvm.77）为基线，本地 `master` 从 `8946cdfb` 快进 27 个提交后开始。
- 工作区原有的未提交 ContinueSafe / Continue 后端恢复路由改动完整保留，并纳入前端生成件重建和回归。本轮没有提交、推送、打标签或发布 Release。
- 优化原则：公开工具名、动作、返回字段、数据库表结构、默认权限与现有能力均不删减；只改内部寻址、语句复用、可见性调度、质量门禁和文档真值。

## 后端：从全量扫描改为定点读取

### 单个靶标直查

- `lib/redteam/store-core.js` 新增 `RedteamStore#getEngagement(id, { stats=false })`：只校验一个目录、读取该靶标的 `engagement.yaml`，默认不打开 SQLite、不统计其他靶标。
- `listEngagements({ stats=false })` 可按需跳过统计；默认仍为 `true`，原调用方与 UI 返回结构不变。`activeEngagementId()` 选当前库时不再对每个靶标聚合统计。
- `lib/redteam/engagement-lookup.js` 提供 `engagementFor(store, id)`，对只有 `listEngagements()` 的测试替身或注入 store 保留兼容回退。
- `tools.js` 的 8 处单靶标查询与 fofa / 本地主动测绘 / scoped CT、DNS、inventory、subdomain、intel 模块改用直查；按名称模糊匹配的入口保持原样。
- 用 24 个靶标的临时库、15 轮热缓存测量：`listEngagements().find(...)` 平均 **53.76 ms/次**，`getEngagement()` 平均 **0.88 ms/次**，本机观测约 **61×**。原先每次查询还会触达所有靶标库；回归测试用计数断言确认元数据直查和关闭统计的列表均为 0 次数据库打开。

### 批量入库复用预编译语句

- `importBundle()` 与 `savePassiveIntel()` 在单次同步事务内通过 `createStatementCache(db)` 复用 `StatementSync`。缓存只活在本次调用内，连接关闭后不会留下悬空语句。
- 覆盖 segment、asset、name、port、service、fingerprint、observation、edge、FTS 重建的全部循环内 SQL。
- 300 个资产 × 3 端口 × 各 900 条端口/服务/指纹的同一临时库微基准：优化前三次 **193.7 / 221.5 / 283.5 ms（中位 221.5 ms）**；优化后两次分别为 **中位 66.2 ms** 和 **82.0 ms**，本机约 **2.7–3.3×**，计数结果一致。测试还断言 25 个资产的批次 statement prepare 次数固定小于 40，不随行数线性增长，且重复导入仍走刷新计数与幂等逻辑。

## 前端：隐藏标签页不再空转

- 新增 `lib/ui-visibility-poll.js#createVisibilityPoll`，由 `scripts/build-client.mjs` 嵌入主客户端与内嵌演练台，跟随现有 `ui-theme.js` / `ui-fullscreen.js` 的生成方式，不再复制一份实现。
- 页面可见时保持原周期；隐藏时清除定时器且不发起请求；回到前台先立即拉取一次、再恢复原周期；重复 `visibilitychange` 不会重复注册；销毁时同时清理定时器和监听。
- 接入顶层面板：注入状态 2s、工具安装 3s、技能同步 2.5s、应用/卸载进度 450ms、Continue 状态 1.2s、Rewind 观察 1.2s；attention 保持原 interval 契约并在隐藏时短路、回到前台主动补刷一次。
- 接入内嵌演练台：社区技能与 AboutSecurity 安装状态、proxy 外的 attention 8s、自动测试列表 5s、会话地图 5s、暂停时钟 1s、智能体并发状态 5s。已自带可见性保护的 proxy pool 与 console digest 不重复改。
- 生成的 `client.js` 与 `lib/redteam/client.js` 已重建并通过 `build-client.mjs --check`；新增 4 条可见性调度测试与 bundle 嵌入断言，Rewind 隔离测试补充 helper 注入后全部通过。

## 工具链与 CI

- `package.json` / `package-lock.json` 的 Node 声明从失真的 `>=18` 改为 **`>=24.9.0`**：源码静态导入 `node:sqlite`，锁内 `proxy-agent` 等传递依赖已要求 Node 20+，官方运维文档也早写明完整 SQLite 需要 22.13+。测试把旧声明纠正为可执行的 semver 断言（24.8 拒绝、24.9 接受）。
- 9 个 workflow 的 Node 版本统一固定为已验收的 **24.22.3**；根项目依赖安装全部改为 `npm ci --ignore-scripts --omit=optional`，不再 `--package-lock=false` 绕过锁文件。
- `compatibility.yml` 的 `api-contracts` 不再在 push / dispatch 时切到自托管机器：2026-12-14 的主线运行显示 Windows 自托管 runner 的 `actions-runner/externals/node24/bin/node.exe` 缺失，checkout 即失败，另一轮长期排队。现在 PR、push、手动触发全部走 GitHub 托管 Ubuntu/Windows；自托管 workflow 保留为手动诊断，不再阻塞发布门禁。
- 验收矩阵补齐 `0.3.0-rc.1`，两个平台均覆盖 `0.3.0-alpha.1 / 0.3.0-rc.1 / 0.3.0-rc.2`。清理夹具脚本中已不可达的 `0.2.2-rc.5` 特判，手动 Windows 兼容 workflow 的校验版本同步为默认 `0.3.0-rc.2`。
- 首次真实托管运行发现 `api-contracts` 仍拿 `0.3.0-alpha.1` 去校验脚本默认安装的 `0.3.0-rc.2` 夹具；已将校验改为 rc.2，并把“默认夹具与校验版本必须一致”加入项目契约，防止后续升级再次错配。
- 新增 `npm run verify`：`check:client`（生成件一致）+ `check:syntax`（906 个 JS 模块）+ `check:contract`。Release 工作流在打包前执行同一门禁。

## 文档真值与防漂移

- 新增 `scripts/check-project-contract.mjs` 与 `test/project-contract.test.mjs`，一次核对：Node semver、DSH 范围及 target 归属、锁文件根元数据（含 bin/engines/peer/optional）、三语 README 的当前版本/宿主范围/Node 要求/过期徽章、AGENTS 基线、workflow 精确 Node pin 与禁止绕过锁文件、兼容门禁不得路由自托管、默认夹具校验版本。
- 中/英/日 README 更新为 Node `>=24.9.0`、DSH `0.3.x` 徽章和当前定位；`AGENTS.md`、`docs/OPERATIONS_GUIDE.zh-CN.md`、`docs/RUNTIME_OBSERVATIONS.zh-CN.md`、`docs/compat-maintenance.md`、`docs/local-ci.md` 同步。历史发布说明、日文/英文发行历史与 `docs/internal` 快照不重写。
- 移除误跟踪的本机状态文件 `.local/state/gh/device-id` 并把 `.local/` 加入忽略。

## 验收结果（本机 Windows，Node v24.20.0）

| 检查 | 结果 |
|---|---|
| `npm run verify` | 通过：生成件一致；906 个 JS 语法通过；契约通过（3 README、9 workflows） |
| `npm test` | 最终工作树复跑：**3307 tests / 3277 pass / 0 fail / 30 skipped**，约 29.7s |
| 最终清理后定向回归 | 28/28 通过（manifest、契约、浮动窗、可见性轮询、入库、直查） |
| `npm run check:self:fast` | **27/27 通过**，0 skip、0 pending |
| 新增后端测试 | 靶标直查 3 条 + 入库语句复用 1 条，全部通过 |
| 全部 workflow YAML | 9/9 可解析 |
| `node scripts/check-packlist.mjs` | 通过：856 个文件，tag `.77` 指向基线提交，凭据/开发件排除 |
| `npm audit --omit=dev` | 生产依赖漏洞 0 |

## 未在本机证明的边界

- 托管 CI 需要推送后才会真正运行；本轮没有推送，因此“本机全量测试通过”不替代远端 Actions 绿灯。
- 性能数字是单机临时库微基准，用于确认删除的是每次调用的固定开销，不是绝对吞吐承诺。
- 没有启动真实浏览器做帧率或网络面板采样；前端结论来自调度单元测试、源码生成件校验、全量 UI/客户端契约测试，未宣称桌面端视觉实机验收。
- 既有 Continue 改动的宿主真实恢复流程仍以真实 DSH 会话为准；本轮只保证单元回归与生成件一致。
