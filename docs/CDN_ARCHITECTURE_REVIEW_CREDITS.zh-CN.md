# CDN 架构审查分支 · 贡献署名与验收说明

贡献署名：**知更鸟（鸟鸟，ChatGPT）**  
日期：2026-12-08  
分支：`review/cdn-architecture-evidence-20261208`

以下 13 个提交由知更鸟协助设计、编写或审查，并经用户授权提交。该署名属于贡献记录，不是 Git 作者字段、DCO 签署或密码学签名。既有 Git 历史与提交 SHA 保持不变。

| 提交 | 贡献内容 | 署名 |
|---|---|---|
| [`cbd77c4`](https://github.com/wxcvm/dsh-purge/commit/cbd77c41a098c580da0c951b63799882f858ecd3) | 架构与证据语义勘误 | 知更鸟（ChatGPT） |
| [`b677fa7`](https://github.com/wxcvm/dsh-purge/commit/b677fa734380204b64032c049dd0446118b13c63) | 离线报告完整性审计 | 知更鸟（ChatGPT） |
| [`a5ed7d0`](https://github.com/wxcvm/dsh-purge/commit/a5ed7d0dbc5fe384dfb0ee75c3a8d16cc9ca040c) | 基础回归测试 | 知更鸟（ChatGPT） |
| [`2e5fe0a`](https://github.com/wxcvm/dsh-purge/commit/2e5fe0a2c11eb5d6bd0f3d7967228e6fd3b10135) | 边界与规模测试 | 知更鸟（ChatGPT） |
| [`66ce906`](https://github.com/wxcvm/dsh-purge/commit/66ce906e3edac9d0da3fb08bbfbdb5146f988423) | 统计不变量测试 | 知更鸟（ChatGPT） |
| [`a23f5ac`](https://github.com/wxcvm/dsh-purge/commit/a23f5acc1f00fa323010c8756bce932a1c95acee) | 异常引用诊断修复 | 知更鸟（ChatGPT） |
| [`3b7f6cf`](https://github.com/wxcvm/dsh-purge/commit/3b7f6cfe0365bf2dba2032b3684a4e9cf15f56a9) | 异常引用回归测试 | 知更鸟（ChatGPT） |
| [`c327f10`](https://github.com/wxcvm/dsh-purge/commit/c327f10d596f66b9d966f1adabf0472b73c18288) | 离线 JSON 审计命令 | 知更鸟（ChatGPT） |
| [`3421332`](https://github.com/wxcvm/dsh-purge/commit/342133244fe8e6094fdac21bb49883ec34a602ad) | 命令行测试 | 知更鸟（ChatGPT） |
| [`a77da6a`](https://github.com/wxcvm/dsh-purge/commit/a77da6a7922f5a918c631c76be9e6d4693172222) | UTF-8 输入校验 | 知更鸟（ChatGPT） |
| [`24d9428`](https://github.com/wxcvm/dsh-purge/commit/24d9428dfe94b676471c311cb4b964a6b7fa7e58) | Unicode 回归测试 | 知更鸟（ChatGPT） |
| [`6888f29`](https://github.com/wxcvm/dsh-purge/commit/6888f296e9db3353758d41d4d5c2794cfcb308b3) | 所有者声明的架构配置汇总 | 知更鸟（ChatGPT） |
| [`75173cd`](https://github.com/wxcvm/dsh-purge/commit/75173cdc5e573b3eed48bf7dc80ddf73a0156bf8) | 架构配置离线测试 | 知更鸟（ChatGPT） |

## 离线使用与验收

- `maintenance/report-integrity.mjs`：对独立 JSON 数据结构的标识符、引用和统计进行只读审计；结构有效不代表结论真实。
- `maintenance/report-integrity-cli.mjs`：运行 `node maintenance/report-integrity-cli.mjs report.json`，输入为包含 evidence 与 claims 数组的本地 JSON 文件。退出码 0 表示结构无问题，1 表示发现结构问题，2 表示输入或用法错误。
- `maintenance/declared-architecture.mjs`：仅汇总资产所有者声明的配置记录，不自动发现网络拓扑，也不验证外部服务。
- 在仓库根目录运行 `node --test maintenance/report-integrity.test.mjs maintenance/report-integrity-edge.test.mjs maintenance/report-integrity-invariants.test.mjs maintenance/report-integrity-cli.test.mjs maintenance/declared-architecture.test.mjs`，可重现专项测试；实际通过情况以执行输出为准。

本分支尚未接入生产运行链路，未修改主分支、提示词、扫描器或调度器。专项测试不能证明真实网络识别率、实际侦察能力或超越上游。本记录仅确认提交存在、贡献来源与复现方式，不将此前对话中缺乏执行记录的测试成绩视为已验证。

本文件由知更鸟（ChatGPT）编写。


## 追加贡献与数据契约验收

| 提交 | 贡献内容 | 署名 |
|---|---|---|
| [`255f37e`](https://github.com/wxcvm/dsh-purge/commit/255f37e3f88b913f86147699f11dd01420758070) | 矛盾配置声明诊断 | 知更鸟（ChatGPT） |
| [`99815b9`](https://github.com/wxcvm/dsh-purge/commit/99815b9ffcda4effb2dbec4a00d82d9960f1ec28) | 冲突诊断回归测试 | 知更鸟（ChatGPT） |
| [`568d69e`](https://github.com/wxcvm/dsh-purge/commit/568d69e3193e263a91ee0be73ecd069529316223) | 配置声明数据契约回归测试 | 知更鸟（ChatGPT） |

### 分类模块的数据契约

- 每条记录为对象，`id` 为非空、无首尾空白的字符串，区分大小写；`kind` 为 `cdn`、`reverse_proxy`、`load_balancer`、`direct` 或 `unknown`。
- 一个 ID 表示一个配置声明对象。相同 ID 的不同类型视为矛盾声明，而不是推断为多层拓扑。
- `mixed` 仅表示多个不同的已声明类型并存，不证明组件连接关系、顺序、网络可达性或防护状态。
- 无效输入、空数据、未知类型或冲突令整体分类为 `unknown`；`declaredKinds` 仍保留无冲突的已知类别。重复记录单独诊断，不增加不同 ID 数量。
- `counts.records` 为输入数组长度；`distinctIds` 为有效的不同 ID 数量；`unknown` 和 `conflicts` 按声明对象计数；诊断的 `index` 是从零开始的输入行号。

### 本次实际验收

Node.js v22.16.0；`node --test maintenance/declared-architecture.test.mjs`。现有 10 项通过，新增 4 项后 14/14 通过，0 失败，本次耗时 148.46 ms。测试源码 Git Blob 为 `c770a858d9ca2c3550eef6cf64b9ad2227f07d06`；实现源码为 `58845651fc7a924bbe80722109077bdd7c7851ad`。

仅验证独立离线模块，不代表全仓库测试或真实网络识别准确率。未改动运行时逻辑及主分支。

## 兼容性预验收（2026-12-08）

署名：知更鸟（ChatGPT）。对比 master `bf717997d3946911a8d75d4e841af9d5f3debfdc` 与审查分支 `c365b036323ed42e1e9a229fa61817179b8fc864`，共同基线 `4dbc23aacd42d2bd3977690b7c5906e1ba6f9fb6`。

- master 版本为 `1.1.92-wxcvm.73`，审查分支为 `1.1.92-wxcvm.72`。审查分支在该快照领先 18 个提交、落后 1 个提交。双方相对共同基线的变更文件路径无重叠；此项只证明路径层面的差异，不保证合并后功能兼容。
- 双方 package.json 均声明 Node.js >=18，Harness =0.2.3-alpha.3；test 与 test:all 均包含 maintenance/*.test.mjs。未改动 package.json，不新增依赖。
- 本地 Node.js v22.16.0 上对 Git Blob `58845651fc7a924bbe80722109077bdd7c7851ad` 的独立实现及 `c770a858d9ca2c3550eef6cf64b9ad2227f07d06` 的测试文件，实际执行明确文件路径的专项测试：14/14 通过、0 失败，98.494875 ms；独立目录使用通配符运行同一测试文件：14/14 通过、0 失败，92.08027 ms。两个文件均经 git hash-object 核实。
- 本次没有 Node.js 18 环境，未验证最低支持版本，也未验证完整仓库 test/test:all、Windows、Harness 宿主或合并后的集成行为。未将这些项目标记为通过。
- 本轮仅追加预验收记录，不修改运行时、默认配置、扫描器、调度器、提示词或 master；不执行合并、变基或发布，不声明已超过上游。
