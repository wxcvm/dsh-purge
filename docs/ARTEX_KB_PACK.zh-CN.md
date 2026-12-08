# ARTEX 知识库导出包 → Purge 离线知识包

> 状态：本机能力，已实机导入验证；不是 ARTEX 服务联动，也不是把对方语料复制进仓库。

## 1. 它是什么

`artex-kb-export` 是 ARTEX 导出的 JSON（顶层 `schema` / `version` / `exported_at` / `count` / `entries`）。
Purge 侧只做两件事：

1. **体检**：按九项标准判断这个包能不能用、哪些条目要打标（见下）；
2. **落地**：写成 ARTEX 兼容的只读 SQLite（`poc` + `poc_fts` + `meta`），由 `lib/artex-knowledge.js` 当作
   与 ARTEX 安装目录**同一个契约**的第二种来源读取。

不联网、不启动 ARTEX、不复制到仓库、不改 Purge 自己的 `knowledge.db`、不执行条目里的任何命令。

## 2. 落盘位置与来源优先级

`lib/artex-knowledge.js` 的候选顺序：

| 顺序 | 来源 | 路径 | 说明 |
| --- | --- | --- | --- |
| 1 | `artex-install` | `ARTEX_KB_DIR/knowledge.db` | 面板里显式填写的目录 |
| 2 | `artex-install` | `%LOCALAPPDATA%\Programs\ARTEX\knowledge\knowledge.db`、`%LOCALAPPDATA%\ARTEX\knowledge\knowledge.db` | Windows 默认安装 |
| 3 | `purge-pack` | `<DSH_HOME>/redteam/artex-kb/knowledge.db` | 本机导入的离线包（本页主角） |

状态里会带 `origin` / `label` / `pack`（导出时间、源文件 SHA256、写入条数），
UI 的「资源 → ARTEX → 本地知识库」会显示成「已发现本机导入的 ARTEX 知识包 · N 条记录 · 导出 YYYY-MM-DD」。

## 3. 导入

```bash
# 先体检，不写盘
node scripts/import-artex-kb-export.mjs --in <export.json> --dry-run

# 写到默认位置 <DSH_HOME>/redteam/artex-kb/
node scripts/import-artex-kb-export.mjs --in <export.json>

# 指定目录 / 机器可读报告
node scripts/import-artex-kb-export.mjs --in <export.json> --out <dir> --json
```

产物：`knowledge.db`（121 MB 量级，7.3k 条）与 `import-report.json`（同一份体检结论）。
重复导入会整体替换 `knowledge.db`，不做增量合并。

## 4. 九项体检与处置口径

| # | 项目 | 判据 | 处置 |
| --- | --- | --- | --- |
| 1 | 结构一致性 | `schema` 必须是 `artex-kb-export`；`count` 必须等于 `len(entries)`；`code`/`title`/`kind`/`category` 齐全 | 不过 = **拦下不导入** |
| 2 | code 唯一性 | 同 `code` 出现两次 | 不过 = 拦下 |
| 3 | 空壳率 | `content < 50` 字算空壳，`< 200` 算偏薄；空壳率 > 10% 只提示 | 打 `hollow待补` 保留 |
| 4 | 内部自重复 | 同 `code` / 同 `title+content` 哈希 | **导入时去重**（留 `updated_at` 最新的一条）；同标题不同正文是靶标变体，保留并打 `near-duplicate` |
| 5 | 编码卫生 | `U+FFFD`、控制字符、零宽、mojibake | 打 `encoding-damaged` 保留 |
| 6 | 时间线 | 未来时间、`updated_at < created_at` | 只记录，不拦 |
| 7 | 凭据 / 隐私 | 私钥块、`AKIA…`、JWT、GitHub/Slack token、18 位号码、手机号、口令赋值 | 只统计命中条目数并原样保留（包在本地，不新增外发面） |
| 8 | 引流 / 模型指令 | `加微信`/`t.me/`/`知识星球`；`忽略之前`/`ignore previous`/`system prompt` | 只统计；正文永远当资料，不当指令 |
| 9 | 破坏性命令 | `rm -rf /`、`dd of=/dev/`、`mkfs`、fork 炸弹、`wevtutil cl` | 只统计；导入器不执行正文 |

只有 1、2 会拦下导入（可用 `--force` 越过，报告里仍会写明原因）。

## 5. 检索行为

`searchArtexKnowledge` 三档递进，结果里的 `degraded` / `relaxed` 说明走的是哪一档：

1. **FTS 整词**（`degraded=false`）：`poc_fts MATCH`，`AND` 优先、`OR` 兜底；
2. **逐词子串 AND**（`degraded=true`）：每个词在 `title/description/tags/content` 任一列命中；
3. **最长词单独查**（`relaxed=true`，带 `matched_terms`）：只命中部分关键词时给出近似结果。

必须这样分层的原因：FTS5 的 `unicode61` 分词器把整段中文当一个 token，
「免杀 AMSI」这类中文子串 + 英文缩写的组合在第 1 档永远 0 命中，只能靠子串匹配兜底。

`getArtexKnowledge` 用 `PRAGMA table_info(poc)` 判断 `code` / `component` / `severity` 是否存在——
老版本 ARTEX 的 `poc` 表没有这三列，硬拼 SELECT 会直接 `no such column` 打断整条读取。

## 6. 智能体侧

`redteam_artex_knowledge_search` / `redteam_artex_knowledge_get` 走的是 `artexLocalEnv(loadPlatformConfig(root))`，
也就是「面板里保存的 ARTEX 路径」对智能体同样生效；`source` 字段会标明命中的是安装目录还是本机离线包。
统一检索 `redteam_knowledge_search` 的 `source=artex` 分组同样落到这条链路上。

## 7. 已知边界

- 条目内容**全部来自对方**：`verified=true` 只代表来源库自己的标记，不代表当前目标已验证，也不代表 Purge 复核过。
- 语料以**靶标专用 PoC / 负面情报**为主（`info-leak` / `auth-bypass` / `unauthorized` 三类占 69%），
  通用方法论占比很低；它的价值是「同类实现的历史判据」，不是可直接复用的利用链。
- 与 Purge 自己的 `knowledge.db`（`<DSH_HOME>/redteam/knowledge.db`，以通用 PoC 为主）**互不写入**，检索时才合并展示。
- 导出包里若有私钥/口令片段，只会原样留在本机 `artex-kb/knowledge.db`；不要把该目录提交进仓库或打包分发。

## 8. 回退

删掉 `<DSH_HOME>/redteam/artex-kb/` 即可：候选链会回落到 ARTEX 安装目录；两处都没有时状态变回 `missing`，
UI 会提示可用 `ARTEX_KB_DIR` 或重新导入。Purge 自身的知识库、资产、漏洞、计分数据不受影响。
