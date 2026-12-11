# DESI Data Share — 読み取り専用 AI コネクタ（MCP）

このアプリの**公開/自分の非公開プロジェクト**を、AI（Claude など）に**読ませて解析**させるための小さな“受付係”です。

- **読み取り専用**：AIは**閲覧・数値取得だけ**。**登録・編集・削除は一切できません**（書き込み用の鍵＝マスターパスワードをこの受付係に渡さないため、サーバが書き込みを拒否します。書き込みツールも用意していません）。
- **数値解析OK**：ROI×化合物の強度統計や、必要なら生の `{x, y, value}` まで読み出せます。
- **秘密は手元だけ**：非公開プロジェクトのパスワードは、あなたのPCの `.env` にのみ置き、AIには渡りません。
- **既存アプリに影響なし**：これは独立した追加部品です。本体（`viewer/index.html` など）やサーバの仕組みは変更していません。

## 必要なもの
- Node.js 18 以上（`fetch` が標準で使えるため）。

## セットアップ
リポジトリ全体を取得してから実行してください。共通座標ROIの判定には本体と同じ `../viewer/msi-spatial-groups.js` を使用するため、`connector/` だけを別の場所へ切り離さず、隣の `viewer/` を含む配置を維持します。

```bash
cd connector
npm install
cp .env.example .env      # そして .env を編集
```
`.env` の中身:
- `SUPABASE_URL` / `SUPABASE_ANON_KEY` … 公開値（Webアプリに元から入っているもの）。既定で記入済み。
- `OWNER_ADMIN_PASSWORD` …（任意）**非公開**プロジェクトを読むときだけ設定。公開のみでよければ空のまま。
- `PROJECT_PW__<slug>` …（任意）プロジェクトごとに別パスワードを使う場合。
- `MRM_READ_PW` …（`search_mrm` / `build_exp` を使う場合）**読み取り専用**のMRMパスワード。下記「登録MRMライブラリを読む」で Supabase に設定した値を入れる。**master パスワードとは別物**。空なら `/mrm`・`/exp` は無効。
- **`MASTER` パスワードは絶対に入れない**（入れても使いません。読み取り専用の担保です）。

### 登録MRMライブラリを読む（`search_mrm` / `build_exp`）

MRM 管理アプリのレジストリ（`mrm_compounds`/`mrm_transitions`, `mrm_exp_template`）は
master パスワードで保護されているため、そのままでは connector から読めません。
**master とは別の読み取り専用パスワード**を 1 度だけ発行して橋渡しします:

1. Supabase の SQL Editor で（`supabase/mrm_library.sql` を適用済みの状態で）:
   ```sql
   select public.set_mrm_read_password('<CHOOSE-A-READ-ONLY-PASSWORD>');  -- master と別の値
   ```
2. その値を connector の `MRM_READ_PW`（`.env` / Render のシークレット）に設定。
3. `.exp` を出す場合は、アプリの「テンプレ設定」で `.exp` テンプレートを 1 本保存しておく（master 必要）。

これで `search_mrm`（登録MRM検索）と `build_exp`（`.exp` 生成）が使えます。`build_exp` の
`.exp` は**アプリの `buildExp` を移植**しており、`npm run selftest` の parity チェックで
アプリ出力とのバイト一致を担保しています。

## 動作確認（ネット不要）
```bash
npm run selftest
```
パース・ROI抽出・統計の数値が期待どおりか（＝アプリと同じロジックか）を確認します。

## Claude Desktop への登録
`claude_desktop_config.json`（Claude Desktop の設定ファイル）に追記:
```json
{
  "mcpServers": {
    "desi-share": {
      "command": "node",
      "args": ["/absolute/path/to/connector/src/server.js"]
    }
  }
}
```
`/absolute/path/to/connector` は、この `connector` フォルダの絶対パスに置き換えてください。Claude Desktop を再起動すると `desi-share` の道具が使えます。

## 使えるツール（すべて読み取り専用）
- `list_projects` … 読めるプロジェクト一覧。
- `get_project(slug)` … 要約（メモ・化合物・ROI）。重い解析なし。
- `list_compounds(slug)` … 化合物一覧（precursor/product m/z 付き）。
- `get_roi_stats(slug, {section?, roi?, compound?, max_compounds?})` … ROI内の**生強度の統計**（平均/中央値/最大/最小/四分位/n/sd）。
  - **1 ファイルに複数化合物が入る形式**（DESI の Analyte txt、TIMS の parquet）でも、化合物ごとに正しく読み分ける。ファイルのダウンロードは 1 回だけ。
  - `(切片 × 化合物)` の組は 1 組ごとに実測データを 1 回読むので、既定で **25 組**まで。打ち切ったときは `truncated` / `matching_pairs` / `note` で**何件残したかを明示**する（黙って先頭だけ返さない）。`compound` / `section` で絞るか `max_compounds` を上げる。
