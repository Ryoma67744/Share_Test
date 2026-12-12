# Stage 2X — クラウド正本の選択と永続証跡

この開発段階では、検証済みの初回クラウド保存について、特定のcloud UUIDを正本として選択した証跡をローカルDBへ原子的に記録する。ローカル原本と科学的内容は保持し、write fenceと元のpending要求も残す。通常UIのクラウド保存は有効化しない。PR #295はDraftのまま、本番SQL・Storage・既存研究データには適用しない。

正本の選択とキャッシュの鮮度を区別する。永続的に選ぶのはcloud UUIDであり、`verifiedRevision: 1`は初回保存を検証した履歴である。記録後も他端末からクラウドが更新され得るため、常に`cachePolicy: 'revalidate-before-use'`を保持する。保存済みのauthority証跡だけでは、ローカルコピーの利用、次の保存、pending解除を許可しない。

## 対象と前提

- `viewer/cloud-authority.js`は初回要求の`expectedRevision === 0`、受領revision 1のみを扱う。既存公開プロジェクト、既存の別クラウド正本、通常の2回目以降の保存には使用しない。
- `ProjectStoreSafety.create`の`enableCloudAdoptionDevelopment`、`enableCloudWriteFenceDevelopment`、`enableCloudAuthorityDevelopment`が全てtrueの場合だけ、新しいauthority APIを公開する。
- 新規記録には`adoptVerifiedAuthority`の`enableDevelopment: true`も必要。manager/viewerの通常storeはopt-inしない。
- Stage 2M以降のmarkerとStage 2T/2Wのwrite fenceが既に存在することを要求する。この段階が未検証のmarkerやfenceを代わりに作ることはない。
- `desi-projects`はversion 7、writer protocol 1でなければならない。[Stage 2W](CLOUD_FIRST_STAGE2W.md)の既知クライアント対策を前提とする。
- 原本を削除しない借用lease、完全一致local baseline、元のpending payload、receipt、原本manifest、科学的復元を再検証する。

## 状態と遷移

以下は全体の状態モデルである。pending DBの`state`をこの表の名称へ書き換えるわけではない。Stage 2Xでは元のpending rowを変更しない。

| 状態 | 永続情報・判断 | 次の動作 |
|---|---|---|
| ローカル正本 | 既存ローカルproject | 既存の初回保存orchestratorがpendingを先に記録する。 |
| 初回保存要求中 | exact request ID/payloadを持つpending | 同じ要求のreceiptを取得する。受領不明時に新request IDを発行しない。 |
| 受領済み・検証待ち | receiptだけでは不十分 | local/remote原本と科学的内容を検証する。 |
| 検証済み・移行待ち | marker、任意のhistorical verification evidence | freshな再検証を経てwrite fenceを設置する。履歴だけで移行を許可しない。 |
| ローカル書き込み制限済み | exact markerを参照するdurable fence | Stage 2Xの検証gateとローカルCASを実行する。 |
| クラウド正本選択済み・pending保持 | `cloud-authority-v1:<localId>` | 読み取り時に再検証する。通常保存やpending解決はまだ許可しない。 |
| 復旧・再取得待ち | fence、pending、存在すればauthorityを保持 | 通信復旧後に同じ証跡から再確認する。書き込み可能なローカル正本へ自動的に戻さない。 |

## Fresh verification gate

`CloudAuthority.adoptVerifiedAuthority(args)`は次の条件を確認する。

1. journalのprotocol、pending状態、cloud/local/request ID、初回revision、全payloadフィールド、文書schemaが有効である。
2. canonical JSONのdomain-separated SHA-256が、既存markerのpayload digestと一致する。
3. markerのlocal revision、cloud revision、記録時刻、完全一致fenceが整合する。
4. 元のpayloadを使ってreceiptを再取得する。receiptは必要な5フィールドだけを取り出し、認証情報やcapabilityを証跡へ持ち込まない。
5. 借用leaseの間に全local原本をhashし、科学的復元・再シリアライズを行い、元のpayloadと照合する。markerによるrevision/updatedAtの変更だけをコピー上で正規化し、実projectは書き換えない。
6. cloud文書・receiptを照合し、全remote原本のbyte count/SHA-256を検証し、cloud文書を再取得する。
7. journal、marker、fence、local baselineの変化を拒否し、leaseを外へ公開しない`commitPendingAuthority`からローカルCASへ接続する。
8. CAS後にdurable authorityを読み戻し、cloud revisionを再取得する。失敗や取消が返った場合でも、CASが未実行だったと推測しない。

保存要求、アップロード、新しいrequest ID、クラウド文書の上書きは行わない。既存の読み取りsession取得による一時的なcapabilityの発行はあるが、その値はauthority rowに保存しない。

## 同一IndexedDB transactionで確認する条件

`storage.commitCloudAuthority({baseline, lease, marker, fence, receipt})`は、呼出し引数を待機前にコピーする。ownerに結び付いたlease handleだけはコピーせず、その所有権を検証する。

同じreadwrite transactionで、次を確認する。

- DB versionが7である。
- 保存済みmarkerとfenceが期待値と完全一致する。
- 現在のprojectが、未正規化のexact local baselineと完全一致する。
- 既存公開状態・別のcloud状態・recipient copy等を示すフィールドがない。
- 同じlocal IDまたはcloud UUIDを別のauthority recordへ結び付けていない。
- 借用leaseが現在も当該storeに所有され、対象projectと用途が一致し、owned originalsを持たない。
- 全参照原本が存在し、そのleaseでpinされている。
- 対象projectのediting sessionとrecovery draftが存在しない。

