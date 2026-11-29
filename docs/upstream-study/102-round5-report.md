# 102 · 第五轮落地报告（收尾与发版）

第四轮（`e1fe64e8`）完成了情报离线构建链、校验脚本、`prepareRuntimeDirs` 接入与自测页。
本轮把剩下的四项做完，并发布 `v1.1.92-wxcvm.34`。

## 一、输入框提示词增强按钮

宿主把 `zone = { session, input }` 传给 `conversation.input.dock` 槽位，其中 `input` 是
`SessionInputShell.compose()` 的快照（`draft` / `phase` / `occurrences` / `queue`）。
快照里**没有**写回方法——写回在 shell 上，通过 `conversation.input.for(actx).actions.setDraft` 取。

所以槽位注册用 `inject` 把写回能力注进组件，而不是去猜 props：

```js
ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({
  name: "conversation.input.dock",
  id: "dsh-purge-prompt-enhance",
  order: 30,
  inject: (sessionId) => {
    const actx = ctx.sessions.scope(sessionId)
    const conversation = actx.get("conversation")
    return { setDraft: (text) => conversation.input.for(actx).actions.setDraft(text) }
  },
}, PurgePromptEnhanceDock))
```

组件行为：

- 草稿为空或 `phase !== 'plain'` 时按钮禁用（不在命令/冻结态里改写）；
- 三种模式：自动（服务端按草稿判红队意图）/ 官方 / 红队；
- 成功后保留原草稿，提供「撤销增强」；
- 失败只显示失败码，**不动草稿**；
- 卸载时 abort 在途请求。

## 二、作战台运行时目录入口

- `platformConfigGet` 的 `configCheck` 现在带 `runtimeDirs`：`ensureRedteamRuntime({ dryRun: true })`
  的只读预览，列出每个目录 `exists` 与否，**不写盘**。
- 新增 `op: 'platformRuntimeDirsPrepare'`：只有 `create: true` 才落盘；落盘后重新只读扫一遍
  再返回 `pendingCount`，否则面板会显示"已创建 5 个、仍有 5 个待创建"。
- 面板「本机配置检查」卡片渲染 `[已就绪]` / `[待创建]` 列表，只有存在待创建项时才出现
  「初始化运行时目录」按钮。

## 三、情报构建链 `--fetch`

`scripts/build-cve-db.mjs` 保持默认离线；`--fetch` 时：

| 参数 | 作用 |
| --- | --- |
| `--fetch` | 开启抓取（默认源：kev / epss / exploitdb） |
| `--cache-dir <dir>` | 缓存目录，默认 `intel/.cache` |
| `--sources a,b` | 只抓指定源 |
| `--source-url name=url` | 覆盖单个源地址（镜像 / 测试桩） |
| `--fetch-only` | 只抓取，不建库 |

每个源旁边维护 `<文件>.meta.json`：`url / etag / lastModified / fetchedAt / checkedAt / sha256 / bytes`。

- 有 `etag` 或 `lastModified` 就发条件请求；
- `304` 且本地文件哈希与记录一致 → 复用缓存（不重下）；哈希不一致直接报错，不当成"没变"；
- `200` → 落盘并重算 `sha256` 写回 meta；
- `epss` 是 gzip 流，解压后再哈希与落盘；
- manifest 里追加 `fetched` 数组，记录每个源的 `status / sha256 / etag / fetchedAt`。

脚本改成"被 import 时不执行 main"，测试才能直接调 `fetchIntelSources`。

## 四、`better-sqlite3` 升级与 `SQLITE_NOTADB`

- `^9.2.2` → `^12.9.0`（实际装到 `12.11.1`）。v9 在 Node 24 上没有预编译包，本机编译也过不去
  （v8 头文件已移除 `CopyablePersistentTraits` / `AccessorGetterCallback`）；v12 直接命中预编译产物。
- v12 把文件头校验推迟到第一次读 schema，非数据库文件会在 `pragma` 阶段抛 `SQLITE_NOTADB`。
  `validateCveDbFile` 之前只认 open 阶段抛错，于是把"文件坏了"误报成 `BAD_SCHEMA`。
  现在两条路径都归到 `NOT_SQLITE`。

效果：`test/intel-chain.test.mjs` 与 `test/cve-db-scripts.test.mjs` 里三条真实库用例从 skip 变成 pass，
全量 skip 数从 30 降到 28。

## 五、验证

```
npm test                              2257 tests / 2229 pass / 0 fail / 28 skipped
npm audit                             0 vulnerabilities
node scripts/build-client.mjs --check 嵌入段与源码一致
node scripts/check-packlist.mjs       打包契约通过（573 files）
```

## 六、发版

- 版本：`1.1.92-wxcvm.33` → `1.1.92-wxcvm.34`
- `package.json` 的 `dsh.install.tarball` / `dsh.install.zip` 同步指向 `v1.1.92-wxcvm.34`
- `package-lock.json` 版本同步
- 标签：`v1.1.92-wxcvm.34`
