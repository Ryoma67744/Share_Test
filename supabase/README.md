# Supabase setup (Phase 1)

> **MRM管理の測定PJを数値条件で照合:** 新しい画面の配信前に [`project_mrm_search.sql`](./project_mrm_search.sql) を適用してください。`mrm_library.sql` と `share_locks.sql` が前提です。新しい `search_projects_by_mrm_master` RPCはマスターパスワードを検証し、化合物IDと任意のトランジションIDから、実測メタデータの Precursor / Product / CE / CV を完全一致で照合します。既知の同極性は一致、極性不明は別候補、既知の逆極性は除外します。必須4数値の不足・不正は照合対象外です。内部関数はAPIロールから実行できません。追加テーブル・列・既存データの書き換えはありません。AIコネクタ等の名前検索用 [`project_compound_search.sql`](./project_compound_search.sql) は引き続き必要で、そのRPCは変更しません。新RPCが未適用の場合は照合エラーを表示し、名前検索へ自動で戻しません。

> **MRM一括登録のMemo欄:** 新しい画面の配信前に、更新した [`mrm_reconcile.sql`](./mrm_reconcile.sql) を適用してください。`register_measured_compound` の任意の末尾引数 `_transition_note` が、各MRM条件の `mrm_transitions.note` を保存します。Memoが空欄・未指定の場合は既存の値を保持します。既存の `_note` は引き続き化合物メモ用で、旧画面・旧引数の呼び出しも受け付けます。12引数の関数へ更新して旧シグネチャを除去するため、APIのオーバーロードは増えません。追加のテーブルや列は不要です。オフライン版も同じ保存規則を適用します。既存の化合物メモを複数のMRM条件へ自動配分する処理は含めていません。

> **確認したプロジェクトをフォルダー共有する更新:** この更新の配信前に [`migrations/20261127230508_folder_share_selected_checked.sql`](./migrations/20261127230508_folder_share_selected_checked.sql) を適用してください。既存の workspace / folder share 関数と、先行する [`migrations/20261127114758_folder_share_checked.sql`](./migrations/20261127114758_folder_share_checked.sql) が前提です。先行 migration が未適用なら、先行版→今回版の順に適用します。既に適用した先行版の再実行は不要です。
>
> 新しい `publish_folder_share_selected_checked` RPC は、マスターパスワードを検証し、画面で確認した公開済みプロジェクトの slug 集合を受け取ります。確認時の workspace と現在の配置の一致、その集合に限定した共有階層・順序と index の一致、選んだプロジェクトの全件実在を確認し、共有一覧と workspace を同じトランザクションで保存します。確認した対象の消失や配置の同時変更は `PT409` で全体を取り消し、対象を減らした成功結果に置き換えません。
>
> 対応先が不明・未公開・サーバーに見つからない配置は、今回の共有対象から外し、既定では workspace に保持します。必要な場合だけ画面で明示的に対応付け・配置除去を選びます。対象一覧が揃っていれば、不明 ID の調査を済ませることは保存条件ではありません。保存前に別の項目が新しく解決できても、確認済み slug 集合へ自動追加しません。対象が0件、空・重複・不正な slug 集合、階層の不一致では保存しません。公開済み一覧を取得できない場合は、クライアント側でも共有保存を停止します。
>
> 応答の `project_count` は重複を除いた共有対象数、`placement_count` は対象の配置数、`excluded_placement_count` は今回の範囲にある対象外の配置数です。対象外の件数があること自体は保存エラーではありません。既存の `publish_folder_share_checked` は変更せず保持し、旧クライアントとの互換性を維持します。新 RPC が未適用の場合、新クライアントは更新案内を表示して停止し、旧 RPC や無条件保存へ自動的に戻しません。この migration は既存の公開データ・配置・共有 URL を一括変更しません。

> **共有フォルダのプロジェクト名**は、フォルダを開くたびに各プロジェクトの公開名から取得します。既存DBには [folder_project_names.sql](./folder_project_names.sql) を適用してください。既存の共有URLにも反映されます。

> **HE/IF–MSI位置合わせの保存互換性:** 新しいアプリの前に [`alignment_contract_v2.sql`](./alignment_contract_v2.sql) を適用してください。[適用・検証・旧版互換性](../docs/ALIGNMENT_CONTRACT_V2.md) を参照してください。JSONBの既存列を使用し、データの一括変換は行いません。旧クライアントによる新形式の上書きを拒否し、既存の認証・版照合・spatial保護を維持します。既存DBでは先に切片番号の修正を確認してください。SQLの本番適用はコード更新とは別の作業です。