- `get_matrix(slug, {compound, section, roi?, max_rows?, downsample?, to_file?})` … 生の `{x,y,value}`。大きい場合は `downsample`/`max_rows` で調整、または `to_file:true` で**フルCSVをローカルファイルに書き出し**（会話に載せず、AIのコード実行ツールで読み込ませる）。
- `search_mrm({q?, tag?, polarity?, include_unvalidated?})` … **登録MRMライブラリ**（化合物＋transition: precursor / product / CE / CV, tags, polarity, 使用履歴）を検索。無引数で**検証済み全件**。※これは MRM 管理アプリのレジストリ（`mrm_compounds`/`mrm_transitions`）で、上の project 化合物（MSI レイヤ）とは**別データ**。要 `MRM_READ_PW`。
  - **棚 (shelf) による既定の絞り込み**: ライブラリは `検証済みライブラリ`(`main`) と `使用実績アーカイブ`(`archive` = 使用歴はあるが CE/CV 未最適化) に分かれている。既定では **`main` のみ**返し、除外件数を `archived_excluded` と `note` で報告する。`include_unvalidated: true` を**明示指定**したときだけ `archive` も含む（`true` のみ有効、`"yes"` 等の文字列では有効化しない）。各行は `shelf` / `check_level` / `validated` を持つので区別できる。
- `build_exp({names:[...]})` … 登録MRMから **Waters MassLynx `.exp`** を組み立て（transition 選択順位 recommended > 定量 > 先頭、CE/CV は**DB登録値**）。返り値 `{ exp_text, channels, missing, ambiguous, unvalidated }`。要 `MRM_READ_PW` と保存済み `.exp` テンプレート。**アプリと同一の `buildExp` を移植**しているので `.exp` はバイト一致（`npm run selftest` で担保）。
  - **出力は `検証済みライブラリ` からのみ**。未登録の名前は `missing` に返し、勝手に作らない。**登録はされているが `使用実績アーカイブ` にある**名前は `missing` ではなく **`unvalidated`** に分けて返し、「未検証のため出力対象外」と理由を明示する（`missing` に混ぜると「見つからない」と読まれ、AI が代替化合物や CE/CV を推測で埋めにいくため）。
  - HTTP 版（`GET /exp`）では返り値に **`download_url`** も付与される。ブラウザでそのURLを開くと `panel.exp` が**ファイルとして**ダウンロードできる（`Content-Disposition: attachment`）。ダウンロード経路はブラウザが直接叩くため **APIキー不要**で、代わりに**推測不能なランダムID**で保護（メモリ上に短時間=約30分だけ保持。ホストが再起動/スリープすると失効）。ChatGPT のカスタムGPT では、この `download_url` を「📥 panel.exp をダウンロード」リンクとして提示させると、コピペ無しで測定リストを取得できる。

## 使用例（Claude への頼み方）
- 「desi-share で読めるプロジェクトを一覧して」
- 「プロジェクト `260422_...` の要約を出して」
- 「その中の ROI *Day6* の化合物 *LPI(18:1)* の平均強度を出して」
- 「化合物 *LPI(18:1)* の生データ（section 1）を `to_file` で取得して、Python(コード実行)で ROI 間の強度を比較して」

## しくみ（内部）
- サーバの**読み取り専用RPC**（`unlock_public_project` / `unlock_project` / `get_project_doc` / `list_rois`）と、**公開ストレージ**からの取得のみを使います。
- MSI の数値化は、Webアプリ本体と**同一のパースロジック**を移植しているので、数値が一致します。
- 対応形式は **xlsx / txt（Analyte）/ parquet（TIMS ノンターゲット）/ Waters `.raw`（DESI-TQ-MSI。`.raw.zip` として保存されたもの）**。parquet は列指向なので、**HTTP Range で必要な列だけ**読みます（836 MB のファイルでも実際に読むのは 1 化合物あたり数百 KB。全体をダウンロードしません）。`.raw` は逆に**丸ごと取得**します（MRM の `.raw` は数 MB なので、列単位に読み分ける意味がありません）。読み出しはビューア本体のワーカーと**ビット一致**することを `npm run selftest` で確認しています。
- ROI内の値は、生の行を `buildMsiGrid` でピクセル格子に対応づけ、`pointInPolygon` で内側だけ集めた**生強度**です（表示用の0–255輝度ではありません）。

## ChatGPT で使う（カスタムGPT Action・ホスト版）

ChatGPT はあなたのPC内のプログラムを直接呼べないため、同じ受付係を**ネット上に置いて（HTTPS）＋APIキーで守り**、ChatGPTの**カスタムGPT**に登録します。中身（読むだけの機能）は共通、**読み取り専用のまま**です。