既存authorityへのidempotent retryでも、lease、原本、editing session、recovery draftの確認を省略しない。完全一致の既存記録なら同じ証跡を返し、異なる証跡は拒否する。

新規commitで書くのは`preferences`のauthority rowだけである。project、project_index、原本、科学的フィールド、元のmarker/fenceは変更しない。leaseの開始・解放は別途行う保持管理であり、解放には`discard: false`を使う。

authority rowにはcloud/local/request ID、payload SHA-256、検証したrevision、local revision、exact marker/fence、最小receipt、DB/writer version、cache policy、commit時刻を保存する。project全体や認証情報は複製しない。

通常storeの書き込みguardは、fenceまたはauthority rowのいずれかがあれば拒否する。これによりauthorityが存在する状態でfenceだけを失った場合にも、現行storeの通常編集を許可しない。不整合な証跡を自動修復したり、削除して通過させたりはしない。

## 分散処理の制約と復旧

project DB、pending DB、Supabaseは単一transactionにならない。journalの読み取りとlocal CASの間、remote確認とlocal CASの間にも状態変化が起こり得る。

この実装は新しいserver authority RPCやremote lockを追加しない。既存のread sessionはremote revisionを固定するlockではない。「local CASの瞬間にもcloud revisionが必ず1だった」という証明も作らない。CASが記録するのは、検証済み履歴に基づくcloud identityへの正本選択である。cloudが更新された場合でもローカルを正本へ戻さず、ローカル書き込みを止めたまま最新cloudの検証・再取得を要求する。

| 事象 | 結果 |
|---|---|
| authority未記録のままcloudがrevision 1より先へ進む | 初回のexact readbackを満たさず、新規adoptionは成功扱いにしない。 |
| local CAS直前または直後にcloudが更新される | authorityがcommitされた可能性を保持する。post-CASで新revisionを観測すれば`refresh-required`。 |
| local commit後に応答消失・通信失敗・取消 | 返り値だけで未記録と判断しない。authority/fence/pendingを残し、再起動後に読み戻す。 |
| journalがCAS前後で変わる | 成功扱いにせず復旧へ進む。すでにcommitされたauthorityを削除せず、pendingを解決しない。 |
| quota等でlocal transactionがabort | authorityの追加はロールバックする。既存fence/pending/原本を保持する。 |
| 再起動後のcloudがrevision 1 | exact receipt、local/remote原本、科学的内容を再検証する。 |
| 再起動後のcloudがrevision 1より新しい | 既存authorityが有効な場合に限り、元のreceiptとlocal科学的baselineを検証し、`refresh-required`を返す。旧remote原本の取得成功を偽装せず、現在のcloud文書も検証済みとして扱わない。 |
| cloudが消失、不正、後退、または到達不能 | 成功を返さず、既存証跡を保持する。ローカルの書き込みを再開しない。 |

`CloudAuthority.verifyRecordedAuthority(args)`は再起動後の確認用であり、authorityを新規作成しない。`storage.readCloudAuthority(localId)`はdurable metadataと同一transactionで読んだbaselineを返すが、それだけで科学的hashやcache鮮度の証明にはならない。

成功時のstateは`cloud-authority-recorded-pending`である。`cacheState: 'verified-at-observation'`はその呼出しで確認した観測値に限られ、永続的な最新保証ではない。`cacheState: 'refresh-required'`は新しいcloud revisionの再取得・検証が必要なことを示す。どちらも新しい保存要求やpending解除を許可しない。

## 保証範囲と残工程

Stage 2Wのversion barrierは既知の固定versionクライアントを対象とする。任意の同一originコードやversionlessな直接IndexedDB writerを排除する権限境界ではない。この前提を越えるwriterを正当な同時編集処理として扱わない。

Stage 2Xの証跡は、以下の未完了工程を代替しない。

- Stage 2Y：authority確定証跡を参照したpendingの安全な解決・履歴保持。単純削除は禁止。
- Stage 2Z：2回目以降の非公開保存、revision CAS、他端末更新、cache更新、オフライン動作。
- 通常UIへの接続、利用者権限の整備、実測した大容量転送、隔離Supabaseステージング。
- 本番反映、既存研究データの移行、本番後の完全性・互換性検証。

この段階を使って実研究データを試験移行しない。旧版へ戻すためのDB削除・downgrade・fence削除も行わない。

## 回帰検証

関連する回帰suite：

```sh
node tests/cloud_authority_regression.cjs
node tests/cloud_authority_browser_regression.cjs
node tests/cloud_pending_adoption_regression.cjs
node tests/cloud_write_fence_regression.cjs
node tools/test.cjs
```

非ブラウザsuiteではfresh verification、exact CAS、改変拒否、quota rollback、応答消失、remote更新、journal変化、原本とpending保持を検証する。実Chromium suiteでは別々のproject/journal DBを用い、複数タブ、reload、失われた応答、書き込み拒否、Local only互換性を検証する。

`cloud_authority_browser_regression.cjs`は非ブラウザrunnerには含まれず、GitHub Actionsの明示stepで実行する。すべて隔離された合成データを使う。実行結果は対象commit SHAとCI attemptに結び付けて報告し、この文書の存在だけでCI・実Supabase・本番検証が合格したとは扱わない。