> **公開時の切片番号重複エラー:** `sections_project_id_ordinal_key` のエラーには、既存DB用の [`section_ordinal_hotfix.sql`](./section_ordinal_hotfix.sql) と [修正・適用手順](../docs/SECTION_ORDINAL_PUBLISH_FIX.md) を使用してください。切片UUID・共同研究者ROIを保持して順番を更新し、既存のspatial保護も維持します。コード更新だけでは既存DBの関数は変わりません。本番SQLは既存の承認・バックアップ手順に従って適用します。

> **同一sectionのHE・ROI共通化:** [`spatial_groups_v1.sql`](./spatial_groups_v1.sql) を `publish_safety_v2.sql` の後に適用してください。既存データは書き換えず、共通座標グループと `msi-group-v1` ROIの保存、旧クライアントによる情報消失の検出を追加します。新アプリは `spatial_group_capabilities_v1` で対応を確認します。未適用サーバーへの共通設定の保存・公開は停止し、ローカルの編集内容を保持します。SQLを本番へ適用する作業はアプリのコード更新とは別です。

> 新形式のグループ座標定義は不変です。同座標MSIの追加では所属一覧だけを更新します。既存グループや共通ROIを旧形式に戻す更新は拒否されます。個別ROIが必要な場合は別のROIとして作成してください。共通ROIの名称変更・削除、グループ設定を保持した再公開は引き続き使用できます。公開要求の `_meta.spatialWriteProtocol=1` は要求時だけ使い、プロジェクトへ保存しません。旧タブは更新してから編集してください。旧SQLの再適用やアプリだけの巻き戻しでは新形式を編集できません。

> **公開v2移行:** 新しい公開処理には [`publish_safety_v2.sql`](./publish_safety_v2.sql) をベースSQLの最後に適用する必要があります。本番適用は別途承認が必要です。[適用順序・旧タブ・切り戻し](../docs/PUBLISH_SAFETY_V2.md) を先に確認してください。以下の旧バージョン説明にある `share_locks.sql` 単独再実行・Storage上書き/削除の説明は、v2移行後の運用には適用しません。

> **既存 .exp の編集機能**: ファイル編集とローカル保存にはDB更新は不要です。MRM登録・原本付きメソッドの保存には、`mrm_library.sql` → `mrm_reconcile.sql` → `mrm_exp_import.sql` の順で適用してください。詳細は [EXP_EDITOR.md](../docs/EXP_EDITOR.md) を参照してください。

