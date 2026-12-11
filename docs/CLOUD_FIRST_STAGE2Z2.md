# Stage 2Z-2A / 2Z-2B / 2Z-4D — 更新要求の履歴とactive claimの隔離試作

`viewer/cloud-update-journal.js`は開発専用のclaim/readと、受領情報を保持する完全一致CASを実装する。Stage 2Z-4Dで、予約draftと初回履歴を結ぶ証跡を保持する`claimReserved`を同じ要求catalogへ追加する。通常保存、remote送信、cache採用、claim解除・履歴解決は未実装である。PR #295はDraftを維持し、本番や既存研究データへ適用しない。

## APIと永続化

`CloudUpdateJournal.create({indexedDB,dbName,enableDevelopment:true,subtle})`で作成する。dbNameは明示的な`cloud-update-dev-`接頭辞を要求し、既存project DB・初回pending DBを開かない。`requests` storeにrequest IDをkeyとする行を追加する。Stage 2Z-2A/BはDB version 1、Stage 2Z-4Dはversion 2、Stage 2Z-5Bの現行versionは3である。以下の`claim`は既存8フィールド入力形式の動作であり、新しい予約形式は末尾に記載する。

`claim({input,initialHistory,signal})`はexpectedRevisionが1以上の要求と、Stage 2Y形式のresolved初回履歴を要求する。同じcloud/local identity、初回と異なるrequest ID、過去の観測revision以上であることを検査する。元payloadと初回履歴のdigestを検証し、非同期処理前に入力をコピーする。digestには既存のdomain-separated pendingDigestを使用する。原本・科学的文書を読み直すfresh verificationはこの低レベルAPIでは実施しない。

同じrowがimmutable入力・初回履歴のコピー・payload digest・createdAtと、activeProjectId/activeLocalIdを保持する。この段階では全rowがpendingであり、履歴とclaimを一つのrowへ一緒に追加する。単一readwrite transactionで既存行を全件検査し、同じrequest ID、cloud IDまたはlocal IDを拒否する。完全一致のclaim retryも送信許可として返さず拒否する。別プロジェクトの要求は共存できる。

`read(requestId)`は履歴を再取得して構造とdigestを検証する。送信許可を与えない。応答消失後は同じrequest IDを読み、別IDで再登録しない。quota等でtransactionがabortすればrowとclaimのどちらも残らない。commit後の応答消失では両方が保持される。

この試作では別claim store/indexを設けず全件scanを使う。部分的なclaimだけが残る問題を避ける保守的な最小実装であり、大量の履歴に対する性能保証はない。後続でresolved履歴を保持しながらactive claimだけを解除できるschema・CAS・索引を設計し、実ブラウザ回帰を追加する。それまで削除・解除・期限切れによる解放APIを公開しない。

## 保証範囲

初回履歴のコピーは別DBの現在状態、現行authority、最新cloud revision、検証済みbase/draftの実在を証明しない。このDB内の排他は同じorigin/DB名のタブ間だけであり、別PCではserver revision CASが必要である。異なるDB名を使えば別の試作領域になるため、通常UIへ接続しない。

後続orchestratorは現在のauthority、初回履歴、base/draft世代、原本・科学的内容とremote revisionをfreshに確認し、別DB間の停止・復旧を扱う必要がある。このclaim成功やread結果だけで送信してはならない。初回resolved row、marker/fence、原本、project/indexを変更せず、既存fenceを解除しない。

既存Local only/公開リンクの実装は変更しない。初回移行済みidentityに限定した試作であり、2台目PCのidentity登録や新規cloud作成は対象外。

## 検証

- `node tests/cloud_update_journal_regression.cjs`：同時claim、同じcloud/別localと同じlocal/別cloudの排他、同一要求再送拒否、再起動読取、quota rollback、入力凍結、破損digestと不正claimの拒否。
- `node tests/cloud_update_journal_browser_regression.cjs`：隔離された合成DBで二タブ競合、reload、応答消失、初回履歴・project/index・原本SHA-256の保持。

