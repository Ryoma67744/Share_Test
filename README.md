# DESI Data Share

DESI / MSI 切片ビューア + 共有プラットフォーム。共通の HTML/JS ソースから、Supabase を使うオンライン版と、Windows PC 1台で完結するオフライン配布版を作成します。

各画面の **日本語 / English** で、管理画面・ビューア・MRM管理・説明書の表示言語を切り替えられます。選択は同じブラウザー・配信元の画面間で保持され、入力途中の値・選択・未保存編集は維持されます。プロジェクト名などの入力内容、原本、ROI、計算結果、CSV・保存形式は翻訳しません。PPTの固定文言は作成開始時の表示言語を使用します。オンライン版とオフライン版の言語設定はそれぞれ独立しています。OSのファイル選択画面やブラウザー標準ダイアログのボタンは、OS・ブラウザー側の言語設定に従います。実装・保守方法は [UI language](./docs/UI_LANGUAGE.md) を参照してください。

| 実行モード | 認証・保存 | 起動方法 |
| --- | --- | --- |
| オンライン | 既存のマスターパスワード認証、Supabaseでの共有・同期、ブラウザー内のプロジェクト保存 | Web配信、または下記の簡易HTTPサーバー |
| オフライン | マスターパスワード不要。プロジェクト・フォルダー・MRMを同じブラウザープロファイル内に保存 | 配布ZIPを展開し `START_OFFLINE.bat` |

オフライン版は実行環境とライブラリを同梱するため、利用者の初回起動にもインターネット・Node.jsの事前インストール・管理者権限は不要です。クラウド共有・自動同期・クラウド全体のMRM棚卸しは使用しません。操作とバックアップ方法は [`OFFLINE_GUIDE.md`](./OFFLINE_GUIDE.md) と [`START_HERE.txt`](./START_HERE.txt) を参照してください。

| ページ | URL | 役割 |
| --- | --- | --- |
| **プロジェクト管理** | `/` | ローカル + サーバのプロジェクト一覧 / 新規作成 / Copy URL |
| **ビューア** | `/viewer/` | データ表示 + ROI 編集 + Publish to share |
| **MRM管理** | `/mrm.html` | 化合物・トランジション・使用履歴・メソッドセット |

詳細は Help モーダル内のガイドと [`supabase/README.md`](./supabase/README.md) を参照してください。Help は閲覧モードに応じて出し分けられ、**共有 URL を開いた閲覧者 (共有モード) には「共有 受け手」ガイドのみ**を表示します (管理者 / 管理画面ガイドは master / admin 用)。

