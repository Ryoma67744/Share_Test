# Stage 2Z-1 — 最新cloud候補の読み取り・完全性検証

Stage 2Zの最初の実装として、cloud上の一つのrevisionから独立した候補を取得・復元し、原本と科学的内容を検証する開発専用APIを追加する。検証結果はメモリ内の候補であり、IndexedDBへの保存、既存cacheの置換、draft作成、正本の切り替え、通常保存は行わない。

PR #295はDraftを維持する。本番SQL・Storage設定の変更、既存研究データの移行、通常UIへの接続は対象外である。

## 対象と依存関係

- 実装は`viewer/cloud-latest-candidate.js`、公開APIは`CloudLatestCandidate.verifyLatestCloud`である。
- 元端末のpending journal、adoption marker、write fence、初回authority rowを要求しない。新しいPCから認証してcloudを読み取る際にも使える独立した検証処理とする。
- この独立性はアクセス権限の省略を意味しない。既存private clientの認証付き`getProject`、`readSession`、`download`を使用する。
- 既存のdocument schema、manifest、SHA-256/byte count照合、alignment/ratio検証と再シリアライズ照合を利用する。
- `storage`や`journal`へ書き込む経路は持たない。取得した候補をlocalで使うための採用・所有権・世代管理は別工程である。

ここでの「読み取り」は研究プロジェクト文書・原本を変更しない意味である。実際の`request_cloud_read_session_v1` RPCは読み取りcapabilityを発行し、その情報をserver側のsession tableに記録する。cloud databaseに一切の書き込みが発生しないAPIという意味ではない。今回の回帰試験は合成transportだけを使用し、実SupabaseのRPCを呼び出さない。

## APIと返り値

```js
await CloudLatestCandidate.verifyLatestCloud({
  enableDevelopment: true,
  client,
  masterPassword,
  projectId,
  candidateId,                       // 独立候補のローカルID
  signal, subtle,
  maxBytes: 256 * 1024 * 1024,        // 原本1個の上限（既定）
  maxTotalBytes: 256 * 1024 * 1024    // 一意な原本の合計上限（既定）
});
```

成功時の返り値：

```js
{
  state: 'verified-cloud-candidate',
  cacheState: 'verified-at-observation',
  projectId,
  observedRevision,
  project,                          // detached。storageRevisionを合成しない
  originals: [{ id, path, blob }],
  assetCount,
  totalBytes
}
```

`project`の原本参照は返された`originals`の候補用IDへ結び付く。これは既存IndexedDBの原本IDを指すものではない。呼出し側は候補とBlobを一緒に保持する必要がある。通常storeへ自動挿入する処理は存在しない。

## 検証の流れ

1. cloud文書を取得し、指定cloud UUID、protocol、保存revision、文書schema、manifestとasset pathsを検査する。
2. 各原本および原本合計のbyte countを確認し、設定上限を超える候補は取得前に拒否する。
3. 同じrevision用の読み取りsessionを取得する。各assetをmanifestのbyte countに結び付けて取得し、原本SHA-256を照合する。
4. 元のローカルIDに依存しない独立した候補へ復元する。alignment・ratio等の科学的な参照と構造を検証し、再シリアライズした文書を取得文書と照合する。
5. cloud文書を再取得する。revisionや対象文書等が途中で変化していた場合には成功を返さない。同じrevision番号のまま内容が変化した場合も見逃さない。
6. 検証したrevisionに結び付く独立候補を返す。既存ローカルレコード、初回移行履歴、fence、authorityは変更しない。

認証情報、読み取りcapability、server応答に含まれる無関係なフィールドを成果物の証跡へ持ち込まない。原本は科学的文書から参照されるpathに限定する。

## 鮮度・採用・保存を区別する

返り値が証明するのは、その呼出しで観測したrevisionの文書と原本について検証が完了したことだけである。最後のremote確認の後でも、別端末はcloudを更新できる。

したがって、この候補には次の意味を持たせない。

- 常に最新であるという保証
- 永続的なcache採用、既存レコードの上書き、通常Viewerのactivation
- 元端末の初回移行authorityや履歴の変更
- ローカルを正本にする許可
- 最新revisionの確認を省略した編集・保存の許可

候補を保存する後続工程では、cloud identityと観測revision、原本の所有権、cache世代、同時編集・draft・未解決要求を管理する必要がある。特に、現在の`readCloudAuthority`が検証する初回baselineを最新cacheへ直接置き換えてはならない。

## サイズとメモリの制限

原本1個あたりの上限と、候補に含まれる一意な原本の合計上限は、既定でそれぞれ256 MiBである。複数の参照が同じ原本pathを使用する場合、合計はその原本を一度だけ数える。

これらはmanifestで宣言された原本byte数を制限するguardであり、ブラウザの最大メモリ消費を256 MiB以内に抑える保証ではない。取得したBlob、文書のコピー、復元候補、照合処理等は追加のメモリを必要とする。大容量データの実測、disk-backed処理、resumable転送、再起動後の転送継続は未実装である。

上限を引き上げたことだけで複数GB対応とはしない。実データによる検証は対象と利用環境を確認した後に行う。

## 失敗・取消・競合

| 事象 | 結果 |
|---|---|
| 認証失敗、未保存／不正なrevision、文書不整合 | 成功候補を返さない。 |
| 原本の欠落、サイズ不一致、hash不一致 | 候補を成功扱いしない。 |
| alignment/ratioまたは科学的再シリアライズ不一致 | 科学的検証失敗として拒否する。 |
| 転送中のcloud更新、同revisionの内容変化 | 当初の候補を現在のcloudとして返さない。 |
| offline、session不整合、取消 | 呼出しを失敗させる。自動再保存・別request ID作成を行わない。 |
| 原本単体または合計上限超過 | 設定された上限として拒否する。 |

この段階にはlocal commitがないため、失敗時に既存データを巻き戻したり削除したりする必要はない。自動再試行や永続的な部分downloadの復旧は追加しない。

## 検証と残工程

```sh
node tests/cloud_latest_candidate_regression.cjs
node tools/test.cjs
```

非ブラウザ回帰では合成cloud文書・原本・transportを使用し、正常復元、複数asset、途中更新、同revision改変、原本の破損・欠落、科学的検証、取消、サイズ上限、認証情報の保持防止を確認する。

実行結果は対象commit SHA・CI run・attemptに結び付けて別途報告する。この文書の存在をもってCI合格、実Supabase動作、実データでの性能、本番での動作を確認済みとしない。

次工程は[Stage 2Z設計](CLOUD_FIRST_STAGE2Z_DESIGN.md)の複数要求journal、検証済みbaseの永続管理、作業コピー、通常保存である。2Z-1だけで複数PCからの安全な通常編集・保存が完成したとは扱わない。