実ChromiumはCIで実行する。単体テスト合格とCI全合格を区別し、実環境・本番検証済みとは扱わない。Stage 2Z-2全体は未完了であり、次は履歴解決とclaim解除の証跡・CAS設計、検証済みbase管理との接続である。

## Stage 2Z-2B：受領情報の永続保持

`retainReceipt({expectedRow,receipt,signal})`は、要求の全rowが完全一致する場合に限り、`receiptEvidence: {receipt, recordedAt}`を同じrowへ追加する。receiptはprotocol/id/request_id/revision/updated_atの5フィールドだけを受け入れ、cloud/request IDとexpectedRevision+1を照合する。余分な認証情報は拒否する。

入力は非同期処理前にコピーし、元payloadと初回履歴のdigestを検証する。transaction内で現在rowを再読し、完全一致CASを行う。すでに同じreceiptが記録されている場合、元のreceiptなしrowまたは現在rowとの完全一致retryだけを認め、最初の記録時刻を保持する。異なるreceiptやstale rowでは上書きしない。quota abortは元rowを保持し、commit後の応答消失では再読／同一CASで記録を取得する。

stateはpendingのまま、activeProjectId/activeLocalIdも保持する。新規要求を拒否し続け、初回resolved履歴・fence・project・原本を変更しない。送信、解決、claim解除APIは存在しない。

このAPIは呼出し側から渡された受領情報の構造・identityとjournalのCASだけを検証する。認証済みRPCで実際に受領した事実、全remote原本、科学的復元、最新revision、base/cache採用を証明しない。将来のorchestratorが同一payloadによる受領復旧とfresh検証を行う必要がある。cloud/project/journal間は単一transactionではない。受領保持後の停止でも排他を維持し、別request IDへ置換しない。

Stage 2Z-2BではDB versionを1のままとし、旧2Z-2Aコードは追加フィールドを拒否してfail-closedになる。通常UIに接続しない隔離試作であり、本番DBのupgradeではない。合成単体試験はstale CAS、同一／異なるreceipt、入力変更、取消、quota、再起動、排他保持を検証する。既存の実Chromium試験には二タブCAS、再読、応答消失、原本SHA-256と初回履歴の保持を追加する。

次は検証済みbase/cache採用証跡の設計・永続化と接続し、その証跡が揃うまで履歴の解決・排他解除を追加しない。

## Stage 2Z-4D：予約済みdraftの履歴対応証跡を保持するclaim

`claimReserved({provenance, signal})`は[Stage 2Z-4C/D](CLOUD_FIRST_STAGE2Z4.md)のprepared envelope全体を受け取る。最初のawait前に複製し、厳密な構造、初回payload・draft document・draft全row・予約payload・bindingの各digestを再検証する。新しいrowは以下の形式である。

```js
{
  id: provenance.binding.requestId,
  protocol: 1,
  kind: 'cloud-reserved-update-development',
  state: 'pending',
  createdAt,
  provenance,
  activeProjectId: provenance.binding.projectId,
  activeLocalId: provenance.binding.origin.localId
  // retainReceipt後にreceiptEvidenceを追加
}
```

`origin.localId`は初回authorityの保全対象local identityであり、`workingCopy.draftId`とは別である。8フィールドの`input`は生成せず、draft.generationをexpectedStorageRevisionへ代入しない。元の初回履歴、予約draft、選択base、6フィールドpayloadとその専用digestをenvelope内に保持する。

既存形式と新形式は同じ`requests` storeを使う。単一readwrite transactionでcatalogを検査し、request ID・activeProjectId・activeLocalIdの競合を形式にかかわらず拒否する。履歴とactive claimは同じrowを一度だけ`add`するため、片方だけがcommitされることはない。同じIDと完全一致のprovenanceによるretryは保存済みrowを返し、最初のcreatedAtと既存receiptEvidenceを保持する。異なるprovenanceで同じIDを使う場合はstale、別のactive requestが同じcloud/local identityを占有する場合はbusyとして拒否する。既存`claim`の完全一致再claim拒否は変更しない。

