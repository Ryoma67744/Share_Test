# Stage 2Z-3A — 検証済みcloud snapshotの隔離永続化

`viewer/cloud-base-store.js`は、Stage 2Z-1の独立候補を隔離された開発用IndexedDBへimmutable snapshotとして保存し、再起動後に原本・科学的内容を再検証して取り出す。これはbase管理の最初の段階であり、現在のcache採用、編集、通常保存、更新要求の解決・claim解除は実装しない。通常UIに接続せず、PR #295はDraftを維持する。

## APIと所有範囲

```js
const bases = CloudBaseStore.create({
  indexedDB,
  dbName: 'cloud-base-dev-synthetic', // 明示指定必須
  enableDevelopment: true,
  subtle: crypto.subtle,
  maxBytes: 256 * 1024 * 1024,
  maxTotalBytes: 256 * 1024 * 1024
});
await bases.capture({snapshotId, projectId, client, masterPassword, signal});
await bases.read(snapshotId, {signal});
```

snapshotIdは呼出し側が送信前に選んだUUIDであり、cloud保存のrequest IDではない。DB名は`cloud-base-dev-`接頭辞を要求し、既存project DB・初回journal・更新journalを開かない。version 1の`snapshots` storeを使用し、keyはsnapshotId。変更・削除・current pointer・編集許可のAPIはない。特定cloud/localに一つの最新cacheを選ぶ仕組みは後続工程とする。

同じcloudの別revisionを異なるsnapshotIdとして併存でき、古いsnapshotは残る。同じsnapshotIdの再保存は内容が一致していても拒否する。応答を失った場合は同じIDを`read`し、自動で新IDへ置き換えない。結果だけで更新journalのpendingやactive claimを解除してはならない。

## 永続row

- `id`, `protocol: 1`, `kind: cloud-base-development`, `createdAt`
- `snapshot`: protocol/id/revision/display_name/document/asset_paths/updated_atの厳密な7フィールド
- `snapshotSha256`: canonical JSONに`cloud-base-snapshot-v1\n`を前置したdomain-separated SHA-256
- `originals`: manifest asset順の`{id,path,blob}`。IDはsnapshotIdに結び付く。

原本と文書を一つのrowとして単一transactionで追加する。projectの復元コピーを重複保存せず、読み出し時に再構築する。読み取りcapability、password、raw RPC/sessionの追加情報は保存しない。digestは破損検出と内容の結び付けであり、同一originの任意writerに対する署名やセキュリティ境界ではない。

## Captureと読取時の検証

captureはStage 2Z-1の認証付き取得・全原本SHA-256/byte count・科学的round-trip・最後のremote再取得照合を実行する。通信ラッパーは取得した7フィールドの独立コピーをLatestへ返し、その同じ内容を保持する。別の追加取得からrevisionと文書を寄せ集めない。共有RPC応答オブジェクトの非同期変更による差し替えを防ぐ。

保存前にcloud ID/revisionと候補を照合し、保存rowをコピーしてsnapshot digestを生成する。さらに保存対象の文書・全原本から再復元し、alignment/ratio等の科学的検証と再シリアライズ完全一致を確認してから、単一readwrite transactionで既存IDがないことを確認して追加する。ハッシュ・復元処理をIDB transaction内でawaitしない。

readは単一readonly transactionで一つのrowを取得する。厳密な構造、snapshot digest、manifestと原本ID/path、単体・合計サイズ、原本SHA-256/byte count、科学的round-trip、元文書への再シリアライズ完全一致を再検証する。cloud通信は行わない。見つからなければnull、不正内容なら成功候補を返さない。

両APIの成功結果は`state: stored-cloud-base`、`cacheState: revalidation-required`とし、snapshotId、cloud projectId、observedRevision、detached project、原本、assetCount/totalBytesを返す。これは保存された観測revisionの完全性を示し、現在のcloudが同じrevisionであることを保証しない。

## 原子性・復旧・サイズ制約

| 境界 | 動作 |
|---|---|
| 転送・hash・科学的検証・remote照合失敗 | 新snapshotを追加しない。既存snapshotと研究データを保持する。 |
| 同じIDを二タブで追加 | 一つだけ成功。もう一方はCLOUD_BASE_EXISTS。 |
| 容量不足・transaction abort | 文書だけ／原本だけの部分rowを残さない。 |
| durable commit直後の応答消失・取消 | 保存済みrowを保持し、同じIDのreadで再検証する。 |
| 最終remote確認後に他端末が更新 | snapshotは過去の観測として保持する。編集・送信許可は与えない。 |
| DB upgrade blocked | 拒否し、遅れて届くupgradeをabort、成功接続も閉じる。versionchangeでは接続を閉じる。 |
| 再起動後に原本・文書が破損 | readで拒否する。自動削除・既存cacheへの上書きをしない。 |

cloud確認、snapshot DB、project DB、初回/更新journal DBは単一transactionにならない。2Z-3Aが原子的に保証するのは一つのsnapshot rowの保存だけである。将来のcurrent-base CAS、draft世代、更新要求との採用証跡は別工程で設計する。

既定の原本単体・合計上限は各256 MiB。これは原本byte countのguardであり、ブラウザの最大メモリやIDB quotaの保証ではない。保存前再検証とIDB structured cloneにもメモリ・時間を要する。全snapshotの累積容量制限、GC、disk-backed/resumable転送、複数GBの実運用は対象外。上限だけを引き上げて対応済みとしない。

## 検証と残工程

`tests/cloud_base_store_regression.cjs`と明示的なCI browser stepの`tests/cloud_base_store_browser_regression.cjs`を使用する。すべて合成文書・合成blob・合成transportと隔離DBで検証し、実Supabaseや既存研究データを使わない。テスト結果は対象HEADのCIで確認し、この文書だけで合格扱いしない。

Local only、公開リンク、初回fence/authority、project/index/blob、既存journalの実装は変更しない。次はsnapshotからcurrent-baseを選択するCAS・世代管理、draftとの結び付け、更新保存後の検証済み採用証跡を設計・実装する。履歴解決・claim解除は必要な採用証跡とfresh検証がそろってから接続する。