ビューア上部の **Export ZIP** 横にある **PPTレポート** から、登録済みの分子名・切片名・測定情報を使ったPowerPointを作成できます。黒背景の画像一覧と白背景の分子別詳細だけを出力し、Project informationページは作成しません。初期設定は全切片を独立で出力します。設定画面で出力する切片を選び、同じ自動Rangeで比べたい切片を比較グループに割り当てます。共有viewerも設定画面の **表示スタイルを使う**（毎回初期OFF）で、開始時の配色・自動上限の方式・補間・Otsu表示を選べます。比較グループ内は分子ごとに共通の自動Range、独立切片は個別の自動Rangeを使い、画面のSame／Individualや手動Rangeは使いません。登録pitchに基づく縦横比の設定と回転・反転を開始時に固定し、校正可能な詳細画像には個別のスケールバーを付けます。通常のviewerはCV・CEを出力できません。共有画面の既存 **🔑 Admin** からログインすると、ローカルmasterと同じ **CV・CEを含める**（毎回初期OFF）を選択できます。PPT作成時の追加パスワード入力はありません。対象と集計方法は[共有受け手ガイド](./USER_GUIDE.md#pptレポート)と[管理者ガイド](./USER_GUIDE.master.md#pptレポート)を参照してください。

---

## フォルダー共有・起動時の表示・一括バックアップ

フォルダー共有では、公開済みの対応先を確認できたプロジェクトを、名前と個別共有 URL の一覧で確認してから共有します。対応先が不明な配置、未公開のプロジェクト、サーバーに見つからない項目は対象外として残ります。共有したいプロジェクトが対象一覧に揃っていれば、不明 ID の調査や整理を先に行う必要はありません。対象外項目の対応付けや配置の除去は、必要なときに選べます。

オンライン版の更新前に、既存の [`20261127114758_folder_share_checked.sql`](supabase/migrations/20261127114758_folder_share_checked.sql) に続いて [`20261127230508_folder_share_selected_checked.sql`](supabase/migrations/20261127230508_folder_share_selected_checked.sql) を適用してください。適用済みの前者を再実行する必要はありません。確認した対象の共有一覧とフォルダー配置を一つの処理で保存し、別の画面で同時に行われた変更は競合として通知します。保存直前に新しく解決できた項目を、未確認のまま共有対象へ追加することはありません。既存プロジェクトや共有 URL の一括変換は行いません。詳細は[Supabase 設定](supabase/README.md)を参照してください。

プロジェクトを開くたびに全体が収まる表示、Maximum + Same の自動 Range、Method の先頭 MRM から開始します。原本・ROI・位置合わせ・回転・物理寸法は保持し、起動時の表示初期化だけでは公開データを更新しません。

共有フォルダー URL（`#folder=...`）は確認したプロジェクトの一覧を開き、個別共有 URL（`#share=...`）は一つのプロジェクトを開きます。共有フォルダー URL から、その一覧の全件・選択プロジェクトの復元用 ZIP を取得できます。原本と保存定義、共有先で保存した追加画像・重ね合わせ・位置合わせを保持した個別 ZIP をコレクションにまとめ、進捗・中断・失敗した対象の再試行と大容量時の分割に対応します。管理画面の共有済みフォルダーにも入口があります。操作と復元手順は[閲覧者ガイド](USER_GUIDE.md#共有フォルダーの一括zip)、共有対象の確認と任意の回復操作は[プロジェクト管理ガイド](USER_GUIDE.manage.md#7-bis-フォルダー全体を共有する)を参照してください。

## オンライン版の実行と公開

オンライン版の公開先・公開状態はリポジトリの Pages 設定に従います。配信URLはデプロイ結果で確認してください。リポジトリを簡易HTTPサーバーで開く場合も、通常はオンライン設定で起動します。

`runtime-config.js` が実行モードと公開用Supabase接続設定、`app-runtime.js` が共通の起動処理を担当します。オンライン接続が失敗しても、認証を省略するオフラインモードへ自動で切り替わることはありません。

### 開発用HTTPサーバーでオンライン版を実行

リポジトリをクローン (もしくはローカルフォルダ) のルートで簡易 HTTP サーバを起動します。`file://` で開くと一部の `fetch` が CORS で弾かれるため、必ずサーバ経由で開いてください。

```bash
cd /path/to/Share_Test

# Pythonがインストールされている場合
python3 -m http.server 8000

# もしくは npx 系
# npx serve -l 8000

# もしくは PHP
# php -S localhost:8000
```

ブラウザで `http://localhost:8000/` を開くと管理画面が起動します。Supabaseへの接続とサーバー側の設定が必要です。接続できる場合はローカルのHTTPサーバーからも `Publish to share` などのオンライン機能を使用できます。この起動方法は完全オフライン配布版とは異なります。

### テスト

PR と `main` への push では [`tests.yml`](.github/workflows/tests.yml) が Linux / Node.js 22 と Windows / Node.js 24.21.0 で自動実行されます。オンライン・オフライン双方の認証、保存、ROI、画像処理、バックアップ、ローカルサーバーと、connectorとの数値一致を確認します。手元では:

```bash
npm --prefix tests ci --no-audit --no-fund
npm --prefix connector ci --no-audit --no-fund
node tools/test.cjs
```

`tools/test.cjs` は `tests/*_regression.js` と `tests/*_regression.cjs` を列挙して実行し、connector selftestも実行します。個別確認には従来どおり `node tests/viewer_preview_regression.js` や `node tests/manage_tree_regression.js` を使えます。

### Master 認証

オンラインの管理画面 (`/`) およびビューア master モードは、Supabaseに設定されたマスターパスワードで保護されています。初期構築・パスワード変更と共有URLの認証は [`supabase/README.md`](./supabase/README.md) に従ってください。オフライン版はPCとブラウザープロファイルで利用を管理し、クラウドの認証情報を保存しません。

### Pagesへ公開する

リポジトリの **Settings → Pages** で GitHub Actions による配信を設定します。[`pages.yml`](.github/workflows/pages.yml) は `main` へのpush、または手動実行でテスト・Webビルド後に `dist/web` だけを配信します。Windows実行環境、配布ZIP、テスト用データなど、リポジトリ全体をそのままアップロードする構成ではありません。Supabase側のスキーマ・RPC設定は別途必要です。

## 配布物のビルド（開発者向け）

利用者向けの同梱ZIPを生成する処理です。開発環境にはNode.js 22以降とGitが必要です。リポジトリをGitでクローンし、そのルートで次のコマンドを実行します。初回のテスト依存関係・Windows実行環境の取得にはインターネットを使います。Webビルドはコミット済みvendorファイルとNode.jsの標準機能を使用し、Windows実行環境を取得しません。

```bash
# 同じHTML/JSからオンライン配信用ファイルを生成
node tools/build.cjs --mode web --out dist/web

# 固定バージョン・ハッシュ検証付きのWindows実行環境を取得
node tools/fetch-runtime.cjs

# 実行環境・説明書を含むオフライン版とZIP/SHA256を生成
node tools/build.cjs --mode offline --out dist/offline --runtime-dir runtime --zip dist/Share_Test_Offline.zip
```

Windowsでは生成後に `.\dist\offline\START_OFFLINE.bat --verify-only` で同梱ファイルを検証できます。通常起動は `.\dist\offline\START_OFFLINE.bat` です。オフライン版は固定の `http://127.0.0.1:8765/` を使います。オンライン配信先とはブラウザーの保存領域が別で、自動同期はしません。

`runtime/`、`dist/`、生成された `HOW_TO_USE.html`・`START_OFFLINE.bat`・`offline/manifest.json` はGit管理対象外です。HTMLを手でオンライン用・オフライン用に書き換える必要はありません。変更は共通ソースへ行い、ビルドし直します。

### CIでの配布ZIP作成・リリース

- 通常のテストCIはWindowsでオフライン版をビルドし、BATの検証後にZIPとSHA256をワークフロー成果物として14日間保持します。GitHub Releaseは作成しません。
- [`release-offline.yml`](.github/workflows/release-offline.yml) の手動実行は、既定の `publish=false` ならテスト・ビルドと成果物保存のみです（保持期間30日）。
- `v*` タグへのpush、または手動実行で明示的に `publish=true` とした場合のみ、検証済みZIPとSHA256をGitHub Releaseへ公開します。手動公開の `release_tag` は、選んだコミットを指す既存の `v*` タグを指定します。既存Releaseのファイルは上書きしません。
- 配布するファイルは `Share_Test_Offline.zip` と `Share_Test_Offline.zip.sha256` です。利用者のプロジェクト、ブラウザーデータ、開発用スモークテスト素材は含めません。

### 操作説明書の管理

[`OFFLINE_GUIDE.md`](./OFFLINE_GUIDE.md) がオフライン版の詳細説明の原稿です。ビルド時に、起動前でもブラウザーで読める `HOW_TO_USE.html` を生成します。[`START_HERE.txt`](./START_HERE.txt) は短い起動手順、[`DISTRIBUTION_NOTE.txt`](./DISTRIBUTION_NOTE.txt) は配布時の案内文です。生成済み配布物を編集すると整合性検証に失敗するため、原稿を更新して再ビルドしてください。配布案内の連絡先などは本文をメールや別ファイルへコピーして記入します。

プロジェクトのExport/Import ZIPと、ローカルMRM全体のJSONバックアップ・復元は別です。MRM復元は全置換です。フォルダー階層はブラウザー内の整理情報で、プロジェクトZIPには含まれません。更新・移行の手順は操作説明書を参照してください。

---

## 構成

- `index.html` — プロジェクト管理画面 (ルート)
- `viewer/index.html` — シングルファイルのビューア本体
- `mrm.html` — MRM 管理ライブラリ (オンラインはadmin認証、オフラインはローカル保存。化合物 / トランジション / 一括登録)
- `runtime-config.js`, `app-runtime.js` — モード・接続設定と共通起動処理
- `offline/` — ローカルサーバー、外部通信制限、ローカルMRMアダプター
- `vendor/` — 固定したライブラリ・ライセンス・出所。`assets.lock.json` で検証
- `tools/` — 両モードの配布ビルド、実行環境取得、テスト実行
- `USER_GUIDE.md`, `USER_GUIDE.en.md` — 共有受け手向けガイド (**共有モードのアプリ内 Help はこれのみ表示**)
- `USER_GUIDE.manage.md`, `USER_GUIDE.manage.en.md` — プロジェクト管理ガイド (master/admin 用)
- `USER_GUIDE.master.md`, `USER_GUIDE.master.en.md` — 管理者 (admin) 向けガイド (master/admin 用)
- `connector/` — 読み取り専用の AI コネクタ (MCP / HTTP)。Node
- `tests/` — ビューアの回帰テスト
- `.github/workflows/` — Pages配信、両OSのテスト、オフライン配布物の作成・リリース
- `supabase/` — SQL スキーマと運用 README

---

## ライセンス / フィードバック

Tailwind / SheetJS / UTIF / JSZip / supabase-js / marked / DOMPurifyなどは `vendor/` に固定して同梱します。出所・ハッシュ・ライセンスは `vendor/SOURCES.json`、`assets.lock.json`、`vendor/LICENSE-*` を参照してください。配布版のWindows実行環境のライセンスも同梱します。
不具合や要望は GitHub Issues、または直接管理者まで。


共有公開の更新では、公開版の競合検知・原本の上書き防止にDB移行が必要です。旧ローカル版は自動上書きせず、共有版を別コピーで比較します。[公開v2の適用手順](docs/PUBLISH_SAFETY_V2.md)を参照してください（本番SQL適用は別途承認が必要です）。

オンライン版のPC間更新と導入手順は [公開済みデータのPC間更新](docs/CROSS_PC_SYNC.md) を参照してください。