> **競合エラーと接続枯渇:** 公開版・ROI・共有表示・MRMの版不一致は `PT409`（HTTP 409）を返します。人為的な競合に `40001` を使うと、PostgREST 14では同じ要求のトランザクションが繰り返され、接続プールを占有する場合があります。[Supabase公式の説明](https://supabase.com/kb/troubleshooting/high-cpu-and-infinite-transaction-retries-when-using-custom-error-codes-in-rpc-functions-77326b)を参照してください。既存DBは対象関数の専用修正を適用し、v2導入済みDBに古いベースSQL一式を再適用しないでください。既に繰り返している処理はSQL修正だけでは停止しません。管理者がログの `process_id` と現在の `pg_stat_activity` を照合して対象を確認する必要があります。実際の直列化失敗・デッドロックの扱い、認証、版照合、ロールバックによる原本保護は変更しません。

既存サーバー用: [`conflict_error_hotfix.sql`](./conflict_error_hotfix.sql) と [復旧手順](../docs/CONFLICT_ERROR_RECOVERY.md)。アプリの更新だけではDBの関数は更新されません。

このディレクトリは **共有 ROI / 認証 / 保護コンテンツ配信** を Supabase 上に立てるためのスクリプト一式です。Phase 1 では `cor_slide_1_10` を Supabase に乗せ、ログインモーダルと ROI 共有を動かすところまでをゴールにします。

> 必要なものは Supabase の **無料プラン** だけです。クレジットカード登録なしで試せます。

> **現在テスト段階のため、リポジトリを private 化しており GitHub Pages は停止中です。** 動作確認は手元で `python3 -m http.server 8000` 等を起動してアクセスしてください (詳細はリポジトリルートの [`README.md`](../README.md))。 Supabase 側 (DB / Storage / RPC) は無影響なので、ローカル実行からでも全機能を試せます。

---

## 0. 事前準備

1. <https://supabase.com> でアカウント作成（GitHub ログイン可）
2. **New Project** を押し:
   - Name: 任意（例 `marmoset-atlas-test`）
   - Database password: 後で使うのでメモ
   - Region: 一番近いもの（例 `Northeast Asia (Tokyo)`）
3. プロジェクトが起動したら、左サイドバーから:
   - **SQL Editor** … スキーマ投入と seed 実行に使う
   - **Storage** … HE TIFF などをアップロードする
   - **Project Settings → API** … URL と anon key を取得する

---

## 1. スキーマ投入

1. Supabase の **SQL Editor → New query** を開く
2. このリポジトリの [`schema.sql`](./schema.sql) の中身を全部コピペ
3. **Run** を押す（`Success. No rows returned` が出れば OK）

これで `projects` / `project_credentials` / `sections` / `rois` / `session_tokens` の 5 テーブルと、RPC 群が作成されます。RLS は全テーブルで ON、anon key からは RPC 経由でしかアクセスできない構成です。

---

## 2. Storage バケットへのファイルアップロード

`schema.sql` を実行すると `atlases` という非公開バケットが自動作成されます。

### 2-0. 1 ファイルの上限を 500 MB に上げる (必須)

**Storage → Settings → Upload file size limit** を **500 MB** に設定してください。既定は 50 MB です。

- アプリはこの値を前提にしています (`viewer/index.html` の `STORAGE_FILE_LIMIT_MB`)。容量オーバー時のメッセージと、`.raw` 登録ウィザードの事前警告が同じ値を見ます
- 上げないと、Waters `.raw` を原本ごと保存する運用で **publish が HTTP 413 で失敗**します (`.raw` は圧縮しても数 MB〜数十 MB になります)
- 引き上げ可能な上限はプランに依存します。設定画面で 500 MB を入力できるか確認してください

### 2-1. seed 用ファイルのアップロード

1. Supabase の **Storage → atlases** に移動
2. 新規フォルダ `cor_slide_1_10/sections/0/` を作成
3. 以下 3 ファイルを `datasets/cor_slide_1_10/data/` から **そのままアップロード**:

   | アップロード後のパス | ローカルの元ファイル |
   | --- | --- |
   | `cor_slide_1_10/sections/0/he.tif`    | `datasets/cor_slide_1_10/data/HE_Mam_Cor_Slide 1_10.TIF` |
   | `cor_slide_1_10/sections/0/msi.xlsx`  | `datasets/cor_slide_1_10/data/260421_msi_full_data_with_rois_1_10.xlsx` |
   | `cor_slide_1_10/sections/0/overlay.json` | `datasets/cor_slide_1_10/data/260421_overlay_reproducibility_1_10.json` |

> ファイル名は何でも構いませんが、変えた場合は次の seed の `storage_paths` も合わせて変更してください。

---

## 3. seed の実行（プロジェクト + 切片 + 既存 ROI を投入）

1. [`seed_cor_slide_1_10.sql`](./seed_cor_slide_1_10.sql) を開き、**2 行のパスワードを必ず差し替え**:
   ```sql
   select set_project_password('cor_slide_1_10', 'viewer', 'change-me-viewer');
   select set_project_password('cor_slide_1_10', 'admin',  'change-me-admin');
   ```
   - viewer 用: 共同研究者と URL と一緒に共有する合鍵
   - admin 用: あなただけが知る鍵（クリアボタンを使うとき入れる）
2. Supabase の **SQL Editor → New query** に貼り付けて **Run**
3. 末尾のサニティチェックを実行して、`projects=1, sections=1, rois=5` が返ることを確認:
   ```sql
   select count(*) from projects where slug = 'cor_slide_1_10';
   select count(*) from sections s join projects p on p.id=s.project_id
                   where p.slug='cor_slide_1_10';
   select count(*) from rois r join projects p on p.id=r.project_id
                   where p.slug='cor_slide_1_10';
   ```

---

## 4. URL と anon key を控える

Supabase の **Project Settings → API** から:

- `Project URL` … `https://<project-ref>.supabase.co`
- `Project API keys → anon (public)` … `eyJ...` で始まる長い文字列

この 2 つを Claude にコピペで貼ってください。フロントエンド (`viewer/index.html`) を Supabase に向ける作業に入ります。

> **Service role key は絶対に渡さないでください。** ブラウザに置いてはいけない最強権限のキーです。

---

## 5. その後のフロー（Claude 側で実装）

- `viewer/supabase-client.js` を追加
- `viewer/index.html` 冒頭にログインモーダル
- `populateRoiList` / `finalizeDrawing` / `deleteUserRoi` を Supabase RPC 経由に
- admin 入りの時だけ「全 ROI クリア」ボタンを表示

ここまで終わったら、ブラウザで `viewer/index.html?project=cor_slide_1_10` を開いて

1. viewer パスワード → 名前 "Alice" → 既存 5 ROI が見える
2. 新しい ROI を追加してリロード → 残っている、`by Alice` の表示
3. 別ブラウザで "Bob" として入る → Alice の ROI が見える、消せる
4. admin パスワードで入る → クリアボタンが出る、押すと全消去

を確認します。

---

## トラブルシュート

| 症状 | 原因 / 対処 |
| --- | --- |
| `permission denied for function …` | RPC 実行権限。`schema.sql` の `grant execute …` が走っていない可能性。再実行する |
| `Publish に失敗しました: new row violates row-level security policy` | (1) `atlases` バケットに対する anon の書き込みポリシーが未設定、または (2) `publish_sessions` テーブルが anon から読めず Storage RLS のサブクエリが常に false になる旧版ポリシーを使っている。**最新の [`share_locks.sql`](./share_locks.sql) を SQL Editor で再実行する**（`_publish_session_valid_for_path` SECURITY DEFINER ヘルパーと、それを使う新しい `atlases publish-token insert/update` ポリシーに置き換わる） |
| `invalid credentials` | パスワード違い、または `set_project_password` のスペル違い |
| HE TIFF が読めない | Storage 側でパスが違う／signed URL の有効期限切れ。`get_signed_url` の `p_expires` を伸ばす |
| ROI が他ブラウザに反映されない | リロード必須仕様（Realtime 同期は Phase 2 以降の検討事項） |
| 全 ROI を初期状態に戻したい | admin で入って「全 ROI クリア」→ `seed_cor_slide_1_10.sql` の最後の `import_rois_jsonb` ブロックだけ再実行 |

---

## 後段（Phase 2 以降）に向けたメモ

- 切片を増やすときは `sections` に行を追加するだけ（`ordinal` で並び順を制御）
- 新規プロジェクトを作るときは `projects` に行を追加 → `set_project_password` を 2 回 → `sections` を入れる
- Realtime 同期を有効にしたい場合は Supabase の **Database → Replication** で `rois` テーブルを有効化（フロント側のリスナ実装は別途）

---

## Master 用: プロジェクト管理画面の使い方

ヘッダの **`Projects`** ボタン（共有モードでは非表示）でプロジェクト管理モーダルが開きます。

### できること

- **ローカル一覧**: そのブラウザの IndexedDB に保存されているプロジェクト
- **サーバ一覧の取得**: `[サーバから一覧取得]` を押し、admin password (例: `&lt;CHANGE_ME&gt;`) を入力すると、その admin pw が登録されている全プロジェクトをサーバから列挙
- **+ 新規**: プロジェクト名・実験日時・装置・Matrix・Google Keep・Memo を **一括入力** して作成。ここで入力した内容はビューア右下の Memo パネルに自動反映され、`Publish to share` 時にサーバ側 `projects.meta` にも保存される
- **Open**: そのプロジェクトを開く（サーバのみのものは share URL に飛ぶ）
- **Copy URL**: publish 済みなら share URL をクリップボードへコピー
- **×**: ローカルの記録だけ削除（サーバ側は残る）

### 必要な SQL の再実行

このプロジェクト管理画面 / メタ情報のサーバ保存 / 一覧取得を有効にするには、最新の [`share_locks.sql`](./share_locks.sql) を SQL Editor で再実行してください。冪等です。追加されるもの:

- `projects.meta jsonb` カラム（メタ情報の保存先）
- `upsert_project_doc` の `meta.memo` 書き込み拡張
- `get_project_doc` の `meta.project_meta` 返却
- 新 RPC `list_projects(_owner_password text)`

### admin password の運用

`list_projects` は **入力された admin password が一致するプロジェクトだけ** を返します。共通の admin pw をすべてのプロジェクトで使い回せば、1 度の入力で全プロジェクトが取得できます（管理画面「パスワード変更 → サーバから一覧取得のパスワード」で全プロジェクトに一括設定できます）。

> **フロント側に admin パスワードをハードコードしていません**（既定値の pre-fill も撤去済み）。サーバ側の `project_credentials` に bcrypt(cost 12) ハッシュで保存された値と照合するだけです。**旧版で使われていた既知の共通値（例: 過去ドキュメントの `MSIadomine`）は必ず独自の値に変更してください。**

### 管理画面のパスワードゲート

ルートの `/index.html`（プロジェクト管理画面）と、`viewer/index.html` の master モードは、入口で **admin password の入力**を求めます。共有 URL（`#share=<slug>`）で開く受け手側には影響しません。

挙動:

1. パスワードを入力すると、`verify_master_pw(pw)` をサーバに投げ、`master_credentials` の bcrypt ハッシュと照合 (online 経路のみ)
2. **オフライン fallback は廃止**しました。Supabase に到達できない場合は解錠できません（旧版のハードコード SHA-256 `MASTER_FALLBACK_HASH_HEX` は削除済み。これによりパスワードをローテートしても古いクライアントハッシュで迂回されることが無くなります）
3. 認証成功は sessionStorage に **12 時間** キャッシュ（タブを閉じれば失効）

管理画面（`index.html`）ヘッダの **「パスワード変更」** ボタンから、入場系パスワードをまとめて変更できます（対象を選択）:
- **アプリ（プロジェクト一覧）に入るパスワード = マスターパスワード**: 現在のパスワードで認証 → 新パスワードを設定 → RPC `change_master_password`。初回ブートストラップのみ SQL の `set_master_password('...')` が必要（`master_credentials` に行が無いと変更 UI から設定できないため）。
- **サーバから一覧取得のパスワード = admin パスワード（全プロジェクト共通）**: マスターパスワードで認可 → 新パスワードを設定 → RPC `set_all_admin_passwords_master` が **全プロジェクトの admin 資格情報を一括更新**。以後の「サーバから一覧取得」と master 取り込み（`?import=`）は新しいパスワードが必要になります。

**各プロジェクトの viewer / admin パスワードの変更**は、管理画面のプロジェクト行（Publish 済み = server 行）の **「🔑 パスワード」** ボタンから行えます（マスターパスワードで認証 → ロール(viewer/admin)と新パスワードを指定 → RPC `set_project_password_master`）。再 Publish 不要で `project_credentials` を更新します。

### セキュリティ強化 / 既知の制限

適用済みの強化（`share_locks.sql` / `schema.sql` を再実行して反映）:
- パスワードのハッシュコストを **bcrypt cost 12** に引き上げ（既存ハッシュは次回設定時に移行）。
- Storage 書き込みポリシーの slug 前方一致を **`LIKE` から literal 前方一致に変更**（`%`/`_` を含む slug によるパス誤マッチを防止）。`request_publish_session` で slug 文字種を検証。
- フロントの各パスワード prompt から **既定値の pre-fill を撤去**。

既知の制限（設計上の割り切り。運用で留意）:
- **anon による列挙**: 事前プローブと master 側の更新時刻(競合検出)読み取りのため、anon は `projects` の `slug / display_name / is_public / updated_at` を参照できます（private も含む）。中身（`meta` / `anatomy_palette` / ROI 等）は参照できません。
- **未導入（フォローアップ）**: bcrypt 検証RPCのレート制限（総当り対策）、Storage の署名URL化（公開バケットの恒久取得の是正）。

> このゲートは **shoulder-surf 防止レベル** の補助的なものです。本格的な秘匿は `Publish to share` 経由で Supabase 側 (bcrypt) に置くデータでのみ成立します。

---

## Phase 1: Publish と Storage 書き込みのサーバ側ガード

GitHub Pages 経由でソースが流出しても、**マスターパスワードを知らない第三者は publish できない / Storage に書き込めない** 状態にするための措置です。

### 何が変わるか

| 操作 | 旧挙動 | 新挙動 (Phase 1) |
| --- | --- | --- |
| `upsert_project_doc` (Publish RPC) | anon key だけで通った | **master pw 必須** (新しい第 1 引数 `_master_pw`) |
| Storage `atlases` への INSERT/UPDATE | anon ポリシーで誰でも書けた | **`x-publish-token` ヘッダ必須**。token は `request_publish_session(_master_pw, _slug)` でしか取れない |
| Storage `atlases` の SELECT (読み取り) | public-read | **変更なし** (UUID パスを知っている人だけが拾える前提) |
| 共有 URL からの閲覧・ROI 編集 | 普通に動く | **変更なし** |

### 適用手順

1. `supabase/share_locks.sql` を Supabase の SQL Editor で再実行 (冪等)
   - 追加されるもの: `master_credentials` テーブル / `set_master_password` / `_verify_master_pw` / `publish_sessions` テーブル / `request_publish_session` / 旧 `upsert_project_doc(7-arg)` の drop と新 `(8-arg)` の作成 / Storage 旧 anon write ポリシーの drop と publish-token ポリシーの作成
2. **マスターパスワードを 1 度だけ設定**:
   ```sql
   select public.set_master_password('&lt;CHANGE_ME&gt;');
   ```
   - 8 文字以上必須
   - 別の文字列にしたい場合は引数を変えるだけ。後日同じ関数を呼べば bcrypt ハッシュが上書きされる
3. フロント (`index.html` / `viewer/index.html`) を最新コードにする
   - 古い JS は `_master_pw` 引数を送らないので **publish が `unauthorized` で失敗** します。SQL とフロントは同時に更新してください
4. テスト:
   ```sql
   select public._verify_master_pw('&lt;CHANGE_ME&gt;');  -- → t
   select public._verify_master_pw('wrongpw');     -- → f
   ```

### Master pw のキャッシュ動線

- Master が `index.html` を開いてゲートに `&lt;CHANGE_ME&gt;` を入力
- 認証成功時に `sessionStorage.desi:masterPw` に 12 時間キャッシュ
- ビューアの `Publish to share` で再入力プロンプトなしに `request_publish_session` → upload → `upsert_project_doc` まで通る

### Phase 2 への積み残し

- Storage 読み取りの **signed URL 化** (現状は public-read。 UUID パス推測ができないという前提でガード)
- `atlases anon delete` ポリシーの締め直し → r8 で publish-token DELETE ポリシーを追加 (下記)
- master pw のローテーション運用
- Sakura VPS / 自前ホスティングへの移行

---

## Phase 7-9: Public link / List of public projects / Project deletion

r2..r14 の進化で `share_locks.sql` には以下が増えています。**`share_locks.sql` 全体を SQL Editor で再実行する** だけで以下すべてが冪等に適用されます (テストで挙動が変わる場合は必ず再実行してください)。

### 追加された RPC

| RPC | 役割 |
| --- | --- |
| `unlock_public_project(_slug)` | viewer pw 不要の **公開 link** で project を開くときに呼ぶ。`projects.is_public = true` のものだけ session_token を発行。期限切れ token はサブクエリで `delete from public.session_tokens st where st.expires_at < now()` (alias を必ず付けないと OUT 引数 `expires_at` と PG 側で 42702 ambiguous エラー) |
| `delete_project_doc(_slug, _master_pw)` | 管理画面 `Delete (server)` で呼ぶ。SECURITY DEFINER で `projects` 行 + cascading children を削除し、Storage object のパス一覧を `paths jsonb` で返す。Storage object 自体は **フロントが REST DELETE で消す** (PL/pgSQL からは storage.objects を直接 delete できないため) |
| `_verify_master_pw(_pw)` | 既存。Phase 7 以降は `delete_project_doc` の冒頭でも呼ばれる |

### 追加された Storage policy (§4 atlases)

| policy 名 | 効果 |
| --- | --- |
| `atlases publish-token insert` | INSERT (新規 upload) を publish-token 必須に |
| `atlases publish-token update` | UPDATE (再 publish 上書き) を publish-token 必須に |
| **`atlases publish-token delete`** (r8 追加) | DELETE を publish-token 必須に。これがないと `Delete (server)` 実行時にフロントの REST DELETE が `403 (anon role lacks DELETE on storage.objects)` で失敗し、orphan blob が残る |

### projects テーブルの追加カラム

| カラム | 型 | 用途 |
| --- | --- | --- |
| `is_public` | boolean default false | true なら viewer pw 不要で開ける (公開 link) |
| `meta` | jsonb | project-level メタ (`memo` / `project_meta` / `T_he_to_msi_by_source` 等) を格納する dump 領域 |

### Anon SELECT grant

公開 link / 共有 link のトップレベル情報 (display name 等) を viewer pw 入力前に表示するため、anon に **限定列のみ** SELECT を grant しています:

```sql
grant select (id, slug, is_public, display_name, updated_at) on public.projects to anon;
```

これで anon は project の存在判定 + `is_public` フラグだけ読めるが、`meta` (memo / 内部状態) や `anatomy_palette` 等には触れません。

### 再適用手順

トラブル切り分け時は **`share_locks.sql` 全体を SQL Editor で再実行する** のが最短ルート (r2 以降全ステートメントが冪等)。再実行後:

```sql
-- 動作確認
select public._verify_master_pw('&lt;CHANGE_ME&gt;');           -- → t
select * from pg_policies where tablename = 'objects'    -- atlases 周り
   and policyname like 'atlases%';
select count(*) from public.projects where is_public;    -- 公開 link 数
```

---

## v2026-08-02.5: 待ち時間を消すための SQL 更新 (**再適用が必要**)

**この 3 ファイルを SQL Editor で再実行してください (すべて冪等)。**

| ファイル | 追加されるもの | 再適用 |
| --- | --- | --- |
| `share_locks.sql` | `list_projects_v2(_master_pw)` | **必要** |
| `mrm_library.sql` | `register_from_result_batch(_master_pw, _rows)` / `mrm_compounds_serial_idx` / `mrm_compounds_name_norm_idx` | **必要** |
| `mrm_reconcile.sql` | コメントのみの変更 (関数も索引も不変) | 不要 |

### 何が変わるか

- **`list_projects_v2`** — 既存の `list_projects(_owner_password)` は `crypt()` を
  相関サブクエリに置いていたため、**プロジェクト 1 件につき bcrypt(cost 12) が 1 回**
  走っていました (100 件で 25〜40 秒)。v2 は lab 共通の master パスワードを 1 回だけ
  検証します。旧関数は消していないので、古いクライアントはそのまま動きます。
  - **認可の形が変わります**: 「サーバから一覧取得」は admin パスワードではなく
    **master パスワード**を聞くようになります。他の管理系 RPC
    (`delete_project_doc` / `upsert_project_doc` など) と同じ形で、管理画面の
    ログインゲート自体も既に `verify_master_pw` へ移行済みです。
  - **一覧が増えることがあります**: 旧 `list_projects` は admin 資格情報の行が
    ある project しか返しませんでした。`upsert_project_doc` は admin パスワードを
    渡したときにしかその行を作らないので、**公開リンクのみの project や
    admin パスワード無しで publish した project は今まで一覧に出ていません**でした。
    v2 は全件返すので、それらが「サーバのみ」として現れます。消えたわけでも
    増えたわけでもなく、見えるようになっただけです。
- **`register_from_result_batch`** — Method 表からの「選択を管理へ登録」は
  1 化合物 = 1 RPC の直列実行で、**RPC ごとに bcrypt** が走っていました
  (1390 化合物で 8〜15 分)。バッチは検証 1 回で同じ登録を行います。
  1 行が失敗しても残りは登録され、行ごとの結果が返ります。
- **`mrm_compounds_name_norm_idx`** — 実測棚卸し (`list_measured_compounds`) が
  「登録済み / 無視 / 新規」を判定するとき、測定された化合物名 1 件ごとに
  `mrm_compounds` を全走査していました。式インデックスで解消します。
  - ★ 索引の式は本文中の正規化式と**バイト単位で同じ**である必要があります。
    正規化を変える場合は `mrm_library.sql` / `mrm_reconcile.sql` /
    `project_compound_search.sql` の 3 つを揃えてください。

### 適用しなかった場合

**壊れません。** フロントは新しい RPC が無いこと (`PGRST202`) を検出して、
従来どおりの経路へ黙って落ちます。速くならないだけです。
(コンソールに「Apply supabase/... to make this fast」と出ます。)

### 確認

```sql
select public.list_projects_v2('&lt;master pw&gt;');            -- 一覧が返る
select public.register_from_result_batch('&lt;master pw&gt;', '[]'::jsonb);  -- {"ok":0,"failed":0,...}
select indexname from pg_indexes
 where tablename = 'mrm_compounds';                        -- name_norm / serial の索引がある
```

---

## Master 用: 別 PC からの取り込み (`?import=<slug>`)

別 PC から server-only project を `Open (master)` すると、viewer は `?import=<slug>` で起動します。

| ステップ | 動作 |
| --- | --- |
| 1 | URL = `viewer/index.html?import=<slug>` |
| 2 | 「Master password を入力」モーダル — 正しければ Storage から全 blob (HE TIFF / MSI xlsx-txt / atlas.json) をダウンロード |
| 3 | IDB に書き戻し → 通常の master 画面が起動 |
| 4 | 以降の保存は auto-publish に乗って継続的にサーバ同期 |

これにより 1 人の master が複数 PC を順番に使う運用 (Phase 1 = PC A で publish → Phase 2 = PC B で `?import=` → 続きの編集 → auto-publish → Phase 3 = PC C…) が standard flow になりました。

---

## v2026-09-08.5: 共有先の重ね合わせを全員で共有する (**再適用が必要**)

共有 URL を開いた人が作った **重ね合わせ (複数分子のカラー合成)** を、その共有を
開いている**全員**の一覧に出すためのテーブルと RPC です。

**[`share_locks.sql`](./share_locks.sql) を SQL Editor で再実行してください (冪等)。**

| 追加されるもの | 役割 |
| --- | --- |
| `public.share_overlays` テーブル | project 単位の重ね合わせ (`name` / `layers` / `bg` / `match_brightness` / `version`)。RLS ON + anon から直接触れないので、下の RPC 経由だけ |
| `list_share_overlays(p_token)` | 一覧。ROI と同じ session token で読む |
| `create_share_overlay(p_token, p_name, p_layers, p_bg, p_match_brightness, p_created_by)` | 追加。2 分子未満は `22023` で弾く |
| `update_share_overlay(p_token, p_id, p_expected_version, ...)` | 更新。version が食い違えば `PT409 stale_version` (HTTP 409。同時編集で黙って上書きしない) |
| `delete_share_overlay(p_token, p_id)` | 削除。ROI と同じで、その共有を開いている人なら誰でも消せる |

master が登録した重ね合わせは従来どおり `sections.meta.overlays` に載って publish で
入れ替わります。`share_overlays` はそこに混ぜないので、**master の再 publish で消えず、
逆に共有先が作ったセットが master のプロジェクトへ混ざることもありません**。

### 適用しなかった場合

**壊れません。** フロントは RPC が無いこと (`PGRST202`) を検出して、共有先が作った
重ね合わせを**その端末の localStorage** に保存する経路へ落ちます。画面には
「重ね合わせの共有機能がサーバに未適用です」と 1 回だけ出ます。

### 確認

```sql
select public.list_share_overlays('&lt;viewer token&gt;');   -- 0 行でも成功すれば OK
select count(*) from public.share_overlays;
```

---

## v2026-09-08.6: 共有先の位置合わせ (HE/IF ⇔ MSI) を全員で共有する (**再適用が必要**)

共有 URL を開いた人が `Align` で合わせ直した **HE/IF ⇔ MSI の位置合わせ**を、その共有を
開いている**全員**へ届けるためのテーブルと RPC です。master が登録した位置合わせは
`sections.meta` に残ったままなので、画面でどちらを見るか切り替えられます。

**[`share_locks.sql`](./share_locks.sql) を SQL Editor で再実行してください (冪等)。**

| 追加されるもの | 役割 |
| --- | --- |
| `public.share_alignments` テーブル | 切片ごと 1 行 (`project_id` + `section_id` が主キー)。`payload` に `world_coords` / `alignment` / `alignmentMsiKey` / `alignmentSourceMode` をそのまま入れる。中身の解釈はフロント側だけなので、項目が増えても SQL は不変 |
| `list_share_alignments(p_token)` | 一覧。ROI と同じ session token で読む |
| `upsert_share_alignment(p_token, p_section_id, p_payload, p_expected_version, p_created_by)` | 保存。`p_expected_version` が null = 新規 (既存行があれば `PT409`)、値つき = 楽観ロック (食い違えば `PT409`、HTTP 409) |
| `delete_share_alignment(p_token, p_section_id)` | 削除 = その切片を master の位置合わせへ戻す |

`upsert_project_doc` は `sections` を client_id で突き合わせて更新するので section の uuid は
変わりません。したがって **master が再 publish しても `share_alignments` の行は残ります**。
master が切片を削除したときだけ、外部キーの cascade で一緒に消えます。

### 適用しなかった場合

**壊れません。** フロントは RPC が無いこと (`PGRST202`) を検出して、「位置合わせの共有機能が
サーバに未適用です」と 1 回だけ出し、合わせ直しは保存されません (master の位置合わせのまま)。

### 確認

```sql
select public.list_share_alignments('&lt;viewer token&gt;');   -- 0 行でも成功すれば OK
select count(*) from public.share_alignments;
```

---

## v2026-09-09.1: 共有先が HE/IF 画像を登録できるようにする (**再適用が必要**)

共有 URL を開いた人が**自分の HE/IF 画像を持ち込んで** MSI に重ねられるようにします。

**[`share_locks.sql`](./share_locks.sql) を SQL Editor で再実行してください (冪等)。**

| 追加されるもの | 役割 |
| --- | --- |
| `_share_session_valid_for_shared_path(p_token, p_path)` | 共有トークンで書いてよいパスかを判定。**`<slug>/shared/` の下だけ** (literal prefix。slug に `%` や `_` があっても他プロジェクトに化けない) |
| `atlases share-token insert / update / delete` ポリシー | 上のヘルパーを使い、`x-share-token` ヘッダ付きの書き込みを `<slug>/shared/` に限って通す。**master 用の publish-token ポリシーはそのまま**で、permissive なポリシーは OR で足される |
| `public.share_images` テーブル | 切片 × レイヤーキーで一意。`storage_path` と表示名を持つ |
| `list_share_images` / `upsert_share_image` / `delete_share_image` | 一覧 / 登録 (同じキーは差し替え) / 削除 (消した `storage_path` を返すのでフロントが実体も消せる) |

`upsert_share_image` は **RPC 側でも** `storage_path` が `<slug>/shared/` の下かを検証します。Storage
のポリシーと二重にしておかないと、行だけ他プロジェクトのパスを指して作れてしまうためです。

master が登録した画像は `<slug>/blobs/` のままで、この経路からは**触れません**。

### 適用しなかった場合

**壊れません。** 画像を登録しようとすると Storage が 403 を返し、フロントが
「管理者が supabase/share_locks.sql を再実行すると使えるようになります」と出して諦めます。

### 確認

```sql
select public.list_share_images('&lt;viewer token&gt;');   -- 0 行でも成功すれば OK
select policyname from pg_policies
 where schemaname='storage' and tablename='objects'
   and policyname like 'atlases share-token%';           -- 3 行
```
