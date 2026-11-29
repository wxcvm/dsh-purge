# 41 · 情报数据策略：数据不随包发

上游 `2.0.2` 把情报底库做成三层：`cve-db.js`（只读访问层）、`intel-sync.js`（云端同步）、
`bootstrap-runtime.js`（铺目录 + 拉模板）。本轮只落了访问层与协议层，
**构建链与数据分发刻意没做**。这份文档说明为什么，以及要做时按什么规则做。

## 一、为什么数据不随包发

| 维度 | 随包发 | 不随包发（当前选择） |
| --- | --- | --- |
| 包体积 | +55 MB（压缩后仍 ~20 MB） | 不变 |
| 更新节奏 | 数据更新要发版，用户要重装 | 数据独立更新 |
| 可信度 | 用户无法判断数据新旧 | manifest 带 `built_at` / `version` / `sha256`，可核对 |
| 离线 | 开箱可用 | 需要自己构建或指向镜像 |

上游的选择也是"不随包发"：`intel-sync.js` 头注释写明"本仓库不带这份数据，
默认指向某个 GitHub 仓库只会永远 404"。

## 二、协议（已实现，`lib/redteam/intel-manifest.js`）

```
GET <base>/intel/manifest.json
  { "version": 5, "built_at": "2026-11-29T00:00:00Z",
    "sha256": "<64 hex>", "size": 12345678, "sources": ["cvelistV5","kev","epss","exploitdb"] }
GET <base>/intel/cve.db.gz
```

四条硬规则（都有测试）：

1. **没有默认 base**。`REDTEAM_INTEL_BASE` 未设 → 同步整体关闭。
2. **默认关**。`REDTEAM_INTEL_SYNC` 必须是 `1/true/yes/on` 且 base 合法才启用。
3. **只升不降**。远端版本低于本地 → 拒绝；同版本但 `sha256` 不同 → 拒绝覆盖。
4. **下载后校验**。`size` 与 `sha256` 都要对上，否则不落盘。

## 三、构建链（未实现，需要联网）

上游 `scripts/build-cve-db.mjs`（31.8 KB）从四个源拉数据：

| 源 | 内容 | 规模 |
| --- | --- | --- |
| CVEProject/cvelistV5 | CNA 原始记录（1999 至今，比 NVD 全） | ~40 万条 |
| CISA KEV | 已知在野利用 | ~1.6 万条 |
| EPSS (FIRST) | 未来 30 天被利用概率 | 全量 CVE |
| ExploitDB 全量索引 | 编号/路径/类型/平台/作者/日期 | ~4.7 万条 |
| PoC-in-GitHub | CVE → GitHub 仓库（带 star） | 1.18 万 CVE / 2.8 万仓 |

要落地必须补三件事，缺一不做：

1. **可复现**：记录每个源的抓取时间与 commit/ETag，写进 manifest 的 `sources`。
2. **可校验**：构建产物写 `PRAGMA user_version = CVE_DB_VERSION`（当前 4），
   并产出 `sha256` + `size` 进 manifest。
3. **可离线**：构建脚本必须支持"从本地已下载的原始文件构建"，否则内网机无法复现。

## 四、访问层契约（已实现，`lib/redteam/cve-db.js`）

```
PRAGMA user_version = 4
CREATE TABLE cve (id TEXT PRIMARY KEY, published TEXT, severity TEXT, description TEXT, products TEXT);
CREATE TABLE exploit (id INTEGER PRIMARY KEY, cve TEXT, path TEXT, platform TEXT);   -- 可选
CREATE TABLE poc_repo (id INTEGER PRIMARY KEY, cve TEXT, repo TEXT, stars INTEGER);  -- 可选
```

- 只读打开（`readonly: true, fileMustExist: true`），不建表、不迁移、不写。
- 库不存在 → 所有查询返回空数组，不抛错。
- 版本低于 `CVE_DB_VERSION` → `VERSION_TOO_OLD`；缺 `cve` 表 → `MISSING_TABLE`。
- 原生绑定不可用（开发检出常见）→ `NO_SQLITE`，**不能**误报成"库文件损坏"。

## 五、与靶标库的边界

靶标库（`knowledge.db`）里的 `poc` 表是"本机验证过的经验"：条目少、每条手工沉淀、可编辑。
`cve.db` 是"全网公开底库"：几十万条、机器生成、只读、可整库替换。
**不要合并**——混在一张表里，筛"只用验证过的"会被噪音淹没。

## 六、下一轮要做的

1. `scripts/build-cve-db.mjs`：先支持"从本地原始文件构建"，再支持联网抓取。
2. `scripts/check-cve-db.mjs`：用 `validateCveDbFile` 校验产物，CI 里跑。
3. 数据分发：只发 manifest + 校验和，不发库本体；镜像由用户自建。
