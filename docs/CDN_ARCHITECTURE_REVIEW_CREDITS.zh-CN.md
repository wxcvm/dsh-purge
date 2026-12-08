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