`read`と`retainReceipt`も両形式を扱う。予約形式のreceiptはbinding内のcloud/request IDと予約payload.expectedRevision + 1を照合し、従来と同じ全rowの完全一致CASで保持する。同一receiptのretryは初回記録時刻を維持し、stale rowや異なるreceiptは上書きしない。受領保持後もpendingとactive claimは残る。

### DB upgrade・途中停止・検証境界

DB v2へのupgradeは追加的なversion更新であり、既存`requests` store・rowを移動、消去、再利用しない。初回journalとbase DBのschemaは変更しない。versionchangeで接続を閉じ、blocked upgradeはfail closedとする。upgrade後に固定version 1で開く旧更新journal clientはVersionErrorとなる。v2 clientは既存形式も検証・読取できる。

| 停止境界 | 保持・復旧 |
|---|---|
| 証跡検証失敗、claim前の取消、quota/transaction abort | 新規journal rowを作らず、別DBの保存予約は保持する。 |
| journal commit前の停止 | 元の予約と同じrequest IDを保持し、再確認後に同じ証跡でclaimを試行する。 |
| journal commit後の応答消失・取消 | journal rowとclaim、base側予約を保持し、同じIDのread／完全一致retryで再取得する。 |
| 受領保持後の停止 | 元payload・証跡・receipt・両側の排他を保持し、別request IDへ置換しない。 |

base DBと更新journal DBは別transactionであり、原子的に予約とclaimを作るAPIではない。予約を先に固定し、journalへの反映後も予約を解放しない。この順序を使う将来のorchestratorが、初回project DBの現行authority、初回journalの再読、現在の予約との一致、全原本・科学的内容・remote baseのfresh照合を管理する必要がある。今回の低レベルAPIはそれらを呼び出さず、送信・採用・履歴解決・claim解除・予約解除を行わない。

保存証跡のdigest一致は、その時点の全原本が読めることや現在の科学的内容の検証を意味しない。snapshotSha256／previous*Sha256は包含するdigestに固定した履歴参照であり、含まれない過去snapshotや直前rowの再検証は行わない。実CloudBaseStoreとprepareによる原本検証は別途必要であり、過去の検証を現在の送信許可に使わない。同一originの任意writerへの認証境界でもない。

合成unit／実Chromium回帰では、両形式間のcloud/local/request排他、完全一致retryとfirst timestamp、改変proof・stale CASの拒否、receipt保持、二タブ・reload・応答消失・quota、v1からv2への履歴保持と旧version拒否を検証対象とする。試験追加と実行合格は区別し、対象HEADのCIで結果を確認する。

## Stage 2Z-5B：一方向の送信試行記録

`recordSendAttempt({expectedRow,attemptId,signal})`を予約形式に追加した。全rowをawait前に複製し、proofのdigestを検証した後、単一requests transactionで完全一致CASし、`sendAttempt: {protocol:1,attemptId,requestId,bindingSha256,startedAt}`を一度だけ追加する。旧形式は拒否する。既存receiptまたは試行記録があれば、同じattemptId・同じexpectedRowであっても`CLOUD_UPDATE_RECOVERY_REQUIRED`となる。時刻による失効・再取得・別試行への置換はない。

戻り値は`recorded-update-send-attempt` / `revalidation-required`。これは低レベルの永続記録であり、現在authority/baseを検証するAPIでも送信許可でもない。ネットワーク通信はしない。後続の統合senderが内部でfresh照合とこのCASを直結し、server revision CASを必須とする必要がある。記録成功と実際の送信は別であり、記録直後の停止は「送信した可能性あり」として保持する。実際には未送信でも自動再試行しない。将来の読取専用receipt復旧で不存在でも、記録を削除したり別requestに置き換えたりしない。

