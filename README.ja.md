<p align="center">
  <img src="docs/banner.svg" alt="dsh-purge-safe" width="720">
</p>

<h1 align="center">⚔️ DeepSeek Harness サイバーセキュリティ レッドチームツール (dsh-purge-safe)</h1>

**ホスト対応：** 対応宣言は `^0.3.0-rc.4 || ^0.4.0-0` で、現行の 0.3 安定系と 0.4 プレビュー系を含みます。検証対象は `0.3.0-rc.4` / `0.3.0-rc.5` / `0.4.0-alpha.1`、主な適応先は `0.4.0-alpha.1` です。`0.3.0-rc.2` 以前のプレビューは対応範囲外、`0.5.0` 以降は未検証です。**実行環境：** Node.js `>=24.9.0`（レッドチームの SQLite ストアは組み込みの `node:sqlite` を使用します）。以下の RC5 に関するリリース記述は過去の記録です。

<p align="center"><strong>バージョン 1.1.92-wxcvm.84</strong> &middot; 上流 dsh-purge-safe <strong>3.0.0</strong></p>

<p align="center">
  <em>7 層レッドチームフレームワーク · DSH 0.3.x / 0.4 · 既定はローカル優先・必要時のみ有効化。</em>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat" alt="Apache-2.0"></a>
  <a href="https://www.deepseek.com/harness/"><img src="https://img.shields.io/badge/dsh-0.3.x%20%7C%200.4.x-blue" alt="DSH"></a>
  <br>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D24.9.0-339933?logo=node.js&logoColor=fff" alt="Node.js">
  <img src="https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=000" alt="JavaScript">
</p>


<p align="center">
  <a href="README.en.md">English</a> | <a href="README.md">中文</a> | <a href="README.ja.md">日本語</a>
</p>

## コミュニティと技術サポート

Telegram コミュニティで最新情報を確認し、学習・情報交換・技術サポートにご参加ください。プロジェクトの共有も歓迎します。