### 1. デプロイ（例: Render）
1. このリポジトリを GitHub に置く。
2. [render.com](https://render.com) → **New > Blueprint** → このリポジトリを選び、Blueprint のパスに `connector/render.yaml` を指定する。
3. Render が HTTPS の URL（例 `https://desi-share-connector.onrender.com`）と `CONNECTOR_API_KEY`（自動生成）を用意します。**このAPIキーを控える**。
   - 既定は `PUBLIC_ONLY=true`（**公開プロジェクトのみ**）。非公開も読むなら（かつこの入口を信頼できるなら）Render 側で `PUBLIC_ONLY=false` にし、`OWNER_ADMIN_PASSWORD` / `PROJECT_PW__<slug>` を**シークレット環境変数**として追加（**master pw は絶対に入れない**）。
   - 無料プランは無操作でスリープします（初回アクセスが少し遅い）。

共通座標モデルを読み込むため、サービスの **Root Directory はリポジトリ直下（`.`）**、**Build Command は `npm --prefix connector ci`**、**Start Command は `npm --prefix connector run serve`** にします。既存サービスで Root Directory が `connector` の場合も、再デプロイ前にこの3項目を更新してください。[Render は Root Directory 外のファイルをビルド時・実行時に公開しない](https://render.com/docs/monorepo-support)ため、旧設定のままでは起動できません。Blueprint のビルド対象には `connector/**` と `viewer/msi-spatial-groups.js` を含めています。

- Render を使わずローカルで試すなら: `CONNECTOR_API_KEY=<任意の長い文字列> npm run serve` → `cloudflared tunnel` / `ngrok` で公開URLを作る（稼働中のみ有効）。

### 2. 動作確認（デプロイ後）
```bash
curl https://あなたのURL/healthz
curl -H "Authorization: Bearer あなたのAPIキー" https://あなたのURL/projects
```

### 3. カスタムGPT に登録
1. ChatGPT（有料プラン）で **Explore GPTs > Create > Configure > Create new action**。
2. **Import** に `https://あなたのURL/openapi.json` を指定（または内容を貼り付け）。
3. スキーマの `servers[0].url` を**あなたのURL**に置き換える。
4. **Authentication** = API Key → **Auth Type: Bearer**、キーに **`CONNECTOR_API_KEY`** を入力。
5. 保存。以後「読めるプロジェクトを一覧して」「プロジェクトXのROI *Day6* の化合物Yの平均を出して」等で使えます。

> **登録MRM／`.exp` を使う GPT にする場合**（Render 等で `MRM_READ_PW` 設定済みが前提）:
> - `openapi.json` に `/mrm`（`searchMrm`）と `/exp`（`buildExp`）が含まれるので、上記 Import でそのまま Action に追加される（スキーマを更新したら **再 Import** すること）。
> - GPT の指示文に次を明記すると噛み合う:
>   - 登録MRMを使う段階（例: Step4）で **`searchMrm` を呼んで登録MRMライブラリを取得**する（`tag` / `polarity` で絞り込み可）。
>   - 最終パネル確定後（例: Step11 / .exp）に **確定化合物名のリストを `buildExp` に渡し、返った `exp_text` を提示**する。`missing` に入った名前は「登録に無いため除外した」と報告し、CE/CV を推定で埋めない。

### 大きな生データの解析
`get_matrix` はホスト版では応答が大きくなりすぎないよう**控えめに上限**（既定1万行）＋ `downsample` で制御します。**大量の生データをじっくり解析**したい場合は、ローカル版で `to_file` にCSVを書き出し、**ChatGPTのデータ分析にアップロード**する方が確実です。

### セキュリティ
- **APIキーは秘密**に（漏れると、この入口が読める範囲まで露出します）。
- **既定は公開のみ**（`PUBLIC_ONLY=true`）。非公開を出すのは、入口を信頼できる場合だけ。
- **master パスワードは絶対に置かない**（読み取り専用の担保）。

## 内部のしくみ
- サーバの**読み取り専用RPC**（`unlock_public_project` / `unlock_project` / `get_project_doc` / `list_rois`）と、**公開ストレージ**からの取得のみを使います。
- MSI の数値化は、Webアプリ本体と**同一のパースロジック**を移植しているので、数値が一致します。
- 対応形式は **xlsx / txt（Analyte）/ parquet（TIMS ノンターゲット）/ Waters `.raw`（DESI-TQ-MSI。`.raw.zip` として保存されたもの）**。parquet は列指向なので、**HTTP Range で必要な列だけ**読みます（836 MB のファイルでも実際に読むのは 1 化合物あたり数百 KB。全体をダウンロードしません）。`.raw` は逆に**丸ごと取得**します（MRM の `.raw` は数 MB なので、列単位に読み分ける意味がありません）。読み出しはビューア本体のワーカーと**ビット一致**することを `npm run selftest` で確認しています。
- ROI内の値は、生の行を `buildMsiGrid` でピクセル格子に対応づけ、`pointInPolygon` で内側だけ集めた**生強度**です（表示用の0–255輝度ではありません）。
- 構成: `src/server.js`(Claude用MCP) と `src/http.js`(ChatGPT用HTTP) は**同じコア** `src/tools.js` を共有します。

## 後日拡張（任意）
- サーバ側でも書き込みを厳密に不可能化したい場合は、専用の「読み取り専用トークン/RPC」を別途追加できます（本コネクタは既に読み取り専用です）。


## Hosted ChatGPT MCP (read-only, optional)

See [CHATGPT_MCP_READONLY.md](./CHATGPT_MCP_READONLY.md). This separate process is opt-in; existing stdio MCP and HTTP Actions are not replaced.
