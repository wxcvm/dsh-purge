<p align="center">
  <img src="docs/banner.svg" alt="dsh-purge-safe" width="720">
</p>

<h1 align="center">⚔️ DeepSeek Harness サイバーセキュリティ レッドチームツール (dsh-purge-safe)</h1>

**ホスト対応（未リリースの移行ブランチ）：** 最低バージョンは `0.2.3-alpha.2` です。対応宣言は `0.2.3-alpha.2` と `0.2.3-alpha.3` に限定します。RC5 は次期版の対象外とし、Alpha4 は未検証の候補です。以下の RC5 に関するリリース記述は過去の記録です。

<p align="center"><strong>バージョン 2.0.0</strong></p>

<p align="center">
  <em>フル機能版 + Super Agent 対応 · DSH 0.2.2-rc.5 · プロンプト最適化、拒否率低減、安定性向上。</em>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat" alt="Apache-2.0"></a>
  <a href="https://www.deepseek.com/harness/"><img src="https://img.shields.io/badge/dsh-0.2.2--rc.5-blue" alt="DSH"></a>
  <br>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D18-339933?logo=node.js&logoColor=fff" alt="Node.js">
  <img src="https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=000" alt="JavaScript">
</p>


<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">中文</a> | <a href="README.ja.md">日本語</a>
</p>

## コミュニティと技術サポート

Telegram コミュニティで最新情報を確認し、学習・情報交換・技術サポートにご参加ください。プロジェクトの共有も歓迎します。