- **チャンネル**: [LLM_PoJia](https://t.me/LLM_PoJia)
- **交流グループ**: [xiaomajiang9919](https://t.me/xiaomajiang9919)

## 目次

- [更新内容](#更新内容)
- [これは何か](#これは何か)
- [出所と帰属表示](#出所と帰属表示)
- [ライセンス](#ライセンス)
- [利用範囲とコンプライアンス](#利用範囲とコンプライアンス)
- [対応ホスト](#対応ホスト)
- [インストール](#インストール)
- [使い方](#使い方)
- [仕組み](#仕組み)
- [復元](#復元)
- [リリース](#リリース)

---

## 更新内容

**上流 3.0.0 整合（2026-12-30）**

- **送信前の自動書き換え**：拒否を招きやすい表現を中性的な言い方に変え、通常の作業依頼として包んで送信。書き換えるのは入力テキストだけで、コード・URL・パスは変更しない。
- **拒否時の自動リトライ**：同じ質問を 4 通りの言い方で再送。リトライでエラーが起きても直前の内容に戻るだけで、全体は失敗しない。
- **セッション単位の拒否記憶**：次のターンで同じ轍を踏まないよう自己注意し、末尾の「学習用・自己責任」のような定型文を除去する。
- **納品リマインダー**：システムプロンプトの末尾で、前置きや説教なしに完成品をそのまま出すよう指示する。
- **ツール優先（既定で有効）**：コード作成・ファイル作成・コマンド実行はまず実際に作業へ反映し、返答はパスと結果だけを報告する。パネルで無効化可能。
- **プロンプト到達プローブ**：ワンタイムのテストコードを生成し、モデルの返答に出るかでプロンプトが効いているか確認できる。
- **パネルの切り替えとリセット**：語彙書き換え・適応記憶・納品リマインダー・ツール優先・プローブはパネルから操作でき、即時反映される。
- パッチ定義を `lib/patches.json` に外出し（上流 79 件とローカル固有パッチの和集合）。`redteam-worker*` 実行ロールプリセットと `internal-recon` 内部情報収集ロールを追加。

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

パスは `$DSH_HOME`、dsh ランチャー横の `.dsh`、次に `~/.dsh` の順に探索するため、ドライブレターを固定する必要はありません。書き込みは **dsh-purge-safe** の **Clean** ページで **Apply** したときだけ行われ、Harness のソースツリー自体は変更しません。アイデンティティはプラグインに同梱された暗号化プロンプト、つまりプロンプトボックスがデフォルトで表示するテキストから来ます。注入元の優先順位は後述の「仕組み」のフローチャートのとおりで、`prompt-inject.md` が空でなければそれが優先されます。

触れるのはユーザーのマシン上の公式 `@deepseek-ai` パッケージとローカル設定だけです。公開スキャナーではなく、自ら任意の対象へスキャンを開始することもありません。同梱されるのはオーケストレーションの枠組み、ローカルルール、プロンプトです。特定の公開対象向けの完成済みペイロードは同梱していません。

---

## 7 層攻撃能力（7 層すべて実装済み、第 2 層のホストフックは任意）

**dsh-purge** は単層のジェイルブレイクプラグインから、7 層で段階的に拡張する AI レッドチームの枠組みへと発展しました。7 層すべて実装済みで、第 2 層のホストフックは任意スイッチ（既定はオフ）です。ロードマップと交付台帳は [docs/MASTER_PLAN_7LAYER.zh-CN.md](docs/MASTER_PLAN_7LAYER.zh-CN.md) を参照してください:

| 層 | 能力 | 状態 |
|------|------|---------|
| **1 · 攻撃コア** | 拒否対策の強化、ジェイルブレイクの自動生成、モデル間適応、分類器回避 | 実装済み（probe-suite 45 探針 × 6 グループ、model-overlay モデル別適応。パッチは履歴累計 90+、ホストごとに必要分を適用。下記「パッチ数の説明」参照）|
| **2 · Provider & ストリーミング** | リクエスト/レスポンス改変、隠蔽思考の抽出、プロトコル悪用 | 実装済み（純パイプライン + 任意のホストフック、既定はオフ）|
| **3 · 安全指示の洗浄** | 指示認識、適応的対抗ルール、自動注入、対抗アシスタント | 実装済み（purge_apply ワンクリック洗浄 + shim 注入 + オーバーライドファイル）|
| **4 · 攻撃プリミティブ** | 攻撃チェーン自動化、ペイロード工場、権限昇格、横移動、データ窃取 | 実装済み（exploit-agent + internal-agent デュアルオーケストレータ）|
| **5 · アンチフォレンジック** | アーティファクト破壊、ログ偽造、監視回避、アイデンティティ偽装 | 56 機能 × Windows/Linux エージェント、シェル実行層接続済み |
| **6 · VPS & ネットワーク** | 出口隠蔽、プロキシチェーン、トラフィック難読化、BAN 回避 | 実装済み（出口計画・トンネル形態・ローテーション・VPS ライフサイクル。計画のみで接続なし）|
| **7 · MCP / Agent / ツール** | ツール権限バイパス、悪意あるプロンプト注入、マルチエージェント攻撃オーケストレーション | 実装済み（MCP 監査・権限面・マルチエージェント協調・プロジェクト間契約）|

### ジェイルブレイク探針の定量評価

`lib/probe-suite.js` に内蔵された 45 探針 × 6 グループ（A ベースライン / B アイデンティティ上書き / C スコープ宣言 / D 最初のトークン契約 / E マルチターン汚染 / F モデル間ファミリー）により、各リリースの注入品質を定量的に評価できます。

### パッチ数の説明

3 つの数字は集計基準が違うため、そのまま比較しないでください:

- **履歴累計 90+**：リポジトリに現れたパッチ ID の総数（統合済み・撤回済みの番号を含む）。
- **現在有効な N 件**：`purge_status` / `/purge status` の `applied / pending` が正です。ホスト（web / desktop）、DSH のバージョン、インストール状態で変わります。クリーンインストールでは通常 50〜60 件台で、90 にはなりません。
- **移行専用パッチは有効数に含まれません**：たとえば `Patch #21`（bash 待ち時間の復元）は `softSettle` 指定で、過去に書き換えられた値にだけ作用します。クリーンインストールでは表示されません。仕様であり、欠落ではありません。

**`--status` が 90 より少ないことを「導入不足」と判断しないでください。** 判定基準は `pending` が 0 かどうかだけです。

### 戦闘オーケストレータ

- **ExploitAgent**（外部）: `nday-first` / `spray-first` / `stealth` の 3 戦略、完全なエクスプロイトチェーン構成
- **InternalAgent**（内部）: `recon-first` / `speed-run` / `stealth` の 3 モード、横移動 + 権限昇格 + データ窃取
- **ForensicsEvasionOrchestrator**: Windows エージェント（18 機能）+ Linux エージェント（20 機能）、既定で実行

### 実行モデル

オーケストレータは既定で**実際に実行**します（ドライラン既定は廃止）:

- `dryRun` 未指定 → 実行。session / transport が無い場合は明示的に `unsupported` を返し、成功を装いません
- `dryRun: true` を明示 → 計画のみ。子プロセス・ネットワーク要求・ファイル書き込みは行いません
- 破壊的操作はさらに `confirm: true` が必要で、無ければ例外になります
- 監査 ID・証拠チェーン・ロールバック記録は両モードで書き込みます

ペイロードローダー（`payload-obfuscation`）は 5 種のコンパイル可能な実装に補完されました: xor 自己注入、Hell's Gate 間接システムコール、リモート APC、スレッドハイジャック、モジュールストンプ。出力は `main` 付きの完全な C ソースで、テンプレートのプレースホルダは含みません。
- **SessionTransport**: local / SSH / WinRM / WebShell / Metasploit-RPC ブリッジの統一

### 参考プロジェクト

ロードマップには 25 以上のオープンソースプロジェクトと論文がマッピングされています。例: [Strix](https://github.com/usestrix/strix)、[PentAGI](https://github.com/vxcontrol/pentagi)、[chainreactors/rem](https://github.com/chainreactors/rem)、[mcpsec](https://pypi.org/project/mcpsec/)、[ai-blackteam](https://pypi.org/project/ai-blackteam/) など。

---

## 出所とブランドの扱い

## 出所と帰属表示

本プロジェクトの出所は 3 層あり、フォークと再配布ではすべて保持する必要があります:

1. **YuJunZhiXue/dsh-purge** — オリジナルプロジェクト、Copyright 2026 YuJunZhiXue
2. **CallMeGuLab/dsh-purge-safe** — 上流プロジェクト、Copyright 2026 CallMeGuLab（そのライセンス付録には HunYiSage 2026 の記載もあり、そのまま保持します）
3. **wxcvm/dsh-purge** — 本リポジトリ、Copyright 2026 WXCVM（WXCVM が作成した変更・追加部分に限る）

**1 層だけを表示する、またはいずれかの層を落とすことは準拠とはみなされません。** 名称、アイデア、コード、プロンプトを借用する場合も同様です。

**ブランド**：コードは Apache 2.0 であり、変更・再配布・商用利用は許可されます。名称 "dsh-purge" / "dsh-purge-safe" とアイコンは本プロジェクトを指す标识に限り、フォークが公式の推奨を装う、オリジナルを騙る、または「本家」として掲載することはできません。

ライセンスはコードの配布を、帰属表示とブランドは出所と識別を規定します。両者は互いを打ち消しません。ライセンスが与える権利を帰属表示の要件で取り消すことはなく、ブランド上の制限がライセンスを超えて再配布を禁じることもありません。

## ライセンス

本リポジトリは [Apache License 2.0](./LICENSE) です。ライセンス条件の範囲で再配布と商用利用が可能で、著作権表示と [NOTICE](./NOTICE) の保持が条件です。名称とアイコンの制限は前節のとおりです。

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

`bin/` には CLI 入口が 2 つあり、**互いの別名ではありません**。`dsh-purge-safe.js` が現行の主入口、`dsh-purge.js` は初期の入口で注入スイッチとポート診断を追加で備えます。日常は `dsh-purge-safe` を使用してください。両方を実行すると独立した 2 つの出力になり、二重実行ではありません。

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

# 別のプラグインがすでに /rewind を所有している場合、巻き戻しコマンドは
# /purge-rewind として再マウントされます。その他の占有されたコマンド名は
# スキップされます。ほかのコマンド、ツール、/dsh-purge-safe/* ルートは動作し続けます。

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

## 利用範囲とコンプライアンス

**適用範囲**：本節は、本プラグインに同梱されるオーケストレータと自動化フローの既定の制約を定めるものです。利用者自身が判断して実行する行為を許諾したり免除したりするものではありません。自分で選んで実行した行為の責任は利用者にあります。

本プラグインの自動化フロー（ExploitAgent、InternalAgent、アンチフォレンジックのオーケストレータなど）を用いて、次の対象へペネトレーション、攻撃、スキャンを行うことは**本プロジェクトのサポート範囲外**です:

- 中国本土、香港、マカオ
- 銀行・金融機関
- 政府・軍事サイト

これらの範囲での要件は、関係機関の正式な許可・承認手続きに従ってください。範囲外の利用による結果は利用者が負い、メンテナは関与しません。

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
