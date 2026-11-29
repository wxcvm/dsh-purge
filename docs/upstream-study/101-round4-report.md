# 101 · 第四轮落地报告

第三轮（`44c104c2`）清掉停摆时钟、运行时铺装、H5/H6 与增强客户端状态机。这一轮把
剩下的四件事做完：构建链、校验脚本、运行时接入、依赖漏洞，并把增强功能补上一个
能肉眼验收的界面。

## 一、构建链：`scripts/build-cve-db.mjs`

**先离线**：默认只从本地已下载的原始文件构建，不联网。目录里认五个源（都可选，
至少给一个 CVE 源）：

| 文件 | 内容 |
| --- | --- |
| `cvelistV5/` | CVE 记录（目录树里的 `.json`，或单个 `.ndjson`） |
| `kev.json` | CISA KEV |
| `epss.csv` | EPSS 分数 |
| `exploitdb.csv` | ExploitDB 索引 |
| `poc-repos.json` | PoC-in-GitHub |

三道闸门：

1. 没有 `--from` → 退出码 2。
2. 解析不到任何 CVE → 退出码 3（**拒绝产出空库**，空库比没有库更危险：面板会显示"已就绪"）。
3. `better-sqlite3` 绑定不可用 → 退出码 4，并说明要装依赖。

产物：`kb/cve.db`（`PRAGMA user_version = 4`，五张表）+ `intel/manifest.json`
（`version / built_at / sha256 / size / sources`，与 `intel-manifest.js` 的协议一致）。

`--dry-run` 只打印计划，不写盘。

## 二、校验脚本：`scripts/check-cve-db.mjs`

复用 `validateCveDbFile`，退出码 0/1，`--json` 给机器读。失败时按 code 给可操作提示
（`MISSING` → 先跑构建；`NO_SQLITE` → 先装依赖；`VERSION_TOO_OLD` → 期望版本 vs 实际版本）。

## 三、运行时接入：`prepareRuntimeDirs`

`lib/redteam/index.js` 新增导出，并在 `installPreset()` 开头调用：

- **默认 dry-run**：只把"将会创建哪些目录"写进日志，不落盘。
- 要真建必须显式设 `REDTEAM_RUNTIME_CREATE=1` 或传 `create: true`。
- 与上游"点应用就铺"不同：写盘的决定权留给用户，插件启动不该悄悄建目录。

## 四、增强功能的自测页

`lib/prompt-enhance.js` 新增 `enhancePage()`，`GET /dsh-purge/prompt-enhance` 返回一个
最小页面：文本框 + 模式选择 + 按钮 + 结果区，直接调真实 POST 路由，失败时显示失败码。

**为什么不是宿主输入框的按钮**：宿主输入框是 `ui-conversation` 拥有的 Lexical 编辑器，
挂按钮要走 `conversation.input.dock` 槽位贡献；该槽位的 props 契约只存在于宿主的压缩产物里
（`lib/client.js` 是 minified），拿不到 `draft` / `setDraft` 的准确形状。盲写一个读不到草稿
的按钮，比没有按钮更糟。自测页是我们自己的面：服务端渲染、无构建步骤、能肉眼验收整条链路。

宿主输入框按钮仍是待办，前置条件是拿到槽位契约。

## 五、依赖漏洞：4 high → 0

`npm audit` 报 4 个 high，全部来自 `proxy-agent@6` 的传递依赖
（`basic-ftp` → `get-uri` → `pac-proxy-agent` → `proxy-agent`）。

升级到 `proxy-agent@^8.0.3` 后 audit 归零，但 v8 是**纯 ESM、只导出具名 `ProxyAgent`**，
而 v6 是 CJS、走 `default`。两处 import 会直接炸在模块加载阶段：

- `lib/redteam/proxy-network.js`
- `lib/update.js`

改成命名空间导入 + 双形态取值：

```js
import * as proxyAgentPackage from 'proxy-agent'
const ProxyAgent = proxyAgentPackage.ProxyAgent ?? proxyAgentPackage.default?.ProxyAgent
```

这样 v6 与 v8 都能跑，升级不再是一次性断崖。

## 六、验证

```
npm audit       0 vulnerabilities
npm test        2247 tests / 2215 pass / 0 fail / 32 skipped
新增测试文件     1 个（cve-db-scripts，6 条断言，2 条因本机无 sqlite 绑定 skip）
新增断言         约 10 条（含自测页与 prepareRuntimeDirs）
```

## 七、下一轮

1. 宿主输入框按钮：先拿到 `conversation.input.dock` 的槽位 props，再写组件。
2. `bootstrap-runtime` 的面板入口：把 `prepareRuntimeDirs` 的预览结果渲染到作战台。
3. 构建链联网抓取：在离线构建稳定后加 `--fetch`，每个源都要带 ETag/时间戳与校验。
4. `better-sqlite3` 在本机编译一次，让 cve-db 的三条真实库测试从 skip 变成 pass。