commit前の取消・quotaはrowを変更せず、commit後の取消・検証失敗・応答消失では試行を保持する。`read`とhistoricalな`claimReserved` retryで回復できるが、再実行許可にはならない。`retainReceipt`は試行全体を含めたrow CASを要求し、試行と初回時刻を保持する。試行前rowを使ったreceipt書込みはstaleとして拒否する。pending、active cloud/local claim、Base予約、初回authority/fence、原本は解除・変更しない。

DB version 3へ追加upgradeし、v1/v2の全row・receiptを保持する。store/schemaの移動や既存研究DB操作はない。固定version 1/2 clientは再接続できず、versionchange/blockedの既存fail-closed処理を維持する。同一origin任意writerへの認証境界ではない。

単体回帰は二重試行、同一ID再試行拒否、stale/legacy/不正入力、await後入力変更、quota、commit前後取消、再起動、証跡改変、receipt保持と試行前row拒否を検証する。Chromium回帰は実DBの二タブ競合、quota、reload/応答消失、v1/v2からv3へのupgrade/blockedと旧version拒否、初回原本・科学的内容・履歴保持を追加した。ブラウザ試験の合否は対象HEADのCIで確認する。

### Stage 2Z-5F-B：結果snapshotの歴史的対応（DB v4）

reserved rowへ任意の`resultSnapshot: {snapshot, recordedAt}`を追加する。`recordResultSnapshot`は試行/receiptを必須とし、request IDをsnapshot IDに固定、receipt revisionとprojectを照合し、予約payload/receiptから期待snapshot digestを再計算して完全一致CASを行う。完全一致retryは初回時刻を保持し、readもdigestを検証する。未知フィールドや異なる対応を拒否する。v1/v2/v3からのupgradeは既存要求・受領・試行を保持し、旧固定versionを拒否、blockedはfail-closedとする。

この低レベル記録はsnapshotの実在/原本/freshnessを保証しない。実Base/remoteを前後検証する`CloudUpdateBinding.captureReservedResult`を開発用統合経路とする。対応はpending/active claim/予約を解除せず、cache採用の完了を意味しない。詳細と複数DB中断復旧は[CLOUD_FIRST_STAGE2Z4.md](CLOUD_FIRST_STAGE2Z4.md)を参照。

### Stage 2Z-5G-D: resolved reserved history (DBv5)

`resolveResultAdoption` adds a strict resolution containing the full Base adoption to an exact pending row. The original pending envelope is reconstructible without losing any evidence or timestamps; proposal verification always uses that envelope. Read verifies proposal/adoption/previous-selection domains and exact reservation/result correspondence. Exact retry preserves first resolution time. Resolved rows retain active cloud/local claims; new claims and all attempt/receipt/snapshot mutations remain blocked. `claimReserved` with the same proof returns historical state only. Legacy rows are not eligible for this resolution API.

The integrated Binding path freshly verifies adoption before first resolution and guards separate DB evidence before/after CAS. Already-resolved recovery verifies actual local Base originals/science and current authority/binding without network or resend; it reports historical recovery, never remote freshness. v1-v4 additive upgrade retains requests; old fixed versions and blocked upgrades fail closed. See CLOUD_FIRST_STAGE2Z4.md for non-atomic interruption boundaries. Claim/reservation release and another edit cycle are still unimplemented.

## Stage 2Z-5H-B — closure intent without releasing claims

Journal schema v6 preserves v1-v5 requests and adds an optional strict closureIntent only to resolved reserved requests. recordClosureIntent clones the expected resolved row before awaits, verifies original pending/proposal/adoption correspondence, hashes the whole resolved history, runs an optional post-hash guard, and adds the intent using exact CAS. Exact retries preserve the original marker/time. Read verifies its schema, request/cloud/origin-local/adoption identity and both digest domains. Resolution/proposal reconstruction excludes this later field; no original request, receipt, snapshot association or resolution is replaced.