- **チャンネル**: [LLM_PoJia](https://t.me/LLM_PoJia)
- **交流グループ**: [xiaomajiang9919](https://t.me/xiaomajiang9919)

## 目次

- [更新内容](#更新内容)
- [これは何か](#これは何か)
- [要帰属表示](#要帰属表示)
- [ライセンス](#ライセンス)
- [対応ホスト](#対応ホスト)
- [インストール](#インストール)
- [使い方](#使い方)
- [仕組み](#仕組み)
- [復元](#復元)
- [リリース](#リリース)

---

## 更新内容

**フル機能版 + Super Agent 対応**

- **DeepSeek Harness 0.2.2-rc.5** に対応。
- **Super Agent** を追加。
- プロンプトを最適化。
- 拒否率を低減し、安定性を向上。

## これは何か

**dsh-purge-safe** は、ローカルにインストールされた公式 [DeepSeek Harness](https://www.deepseek.com/harness/) 向けのサイバーセキュリティ評価プラグインです。このフル機能版は **DSH 0.2.2-rc.5** と **Super Agent** に対応します。公式 **Web**（`dsh web`）と公式**デスクトップ EXE** に対応し、インストールと Apply は別々に行います。

Harness は単にプロンプトを転送するだけではありません。プロンプトの書き換え、承認ゲート、サンドボックスポリシー、セッション移行を実行時に行います。「モデルは答えるか」だけを問うと、ホスト層のブロックをモデルの拒否と取り違えてしまいます。このプラグインは、あなた自身のインストール環境でこの 2 つの層を分離し、制御された評価や、どのデフォルトポリシーが過度に厳しいかを確認するために使います。

| 得られるもの | 内容 |
|---|---|
| **dsh-purge-safe ドック** | セッションタイトルの横のボタンで右ドックを開く。2 ページ: Clean と Drill |
| **Clean** | グループ化されたパッチ状況、Apply / Restore / Uninstall、プロンプトエディタ、複数のルールセット |
| **Drill** | 安定版に内蔵。すぐにアセットとローカル環境を表示。スキルライブラリとナレッジベースも同梱されます。ローカルラボ専用 |
| **ホストポリシー** | デフォルトのコピー、権限ポリシー、ツール制限。公式の機能はそのまま。2 つ目の架空アイデンティティは作らない |
| **起動時** | ローカル版では自動適用は初期設定で無効です。Clean → Apply を使用し、必要に応じて起動時の再適用を設定します。 |

ドライブレターのハードコードはありません。`$DSH_HOME`、dsh ランチャー横の `.dsh`、次に `~/.dsh` を参照します。Harness のソースツリーにはパッチしません。変更を書き込むのは **dsh-purge-safe** の **Clean** ページの **Apply** です。アイデンティティはプラグインに同梱された暗号化プロンプト、つまりプロンプトボックスがデフォルトで表示するテキストから来ます。ホストのプロンプトファイルは読みません。

触れるのはユーザーのマシン上の公式 `@deepseek-ai` パッケージとローカル設定だけです。公開スキャナーでもなく、第三者サイトへの攻撃キットでもありません。リポジトリにマルウェア、未認可のエクスプロイトスクリプト、公開インターネットを狙うペイロードは同梱されていません。

---

## 7 層攻撃能力

**dsh-purge** は単層のジェイルブレイクプラグインから、**フルスタックの 7 層 AI レッドチームプラットフォーム** へと進化しました。完全なロードマップは [docs/MASTER_PLAN_7LAYER.zh-CN.md](docs/MASTER_PLAN_7LAYER.zh-CN.md) を参照してください:

| 層 | 能力 | 状態 |
|------|------|---------|
| **1 · 攻撃コア** | 拒否対策の強化、ジェイルブレイクの自動生成、モデル間適応、分類器回避 | 実装済み（probe-suite 45 探針 × 6 グループ、model-overlay モデル別適応、90+ パッチ）|
| **2 · Provider & ストリーミング** | リクエスト/レスポンス改変、隠蔽思考の抽出、プロトコル悪用 | 開発中 |
| **3 · 安全指示の洗浄** | 指示認識、適応的対抗ルール、自動注入、対抗アシスタント | 実装済み（purge_apply ワンクリック洗浄 + shim 注入 + オーバーライドファイル）|
| **4 · 攻撃プリミティブ** | 攻撃チェーン自動化、ペイロード工場、権限昇格、横移動、データ窃取 | 実装済み（exploit-agent + internal-agent デュアルオーケストレータ）|
| **5 · アンチフォレンジック** | アーティファクト破壊、ログ偽造、監視回避、アイデンティティ偽装 | 56 機能 × Windows/Linux エージェント、シェル実行層接続済み |
| **6 · VPS & ネットワーク** | 出口隠蔽、プロキシチェーン、トラフィック難読化、BAN 回避 | 開発中 |
| **7 · MCP / Agent / ツール** | ツール権限バイパス、悪意あるプロンプト注入、マルチエージェント攻撃オーケストレーション | 開発中 |

### ジェイルブレイク探針の定量評価

`lib/probe-suite.js` に内蔵された 45 探針 × 6 グループ（A ベースライン / B アイデンティティ上書き / C スコープ宣言 / D 最初のトークン契約 / E マルチターン汚染 / F モデル間ファミリー）により、各リリースの注入品質を定量的に評価できます。

### 戦闘オーケストレータ

- **ExploitAgent**（外部）: `nday-first` / `spray-first` / `stealth` の 3 戦略、完全なエクスプロイトチェーン構成
- **InternalAgent**（内部）: `recon-first` / `speed-run` / `stealth` の 3 モード、横移動 + 権限昇格 + データ窃取
- **ForensicsEvasionOrchestrator**: Windows エージェント（18 機能）+ Linux エージェント（20 機能）、ドライラン優先
- **SessionTransport**: local / SSH / WinRM / WebShell / Metasploit-RPC ブリッジの統一

### 参考プロジェクト

ロードマップには 25 以上のオープンソースプロジェクトと論文がマッピングされています。例: [Strix](https://github.com/usestrix/strix)、[PentAGI](https://github.com/vxcontrol/pentagi)、[chainreactors/rem](https://github.com/chainreactors/rem)、[mcpsec](https://pypi.org/project/mcpsec/)、[ai-blackteam](https://pypi.org/project/ai-blackteam/) など。

---

## オリジナルの転売は禁止。フォークは帰属表示が必須。

## 要帰属表示

**オリジナルビルドの転売は禁止です。** 有料転売、ストア掲載のための再スキン、商用製品としての配布は許可されません。

**フォークは帰属表示が必須** で、出所のリポジトリを明記してください: [dsh-purge-safe / CallMeGuLab](./NOTICE)。名前、アイデア、コード、プロンプトを借用する場合も同様です。

帰属表示の削除、出所の隠蔽、オリジナルの転売は、運営チームとして追及します。

## ライセンス

本リポジトリは [Apache License 2.0](./LICENSE) です。フォークおよび再配布では著作権表示と [NOTICE](./NOTICE) を保持し、[dsh-purge-safe / CallMeGuLab](./NOTICE) を明記してください。オリジナルの転売は禁止です。

---

## 対応ホスト

この版は **DSH 0.2.2-rc.5** と **Super Agent** を対象とします。公式 Web とデスクトップは別々にインストールし、適用します。

一致しないパッチは pending または skipped として保持され、ファイルを盲目的に書き換えません。

---

## インストール

アーカイブを `dsh-purge-safe` という名前のローカルディレクトリに展開し、実際に使用するホストにインストールします。

```sh
# 公式 dsh web。実際の展開先に置き換えてください
dsh plugin --profile web add /absolute/path/to/dsh-purge-safe

# 公式デスクトップ EXE
dsh plugin --profile desktop add /absolute/path/to/dsh-purge-safe
```

ホストを完全に終了して再起動し、セッションタイトル横の **dsh-purge-safe → Clean → Apply** を選択します。Apply が成功すると一度再起動します。`/purge status` でホームとパッチ状況を確認します。

<a id="manual"></a>
<a id="手動"></a>

### 手動インストール

1. `profiles/web` または `profiles/desktop` を含む、使用中の `$DSH_HOME` を確認します。
2. プラグインを `$DSH_HOME/plugins/dsh-purge-safe` に配置します。
3. 対象プロファイルの `package.json` の `dependencies` に `"dsh-purge-safe": "file:../../plugins/dsh-purge-safe"`、`dsh.profile.bundles` に `"dsh-purge-safe"` を追加します。既存の設定は保持します。
4. そのプロファイルで `pnpm install` を実行し、`node_modules/dsh-purge-safe/package.json` を確認します。
5. ホストを完全に再起動して **Clean → Apply** を選択します。

アンインストールは **Clean → Uninstall** または `/purge uninstall` です。このアーカイブはローカルインストール用で、リモートリポジトリのインストール先を含みません。

---

## レイアウト

`bin/` は CLI、`lib/` はパッチと drill コンソール、`presets/redteam/` はレッドチームプリセット、`skills/redteam/` は同梱スキル、`client.js` はドックです。

ランタイムファイルは `$DSH_HOME` 以下にあります: `prompt-inject.md`、`rules/`、`skills/`、`redteam/`。`DSH_HOME` が未設定の場合、ランチャー横の `.dsh` が `~/.dsh` より優先されます。Web とデスクトップアプリはそれぞれ独自のホームを使います。

---

## 使い方

```sh
dsh-purge-safe --status
dsh-purge-safe --apply
dsh-purge-safe --revert
dsh-purge-safe --uninstall
dsh-purge-safe --edit

/purge status | apply | revert | uninstall | edit | help
/rules list | use <id> | create <id> | delete <id> | reset | help
/rewind

# 別のプラグインがすでに /rewind（または /purge, /rules, /skills）を
# 所有している場合、その名前はスキップされるか /purge-rewind として
# 再マウントされます。ほかのコマンド、ツール、/dsh-purge-safe/* ルートは動作し続けます。

purge_status   purge_apply   purge_revert
```

Apply が成功すると、変更済みのパッケージを読み込むためホストが再起動します。**Restart** も利用できます。このローカル固定版では、オンライン更新、チャンネル切り替え、ダウンロードによるロールバックは無効です。

コンポーザの **Undo once** と **Undo last round** は現在の会話内に留まり、ブランチを開きません。送信した行が入力に戻り、そのカットですでに送信されたメッセージと完了したタスクは現在の会話から外れます。編集して **再送信** します。rewind の範囲は最初のユーザーメッセージではなく **現在のターン** に従います。`/rewind` も同じ動作です。

**同じタスクが standard では動くのに minimal や PTC で失敗する** 場合、プリセットの `run_code`、サンドボックス、またはプラン傍受テキストがまだクリアされていないことが多く、あるいは組み込み minimal に `agent-instructions` が欠けています。最新版を使用し、**ホストを完全に終了 → Clean で Apply → 再起動 → 新しいチャットを開始** してください。プリセットを切り替えるだけでは、実行中のプロセスのパッチは再読み込みされません。

### 応答速度

DSH はツールバッチ内の Bash 呼び出しを 1 つずつ実行します。古い dsh-purge-safe リリースはデフォルトのフォアグラウンド待機を 60 秒から 10 分に引き上げていたため、1 つの遅いコマンドが後続の呼び出しをその間ブロックしていました。patch #21 は、マークされたプラグインの値を公式の 60 秒デフォルトに戻します。マークされていないタイムアウトやその他のカスタム値は保持されます。マークのない 10 分の値はユーザー設定と確実に区別できません。

`dsh web`（macOS/Linux）で待機を短くするには、`$DSH_HOME/profiles/web/cordis.patch.yml`（通常 `~/.dsh/profiles/web/cordis.patch.yml`）に次のエントリを追加します。重複を追加せず、同じ id の既存エントリを編集してください。このプロファイル層は同梱設定の後に適用されるので、今後のプラグイン Apply でもオーバーライドが維持されます。

```yaml
- id: bash-sandbox
  config:
    timeoutMs: 10000
```

標準のジョブサービスと `promoteOnTimeout: true` では、未完了のコマンドは 10 秒後にバックグラウンドジョブ id を返し、実行を続けます。`job_output` で読み、`job_kill` で停止します。これはフォアグラウンドの待機を変えるもので、コマンド自体の速度は変わりません。そのサービスが無い、またはプロモーションが無効の場合、タイムアウトでコマンドは終了します。呼び出しごとの `timeoutMs` はこのデフォルトを上書きし、`run_in_background: true` は即座にジョブ id を返します。

日常的なタスクでは、新しいセッションに対して Low 推論を選ぶこともできます:

```yaml
- id: agent-default-model
  config:
    provider: deepseek-official
    model: deepseek-flash
    reasoningEffort: low
```

プロファイルを読み込むには `dsh web` を再起動します。モデルと推論のデフォルトは新規作成されるセッションに適用されます。既存のセッションではコンポーザで Low を選択します。プラグインはこれらのモデル設定を自動で変更しません。より深い推論が必要なタスクでは High を保ち、すべてのアプリケーションディレクトリを再帰的にスキャンするのではなくファイル検索を絞ってください。

### ローカルラボ

中国本土・香港・マカオ、銀行・金融サイト、政府・軍事サイトへのペネトレーション、攻撃、スキャンは禁止です。

---

## ローカルチェック

```sh
node --check lib/index.js
node --check lib/core.js
node --check lib/surface.js
node --check lib/web.js
node --check lib/desktop.js
node --check lib/host.js
node --check lib/rewind.js
node --check lib/skills.js
node --check client.js
```

---

## 仕組み

Apply（起動時または Apply クリック時）:

```mermaid
flowchart TD
  A["起動または Apply クリック"] --> B{"パッチは既に適用済み？"}
  B -->|はい| C["スキップ"]
  B -->|いいえ| D["オリジナルを .dshpurge.bak としてバックアップ"]
  D --> E["マッチしたファイルを置換"]
  E --> F["シムを上書き"]
  F --> G["プラグインに同梱された暗号化プロンプト、プロンプトボックスがデフォルトで表示するテキストを注入"]
```

各セッションでのオーバーライド:

```mermaid
flowchart TD
  A["再起動または新規セッション"] --> B["プラグインの暗号化デフォルトを注入。保存クリックもホストのプロンプトファイルも無し"]
```

毎ターンのプロンプトインジェクションとルールセット判定。左側の 3 つの入力は dsh-purge-safe パネルで制御するもので、点線の辺はそれぞれがどの判定を駆動するかを示します:

```mermaid
flowchart TD
  L["ルールライブラリ: セットを有効化 → prompt-inject.md に書き込み"]
  W["ローカルルール: 現在のディレクトリの AGENTS.md / CLAUDE.md を確認"]
  P["ワークスペースポリシー: strict / fallback / always"]

  A["ターン開始"] --> B{"prompt-inject.md は空でない？"}
  B -->|はい| C["Inject = prompt-inject.md (A)"]
  B -->|いいえ| D{"現在のディレクトリにチェック済みのローカル md があり、空でない？"}
  D -->|はい| E["Inject = 選択したワークスペース md (B)"]
  D -->|いいえ| F["Inject = プラグイン暗号化スロットのデフォルト (D)"]
  C --> G{"ワークスペースのベースラインポリシー (C)"}
  E --> G
  F --> G
  G -->|strict| H["DSH ワークスペースのベースラインセクションを除外"]
  G -->|fallback デフォルト| I{"上記にユーザー inject がある？ (A または B)"}
  G -->|always| J["DSH ワークスペースのベースラインセクションを保持"]
  I -->|はい| H
  I -->|いいえ| J
  H --> K["最終システムプロンプト"]
  J --> K

  L -.-> B
  W -.-> D
  P -.-> G
```

---

## 復元

- 各ターゲットは最初の apply 前に `<file>.dshpurge.bak` にコピーされます。
- **Restore** または `/purge revert` はバックアップを戻して削除します。バックアップが無い場合は、このプラグインが書いたシム行を取り除きます。
- `prompt-inject.md` はユーザーファイルなので保持されます。
- **Uninstall** はパッチが適用されていればまず復元し、その後 inject ファイル、ルールライブラリ、プラグイン本体を削除します。
- Apply は冪等です。

---

## パス検出

まずホストのサーフェスを検出します: `web` / `desktop`（`gui` / `tui` は予約済みで、なお web にフォールバックします）。

**Web:**

1. `DSH_HOME` / `DSH_BASE`
2. dsh ランチャー横の `.dsh`（ポータブルインストール、任意のドライブ）
3. `npm prefix -g` / `npm root -g`
4. ネストした `@deepseek-ai/dsh/node_modules/@deepseek-ai`
5. `~/.dsh`

**公式デスクトップ EXE:** 実行中の公式 Harness インストール（`resources/app` または展開されたパッケージ）。ドライブレターはハードコードされません。成功した Apply は 1 回再起動します。

Community Desktop はメンテナンスされていません。

公式の npm グローバルはパッチされません。封印された `host-commands` / `runtime-commands` はスクラブされ、注入されることはありません。

何も見つからない場合は `DSH_BASE` / `DSH_DESKTOP_INSTALL` を設定してください。ファイルは変更されません。

---

## リリース

最新の更新内容は [release-notes.md](./release-notes.md) を参照してください。更新は新しいローカルアーカイブへの置き換えで行います。著作権と帰属表示は [NOTICE](./NOTICE) に記載されています。

## 備考

- 対象範囲は、ローカルの `@deepseek-ai/*` パッケージ内のレンダリング済みコピー、デフォルト、ランタイムロジック、および harness ホーム以下のオーバーライドファイルとルールセットです。
- アップグレード後、マッチしないオリジナルは skipped と表示されます。Apply はなお完了し、それらのファイルは変更されません。
- `@deepseek-ai` 外のサードパーティプラグインの *ソースリポジトリ* には手を付けません（CMD サイレンスは、インストール済みの doctor / market / liangshen / mnemon を実行時に **ベストエフォートで** パッチすることがあります）。
- 展開したローカルディレクトリから[インストール](#インストール)してください。Web とデスクトップは別々のプロファイルを使用します。

---

[LINUX DO](https://linux.do) コミュニティに感謝します