Both active claims stay occupied, reservations and all original bytes/history remain, and legacy/reserved conflicting claims are still refused. The low-level API cannot establish another DB's actual state or remote freshness. Binding.recordResolvedClosure supplies internal fresh validation for first recording and actual local evidence checks around commit; recorded-intent recovery is historical and network-free. Postcommit failure retains the intent. Base-side closure correspondence, claim/reservation termination and another editing cycle remain future work. Detailed schema/interruption matrix: CLOUD_FIRST_STAGE2Z4.md.

## Stage 2Z-5H-G：証跡付きclaim終了CASと履歴の分離

更新journalをDB v7へ進める。`requests` storeを保持した追加upgradeで、v1–v6の既存rowは書き換えない。固定version 6以下の旧clientは再接続を拒否し、blocked upgradeはfail closedとする。Base DBはv6のままである。

`terminateClaim({expectedRow, closure, signal, beforeCommit})`は元intent付きresolved全rowと厳密Base終了rowをawait前に固定する。元要求/provenance、受領、結果snapshot、採用resolution、closure intentの検証後、Stage 5H-Fと同じ終了対応を再構成する。保存する証跡は次の厳密形式である。

```js
claimTermination: {
  termination: { // cloud-update-claim-termination-v1でhash
    protocol: 1, kind: 'cloud-update-claim-termination-development', requestId,
    originalClaims: { activeProjectId, activeLocalId },
    baseClosure, // 厳密10field全row
    expectedJournalSha256, // cloud-update-occupied-history-v1の元resolved全row
    cacheState: 'revalidation-required'
  },
  terminationSha256,
  terminatedAt, // 初回CASの時刻。retryで更新しない
  recordSha256 // 上の3fieldをcloud-update-claim-termination-record-v1でhash
}
```

全hash計算後に`beforeCommit`を呼び、単一readwrite transactionで元row全体のexact CASを行う。元rowへ`claimTermination`を追加し、トップレベル`activeProjectId`/`activeLocalId`だけを除去して同じkeyへputする。stateはresolvedのまま、元request ID、provenance、createdAt、試行、receipt、結果対応、resolution、intentはそのまま保持する。rowを削除したり新しい要求へ再利用したりしない。

read時には厳密schema、終了対応、元occupied rowのdigest、terminationおよび時刻を含むrecord digestを検証する。元active fieldは`originalClaims`から復元し、既存pending/resolved/intent/proposalの全domainを元の形で再検証する。外側active fieldと終了証跡の併存、欠落、不正field、別対応、有効時刻への改変も拒否する。同じ元row・Base closureへのexact retryは保存済み証跡と初回時刻を返す。別対応、stale、取消、quota abortでは元rowを置換しない。commit後取消・検証失敗・応答消失では終了履歴を保持し、activeを復活させない。

catalogはrequest IDの一意性を全履歴で確認し、active占有の一意性は未終了rowだけで確認する。`claimReserved`の同一request/同一proofは終了済みでも履歴の読取だけを許す。`resolveResultAdoption`/`recordClosureIntent`の旧元rowによるexact retryも、履歴投影を使って終了済みrowをそのまま返す。試行/receipt/結果snapshotの新規追記はresolvedとして拒否する。

**この段階では終了履歴と同じcloudまたはorigin-localの別requestを`CLOUD_UPDATE_NEXT_CYCLE_REQUIRED`で拒否する。** active fieldを除いたことだけで別のclaimを許可しない。次サイクルの検証済みselection/draft世代とBase予約終了を結ぶ条件が未実装なため、historical identityの制約を別に維持する。終了Base rowや準備digest単独は新規claim権限ではない。

低レベルCASが保証するのはjournal内部の整合性であり、実Base/authority/remoteの証明ではない。通常利用は[Stage 2Z4](CLOUD_FIRST_STAGE2Z4.md)の内部fresh照合を伴う`Binding.terminateReservedClaim`に限定する。既存project DB、初回journal、原本Blob、fence、baseline、通常Local only/公開リンクは変更しない。
