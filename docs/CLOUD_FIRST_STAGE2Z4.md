# Stage 2Z-4A–E — 作業draft・保存予約・履歴対応証跡

最新の環境接続状況（Stage 2Z-6J）は[CLOUD_FIRST_STAGING_APP.md](CLOUD_FIRST_STAGING_APP.md)。通常アプリの独立staging schemaと起動経路、実画面の合成データ保存/再読込を検証済み。以下の開発専用draft APIを通常MSI編集へ接続するadapterと、元PC履歴のない別PCの書込み参加は未完了。

Stage 2Z-4Aでは`viewer/cloud-base-store.js`に`beginDraft`、`updateDraft`、`readDraft`を追加した。Stage 2Z-4Bでは`reserveDraftSave`と`readSaveReservation`を追加し、作業draftの特定世代を保存要求ID・payloadへ固定する。検証済みsnapshot・選択履歴と同じ開発用DB内に作業文書を置き、科学的内容の編集、世代CAS、操作履歴による再取得を試作する。2Z-4Cで初回履歴と予約を結ぶ読み取り専用adapterを、2Z-4Dでその証跡の厳密な検証と更新journalへの低レベルclaimを追加する。2Z-4Eで既存project storeの現行authority確認へ接続する。通常UI、cloud送信には接続しない。初回authority/fenceを変更しない。PR #295はDraftを維持する。

この工程で編集できるのは、明示した`cloud-base-dev-*` DB内の作業draftだけである。初回authorityが固定したlocal baselineや研究データを編集可能に戻さない。選択履歴の存在だけでは新しいdraftを作れず、初回作成時に内部でfreshなcloud再照合を行う。作成済みdraftのローカル更新は保存予約前ならofflineでも可能だが、cloud保存権限やcloudの現在revisionとの一致を意味しない。保存予約後は新しい編集世代を拒否する。

## API

```js
const bases = CloudBaseStore.create({
  indexedDB,
  dbName: 'cloud-base-dev-synthetic',
  enableDevelopment: true,
  subtle: crypto.subtle
});
const selected = await bases.readSelection(projectId, {signal});
const initial = await bases.beginDraft({
  projectId, draftId, ownerId, commandId,
  expectedSelection: selected.selection,
  client, masterPassword, signal
});
const document = structuredClone(initial.draft.document);
document.project.memo.freeNote = 'Synthetic edit';
const changed = await bases.updateDraft({
  projectId, ownerId, commandId: nextCommandId,
  expectedDraft: initial.draft, document, signal
});
const restored = await bases.readDraft(projectId, {signal});
```

`draftId`、`ownerId`、`commandId`はUUIDであり、cloud保存のrequest IDではない。commandIdは操作前に選び、応答が不明な場合は元の引数とともに保持する。新しいcommandIdへの自動置換は行わない。`ownerId`は既知クライアント間の所有者識別であり、password、秘密capability、任意の同一origin writerに対する認証境界ではない。

結果は`{state: 'stored-working-draft', cacheState: 'revalidation-required', draft, project}`。`draft`は保存された厳密なrow、`project`は検証して復元したdetached copyで、IDはdraftIdとなる。`storageRevision`は合成しない。編集世代は`draft.generation`として扱う。`readDraft`は未作成ならnullを返す。返却コピーを変更するだけではDBに保存されない。

## DB v3で導入したdraftとDB v4の所有範囲

Stage 2Z-4AのDB v3はv1/v2のsnapshot・selection storeを保持し、以下を追加した。Stage 2Z-4Bの現行DB versionは4であり、これらに保存予約storeを追加する。

| Store | keyPath | index・用途 |
|---|---|---|
| `draftHeads` | `projectId` | `byDraft(draftId)`はunique。同じcloud projectの現在の作業draftを一つ保持。 |
| `draftHistory` | `id` | commandId別のimmutable row。`byProject(projectId)`、uniqueな`byDraftGeneration(draftId, generation)`と`byProjectGeneration(projectId, generation)`。 |

履歴への書込みは`add`のみ。headと該当履歴には同じrowを保存する。draftの削除、終了、所有者移譲、自動失効、奪取、別draftへの切替APIはない。したがって本工程では、一つのcloud projectに作ったdraftは保持され続ける。これらの制限をUIから回避する処理を追加しない。

現行v4の選択・draft・保存予約のCASは`snapshots`、`selectionHeads`、`selectionHistory`、`draftHeads`、`draftHistory`、`saveReservations`を含む同じtransactionで検査する。draftがある場合、新しい`select`は`CLOUD_DRAFT_BUSY`で拒否し、作業中のbaseを差し替えない。過去のselectionIdの完全一致retryは書込みを行わず履歴だけを返すため利用可能である。

現行v4へのupgradeはv1/v2/v3の既存store・rowを保持し、必要なstore/indexだけを追加する。原本・既存選択履歴・draft履歴を消去しない。versionchangeで接続を閉じる。blockedは失敗とし、遅れたupgradeをabort、遅れた成功接続も閉じる。固定v1/v2/v3で再openする旧base-store clientはVersionErrorとなる。既存production project DBのschema versionは変更しない。

## 永続row

- `id`: commandId、`draftId`、`ownerId`、`projectId`
- `protocol: 1`、`kind: cloud-working-draft-development`
- `generation`: 1から始まる正の安全整数。上限超過は拒否。
- `previousCommandId`、`previousDraftSha256`: 初回はnull。以降は旧rowのcommandIdと、canonical JSONに`cloud-working-draft-v1\n`を前置したSHA-256。
- `baseSelection`: 初回作成時の選択row全体。snapshot ID/digestと観測revisionを固定する。
- `document`: `cloud-project-v1`の文書。原本Blobは重複保存せず、immutable snapshotを参照する。
- `documentSha256`: canonical documentに`cloud-working-document-v1\n`を前置したSHA-256。
- `createdAt`、`updatedAt`、`cacheState: revalidation-required`

`createdAt`、owner、draftId、baseSelectionは後続編集でも固定する。初回はcreatedAtとupdatedAtが同じで、完全一致retryでは記録済みの時刻をそのまま返す。password、session token、raw RPC metadataをrowに保存しない。

対象projectの履歴を世代順に検査し、1からの連続性、直前command ID、固定owner/draftId/createdAt/baseSelection、headと最後の履歴の完全一致を要求する。headだけ欠落した場合や正当な過去rowへ巻き戻した場合も拒否する。構造検査と要求rowのdigest検証は行うが、過去全履歴のdocument digest・旧row digestを毎回再計算する完全監査ではない。

## 初回作成と編集

`beginDraft`はexpectedSelectionを最初のawait前に複製・厳密検証する。記録済みcommandがない場合、選択headの完全一致とdraft不存在を確認し、内部でsnapshotのfresh再照合を実行する。cloud文書、全remote原本、local原本、科学的round-tripを確認したsnapshotから、generation 1のdocumentを作る。書込みtransactionでも選択・draft不存在・snapshotの結び付けとmetadataを再確認し、history追加とhead記録を原子的に行う。

`updateDraft`はexpectedDraftと編集documentをawait前に複製する。owner一致、世代上限、base selectionと現在draftの完全一致を確認し、編集文書を検証する。書込み時に同じ条件を再確認して次の世代を追加する。世代番号だけの比較や無条件上書きはしない。同じownerを使う二タブでも、一方が進んだ後はもう一方の旧expectedDraftを拒否する。

編集入力はcloud documentであり、`originalManifest`をbaseとcanonical完全一致させる。既存manifestが指定する参照label・path集合を維持し、新しい原本の追加、既存参照の除去・付け替えは扱わない。次の検証を行う。

1. 固定baseの厳密構造、snapshot digest、全原本SHA-256/byte count、科学的内容を再検証。
2. draftのdocument digest、manifest完全一致、CloudDocumentの構造・参照・禁止フィールドを検証。
3. base原本からdraftIdのdetached projectを復元し、alignment・ratio等の既存科学的validatorを適用。
4. 再シリアライズ結果を**編集後document全体**と完全一致照合。baseの編集前documentとの一致を要求しない。

このため、検証規則を満たすmemo・ROI・ratio・alignment等の変更を保持できる。解析手法を新しく実装する工程ではない。読取時にも同じoriginal/science検証を行い、単にJSONが存在することだけでdraftを成功扱いしない。

## Offlineと復旧

初回の新しいdraft作成には認証付きのfresh再照合が必要である。作成済みdraftの`readDraft`と、保存予約前の`updateDraft`はネットワークを使用せず、固定baseに対するローカル作業として実行する。保存予約後も読取と完全一致の過去操作retryは可能だが、新しい編集は拒否する。offline中の編集はcloud保存済みにならず、再接続時の自動送信も行わない。他端末のcloud更新を確認する処理や競合UIは後続工程である。

同じcommandIdの記録済み履歴を新規処理より先に確認する。beginでは元のproject/draft/owner/baseSelection、updateでは元の旧row digest・世代・編集document等が一致するときだけ、原本と対象documentを再検証して履歴を返す。異なるpayloadやownerによるID再利用は拒否する。過去のcommandを再試行しても、現在のdraft headを過去世代へ戻さない。

| 境界 | 動作 |
|---|---|
| 初回fresh照合不一致、編集文書・原本・科学的検証失敗 | 新しいdraft世代を記録せず、既存原本・head・履歴を保持。 |
| 同時begin、別ownerによる編集、draft存在中の新select | 拒否し、既存draftとbaseを保持。 |
| stale expectedDraft、異なる要求によるcommandId再利用 | 拒否。編集内容を自動mergeしない。 |
| quotaまたはtransaction abort | history追加とhead更新をともにrollback。 |
| commit直後の取消・応答消失 | 記録済みhead/historyを残す。同じcommandIdと元要求で履歴を再取得。 |
| commit後の再読・原本検証失敗 | 成功結果を返さず、既にcommit済みの履歴を未確定のまま保持。削除や巻き戻しで隠さない。 |
| head欠落・過去headへの巻き戻し・履歴不一致 | fail closed。世代を1から再作成しない。 |

## 原子性・安全性・容量の限界

同じ開発用base DB内の選択固定、draft世代、head/historyはtransactionで比較・更新できる。一方、cloud最終確認、既存project DB、初回/更新journal DBは同じtransactionに入らない。remoteが初回検証直後に更新される可能性は残り、すべての結果を`revalidation-required`とする。将来のcloud保存には保存時点のfresh照合とserver revision CASが必要である。

同一originの任意writerを排除する認証機構ではない。hash後・commit前の同サイズBlob差し替えはmetadata比較だけでは見分けられず、commit後の全原本再検証で拒否される場合がある。commit後・読取時の検証を維持し、履歴の存在やownerIdだけをcloud送信・authority変更・claim解除の根拠にしない。

既定の原本単体・合計256 MiB制限を維持するが、これは実メモリや累積DB容量の保証ではない。対象projectの選択履歴とdraft全履歴を取得し、各世代のdocumentを履歴に保存するため、文書サイズと編集回数に応じて読取メモリ・clone・検証・保存容量が増える。長期運用の履歴量上限、圧縮・GC・削除、複数GBの処理は未検証・未実装。単純な上限引上げで本番対応済みとしない。

## 回帰試験と残工程

`tests/cloud_base_store_regression.cjs`と既存の明示CI stepで実行する`tests/cloud_base_store_browser_regression.cjs`に合成データ試験を追加する。

- 初回作成・編集の競合、初回作成と新selectの競合、exact CAS、owner拒否、stale要求・ID再利用拒否。
- reload、offline編集・履歴再取得、commit取消・応答消失、履歴retryによる巻き戻し防止。
- memo/ROI/ratio/alignment等の編集結果と元snapshot・原本の保持。
- manifest/参照・科学的構造・禁止フィールド・原本破損の拒否。
- mutable caller入力の複製、世代上限、begin/updateのquota rollback、head欠落・巻き戻し・履歴破損。
- v1/v2/v3からv4への追加upgrade、blocked/versionchange、固定旧versionの再接続拒否。

追加試験の存在はCIや実Chromiumの合格を意味しない。実際の結果は対象HEADの実行結果で確認する。実Supabase・既存研究データは使用しない。

保存予約は以下のStage 2Z-4B、歴史的なidentity対応は2Z-4C/Dで実装する。残工程は、初回project/journalの現行状態確認、保存予約と更新journalを扱うorchestration、実送信への接続、保存結果の検証済み採用証跡、複数DB間停止からの復旧、競合の利用者操作、owner移譲とdraft終了、通常cloud保存・受領復旧、UI接続である。必要な採用証跡とfresh検証がそろうまで更新要求の解決・claim解除を実装しない。本番反映・研究データ移行は独立したステージング検証と所定の承認の後に扱う。


## Stage 2Z-4B：保存対象draftとrequest IDの永続予約

編集済みdraftの全row、選択base、cloud保存用payloadを一つの保存予約に固定する。これは送信前のローカル準備であり、cloudへの保存、受領、authorityの採用、更新journalのclaim取得・解決を実行しない。予約だけを根拠に通常UIの編集・送信を許可しない。

```js
const reserved = await bases.reserveDraftSave({
  projectId, ownerId, requestId,
  expectedDraft: changed.draft,
  client, masterPassword, signal
});
const recovered = await bases.readSaveReservation(projectId, {signal});
```

結果は`{state: 'reserved-draft-save', cacheState: 'revalidation-required', reservation}`。未予約のprojectに対する`readSaveReservation`はnullとなる。新規予約にはfresh照合が必要であり、予約の読取・完全一致retryはネットワークなしで保存済み内容を再検証する。現在のcloudとの一致を証明する読取ではない。

### Storeと厳密なrow

DB v4は`saveReservations`を`keyPath: id`で追加する。idは保存request IDで、`byProject(projectId)`と`byDraft(draftId)`はいずれもunique。同一cloud projectまたは同一draftに別の保存要求を同時に予約しない。予約は`add`のみであり、更新・置換・削除・解放・期限切れ処理はない。

| フィールド | 内容 |
|---|---|
| `id` | 保存request ID。元baseのmanifest.requestIdと異なるUUID。 |
| `protocol`、`kind`、`state` | `1`、`cloud-save-reservation-development`、`reserved`。 |
| `createdAt` | 初回の予約記録時刻。retryでは変更しない。 |
| `projectId`、`draftId` | cloud identityと隔離draft identity。 |
| `draft` | 予約対象のexpectedDraft全row。owner、編集世代、command ID、baseSelection、編集documentを含む。 |
| `draftSha256` | canonicalなdraft全rowに`cloud-working-draft-v1\n`を前置したSHA-256。 |
| `payload` | 下記のcloud保存用6フィールド。 |
| `payloadSha256` | canonical payloadに`cloud-save-reservation-payload-v1\n`を前置したSHA-256。 |
| `cacheState` | 常に`revalidation-required`。 |

payloadは`projectId`、`requestId`、`expectedRevision`、`displayName`、`document`、`assetPaths`だけを持つ。expectedRevisionには固定baseSelectionのobservedRevisionを使用し、displayNameは編集文書の名前をtrimする。documentはdraftのコピーから`originalManifest.requestId`だけを新request IDへ変更する。既存原本のpath、SHA-256、byte count、manifest entries/assets、科学的内容は保持する。原本を新しいrequest prefixへ移動・複製せず、原本Blobを予約rowへ重複保存しない。

request IDの一意性はこの開発用DB内の予約で検査する。全端末の過去receiptを列挙するものではなく、server側のrequest IDと完全一致payloadの規則は将来の送信時にも必要である。

### 初回予約・CAS・読取

1. expectedDraftを最初のawait前に複製し、UUID、owner、厳密なdraft構造を検査する。
2. 同じrequest IDが既に記録されていれば、元draft・owner等が完全一致するときだけ記録済み予約を返す。新しい予約として処理しない。
3. 新規予約では現在のselectionとdraft全rowの一致、既存予約の不存在を確認する。baseのfresh cloud文書・全remote原本照合と、local原本・draftの科学的round-tripを実行する。
4. 6 storeの単一readwrite transaction内で、selection・draft全row・予約不存在・snapshot metadataを再確認し、予約をaddする。draft head、編集世代、履歴、原本は変更しない。
5. commit後と予約読取時に、保存されたdraft、payloadの決定的な組み立てとdigest、全原本・科学的内容を再検証する。成功結果の返却前に失敗した場合も、既にcommitした予約を消去・巻き戻ししない。

新規`updateDraft`も同じtransactionで予約の有無を確認する。予約と編集が同時に進んだ場合、先に編集がcommitすれば予約側のexpectedDraftがstaleとなり、先に予約がcommitすれば編集を拒否する。同じprojectへの異なるrequest IDの予約は一方だけが成功する。過去のbegin/update commandの完全一致retryは書込みを行わず元履歴を返せるが、これを新しい編集・送信の許可として使わない。

### 途中停止と未接続の境界

| 境界 | 動作 |
|---|---|
| remote/base・原本・科学的検証の不一致 | 新しい予約を作らず、draftと元データを保持。 |
| stale draft、owner不一致、同一IDの異なる要求 | 拒否。別のrequest IDへ自動置換しない。 |
| 別requestの予約済み、予約後の新規編集 | 拒否。予約対象draftを固定したまま保持。 |
| quotaまたはtransaction abort | 新規予約を残さず、既存draft・原本を保持。 |
| commit後の取消・応答消失 | 元request ID・expectedDraftで再読／完全一致retry。createdAtとpayloadを保持。 |
| commit後の検証失敗 | 成功を返さず、予約を未確定のまま保持。削除・解放は行わない。 |

cloud最終確認とIDB transactionは原子的ではない。検証直後に他端末が更新する可能性があり、予約は常にrevalidation-requiredである。将来の送信時にはfreshなbase照合とserver revision CASを改めて要求する。任意の同一origin writerに対する認証境界ではなく、同サイズBlobの直接差替えはcommit後検証で初めて検出されることがある。原本の完全検証を維持し、検証できない予約を送信可能と判定しない。

**既存`CloudUpdateJournal`への接続はこの工程で行わない。** そのinput.localIdは初回resolved履歴のlocalIdと一致する必要がある。一方、隔離draftIdとdraft.generationは初回local identity／storageRevisionとは異なる。shapeを満たすためにdraftIdや編集世代を旧フィールドへ代入しない。予約payloadの6フィールドdigestも、localId・expectedStorageRevisionを含む既存pending payload digestとは別物である。

後続の2Z-4C/Dでは初回authority・origin local ID、予約draft、選択base、更新要求を明示的な履歴証跡で関連付ける。base DB、更新journal DB、既存project DB、cloudを単一transactionにできない制約を前提とし、途中停止後にも同じ予約と要求へ接続する。現行状態を確認するorchestratorは未実装であり、必要な採用証跡とfresh検証がそろうまで、更新履歴の解決やclaim解除、予約解除を追加しない。

unit／実Chromium回帰に、予約競合、編集との競合、exact retry、応答消失・再起動、quota、取消、入力変更、原本・科学的内容の保持、破損拒否、v3→v4 upgradeを追加する。追加コードの存在と実行合格は区別し、CI結果は対象HEADで確認する。実Supabase・既存研究データ・通常UIの検証や有効化は行わない。


## Stage 2Z-4C：読み取り専用の履歴対応adapter

`CloudUpdateProvenance.prepare({enableDevelopment:true, baseStore, projectId, initialHistory, subtle, signal})`を追加。baseStoreには本実装のCloudBaseStore instanceを渡す。任意callbackを認証済みStorageとして扱う機構ではなく、依存注入は呼出し側が管理する。通常UIには接続しない。

初回resolved履歴をawait前に複製し、厳密なauthority/marker/fence/receipt構造と元payload digestを検査する。実baseStoreのreadSaveReservationによって全原本・科学的内容を検証し、cloud identity、新request ID、base revisionが初回履歴の観測revision以上であることを確認する。履歴全体と予約全体を含むbindingをcanonical JSON＋`cloud-update-provenance-v1\n`のSHA-256へ固定し、予約を再読・再検証して完全一致を要求する。

返り値は`{state:'prepared-historical-update-provenance',cacheState:'revalidation-required',binding,bindingSha256}`。binding.originには初回authorityのlocalId、initialRequestId、frozenStorageRevisionを記録し、workingCopyにはdraftId、ownerId、commandId、generation、selectionId、snapshotId、cloudRevisionを別々に保持する。例：初回保全baseline revision 41、draft世代2、cloud revision2は別の値である。初回履歴・予約も完全保持する。余分な時刻を生成せず、同じ入力の結果は決定的となる。

これは**履歴上の対応の検証だけ**であり、8フィールドjournal入力を生成せず、claimを作らず、送信・採用・解除もしない。frozenStorageRevisionを現在の書込み可能local revisionと解釈しない。元project DBの現在authority/原本を読み直す処理と、初回journalの再読CASは未接続。渡された履歴は現在の権限の証明ではない。cloud通信なしでありfresh検証を意味しない。再読後の将来の変更も排除しない。

この証跡の厳密な永続形式と低レベルの更新journal claimは次の2Z-4Dで追加する。初回project/journalの現行状態確認と複数DBのorchestrationは未実装である。別DB間のcommit前後に停止した場合も同じrequestを保持し、予約だけ残った状態／journalまで作られた状態を区別して復旧する。必要な採用証跡がそろうまで解決・claim解除しない。

合成試験は実CloudBaseStoreの予約を使い、由来とdraft世代の分離、原本/science検証、履歴digest改ざん、cloud不一致、古いbase、取消、予約欠落・再読変化、入力clone、決定的retry、書込みと通信の不存在を確認する。unitと全CIの実行結果は対象HEADで区別する。

## Stage 2Z-4D：厳密な履歴証跡と更新journalの永続claim

Stage 2Z-4Cのprepared envelopeを、独立した更新journalへ保持する低レベルAPIを追加する。履歴上のidentity対応を永続化する工程であり、初回project DBの現在authority確認、初回journalの再読、cloudへの送信や結果採用を行うorchestratorではない。

### metadata検証と原本検証の分離

`CloudBaseStore.validateReservationRecord`は予約row・draft・baseSelection・6フィールドpayloadの厳密な構造と対応を検査するためのexportである。原本Blobを読み取らず、全原本SHA-256や科学的round-tripを実行しない。通常の`readSaveReservation`が行う原本・科学的検証を代替しない。

`CloudUpdateProvenance.validatePrepared`はprepared envelopeとbindingを厳密に検査し、余分なフィールドやidentity不一致を拒否する。`verifyPrepared`はmetadataの構造検査に加え、以下をdomain-separated canonical JSONから再計算する。

| digest | 対象 |
|---|---|
| 初回pending digest | 初回resolved履歴の元8フィールドinput。authorityのpayloadSha256と照合。 |
| draft document digest | 予約された編集document全体。 |
| draft row digest | baseSelection・owner・世代等を含む予約draft全row。 |
| reservation payload digest | 純粋なcloud保存用6フィールドpayload。 |
| binding digest | origin、workingCopy、初回履歴全体、予約全体を含むbinding。 |

これらの検証は保存された証跡内部の整合性を扱う。`snapshotSha256`や`previous*Sha256`は包含するrow／bindingのdigestに固定された履歴参照であり、この証跡に含まれない過去snapshot・直前rowを取得して再計算するものではない。元snapshot Blobの実在、現在の原本bytes、科学的復元、現在のbase selection/draft head、初回project/journalの現在状態、cloud revisionの鮮度を証明しない。実CloudBaseStoreを使う`prepare`の原本検証を維持し、将来の送信許可前には現行状態と全原本・科学的内容を改めてfreshに検証する。同一originの任意writerが証跡を書き換えることへの認証機構ではない。

### 予約形式のclaimと完全一致retry

`CloudUpdateJournal.claimReserved({provenance, signal})`はprepared envelopeを複製・検証し、更新journal DB v2の既存`requests` storeに新形式のrowを記録する。詳細は[Stage 2Z-2文書](CLOUD_FIRST_STAGE2Z2.md)を参照する。rowは`kind: 'cloud-reserved-update-development'`、`state: 'pending'`、元request ID、初回createdAt、prepared envelope全体、activeProjectId/activeLocalIdを保持する。activeLocalIdは`binding.origin.localId`を使用し、draftIdやdraft.generationを旧inputのlocalId／expectedStorageRevisionへ変換しない。

従来形式と予約形式を同じcatalogで検査し、同一cloud/local identityを別のactive requestが占有する場合は拒否する。履歴とclaimは同じrowへの一回のaddとして単一transactionで確定する。同じrequest ID・完全一致provenanceのretryは保存済みrowを返し、createdAtと既に保持されたreceiptEvidenceを変更しない。異なる証跡による同一request IDの再利用、staleなreceipt CASを拒否する。既存の8フィールド`claim`の振る舞いは維持する。

`read`と`retainReceipt`は新形式にも対応する。receiptは予約payloadのcloud/request IDとexpectedRevision + 1を照合し、元rowとの完全一致CASで追加する。受領情報を保持してもpending・active claim・base側予約は解除しない。保存証跡を読み出せても、編集・送信・authority変更・最新cacheとしての採用は許可されない。

DB v2へのupgradeは既存要求履歴を保持し、初回journalには触れない。固定v1 clientの再接続は拒否され、versionchange/blocked時はfail closedとする。base DBはv4のままであり、原本・選択・draft・予約の形式を移行しない。

### 複数DB間の停止と残工程

base DBの予約と更新journalのclaimは単一transactionにならない。予約を先に固定した状態でclaimするため、claim前に止まれば元予約だけが残り、claim後に応答を失えば両方が残る。後者は同じrequest IDのreadまたは完全一致retryで回復する。取消やquota失敗を理由にbase側予約を解放せず、別request IDに置換しない。journal内のcommit失敗だけがその新規rowとclaimを一緒にrollbackする。

次工程は、元project DBの現行authority・初回journal・実base reservationの再読を管理するorchestrator、保存時fresh照合とserver revision CAS、検証済み保存結果の採用証跡、同じrequestによる中断復旧である。readbackは別DB間の変化を検出する一部であり、分散lockや全体の原子性を与えない。採用証跡とfresh検証がそろうまで履歴解決・claim解除・予約解除を追加しない。

合成unit／実Chromium試験では、厳密な構造とdigest改変拒否、旧形式との排他、同じrequestの完全一致retryとreceipt保持、二タブ競合、再起動・応答消失・取消・quota、v1履歴を保持するv2 upgrade、既存原本・初回履歴の保持を検証対象とする。追加試験の実行結果は対象HEADのCIで確認し、実Supabase・本番・既存研究データの検証済みとは扱わない。

## Stage 2Z-4E：現行authorityと予約を照合してjournalへ接続

`CloudUpdateBinding.bindReserved`は開発opt-inの独立orchestratorである。入力はexpectedProvenance、実initialJournal、ProjectStoreSafetyのstorage、実CloudBaseStore、実CloudUpdateJournal。期待証跡をawait前に複製・検証し、現行authorityを初回resolved履歴と完全一致照合する。実readCloudAuthorityはDB7/writer、marker/fence、baseline、編集中session/recoveryの制約を検査する。そのbaseline全体も処理前後で比較する。

初回journalの現在rowを再読し、実Baseのprepareで予約・全原本・科学的round-tripを再検証して期待証跡と比較する。journalとauthorityを再読してからclaimReservedへ進み、記録後にも同じ一連の照合と更新journalの再読一致を要求する。成功は`recorded-reserved-update-binding`、常に`revalidation-required`であり、送信許可ではない。

各DB間は非原子的で、再読は観測間の競合を検出するだけである。現行authority読取は初回原本を再hashする操作ではなく、Base側原本検証もremoteの鮮度を保証しない。将来の送信には別途fresh remote照合/server CASが必要。同一originの任意writerに対する認証境界ではない。

claim前の失敗は更新履歴を作らない。commit後の応答消失・取消・別DB変化では成功を返さず、予約/claim/証跡を保持する。同じ期待証跡で再実行して初回時刻・receiptを回復し、異なるrequestへ置換しない。並行receipt追加で最終row比較が変化した場合も保守的に拒否し、再読する。送信、解決、採用、予約/claim解除APIは追加しない。

既存journal unit/browser suiteに、二重実行、現行authority欠落、初回履歴欠落、baseline変化、記録後予約欠落、取消・応答消失後の再試行、初回原本/履歴保持を追加する。browser試験は実project/base/journal DBを使う合成fixture。実Supabase・通常UI・本番・既存研究データには未接続。対象HEADのCI結果と実装済みを区別する。

## Stage 2Z-5A：予約されたbaseのfresh remote照合

`CloudUpdateBinding.verifyReservedBase(args)`を追加する。bindReservedと同じ依存・期待証跡に加え、実Base.revalidate、認証済みclient、masterPasswordが必要。期待証跡と引数をawait前に固定し、bindingを確認してから、予約draftのbaseSelection.snapshotIdを指定して実Base.revalidateを行う。snapshot ID、cloud ID、観測revision、snapshot digest、状態を選択履歴と完全一致照合し、bindingとjournalを再検証する。remote照合を跨ぐauthority/baseline全体の前後一致も要求する。

Baseの既存検証は保存snapshotとremote全7フィールドの一致、全原本SHA-256/bytes、科学的round-trip、最終remote再取得を要求する。同revision内変更も拒否する。出力は`verified-reserved-update-base`かつ`revalidation-required`であり、将来の送信許可や最新cache採用ではない。remote検証後にも別端末は更新できるため、実送信にはserver revision CASが必須。

既にreceiptEvidenceがある要求はnetwork開始前に`CLOUD_BINDING_RECEIPT_REQUIRES_RECOVERY`で拒否する。照合中にreceiptが追加された場合も同様であり、受領復旧/結果検証へ分岐すべき状態を新規保存へ流さない。取消、offline、remote差分、別DB変化でも元の予約/claim/receiptは保持する。claim未記録ならbindReservedが記録するため、全体は読み取り専用ではない。一方cloudへのsave/uploadは呼び出さず、read sessionが実環境で発行する一時capabilityのみがremote側読取に伴う状態である。

SQL監査ではsave_cloud_project_v1は現在p.asset_pathsに含まれる既存pathを許容し、新規pathには当該request prefixを要求する。したがって既存原本のpathを保持する現在の予約は、この契約に整合する。ただし原本存在確認だけでは科学的完全性を保証せず、上記hash/科学的検証を省略しない。SQL変更・本番適用は行わない。

unitにscope/digest/state不一致、offline、取消、authority変化、照合中receipt追加、既存receiptによるnetwork抑止を追加。実Chromiumに実Baseのremote照合とremote revision変更拒否、要求保持を追加する。実行結果は対象HEADのCIで確認する。次は送信試行の永続的排他とserver CAS、同一request受領復旧・結果採用を接続する。fresh観測だけを長期に再利用して送信せず、二タブの送信・応答消失を扱うprotocolが必要である。

## Stage 2Z-5B：送信試行の排他と復旧専用状態

更新journal v3に、一方向の`recordSendAttempt`完全一致CASを追加した（詳細は[更新journal](CLOUD_FIRST_STAGE2Z2.md)）。同時に開始する二タブの一方だけが試行を記録でき、以後の同一/別attempt IDは拒否する。記録は送信済みの証明ではなく、送信前停止も含む不確定状態として保全する。履歴のread/claimReserved retryは可能だが試行を解除しない。

`verifyReservedBase`は試行記録済み要求をremote開始前に`CLOUD_BINDING_ATTEMPT_REQUIRES_RECOVERY`で拒否し、照合中の記録も事後に拒否する。receiptが存在すれば従来のreceipt復旧エラーを優先する。全原本・science・authority・履歴の既存照合を維持するが、過去の照合結果や試行rowだけで送信しない。

現在の試作は送信記録の低レベルAPIまでである。次工程ではfresh検証、試行CAS、実際のserver revision CAS送信を一つの呼出経路へ接続し、同一requestのreceipt読取復旧を実装する。各DBとremoteは非原子的で、試行記録後にネットワークへ到達しなかった場合も自動再送しない。結果採用証跡・履歴解決・claim/予約解除は引き続き未実装。通常UI、実Supabase、本番、既存研究データへ未接続。

## Stage 2Z-5C：同一requestの受領照会と永続保持

`CloudUpdateBinding.recoverReservedReceipt`を追加。実送信を接続する前に不確定要求の復旧経路を整える。開発opt-inで期待proofをawait前に固定し、bindReservedによる現行authority/baseline・初回journal・実Base原本/science/予約の照合を行う。sendAttemptの存在を要求し、予約の完全一致6フィールドpayloadを既存client.recoverReceiptへ渡す。save/upload、新規request、試行再取得は呼び出さない。認証情報を結果や履歴へ含めない。

RPC後にbindingとjournal全rowを再照合し、remote照会を跨ぐ初回authority/baseline全体も比較する。receiptはjournalの厳密なschema/scope/revision検査と完全一致CASで保持し、記録後にもbinding・baselineを確認する。並行receipt追加によるrow変化は保守的に拒否し、同じrequestで再照会する。初回受領時刻・sendAttempt・pending/active claim/予約を保持する。

結果はretained-reserved-update-receiptまたはreserved-update-receipt-absent、常にrevalidation-required。既存受領証跡があるのにRPCが不存在を返す場合はCLOUD_BINDING_RECEIPT_CHANGEDで拒否する。不存在は未送信の証明でなく、再送/解除/新規要求への置換を許可しない。取消・通信断・commit後応答消失でも履歴を保持する。

receiptの観測は最新remote文書・原本の照合や結果採用ではない。複数DBとremoteは非原子的であり、再読は分散lockではない。通常UI、本番、実Supabase、既存研究データは未操作。次は統合senderのfresh検証→試行CAS→server CASと、その結果の全原本/science検証・採用証跡を実装する。

単体試験は不存在、offline、改変receipt、authority/baseline変化、受領記録後応答消失、同一receipt retry、既存receiptと不存在の矛盾、試行保持を検証。実Chromiumには実project/base/journal DBを用いた二タブ照会、reload、不存在での保持、初回原本/履歴保持を追加。remoteは合成adapterであり実環境の合格とはしない。追加browser試験の結果は対象HEADのCIで確認する。

## Stage 2Z-5D：検証・試行CAS・保存RPCの接続

開発専用`CloudUpdateBinding.sendReserved`を追加。期待proof/引数をawait前固定し、内部でbinding確認、uploadSession取得、verifyReservedBaseのfresh全原本/science/remote照合、一方向recordSendAttempt完全一致CAS、再bindingと初回baseline比較、saveProjectを順に実行する。セッションのprotocol/bucket/request prefix/token/期限を確認し、保存直前にも期限を検査する。既存原本pathを保持した固定payloadを使用し、新規原本uploadは行わない。既存SQLのsessionとrevision CASに依存し、expectedRevisionを変更しない。

試行CASを獲得した呼出だけがsaveProjectへ一度到達できる。過去のgate出力や試行記録を引数として送信を許可しない。既存試行/receiptがある場合はsession取得前に拒否する。commit後の取消、セッション失効、別DB変化、server競合、通信断でも試行/claim/予約を保持し、再送せずrecoverReservedReceiptへ引き継ぐ。session取得後・試行記録前の失敗では未使用の期限付きsessionが残り得るが保存RPCは呼ばない。

receiptは厳密なjournal CASで保持し、最後にbindingと初回baselineを再照合する。結果はsent-reserved-update-receipt-retained / revalidation-required。これは受領記録までであり、保存後remote原本・科学的内容の再検証やcache採用ではない。各DBとremoteは非原子的で、最後のlocal確認後にも他処理が動き得る。server CASがremote更新競合を拒否し、固定予約と永続試行がローカルの重複送信を抑止する。同一origin任意writerに対する認証境界ではない。

単体試験は一度だけの送信、同時呼出の排他、session不正、server競合、送信応答消失と読取復旧、試行commit後取消、送信前baseline変化を追加。Chromium試験は実Base/project/journalと合成remote adapterでfresh照合・保存・再送拒否・reload後履歴・原本保持を追加。実Supabase検証ではなく、通常UI未接続、本番未反映。次は保存結果のremote全原本/science検証と永続採用証跡へ進む。検証前に解決/claim/予約解除しない。


## Stage 2Z-5E：受領済み保存結果の再取得検証

開発専用`CloudUpdateBinding.verifyReservedResult`を追加。期待proofをawait前に固定し、現行binding・初回authority/baseline・初回履歴・実Baseの予約/原本/scienceを確認する。試行と保持済みreceiptを必須とし、同一request/完全一致payloadの読取専用受領RPCでreceiptを再照会する。不存在・不一致は成功扱いしない。

予約payloadとreceiptから期待する7フィールドremote文書（protocol/id/revision/display_name/document/asset_paths/updated_at）を固定する。CloudLatestCandidateの前後getProjectを隔離cloneで包み、両回とも完全一致を要求する。全原本のSHA-256/byte count、scientific roundtrip、元文書との完全一致、単体/合計256 MiBの既定上限はLatestの既存検証を使用する。未取得の原本を存在確認だけで合格にしない。照合後にjournal全row・binding・初回baselineを再照合する。

結果は`verified-reserved-update-result / revalidation-required`。観測したrequest/revision、更新時刻、原本数/総bytesを返すが、candidateや原本を永続化せず、current cacheへ採用しない。remoteが既に後続revisionへ進んでいる場合も`CLOUD_BINDING_RESULT_CHANGED`で拒否する。歴史的receiptを最新結果と読み替えず、元履歴を保持したまま後続設計へ引き継ぐ。

取消、offline、原本破損、同revision内文書変更、照合途中更新、別DB変化でもpending/試行/receipt/active claim/予約/初回原本を保持し、再送や解除を行わない。受領の完全一致再保持は既存時刻を維持する。各DBとremoteの確認は非原子的であり、最後の観測後の更新を止めるlockでも永続的fresh権限でもない。初回baseline原本の再hash保証とは別である。

単体試験に実Latestを用いた全原本検証、完全一致retry、入力固定、receipt必須/不存在、後続revision/同revision内変更、最終get変更、同サイズ原本破損、上限、通信断/取消、baseline変更と履歴保持を追加。Chromiumは実Base/project/journalと合成remoteで二タブ検証・後続revision拒否・reload再検証・初回原本/履歴保持を追加。通常UI、実Supabase、既存研究データへ未接続。実行結果は対象HEADのCIで区別する。次は検証結果を特定snapshotと結ぶ永続採用証跡と中断復旧を設計し、証跡確定まで履歴解決/claim/予約解除を行わない。


### Stage 2Z-5E ブラウザfixture修正（1回目）

CI 48541132228 attempt 1はUbuntu/Windowsの更新journalブラウザ試験で失敗した。原本文字列と初回project入力に同名のoriginal変数を用い、後者をBlobへ渡していた。実ChromiumでCLOUD_ORIGINAL_MISMATCHを再現し、原本fixtureの変数名と引渡しを分離した。成功結果の参照前にerror不在をassertし、同サイズの破損原本を渡した際の明示的な拒否試験も追加した。runtime検証の緩和、skip、timeout変更は行わない。ローカル代替Chromiumで対象試験を実行し、両OSの全体確認は修正HEADのCIで行う。

## Stage 2Z-5F-A：期待結果に固定したsnapshot保存と復旧

親HEAD 3728d8dのCI 48550817728 attempt 1でUbuntu/Windows/PostgreSQL、明示Chromium、Windows packagingの成功を確認後、`CloudBaseStore.captureExpected({snapshotId,expectedSnapshot,client,masterPassword,signal})`を追加した。これは保存結果を永続採用する前提部品であり、5Eとのorchestrator接続・採用証跡は後続工程である。

expectedSnapshotはprotocol/id/revision/display_name/document/asset_paths/updated_atの厳密な7フィールドを要求し、await前にcloneして固定する。全getProject応答を隔離cloneし、期待値との完全一致を要求する。新しいsnapshotは既存captureによる全原本SHA-256/bytes、scientific roundtrip、元文書完全一致、転送上限検査後に単一rowをaddする。その後、保存rowとremoteを再検証する。異なるrevisionや同revision内の文書変更を、指定した保存結果として取り込まない。

同じsnapshot IDが既に存在する場合は期待値一致を必須とし、保存原本とremote原本を再検証して同じrowを返す。二タブが同じIDを同時addした場合も、片方のCLOUD_BASE_EXISTSをこの完全一致再検証へ接続する。createdAt、digest、原本Blobを上書きしない。返すのは`stored-expected-cloud-base / revalidation-required`とsnapshot ID・project ID・観測revision・snapshot digestのmetadataである。旧captureの重複拒否契約は変更しない。

quotaでaddが失敗すればrowは作られない。commit後の取消、検証応答消失、後続remote更新、原本破損では保存済みrowを削除せず未確定のまま保持する。同一IDでの再実行にもremote照合が必要であり、offline時は成功にしない。既存readはネットワークなしの歴史的検証として利用できるが、それを採用権限にしない。

このAPIは期待値の由来、receipt、初回authority、journal、予約との対応を検証しない。呼出側の期待値はデータであって権限証跡ではない。異なるsnapshot IDへの同じ内容の保存も排除しない。remoteとBase DBは単一transactionではなく、保存後検証失敗でもrowが残り、最後の観測後にもremoteは更新できる。current selection/cache、draft、journal、初回fence/baselineは更新しない。採用・履歴解決・claim/予約解除・再送・通常UI有効化は行わない。

合成単体試験で期待値の入力固定、完全一致retry、期待値不一致、quota、commit後取消と復旧、offline、同サイズ保存原本破損の拒否と保持を検証する。実Chromiumで同一IDの二タブcapture、reload後の再検証、後続revision拒否、同サイズremote原本破損拒否と既存原本保持を検証する。実Supabase・研究データは使用しない。次は5Eの現行binding/receipt再照会と本APIを接続し、request・予約・検証結果snapshotを結ぶ永続証跡と複数DB中断復旧を実装する。証跡が揃うまで解決/解除しない。

## Stage 2Z-5F-B：受領済み要求と結果snapshotの永続対応

親f3ed8df3のCI 48562544308 attempt 1（Ubuntu/Windows/PostgreSQL、明示Chromium、Windows packaging）成功を確認後、開発専用`CloudUpdateBinding.captureReservedResult(args)`を追加した。5Eの受領再照会・全remote原本/science検証と5F-Aの`captureExpected`を接続し、更新journalに結果snapshotへの歴史的対応を記録する。これはcacheとしての採用完了ではない。

期待proofと引数をawait前に固定する。現行bindingと初回authority/baselineを確認し、内部で`verifyReservedResult`を実行する。保存先snapshot IDは予約request IDそのものとし、呼出側から別IDや過去のgate結果を受け取らない。期待する7フィールドsnapshotは保持receiptと予約payloadから構成する。実Baseの`captureExpected`で全原本SHA/bytes・scientific roundtrip・元文書一致を検査して保存し、binding/journal全row/初回baselineを再照合する。

次に`CloudUpdateJournal.recordResultSnapshot({expectedRow,snapshot,signal})`の完全一致CASで、同じpending rowに`resultSnapshot: {snapshot, recordedAt}`を追加する。snapshotは厳密なstate/cacheState/snapshotId/projectId/observedRevision/snapshotSha256の6フィールドである。reserved形式、試行、receiptを必須とし、snapshotId=requestId、projectと受領revisionの一致を要求する。さらに予約payloadとreceiptから期待snapshotを再構成し、`cloud-base-snapshot-v1`のdomain-separated SHA-256を再計算する。未知フィールド、異なるID・revision・digestは拒否する。各readもこのdigestとproofを検証する。

同一内容のCAS再試行は元recordedAtを保持する。元要求・proof・初回createdAt・sendAttempt・receipt・pending/active claimは変更しない。受領前の古いrowや異なる対応を上書きに使えない。低レベルAPIは他DBやremoteを読まないので、これだけでsnapshotの実在・原本・鮮度を認定しない。journal DBをv4へ進め、v1/v2/v3の既存rowを保持し、古い固定version再接続を拒否する。Base DBはv4のままである。

対応記録後にも同じ`captureExpected`で保存原本とremoteを再検証し、同じmetadataであることを要求する。最後にbinding/journal全row/初回baselineを再照合する。成功結果は`recorded-reserved-update-result-snapshot / revalidation-required`と履歴rowであり、current selection/cacheの更新、draft終了、履歴解決、claim/予約解除、再送の許可ではない。

| 中断時に残るもの | 同一requestでの扱い |
|---|---|
| snapshot未保存、受領履歴のみ | 最新のbinding/receipt/remoteから再検証する。 |
| snapshot保存済み、journal対応未記録（quota等） | 同じrequest IDの既存snapshotを全検証し、対応CASを再試行する。 |
| snapshotと対応が保存済み、応答消失・取消 | 元row・時刻・原本を保持し、両方を再照合する。 |
| 保存後にremoteが後続revisionへ進行 | 完了扱いせず拒否する。古いsnapshot/receipt/対応を歴史的証跡として保持する。 |
| 原本破損・別DB変化・offline | 成功を返さず、削除や別requestへの置換を行わない。 |

Base/project/initial journal/update journal/remoteは単一transactionではない。上表の不確定状態を残すことは意図した動作である。最後の検証後にも変更は起こり得るので、対応rowの存在や成功出力を永続的fresh権限にしない。snapshot IDの対応は指定Base DB内のものであり、任意same-origin writerやDBの入替えへの認証境界でも、別DBへの複製禁止でもない。実在する同一digestのsnapshotを将来の採用時にも再照合する必要がある。

この保守的な経路では5E検証、snapshot保存時検証、対応記録後検証で原本を複数回読む。既定転送上限は各検証の単体/合計256 MiBで、呼出全体の総転送量・メモリ上限ではない。性能最適化は未実施。認証情報は永続証跡に含めない。通常UI、実Supabase、本番、既存研究データへ未接続。

単体試験は厳密schema/digest、stale CAS、二重記録の完全一致retry、初回時刻保持、quota rollback、入力固定、commit後取消、応答消失、baseline変化、破損read拒否を検証する。実Chromiumは実project/base/initial/update DBと合成remoteを用い、snapshotのみ保存済み状態、二タブ競合、対応記録後の応答消失/取消/remote進行、reload、offline/同サイズ破損拒否、初回履歴・原本保持を検証する。次工程はこの歴史的対応と特定snapshotを基にした採用手順・採用証跡の設計実装である。採用完了と現在のfreshnessを分離し、必要な証跡が揃うまで解決/解除を行わない。

本工程のローカル検証は全非browser回帰127/127、最終対象unit、`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/tmp/chromium`による実Chromium更新journal回帰、syntax/diffチェックが合格した。初回の新規browser試験でDOMExceptionの数値codeを名称として比較していたfixtureを修正し、QuotaExceededErrorの名称を明示比較した。runtimeの拒否条件・既存assert・timeoutは緩和していない。両OS/PostgreSQLと全明示browserの最終結果は新HEADのCIで確認する。

## Stage 2Z-5G-A：採用元と採用先を分離した準備証跡

親88e96016のCI 48575043688 attempt 1（Ubuntu/Windows/PostgreSQL、全明示Chromium、Windows packaging）の成功を確認後、`CloudUpdateBinding.prepareResultAdoption`を追加した。5F-Bの対応rowを採用済みと読み替えず、将来の採用transactionが照合すべき元状態と候補を一つのdetached proposalに固定する。

このAPIは開発opt-inを要求し、期待provenanceをawait前にcloneする。初回authority/baselineを保持し、内部で`captureReservedResult`を毎回実行する。過去のproposalや観測結果を入力としてfresh検証を省略しない。同一requestのreceipt、全remote原本/science、実Base snapshot、現行bindingとjournal対応を再検証した後、次の固定形式を構成する。

| proposalのフィールド | 内容 |
|---|---|
| protocol / kind | 1 / cloud-result-adoption-proposal-development |
| origin | 初回localId・initialRequestId・frozenStorageRevision。draft世代に読み替えない。 |
| source | selectionId・selectionGeneration・draftId・draftGeneration・ownerId。採用前の状態を指定する。 |
| target | 5F-Bの厳密6フィールドsnapshot metadata。受領revisionの結果候補を指定する。 |
| expectedJournal | 元要求/proof・試行・receipt・snapshot対応・各初回時刻を含む完全なpending row。 |

全proposalを`cloud-result-adoption-proposal-v1`ドメインのSHA-256で束縛する。hash後にも現行binding/journal全rowと初回authority/baselineを再照合する。成功出力は`prepared-reserved-update-adoption / revalidation-required`、proposal、proposalSha256である。認証情報やセッションtokenを含めない。完全一致の再準備は元時刻を保持した同じproposalを返すが、毎回remote照合を要求する。

proposalはメモリ内の歴史的な採用準備であり、採用完了や再利用可能な権限ではない。永続proposalを読み込むvalidator/採用APIはまだない。外部から渡されたproposalのdigestだけを信頼する経路を追加しない。5F-B内部でsnapshot/対応が保存され得るが、採用準備失敗でもそれらを削除しない。DB versionは変更しない。

### 次の採用transactionの条件

現行BaseのassertDraftStateはdraftと現在selectionを結び、assertReservationStateは予約と現在draftを結ぶ。従ってselectionだけを結果snapshotへ更新する実装は不正である。後続ではBase内で旧selection/draft/予約の完全一致CAS、結果snapshotのmetadata照合、immutable採用履歴の追加、旧作業状態の終了を単一transactionとして設計する。元draft履歴・予約payload・原本は削除せず、終了履歴とactive状態を分離する。更新journal側の解決はBase採用証跡の永続化とは別transactionになるため、採用済み・journal未解決の同一request復旧経路が必要である。

採用時にも実snapshot原本/scienceとremoteを再検証する。remote更新とlocal commitは非原子的であり、後続revisionを古いreceipt結果としてcurrentにしない。採用履歴は過去の完了を示し、現在cacheのfreshnessや次の保存許可は別検証とする。今回、current selectionの変更、draft終了、履歴解決、claim/予約解除は実装しない。初回fence/baseline、Local only、公開リンク、通常UIを変更しない。

合成単体試験は証跡の完全一致/domain digest、origin/source/targetの分離、入力固定、receipt不存在・後続revision拒否、hash中取消・baseline変化時の失敗と履歴保持を検証する。実Chromiumでは実DB・合成remoteで二タブの同一準備、reload後再準備、元原本/初回履歴/snapshotの保持を検証する。実Supabaseステージングは未検証、本番・研究データは未操作。

本工程のローカル検証は全非browser127/127、最終対象unit、実Chromium更新journal回帰（/tmp/chromium）、syntax/diffチェックが合格した。両OS・PostgreSQL・全明示browserの結果は新HEADのCIで確認する。


## Stage 2Z-5G-B：Base採用と作業終了の原子的な記録

親9214e5a6のCI 48586729048 attempt 1で全3ジョブ、明示Chromium、Windows packaging成功を確認後に実装した。`CloudUpdateBinding.adoptReservedResult`は内部で毎回5G-Aのprepareを実行し、同一requestの受領、現行authority/baseline、初回履歴、予約、結果snapshot、全remote原本/scienceを再照合する。外部proposalや過去の成功出力を送信・採用許可として受け取らない。

Base DBをv5へ進め、`resultAdoptions`（request ID key、project unique）を追加した。`Base.adoptReservedResult`は期待予約と厳密7field期待snapshotをawait前に固定する。結果document/paths/display nameと予約payloadの完全一致、受領結果に対応するrevision（expectedRevision+1）を要求する。元snapshot/予約の原本・scienceと結果snapshot/remoteを検証し、元selection/draft/予約の完全一致CAS、結果snapshot metadata照合、採用履歴add、新selection履歴add、selection head更新を7 store単一transactionで実施する。selection IDとsnapshot IDは同じrequest IDへ固定する。

採用履歴は元予約全row（元selection/draftを含む）、新selection、proposal digest、初回採用時刻を含み、`cloud-result-adoption-v1` digestで束縛する。作業終了はこの履歴の存在で表す。旧draft head/history・予約・旧selection履歴・原本は削除も上書きもしない。閉じたdraftの`readDraft`はnullとなるが、`readSaveReservation`は旧base snapshotを検証して元予約を返せるため、既存bindingの同一request復旧を継続できる。履歴begin/update retryは読取のまま保持する。採用後も新draft、新selection、予約変更は拒否する。現在はprojectにつき1件の未解決採用を保持する開発段階であり、次サイクルの編集開始は未実装。

Base内の非同期検証後、transaction直前にorchestratorのguardで現行binding/journal全row/初回baselineを再読する。commit後は結果の全原本/remoteを再検証し、採用row・元原本を検証した後、orchestratorで別DBのbinding/journal/baselineを再読する。結果は`adopted-reserved-update-result / revalidation-required`。選択は歴史的な採用記録であり、現在のcloudと一致し続ける保証、新しい編集・保存権限ではない。

`readResultAdoption`はネットワークなしで厳密schema、採用digest、旧selection digest、元予約・元原本、結果snapshot/原本/scienceを検証する。proposalSha256は5G-A準備内容への歴史的参照であり、Base単独では外部journalやproposal全体を再検証しない。低レベルBase APIはauthority/receipt認証を保証せず、統合経路で検証する。同一origin任意writerに対する認証境界ではない。

| 中断・競合 | 保持と復旧 |
|---|---|
| quota / stale CAS / guard失敗、commit前取消 | 採用履歴とselection更新はまとめてrollback。既存snapshot/要求/予約を保持。 |
| 二タブ同一request / 応答消失後のretry | 同じproposal digestと予約、結果を再検証し、元採用row・時刻を返す。新世代を追加しない。 |
| commit後取消 / 原本破損 / remote後続revision | 採用履歴とselectionを保持し成功を返さない。古い結果を最新として報告せず、再送・解決・解除しない。 |
| Base採用済み、journal pending | 同一requestの統合経路で再照合できる。journal解決・claim/予約解除は次工程。 |

remote・project・初回journal・更新journal・Baseは非原子的で、guard終了直後や最後の検証後にも変化し得る。任意writerによる同サイズBlob差替えはcommit後検出となり得る。postcommit失敗は採用取消を意味しない。v1〜v4から追加upgradeで既存履歴を保持し、旧固定version接続とblocked接続を拒否する。DBv4の更新journal、初回authority/fence/baselineは変更しない。

合成unitで完全一致retry、同時採用、入力固定、stale、quota、commit後取消/後続revision/同サイズ破損、採用digest破損、作業終了と全履歴保持を検証する。統合unitでBase検証後guardとcommit後baseline変化の拒否を検証する。実Chromiumは実Base/project/journal DBと合成remoteでquota、採用応答消失、二タブ復旧、reload、journal pending/原本保持、およびv1/v2/v3/v4 upgradeを検証する。実Supabaseステージングは未検証、通常UI未接続、本番未反映。

## Stage 2Z-5G-C：採用履歴とpending journalの対応検証

親a242cbe5のCI48600276024 attempt1（全3ジョブ、明示Chromium、Windows packaging）成功後、`Base.validateAdoptionRecord`（cloneを返す厳密な構造validator）と`Binding.verifyResultAdoption`を追加した。履歴解決CASに渡す前の対応検証であり、本工程はjournal state/claim/予約を変更しない。

期待proofをawait前に固定し、実BaseのreadResultAdoptionで両snapshot原本/scienceと履歴digestを検証する。採用不存在なら新たな採用を作らず拒否する。内部prepareResultAdoptionで現行binding、初回authority/baseline、同一request受領、全remote原本/science、snapshot対応を毎回再検証し、現在のpending journal全rowから元proposalを再構成する。そのdigestと採用履歴のproposalSha256が一致し、request/結果snapshot/digest/receipt revisionが一致することを要求する。採用row自身と旧selectionのdomain digestも再計算する。

現在selectionが採用selection全体と一致し、active draftがnullであることを確認した後、採用履歴を再読して全row一致、binding/journal全row/初回baselineを再照合する。成功は`verified-reserved-update-adoption / revalidation-required`と歴史的採用row、pending rowである。返り値は将来の解決CASが比較すべき証跡であり、再利用可能なfresh権限ではない。外部から渡された採用rowや過去gate結果を信頼するAPIは追加しない。

準備処理内には既存snapshot/対応の完全一致retryがあるが、採用履歴・時刻やjournal状態は更新しない。Base-only採用、応答消失後も同一requestの既存採用から再検証する。後続remote revision、receipt不存在、採用schema/digest/proposal不一致、selection不一致、未終了draft、途中の採用/authority/baseline変更、取消は拒否し、原本・履歴・claim・予約を保持する。remote/各DBは非原子的で、最後の確認後にも変化は起こり得る。DBversionはBase5/journal4のまま。任意same-origin writerへの認証境界ではない。

合成単体試験で厳密schema/digest/対応、不存在、入力固定、selection/draft不整合、再読時変更、hash中取消/baseline変更、後続revision/receipt不存在を検証。実Chromiumで実DBと合成remoteを用い二タブ同一検証、reload、後続revision拒否、採用row/時刻・journal pending・原本保持を検証する。次工程はこの対応検証を履歴解決の完全一致CASへ接続し、解決済み同一request復旧を設計する。claim/予約解除や次編集サイクルは未実装。通常UI未接続、ステージング未検証、本番未反映。

## Stage 2Z-5G-D：採用結果の履歴解決CASと解決済み復旧

親40bb6306のCI48610541214 attempt1（Ubuntu/Windows/PostgreSQL、全明示Chromium、Windows packaging）成功後、更新journal DBv5と`Binding.resolveReservedResult`を追加する。Baseはv5を維持し、通常UI、初回project DB、原本、authority/fence/baselineを変更しない。解決は保存要求の履歴上の完了であり、claim/予約の解除や次サイクルの許可とは分離する。

### 永続形式と元pendingの保持

reserved rowだけを対象に、元rowの`state`を`resolved`へ変更し、`resolution`を追加する。他の全フィールド（provenance全体、createdAt、試行、receiptと初回時刻、snapshot対応と初回時刻、activeProjectId/activeLocalId）を保持する。

`resolution`は厳密な5フィールド：`protocol:1`、`kind:'cloud-update-resolution-development'`、`adoption`（Base採用row全体）、`resolvedAt`（初回解決時刻）、`cacheState:'revalidation-required'`。認証情報やcapabilityを追加しない。元pendingはresolutionだけを除きstateをpendingへ戻した検証用コピーとして完全復元でき、DBへ巻き戻さない。

journalのread/解決CASは、proofと結果snapshot digestに加え、この元pending全体からproposalを再構成し、採用proposalSha256、採用row domain digest、旧selection domain digestを検証する。resolved envelopeそのものをproposalへ入れるとdigestが変わるため使用しない。採用request、予約全row、target snapshot ID/digest/revisionの一致を要求する。resolved履歴の破損や元時刻の改変も拒否する。任意same-origin writerへの認証境界ではない。

`UpdateJournal.resolveResultAdoption({expectedRow,adoption,signal,beforeCommit})`は入力をawait前cloneして検証し、非同期検証後に任意guardを呼び、単一transactionで元pending全row exact CASを行う。同一request・元pending・採用全rowが完全一致するretryだけは初回resolved履歴を返す。stale/別採用は拒否する。低レベルAPI単独では別DB実在、原本や現在remoteの鮮度を保証しない。

### 統合経路と復旧の区別

- **初回解決**：現在bindingとbaselineを読み、内部`verifyResultAdoption`で同一requestのreceipt、全remote原本/science、実Base両snapshot、proposal対応を毎回fresh検証する。journal側のhash完了後、transaction直前guardで実Base採用/selection/終了draft、binding/全journal/baselineを再確認する。CAS後も実Baseと全journal/baselineを再読する。返り値は`resolved-reserved-update-result`、`alreadyResolved:false`。
- **すでにresolved**：新たなpendingを作らず、journal自身が保存済み解決証跡と元pending対応を検証する。現在のauthority/baseline・初回journal・元予約、実Baseの採用row/両snapshot原本/science・selection・終了draftとの一致を前後に確認する。remote RPC、session取得、再送、再採用、receipt追記を行わない。返り値は`resolved-reserved-update-history`、`alreadyResolved:true`。これは最新remoteの検証ではなく、後続revisionが存在しても旧結果をcurrentとは主張しない。

どちらも`cacheState:'revalidation-required'`。外部の過去gate結果やproposalを受け取って検証を省略しない。元原本baselineの再hashはこのorchestratorの保証ではない。解決後のsend/fresh gate/receipt追記/結果対応追記は拒否する。claimReservedの同一proofは履歴再取得だけを許し、元claimは占有し続ける。別requestは同一cloud/origin-localの競合として拒否する。

### 非原子性と中断

| 境界 | 保持・復旧 |
|---|---|
| Base採用済み、journal pending | 同一requestのfresh検証から解決へ。後続remote revision/receipt不一致ならpending維持。 |
| hash/guard/transaction前の取消、別DB変更、stale | resolvedへ変更せず、採用・原本・全履歴を保持。 |
| quota/transaction abort | 元pendingのまま。 |
| commit後の応答消失、取消、別DB変更 | resolvedを保持し、成功を断定しない。次回は解決済み履歴復旧。 |
| 二タブ | journal CASの同一証跡retryは同じ初回履歴。統合検証中の他タブ解決は変更検出で失敗し得るが、再実行は履歴復旧。 |
| 復旧時の原本破損・採用/selection/draft不整合 | 成功履歴を返さず、既存row/原本/claim/予約を保持。 |

remote・Base・project・初回journal・更新journalは非原子的。guard直後や最終読取後の変化を防ぐ分散lockはなく、postcommit検証失敗は解決の取消ではない。DBv1〜v4は同じrequests storeを追加upgradeで保持する。旧固定version接続、blocked接続は拒否する。

合成unitは厳密schema/domain/元pending対応、別proposal、stale、二タブCAS、入力固定、quota、commit後取消、解決後追記/新claim拒否、fresh remote競合、guard時baseline変更、応答消失→network-free復旧を検証する。実Chromiumは実DB＋合成remoteでquota、後続revision拒否、応答消失/reload/二タブ復旧、v4結果対応を含むupgradeと二タブ初回CAS、全原本・初回履歴保持を検証する。全非browser回帰でLocal onlyと既存公開リンク等の互換性を確認する。

残工程は解決証跡に基づくclaim/予約の安全な終了管理と次編集サイクルの世代・履歴設計。現在はBaseのproject unique採用と元draft head/予約を保持して新編集を拒否する。実Supabaseステージング未検証、通常UI未接続、本番未反映。

## Stage 2Z-5H-A：終了管理に先立つ解決済み結果のfresh照合

親9fc48285のCI48623306307 attempt1（全3ジョブ、明示Chromium、Windows packaging）成功後、`Binding.verifyResolvedResultForClosure`を追加した。5G-Dのnetwork-free履歴復旧だけでは、終了処理時点のcloud結果と対応しないため、別の明示的な検証入口を設ける。

期待proofをawait前cloneし、journal readでresolvedと同じproofを要求する。pendingなら解決を暗黙実行せず拒否する。初回baselineを保持し、内部resolveReservedResultの解決済み経路で現行authority/初回履歴/予約/採用/両snapshot原本science/現在selection/終了draftを検証する。保持receiptと同一request・予約payloadによるrecoverReceipt再照会を厳密一致させる。その後、実Base.revalidateを採用結果のsnapshot IDで実行し、保存snapshotと現在remoteの7フィールド、全原本SHA/bytes、scientific roundtripを検証する。結果metadataもsnapshot/project/revision/digest/state全体で一致を要求する。最後に履歴復旧を再実行し全row、呼出しを跨ぐbaselineの不変性を照合する。

出力は`verified-resolved-update-for-closure / revalidation-required`と元resolved row・観測metadata。claim/予約解除、終了markerの永続化、次編集・送信、原本削除を行わない。過去の出力を解除権限として使わない。Base5/journal5維持。内側のclaimReservedは存在する同一proofの履歴取得であり、rowを変更しない。Base側に設定済みの単体/合計サイズ上限（既定各256MiB）が適用される。

receipt不在/不一致、後続remote revision、同revision内容変更、原本破損、通信断/取消、途中の各DB変化は拒否し、元resolved・採用・原本・claim・予約を保持する。別端末が進めた後続revisionを旧receiptの結果と混同しない。remote/各DBは非原子的で、最後の確認後にも変更され得る。初回baselineの原本再hashを保証するものではない。出力は永続fresh保証でも分散lockでもない。

合成unitは入力固定、pending拒否、厳密receipt/metadata、取消・通信断・照合中baseline変化、履歴保持を検証。実Chromiumは実Base/project/journalと合成remoteで二タブ、後続revision・同サイズremote原本破損拒否、reload再検証、元原本/全履歴保持を検証する。次はこの検証を内部実行する終了orchestratorと、解除前後の永続証跡・複数DB中断復旧、次編集サイクルの世代管理。現時点で解除/次サイクルは未実装。ステージング未検証、通常UI未接続、本番未反映。

## Stage 2Z-5H-B：終了準備証跡の永続化と同一要求の復旧

親b641a504のCI48634309773 attempt1（Ubuntu/Windows/PostgreSQL、明示Chromium、Windows packaging）全成功後、更新journalをv6へ進め、`recordClosureIntent`と統合`Binding.recordResolvedClosure`を追加する。今回は終了準備を永続化する。claim/予約解除、次編集サイクルはまだ行わない。Base v5と初回authority/fence/baselineは変更しない。

### 永続形式・完全一致CAS

resolved reserved rowへ厳密な`closureIntent`を一度だけ追加する。元resolved全フィールド、元pending、試行、receipt、結果snapshot対応、採用/解決時刻、activeProjectId/activeLocalIdを保持する。

| フィールド | 内容 |
|---|---|
| protocol / kind | 1 / cloud-update-closure-intent-development |
| requestId / projectId / localId | 元requestとcloud/origin-local identity |
| adoptionSha256 | resolution内の採用digestと完全一致 |
| resolvedSha256 | closureIntentを除く元resolved全rowのcloud-update-resolved-history-v1 domain digest |
| recordedAt | 初回記録時刻 |
| cacheState | revalidation-required |
| closureSha256 | このフィールドを除く証跡のcloud-update-closure-intent-v1 domain digest |

`recordClosureIntent({expectedRow,signal,beforeCommit})`はawait前にexpectedRowをcloneし、元pendingからのproposal・採用・解決・snapshot対応を検証する。hash後の任意guardを経て、一つのrequests transaction内で元resolved全row exact CASと証跡追加を行う。同じ元resolvedによるretryは最初の証跡・時刻を返す。別rowはstale拒否する。すでに証跡付きのrowを新規expectedRowとして追加し直さない。readでも厳密schema/全digestを検証する。元pendingの復元ではresolutionとclosureIntentを除きstateだけを戻すため、採用proposalの元journalは変わらない。

低レベルAPIは別DB実在・現在remote・authorityを認証しない。digestは同一origin任意writerへの認証境界ではなく、終了準備証跡単独は解除権限でも鮮度保証でもない。v1〜v5のrequests全履歴を保持してupgradeし、旧固定version再接続/blockedはfail-closedとする。

### 統合経路と非原子的な中断

`Binding.recordResolvedClosure`は外部の過去gate出力を受け取らない。期待proofをawait前固定し、すでにresolved・同じproofであることを要求する。初回は内部`verifyResolvedResultForClosure`により現行authority/baseline、初回履歴、実Base両snapshotの原本/science、採用selection/終了draft、同一requestの厳密receipt、現在remoteの採用結果を再検証する。journal側のhash完了後、CAS直前guardで歴史復旧を再実行し、実Baseと全journal/baselineを照合する。CAS後も歴史復旧と全row/baselineを再照合する。

記録済みならネットワークなしの歴史復旧へ進む。実Base両原本/science、採用/selection/終了draft、現行authority、初回履歴、予約、全journal/baselineを再検証する。初回は`recorded-resolved-update-closure-intent`、復旧は`recovered-resolved-update-closure-intent`を返し、alreadyRecordedで区別する。両方ともrevalidation-requiredである。復旧は後続remoteを照会せず、旧receipt結果が現在も最新とは主張しない。

| 中断状態 | 動作 |
|---|---|
| resolvedのみ、証跡なし | 内部fresh検証から同じrequestを継続。後続revision・原本破損・receipt不一致なら記録しない。 |
| quota/取消/stale/guard不一致でcommit前停止 | 元resolvedと全原本/採用/claim/予約を保持。 |
| 証跡commit後に応答消失/取消/別DB変化 | 証跡を未確定保持し成功を断定しない。retryは元証跡の歴史復旧。 |
| 二タブ同じ元resolvedの低レベルCAS | 同じ初回証跡を返す。統合fresh検証中の他タブ更新は変更拒否となり得る。 |
| 復旧時に原本/採用/selection/draftが不整合 | 成功を返さず、原本・全履歴・占有を保持。 |

remote、Base、project、初回journal、更新journalは単一transactionにできない。最後のremote観測後の更新を防ぐlockはなく、commit後失敗は証跡取消ではない。今後の解除工程では、これを歴史的な開始証跡として使い、Base側の永続終了対応→journal claim終了の順序と各途中状態を設計する必要がある。過去証跡から現在cache/edit/send権限を作らず、元予約/旧draft/原本/全履歴を保持したままactive占有と履歴を分離する。現在のproject unique採用、旧draft head/予約は維持し新編集を拒否する。

合成unitはschema/domain/元row保持、入力固定、stale、二タブCAS、quota、commit後取消、hash後baseline変化、記録後baseline変化、応答消失とnetwork-free復旧を検証。実Chromiumは実DBで後続revision/同サイズremote原本破損、quota、応答消失/reload/二タブ復旧、復旧時local原本破損、v1〜v5 upgrade・旧版/blocked拒否、v5 resolved履歴を使う二タブCAS、元原本/初回全履歴保持を検証する。実ステージング未検証、通常UI未接続、本番未反映を維持する。

## Stage 2Z-5H-C：Base終了対応の準備と後続commit順序

親89586b0aのCI48646452052 attempt1で全3ジョブ・明示Chromium・Windows packaging成功を確認して、`Binding.prepareBaseClosure`を追加する。記録済み終了intentと実Base採用の対応を固定する、開発専用のメモリ内準備である。Base5/journal6を維持し、新しい永続終了markerや解除はまだ実装しない。

期待proofをawait前cloneし、同一proofのresolved journalとclosureIntentの存在を最初に要求する。不存在からintentを自動作成しない。内部verifyResolvedResultForClosureを毎回実行し、実Base両snapshotの原本/science、採用/current selection/終了draft、現行authority/初回履歴/予約、同一request受領と現在remote結果を再検証する。記録済みintentのnetwork-free復旧だけではこの準備を成功させない。

proposalはprotocol、kind=`cloud-base-closure-proposal-development`、requestId、projectId、origin、expectedJournal（intent付きresolved全row）、expectedAdoption（実Baseとの一致を検証済みの採用全row）の7フィールド。cloud-base-closure-proposal-v1 domainでSHA-256を計算する。hash後にも歴史復旧で実Base原本/採用/selection/終了draftと全journalを再照合し、呼出しを跨ぐ初回baselineの不変性を確認する。返り値はprepared-cloud-base-closure/revalidation-requiredとproposal/proposalSha256であり、永続的な鮮度や解除権限ではない。

### 次の永続化で必要な順序（未実装）

1. 同じrequestの記録済みintentを必要とし、上記fresh準備を内部で実行する。外部の過去proposalを受け取って検証を省略しない。
2. Base内の単一transactionで元採用・現在selection・旧draft/予約の完全一致CASとimmutable終了対応のaddを行う。元採用/旧draft/予約/原本は削除せず、履歴とactive占有の扱いを分離する。journalは別DBなのでこのtransactionに含まれない。
3. Base終了対応を再読して原本/scienceと対応を検証する。ここで停止した状態は「Base終了対応済み、journal占有中」として保持し、同じrequestから復旧する。
4. journal側の元intent付きresolved全row CASで、Base終了対応を結ぶ証跡とclaim終了を一緒に記録する。Base成功出力だけで終了しない。新規claimはその証跡の検証と排他設計が揃うまで拒否する。
5. 次編集サイクルは別途fresh base照合と世代CASを行う。旧closure/receiptを新しい編集・送信許可へ転用しない。

Baseのproject unique採用・旧draft head/予約に依存する現在のread/assert関数は、この後続工程で歴史読取とactive状態を明確に分ける必要がある。今回その制約を迂回せず、claim/予約は占有維持する。原本の複数回検証による転送/メモリ上限の全呼出最適化は未実施である。

取消、通信断、後続remote revision、原本破損、hash中baseline/採用変化ではproposalを成功として返さず、全履歴・原本・占有を保持する。remote/各DBは非原子的で、最終確認直後の更新を防ぐ分散lockはない。後続commit後の失敗も元証跡を取り消す根拠にはならない。実ステージング未検証、通常UI未接続、本番未反映。

合成unitはproposal digest・全row対応、入力固定、intent不存在（新規作成なし）、receipt不在、offline、hash中取消/baseline/実Base採用変化、履歴保持を検証する。実Chromiumでは実DBと合成remoteによる二タブ一致、後続revision、同サイズremote原本破損、reload再検証、元原本・初回履歴・採用・journal保持を検証する。

## Stage 2Z-5H-D：Base終了対応のimmutable保存

親901c6449のCI48657288508 attempt1でUbuntu/Windows/PostgreSQL・明示Chromium・Windows packagingの成功を確認して実装する。Base DBをv6へ追加upgradeし、`resultClosures`（keyPath=id=request ID、unique byProject）を追加する。journalはv6のまま。旧snapshot、selection、draft、予約、採用は変更・削除しない。

`Base.recordResultClosure`はexpectedAdoptionをawait前にcloneし、厳密な採用構造と元/結果snapshotの全原本・科学的内容を検証する。採用結果snapshotのremote再照合後、元採用・current selection・旧draft head・元予約の全rowと結果snapshot metadataをCASし、8 store単一transactionで終了対応をaddする。終了対応は厳密な10フィールド（id、projectId、protocol、kind、adoptionSha256、closureIntentSha256、proposalSha256、recordedAt、cacheState、closureSha256）。kindはcloud-base-result-closure-development、cacheStateはrevalidation-required、最後のdigestはそれ以外の全fieldにcloud-base-result-closure-v1 domainを使う。同じrequest/同じhash対応のretryは最初のrow・時刻を保持し、異なる対応は拒否する。commit後にもremote/実原本・採用・終了rowを再検証する。

`Base.readResultClosure(projectId)`はネットワークなしでschema・終了digest・採用digestとの一致・実採用・元/結果両snapshotの原本/scienceを検証する。終了markerの存在だけで現在remoteの鮮度を保証しない。低レベルAPIのintent/proposal hashは歴史的参照であり、journal実在やauthority認証を保証しない。

`Binding.recordBaseClosure`は外部の過去proposalを受け取らず、内部prepareBaseClosureを毎回実行する。既存intent付きresolved journal・同一request受領・現在remote結果・実Base/authority/初回履歴を再検証した後、Baseへのhash対応を作る。Baseのhashとremote検証後、beforeCommit guardで現行binding・全journal row・初回baseline・実採用/selection/終了draft/原本を再確認する。commit後もguard、Base終了row再読一致、guardを行う。出力はrecorded-reserved-base-closure/revalidation-requiredであり、解除・編集・送信権限ではない。

| 中断状態 | 保持と復旧 |
|---|---|
| intentあり、Base終了なし | 同じrequestでfresh準備・CASを再実行。quotaはBase transactionをrollback。 |
| Base終了あり、journal占有中 | 元終了row・時刻・全履歴/原本を保持。同じrequestで再検証しexact retry。 |
| commit後の取消、通信断、後続revision、原本破損 | 終了rowを削除しない。呼出しは失敗し、占有も保持。後続revisionを旧receipt結果とは扱わない。 |

今回の終了対応は履歴の追加だけで、Baseの予約/旧draft headとproject unique採用、journalのactive claimを保持する。次編集も引き続き拒否する。履歴とactive占有の分離、終了対応を結ぶjournal claim終了CAS、次サイクル世代管理は後続工程であり、今回のmarkerを単独で解除根拠にしない。Baseだけ保存済みの状態は正常な中断状態として残せる。

remote・Base・project・初回/更新journalは単一transactionではない。guard直後の別DB/remote変化を排除する分散lockはなく、postcommit失敗は証跡取消ではない。同一origin任意writerによる同サイズBlob差し替えはmetadata CASを通り得るが、commit後/read時のhash検証で拒否する。転送・メモリの全呼出最適化は未実施。通常UI/Local only/公開リンク経路/初回fence・baselineは変更せず、独立ステージング未検証、本番未反映。

合成unitで入力固定、元row完全一致、同一request retry/二タブ、stale/異なる対応、quota、hash後guard、commit後取消・remote進行・同サイズ原本破損、digest改変と元履歴保持を検証する。実Chromiumでv1–v5追加upgrade・blocked/旧固定version拒否、実Base/project/journalの終了対応、二タブretry、応答消失/reload、quota、後続revision/原本破損拒否と原本/履歴/占有保持を検証する。

本工程のローカル検証は全非browser127/127、対象Base/journal unit、実Chromium Base/journal（PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/tmp/chromium）、syntax/diffレビューが合格。追加unitの変数名重複とstale fixtureの構造不整合は開発中に修正し、既存assertの削除・緩和やtimeout変更は行っていない。新commitのUbuntu/Windows/PostgreSQL・明示browser/packagingはGitHub CIで別途確認する。

## Stage 2Z-5H-E：終了対応の実在・journal対応検証

親f4957bc9のCI48668527410 attempt1で全3ジョブ・明示Chromium・Windows packaging成功を確認して、`Base.validateClosureRecord`と`Binding.verifyBaseClosure`を追加する。Base6/journal6を維持する。前者は厳密10fieldの構造clone validatorであり、原本・digest・権限を保証するAPIではない。

verifyBaseClosureは期待proofをawait前固定し、現行初回baselineを保持する。実Base.readResultClosureの存在と厳密な返却envelopeを最初に要求する。不在からmarkerを作らず、内部prepareBaseClosureで同一request receipt・現在remote結果・実Base原本/science・採用selection/終了draft・authority/初回履歴・intent付きresolved全rowをfresh再検証する。終了rowのrequest/project/adoption/intent/proposal hashを、この内部準備から再構成した対応と完全一致させる。終了rowのcloud-base-result-closure-v1 digestも独立再計算する。有効なdigestでも別proposalを指す証跡は拒否する。

hash後に実Base終了rowを再読し、元rowとの完全一致を要求する。その後歴史復旧で実Base両原本/science・採用・selection・終了draft・現在authority/初回履歴を検証し、全journal rowと初回baselineを再照合する。返り値はverified-reserved-base-closure/revalidation-required、closure、row。過去の検証出力を入力にしてfresh照合を省略しない。別DB/remoteは非原子的であり、最終観測直後の変化を防ぐlockではない。

この工程はclaim終了CASに先立つ対応validatorである。journalのactiveProjectId/activeLocalIdを除くと既存pending/resolved/intentのdigest再構成が変わるため、元占有fieldを歴史として復元できる形式と、終了後の同一request復旧を後続CASで設計する。現時点ではclaim/予約を解除せず、Base終了marker・旧draft・採用・全原本履歴を保持する。次編集サイクル、通常UI、本番は未有効化、独立ステージング未検証。

合成unitで厳密schema/digest、別proposal、入力固定、不存在、再読変化、hash中取消/baseline変化、journal不変を検証する。実Chromiumでは実Base/project/journalと合成remoteを使い、不在時非作成、二タブ、後続revision、同サイズremote原本破損、reload、終了証跡/元履歴保持を確認する。

## Stage 2Z-5H-F：journal占有終了の厳密な準備形式

親a91b4466のCI48677383562 attempt1で全3ジョブ・全明示Chromium・Windows packaging成功を確認して、Journal/Binding.prepareClaimTerminationを追加する。Base6/journal6を維持し、DBへの終了書込みやclaim解除はまだ行わない。

journal側は元intent付きresolved全rowと厳密Base closureをawait前cloneする。既存の要求/proof/試行/receipt/結果snapshot/採用/intentのschemaとdomain digestを全て検証し、元rowからBase closure proposalを再構成する。request/project/adoption/intent/proposal一致とclosure自身のdigestを要求する。任意の有効hashだけでは受け入れない。

準備形式はprotocol、kind=cloud-update-claim-termination-development、requestId、originalClaims（元activeProjectId/activeLocalId）、baseClosure全row、expectedJournalSha256（cloud-update-occupied-history-v1）、cacheState=revalidation-required。この全体をcloud-update-claim-termination-v1でhashする。最後に実journal readで元全rowとの一致を確認する。結果はprepared-update-claim-termination/revalidation-required、termination、terminationSha256。元占有IDはdraft ID/generationから合成せず、そのまま保持する。この低レベル検証は別DB実在・authority・remote鮮度を証明しない。

Bindingは内部verifyBaseClosureを毎回実行して現在remote/受領/実Base原本science/authority履歴を検証し、journal準備後に実Base終了row、歴史復旧による実Base/全journal、初回baselineを再照合する。過去gate出力を入力してfresh検証を省略しない。各DB/remote間は非原子的であり、準備後に変化し得る。終了CASはこの出力だけを権限として実行してはならない。

後続CASでは元intent付きresolved全rowをexpectedとし、終了証跡を保持してactive fieldを除去する場合もoriginalClaimsから元occupied rowを厳密再構成する。pending/resolved/intent/proposal digestはその元rowへ固定する。catalog/read/claimReservedの歴史とactive排他の分離、終了後同一request復旧、他のrequestの新規claim条件を同時に実装・検証するまで解除APIを公開しない。今回は準備だけで全履歴・原本・占有を保持し、新編集/通常UI/本番有効化なし、独立ステージング未検証。

合成unitで全domainとoriginalClaims、入力固定、schema/別proposal/異なるclosure/不存在intent/stale journal/取消、占有保持、統合後baseline変化を検証する。実Chromiumで実DBの二タブ一致/reload/元row保持と、内部fresh統合・後続remote revision拒否を検証する。

## Stage 2Z-5H-G：journal claim終了と同一requestの中断復旧

親4fd2e3c9のCI48686322043 attempt1でUbuntu/Windows/PostgreSQL・全明示Chromium・Windows packaging成功を確認して実装する。journal v7、Base v6。`Journal.terminateClaim`は元占有IDと全履歴を復元可能な終了証跡へ保持し、単一transactionのexact CASでactive fieldを除く。厳密schema・domainとcatalog/歴史retryの扱いは[Stage 2Z2](CLOUD_FIRST_STAGE2Z2.md)を参照。

`Binding.terminateReservedClaim`は期待proofをawait前固定し、同一proofのintent付きresolved rowを要求する。未終了の場合は内部`verifyBaseClosure`で同じrequestのreceipt、現在remote結果、実Baseの両原本/science、採用selection/終了draft、初回authority/履歴と全journalを毎回検証する。過去のgate/preparationを入力にして省略できない。journalの全hash計算後のbeforeCommit guardで実Base終了row、歴史復旧による実Base/全journal、初回baselineを再照合してからCASする。返却rowから元occupied rowが完全復元されること、元占有IDとBase終了rowの一致を確認し、commit後にも実Base/全journal/baselineを再読する。

最初から終了済みならネットワークを使わず、journal readの全履歴・終了digest検証、実Base終了row/両原本/science/採用selection/終了draft、現行authority・初回履歴・元予約、全journal/baselineを検証する。返り値は初回`terminated-reserved-update-claim`、復旧`terminated-reserved-update-history`、`alreadyTerminated`、rowであり、いずれも`revalidation-required`。復旧は後続remoteを照会せず、旧保存結果を現在のremoteとして扱わない。終了済みrowをfresh closure準備へ渡す経路は`CLOUD_BINDING_CLAIM_TERMINATED`で拒否する。

| 中断状態 | 保持と復旧 |
|---|---|
| Base終了済み、journal未終了 | 元占有/全履歴を保持し、同一requestをfresh再検証して終了CAS。 |
| hash後guard失敗、CAS stale、quota abort | journalのactive fieldと元rowを保持。Base証跡を削除しない。 |
| journal終了commit後の取消・応答消失・baseline変化 | 終了証跡を保持し、activeを復活させない。同じrequestの歴史復旧へ。 |
| 終了済みでlocal原本・採用・終了対応が不整合 | 復旧を拒否し、全履歴を保持。新claim/edit/sendは許可しない。 |
| 終了後にremoteが進行 | 歴史復旧に鮮度の意味を与えない。次編集/保存には独立したfresh base検証が必要。 |

remote、Base、project、初回/更新journalは非原子的である。guard直後の別DB/remote変更を防ぐ分散lockはなく、postcommit確認失敗は終了取消ではない。Baseの予約・旧draft head・project unique採用/closureはこの工程で解除しない。別requestの新claimも次サイクル未実装として拒否し続ける。終了履歴をfresh base/edit/send権限とせず、原本・全履歴・初回fence/baselineを保持する。

合成unitでは全domain/元row復元、厳密schemaと時刻改変、入力固定、二タブCAS、stale、quota、hash中取消、hash後baseline guard、commit後取消/baseline変化、応答消失とnetwork-free復旧、終了後追記拒否と次claim拒否を検証する。実Chromiumではv1–v6 upgrade/blocked/旧版拒否、実v6 intent付きresolvedの二タブ終了CAS、実Base/project/journalを使ったquota/応答消失/reload/二タブ歴史復旧、後続revisionと同サイズ原本破損拒否、原本/初回履歴/予約の完全保持を検証する。

残工程はBase予約の終了対応と世代を持つ次サイクルであり、通常UIは未接続。独立ステージング未検証、本番未反映。今回の合成試験を実研究データの複数PC通常編集の完成とは扱わない。

## Stage 2Z-5H-H：Base保存予約の終了と歴史読取の分離

親b74872a7のCI48692331686 attempt1についてUbuntu/Windows/PostgreSQL、全明示Chromium、Windows packagingの成功を確認して着手した。BaseはDBv7、更新journalはDBv7のまま。`reservationTerminations`（request ID key、unique byProject）を追加し、元のsaveReservations row、draft head/history、selection、採用/closure、snapshot原本を一切変更・削除しない。

`Base.terminateSaveReservation`は期待adoption/closureをawait前に固定する。実Baseの採用・元予約・両snapshot原本/SHA/bytes/科学的roundtripと結果remoteを再検証し、hash後のbeforeCommit guardを経て、9 store単一transactionでadoption、closure、current selection、旧draft、予約全row、結果metadataをexact CASする。immutable終了rowだけをaddする。終了rowは厳密10field（id、projectId、protocol、kind、closure全row、reservationSha256、terminalJournalSha256、terminatedAt、cacheState、terminationSha256）。予約全rowはcloud-base-reservation-history-v1、journal終了解決全rowはcloud-base-terminal-journal-v1、終了rowの時刻を含む全field（terminationSha256自身を除く）はcloud-base-reservation-termination-v1で束縛する。同じ対応のretryは初回row/時刻を返し、異なるjournal digestは拒否する。低レベルAPIのjournal hashは歴史参照であり、journalの実在・正当性や現行authorityを認証しない。

`Binding.terminateReservedReservation`は同一proofの終了済みjournalを最初から要求する。pending/resolvedだけの要求を暗黙に終了しない。内側歴史復旧もrequireTerminatedで固定し、最初の読取後に占有中rowへ戻っても再終了・ネットワーク照会を行わず拒否する。現行authority/baseline、初回journal、実Baseの原本/science・採用selection・終了draft・元予約・Base closureと更新journal全rowを歴史復旧で検証する。初回は同一request/予約payloadのreceiptを再照会し、採用結果snapshotをremoteまでfresh照合してからBase終了APIを呼ぶ。Baseのhash後guardと記録後の再読でも、別DBの全row/baselineと実Base履歴を照合する。過去gate出力を入力しない。保存済み終了rowは、journal全row digest・予約digest・closure全対応・終了digestを独立検証する。常にrevalidation-requiredであり、新編集・新規claim・送信権限を与えない。

終了済みならネットワークを使わず、実Base/両原本/science、現行authorityと全journal/初回履歴、および終了rowの対応を再検証する。初回は`terminated-reserved-reservation`、復旧は`terminated-reserved-reservation-history`を返す。読取は次のように分離する。

| API | 意味 |
| --- | --- |
| readSaveReservation | 従来通り元のimmutable予約を返す歴史読取。provenance/中断復旧の契約を維持する。 |
| readReservationTermination | 終了rowの構造/domain、実closure/adoption、元予約、両原本/scienceをoffline検証する。 |
| readActiveSaveReservation | 終了rowがない間は元予約、検証済み終了rowがある場合はnull。破損は例外。nullは編集/送信許可ではない。 |

remote、project、初回/更新journal、Baseは非原子的である。journal終了済み・Base予約未終了は正常な中断状態で、同一requestで継続する。quotaはBase transactionをrollbackし元の予約を保持する。Base commit後の取消・応答消失・remote進行・原本破損は終了取消ではなく、終了rowを保持する。復旧は現在remoteの鮮度を主張しない。guard直後の別DB変化を防ぐ分散lockはない。

この工程ではactive予約の読取上の終了を実装した。既存予約のunique index、project unique採用/closure、旧draft headの物理的占有は維持する。次サイクルに必要な歴史のrequest別参照、active pointer、draft/selection世代CAS、unique indexの移行はまだ実装していない。終了marker単独でその制約を迂回しない。

合成unitは厳密schema/domain/時刻、入力固定、stale、二タブCAS、quota、hash中取消、hash後guard、commit後取消/remote進行/同サイズ原本破損、別DB baseline/journal変化、receipt不在、終了row再読変化、有効digestの別journal対応拒否、応答消失/network-free復旧を検証する。実ChromiumはBase v1–v6追加upgrade/blocked/旧固定version拒否、実v6 closure/採用/予約からの二タブ終了、quota、応答消失/reload、後続revision/同サイズ原本破損拒否、歴史/原本/初回baseline保持を検証する。既存Local only/公開リンクを含む非browser回帰と既存browser試験も維持する。独立Supabaseステージング未検証、通常UI未接続、本番未反映。

ローカル検証結果：全非browser 127/127、最終Base/journal対象unit、実Chromium Base/journal regression、syntax/diffレビュー合格。レビューで追加した途中rollbackのrequireTerminated guardは対象unitで再検証した。開発中に追加fixtureの挿入位置と変数名重複を修正し、assert削除/緩和・skip・timeout変更は行っていない。新HEADのCI結果はPR説明・引継ぎで別途記録し、親HEADの合格を代用しない。

## Stage 2Z-6A：要求IDによる独立した履歴読取

親941b386のCI48694902066でUbuntu/Windows/PostgreSQL、明示Chromium、Windows packagingの成功を確認した。Base/journal DBv7を維持し、Base.readRequestHistory(projectId, requestId, {signal})を追加した。

従来のproject単位の読取はcurrent selection/旧draft headと結び付いており、将来の編集世代へ進むと過去の保存復旧に使えなくなる。新APIはsaveReservations/resultAdoptions/resultClosures/reservationTerminationsをrequest IDで参照し、直接対応するdraftHistory/selectionHistoryと元・結果snapshotを7 storeの単一readonly transactionで取得する。current headやproject unique indexによる先頭行を使わない。元予約が存在しないのに後段の証跡がある場合、別projectの要求、直接参照する履歴の欠落・不一致を拒否する。要求全体が存在しない場合だけnullを返す。

構造、予約payload/draft/documentのdigest、採用/closure/終了digestと直接参照するselection/draftの完全一致、元・結果双方の原本SHA/bytes・scientific roundtripを検証する。非同期検証後に同じ要求を再読し、全参照rowとsnapshot metadataの一致を要求する。同サイズBlobの差し替えはmetadata比較だけではわからないため、再読した原本も検証する。検証中の履歴追加は成功に混ぜずCLOUD_REQUEST_HISTORY_CHANGEDとして同じrequestの再読へ戻す。

出力はverified-cloud-request-history/revalidation-requiredと、detachedなreservation/adoption/closure/termination（未到達の段階はnull）。ネットワーク、別DBのjournal、現行authority、active状態を検証するAPIではない。current headが欠けていても検証済みの歴史は読めるが、編集/送信/次サイクルを許可しない。保存済みdigestの正しさは任意same-origin writerへの認証でもない。直接参照していない全過去世代の監査はしない。読み取り中の原子性は最初と最後の各DB transaction内に限られ、その後の改変やremote進行を止めるlockではない。

回帰は要求不存在/別project、保存予約のみ、完了履歴、直接参照欠落、呼出後の戻り値変更、hash中の履歴変化、取消、元/結果原本破損、再読時の同サイズBlob差し替え、current head非依存、readonly/no-networkを対象とする。実Chromiumで実Base/project/journalから作成した終了履歴の二タブ読取、reload、head非依存、原本破損拒否と全既存履歴保持を検証する。次はこのrequest別読取に基づくactive pointer/世代管理、unique制約移行と通常UIへの統合である。

ローカル検証結果：全非browser 127/127、対象Base unit、実Chromium journal regression（/tmp/chromium）、syntax/diffレビュー合格。通常UIへの接続・次編集サイクル・本番反映は未実施。新HEADのCIは別途確認する。

### 2Z-6A CI：main統合時の既存SQL構文エラー

HEAD 85e240d4のCI48708107121 attempt1はPostgreSQL成功、Ubuntu/Windowsは128/129で失敗した。失敗は両OSともtests/ai_connector_readonly_db_regression.mjs。CI checkoutはHEAD単体でなく、main 3358b440（PR #293、2026-12-11 02:10:15 UTCにmerge済み）との合成commit 581102b8だった。PRメタデータのbase_shaは旧ed327edbを返したため、実際のmain refとcheckout log/合成commitの両parentを確認して由来を特定した。以後コミット反映前はPRメタデータに加えmain refも確認する。

supabase/migrations/20261204_ai_connector_readonly.sqlのai_connector_projects_ro関数で、開始/終了のdollar quoteが単一$になっていた。実main由来のSQL・試験を隔離領域へ取得し、PGliteのsyntax error at or near "$"（42601、position 1607）を再現。修正は該当2か所を$$へ戻すだけで、認証、公開範囲、SQL本体、assert、timeoutは変更しない。このPRの開発ブランチへ同ファイルの修正版を保持し、mainへの直接変更やSQLの本番適用は行わない。修正後に元のDB回帰（認証・scope・失効・再適用時の既存row不変）が合格した。同一CI不具合の修正コミットは今回が1回目（以前の5E browser fixture不具合とは別）。

修正後検証：合成commit 581102b8の全478 blobとローカル隔離checkoutを照合し、差分が上記SQL2か所のみであることを確認。CIと同じmain統合状態の全非browser/hosted AI MCP試験129/129合格。Stage 6A自体の実Chromium journal試験・Web buildも合格済み。修正コミットの全CIは別途確認する。

修正SQLがbranch/main双方で新規追加扱いとなりGitHubがadd/add競合を検出したため、main 3358b440をこの開発ブランチへ取り込む。内容は上記検証済み合成treeにSQL2か所の修正と本記録だけを加えたものとする。mainへのpush/PR mergeは行わず、先行コミットの履歴を保つ2-parent merge commitをexpected HEADで追加する。以後ローカルとCIの全非browser inventoryは129件で一致する。

## Stage 2Z-6B：保存要求の参照レコードとDB v8移行

親0e3c5db75f85259b32d2e68da82aad5f392b96b1のCI48709538448 attempt1でUbuntu/Windows/PostgreSQL・全明示Chromium・Windows packaging成功を確認して着手した。Base DBをv8へ進め、`requestHeads`（projectId key）を追加する。更新journalはv7、既存project DBと初回authority/fence/baselineは変更しない。

これまでproject unique indexの先頭行を現在の要求として扱っていた。今後、同一projectの複数のimmutable要求履歴を保持できるようにするため、saveReservations/resultAdoptions/resultClosures/reservationTerminationsのbyProjectを非unique indexへ置換し、現在参照する要求を独立させる。request IDの主キー、saveReservations.byDraftのunique制約、draft/selectionの世代制約は維持する。予約・採用・closure・終了rowとそのdomain digestを変更しない。

`requestHeads`の厳密な3fieldはprojectId、requestId、selectionGeneration。selectionGenerationは予約が固定したbaseSelection.generationと完全一致し、draft.generationや初回frozenStorageRevisionとは別物である。参照を単独作成・変更・削除する公開APIはない。新規reserveDraftSaveは全既存CAS/remote原本science検証を通した後、10 storeの単一transactionでimmutable予約addとrequestHeads.addを行う。どちらかのquota/競合は両方をrollbackする。commit後取消・応答消失でも両方を保持し、同一requestのretryは初回予約と参照を維持する。

project単位の読取/更新は、4種類の要求履歴とrequestHeadsを同じtransactionで読み、構造・scope・対応・参照を検査する。参照したrequest IDで予約をgetし、対応するcatalogと完全一致させる。参照の欠落・余分なfield・異なるID/selection世代・孤立参照はCLOUD_REQUEST_HEAD_CORRUPT。参照を履歴から自動修復しない。下流証跡のみ存在する場合も拒否する。Stage6AのreadRequestHistoryは引き続きcurrent referenceに依存せず、原本/科学的内容/domainを検証して同じ要求を読める。

**この変更で次サイクルの編集権限を付与しない。** 物理unique制約を緩めても、現在のプロトコルは同一projectに複数の要求がある状態をCLOUD_REQUEST_CATALOG_CORRUPTで拒否する。新要求の二タブ競合は同一transactionの存在確認とrequestHeads primary keyで排他する。次サイクルの安全な世代遷移を実装するまで、既存draft head、新規claimのNEXT_CYCLE_REQUIRED、およびこのcatalog制約を維持する。予約終了後もrequestHeadsは最後の要求を保持する。active予約は検証済み終了証跡に基づいてnullになるが、参照やnull自体はfresh edit/send権限ではない。

### 移行と停止復旧

v1–v7からv8へのversionchange transactionは、欠けた旧storeを作成し、4つのindex置換とrequestHeads作成を同じtransactionで行う。全projectの要求catalogを構造検証し、既存予約から参照をaddする。原本、予約や終了履歴は再保存しない。構造不整合・孤立した証跡・複数予約・quotaではschema/index/参照を全てrollbackし、旧versionと全row/Blobを保持する。blockedはfail-closedとし、旧接続が閉じた後に同じDBのopenを再試行する。旧固定versionでの再接続はVersionErrorとなる。

upgrade callback内では非同期hash/原本検証を行わない。移行は構造上の対応を保存するだけで、domainや原本の検証・別DB journalの実在・remote鮮度を承認しない。移行後の既存読取APIが引き続きdigest/原本/scienceを検証する。open後の呼出取消は完了済みschema移行の取消ではない。全catalogの移行時読取とproject内履歴読取の容量/性能上限は未測定であり、通常UIを有効化する根拠にはしない。

合成unitは参照の欠落/改変/孤立、余分な要求、歴史の独立読取、二タブCAS、quotaで予約と参照が共に不在、commit後応答消失時の両方保持を検証する。実Chromiumはv1–v7 upgrade/blocked/旧版拒否、実v7完了履歴の移行、破損/孤立証跡/複数要求/参照add時quotaで旧schemaと原本byteが保持されること、indexの属性、参照作成時quotaで予約addもrollbackすること、reload/二タブを検証する。次は終了済みrequest別歴史と次世代のselection/draftを結ぶCAS、およびjournalの次claim条件である。

### サーバー反映との区別

2026-12-11のユーザー明示依頼により、MSI_Data_Share（pxlrlhtcvwkqnlryencs）へ既存cloud_private_v1.sqlをmigration 20261211043753として適用済み。3つの空のRLS table、非公開cloud-originals-v1 bucket、7 RPC/2 helper/6 storage policyを追加した。未認証RPC・table読取の拒否、既存bucket/policy定義と件数の不変を確認した。既存研究データの移行・変更・削除は行っていない。これはサーバー基盤の反映であり、Stage6Bは開発用IndexedDBのみの変更でSupabase追加操作はない。通常UI接続、繰り返し編集/保存の完成、実環境での認証付き通し操作、独立ステージング検証は未完了。詳細な反映記録と最新HEAD CIはPR #295に記載する。

Stage6Bローカル結果：全非browser/hosted AI MCP 129/129、対象Base unit、実Chromium Base・更新journal regression、syntax/diffレビュー合格。追加移行fixtureでDOMException.code（数値）をerror名として返した箇所を、文字列の独自codeとDOMException.nameを区別するよう修正した。QuotaExceededErrorの厳密assertは維持し、runtime/既存assert/timeoutを緩めていない。新HEADのUbuntu/Windows/PostgreSQLおよび明示browser CIはコミット後に別途確認する。

## Stage 2Z-6C：完了要求を現在の作業状態から独立して復旧

親60a147397e2a89078b5e4825e777726fc6b920b5のCI48716475948 attempt1でUbuntu/Windows/PostgreSQL・全明示Chromium・Windows packaging成功を確認して着手した。Base v8 / update journal v7を維持し、schemaや永続rowを変更しない。

`CloudUpdateBinding.recoverCompletedRequest`を追加する。これまで終了済み予約の復旧もproject単位のreadSaveReservation/readResultAdoption/readSelection/readDraftを通っていたため、次世代へcurrent headが進むと過去の要求を検証できなくなる。新しい経路は期待proofをawait前に固定し、実Base.readRequestHistory(projectId, requestId)と実updateJournal.read(requestId)の読取だけで完了要求を検証する。Baseの予約・採用・closure・終了証跡が全て存在し、journalがclaim終了済みであることが必須。不足から採用・解決・終了を暗黙実行しない。

proofの各domain、現行初回authority/全baseline、初回resolved履歴、元予約全row、採用全row、Base closureとjournal内のclosureの一致を確認する。Base終了証跡のterminalJournalSha256を実terminal journal全rowから、reservationSha256を元予約から再計算し、終了row自身のdomain digestも独立に検証する。実Base読取は元/結果の原本SHA/byte countと科学的roundtrip、全関連domainを検査し、実journal読取は元pending/resolved/intent/proposal/claim終了domainを検査する。hash後にBase歴史・journal・authority/baseline・初回履歴を再読し、完全一致を要求する。渡されるinstance/adapterは信頼された依存であり、任意same-origin writerに対する認証境界ではない。

出力は`recovered-completed-update-history / revalidation-required`と、切り離したrow/history。ネットワーク、書込み、current selection/draft/request pointerの読取を行わない。後続remote revisionを過去のreceipt結果として扱わず、過去の成功を現在のcache鮮度や新規edit/send権限にしない。current headが欠落・変更していても過去の原本・証跡が一致すれば履歴として読めるが、head修復や編集可否の判断には使用しない。

既存`terminateReservedReservation`も実Baseのrequest別読取で終了証跡がある場合はこの経路へ接続し、従来の`terminated-reserved-reservation-history`出力を保持する。開始時journal/歴史と復旧結果の一致を確認し、途中rollbackや変更を拒否する。未終了の場合は従来のfresh receipt/remote照合と終了CASを維持する。旧注入adapterにrequest別読取がない場合の従来経路は互換性のため残すが、次世代対応にはrequest別読取を備えた実Baseが必要となる。

各DBの再読は単一transactionではなく、最後の観測後の変更を防ぐ分散lockではない。失敗時も完了証跡・元原本・初回fence/baselineを保持し、active claimの復活や自動再送を行わない。複数回の全原本読取に関する容量/性能上限は未最適化。

合成unitは入力固定、schema/scope/元予約/採用/closure/terminal digest/終了時刻の不整合、不足した完了履歴、hash中取消とbaseline/初回履歴/journal/Base変化、再読変更、切り離した出力、読取専用adapterによる既存API互換復旧を検証する。実Chromiumは実Base/project/initial/update journalを用い、二タブ・reload、全3種current pointerの一時欠落時の新旧API復旧、同サイズ原本破損拒否、ネットワーク0回・IndexedDB add/put/delete/clear 0回、原本/全履歴保持を検証する。欠落pointerを使う試験は合成DB限定で、試験後に元のrowへ戻す。

次は次世代selection/draftの原子的な遷移と複数要求catalogの検査、journalの次claim条件である。現在はcatalogの複数要求拒否とNEXT_CYCLE_REQUIREDを維持し、通常UI・次編集/保存サイクルはまだ有効化しない。本工程でSupabaseへの追加反映、公開、実研究データ操作は行わない。

Stage6Cローカル結果：全非browser/hosted AI MCP 129/129、対象更新journal unit、実Chromium更新journal regression、syntax/diffレビュー合格。既存テストの削除・skip・assert緩和・timeout変更なし。親CI成功と新HEAD CIは区別し、コミット後の結果はPR #295へ記録する。

## Stage 2Z-6D：完了証跡に結び付いた繰り返し編集・保存サイクル

親5b32631c439910ec4c0c6634e716ff10c89e6670のCI48722722904 attempt1でUbuntu/Windows/PostgreSQL・全明示Chromium・Windows packaging成功を確認して着手した。Base v9 / 更新journal v8へ進める。既存store/index/rowを削除・書換えする移行はなく、versionを上げて旧固定version writerの再接続を拒否する。

### 次の作業開始と保存要求

Base.beginNextDraftは、request別の完了履歴全体をawait前に固定し、実readRequestHistoryの原本/science/domain検証と完全一致を要求する。新しいsnapshotを現在remoteへ再照合し、旧要求の終了証跡・採用・予約・current selection・旧draft全rowをCASで確認した後、selection履歴add/head更新と最初のdraft command add/head更新を同じ10store transactionで行う。source selectionから世代を1つ進め、draft commandもproject全体で連続する世代を持つ。新draft/command/selection IDを使い、過去draft IDの再利用を拒否する。旧headの内容はimmutable履歴から失われない。

新draftのcycleStartは厳密9field：protocol、previousRequestId、previousTerminationSha256、terminalJournalSha256、previousDraftId、previousCommandId、previousDraftSha256、firstCommandId、firstGeneration。最初のcommandは旧draft全rowのdigestと直前command IDを保持し、以後の編集でも同じcycleStartを維持する。draft.generationは初回authorityのfrozenStorageRevisionではない。旧draft schemaは変更せず、cycleStartを持たない第1サイクルも読める。

catalogはrequest別に全予約/採用/closure/終了を対応させ、前要求が終了済みで次要求のcycleStartに結び付く場合に限り複数要求を許可する。孤立証跡・欠けた前要求・終了前の次要求・世代不一致を拒否する。requestHeadsは最新予約を指し、予約addと参照更新は同一transaction。予約前の新draftは前回の終了済み要求を参照したままであり、終了済み予約は新draftの編集を妨げない。新draftに予約が付いた後は従来通り編集を拒否する。過去の予約・採用・closure・終了・snapshot・draft/selection履歴は全て保持する。

同一commandの完全一致retryは初回draft/時刻を返し、現在のheadを巻き戻さない。quotaはselection/draft双方の変更をrollbackする。commit後取消・応答消失では両履歴を保持する。Baseの低レベルAPIは別DB journalの実在や認証を保証しない。

### 統合経路とjournalの次claim

Binding.beginNextWorkingCopyは内部recoverCompletedRequestで実Base/終了journal/初回履歴/現行authority-baselineを検証する。新snapshotをcaptureまたは再利用し、Base.beginNextDraftのhash後beforeCommit guardと記録後に同じ完了証跡・baselineを再読照合する。snapshotだけ保存済み・draft開始前の停止は同じIDで復旧する。過去gate出力を入力にせず、返却はstarted-next-cloud-working-copy / revalidation-required。既存snapshotへの同一command再試行ではhistorical復旧を許し、fresh編集/送信許可と区別する。

journal.claimReservedはcycleStartを持つ場合、直前のterminated rowをreadして全domainを検証し、terminalJournalSha256、origin/初回履歴、旧draft identity/digest、draft世代とselection世代を照合する。hash後guardの後、最新の関連終了row全体とactive cloud/local不存在を同一transactionでCASし新rowをaddする。前要求から分岐する別request、古い前要求、異なるorigin、未終了要求は拒否する。cycleStartなしの旧APIではNEXT_CYCLE_REQUIREDを維持する。新row readでも実前要求とterminal digestを検証し、世代が減少する前要求鎖を辿る。同一request/proofのretryは初回rowを保持する。

Binding.bindReservedは新cycleのclaim前後に実前要求のrecoverCompletedRequestを実行し、Base終了証跡とcycleStartを照合する。新claimのhash後にも同じguardを渡す。保存は既存sendReservedのfresh base検証→一回だけのsendAttempt CAS→server revision CASを使用し、保存時のremote競合を上書きしない。応答消失時は同じrequestのreceipt照会に限定し、新しいrequestへ付け替えない。結果採用・解決・claim終了・予約終了にも従来の厳密対応を適用する。

### 境界と検証

新しい作業開始時には前回の結果より新しいremote revisionも選択可能。これは当時のreceipt結果の再採用ではなく、独立に全原本を検証した最新snapshotによる新selectionである。全DB/remoteは非原子的で、最後の観測後の更新は保存時再検証/server CASで拒否する。初回fence/baseline、Local only、公開リンク、旧project DBを変更しない。全原本の反復検証、全catalog走査とjournal前要求鎖の検証は性能上限未測定であり、大規模実データの性能を保証しない。

合成unitは4保存サイクルの全履歴保持、連続世代、完全一致retry/後続編集非巻戻し、stale/別draft ID再利用/未終了拒否、quotaの原子rollback、hash後guard、commit後取消、入力固定、journal前要求欠落/terminal digest不一致/二タブ/分岐拒否/終了履歴retryを検証する。実Chromiumは実Base/project/初回/更新journalと合成remoteで繰り返し編集・保存・採用・終了・古い要求復旧を通し、別端末相当のremote進行、二タブ、quota、応答消失、再起動、次claim後も初回project/原本が不変であることを検証する。v8 Base→v9、v7 journal→v8を含む旧version移行・blocked・旧固定version拒否を対象に含める。

通常UIへの接続、初回履歴を持たない別PCの書込み参加、実Supabase認証付き通し試験と独立ステージングは引き続き別工程である。本工程は開発opt-inの内部サイクルで、これだけで実運用の複数PC編集が完成したとは扱わない。接続先一覧ではMSI_Data_Share本番とmarmoset_atlasがあり、MSI_Data_Shareのdevelopment branchは0件だった（2026-12-11読取）。別研究用projectを検証環境と推測せず、本番の原本や研究行をテストに用いない。

Stage6Dローカル結果：全非browser/hosted AI MCP 129/129、対象Base/journal unit、実Chromium Base regressionと最終更新journal regression、syntax/diffレビュー合格。実Chromiumで異なる次draft要求の二タブ競合、保存応答消失後の再送拒否とreceipt読取復旧、3要求の完了/過去履歴復旧を確認した。既存テスト削除・skip・assert緩和・timeout変更なし。新HEADのCI結果はコミット後に確認する。

## Stage 2Z-6E：独立Supabase実環境検証とリリース阻害

ユーザーの費用確認承認後にdata-free検証branchを作成。空のpreview DBへ認証gateと正本cloud_private_v1.sqlを適用し、実Chromium/IndexedDBと実PostgREST/Storageで初回保存・2回の更新保存・応答消失/再送拒否/receipt復旧・採用/終了まで完走した。一方、capabilityなしの原本読取がCDN HITでHTTP200となり、live試験全体は不合格。新しい独立Node processでも再現し、cache回避では拒否、SQL null-token判定もfalseだった。詳細と再現runnerはCLOUD_FIRST_STAGING.md / tests/cloud_live_staging.cjs。テスト期待値を緩和せず、通常UI有効化・本番反映・自動の認証設計変更を停止する。synthetic CI全合格はこの実環境認証問題の合格を意味しない。


## Stage 2Z-6F：Storage権限とCDNキャッシュの実環境修正

明示承認後、本番の新規cloud project/receipt/originalは件数読取で全0を確認。本番書込みなし。検証branchにcloud_storage_gateway_v1.sqlとJWT検証ありEdge cloud-originals-v1を適用し、clientはPOST gatewayのみ使用。service-only RPCがcapability/期限/project/current revision/manifestまたは未commit request prefixを転送前後に確認する。anon/authenticatedの直接Storage read/insertはrestrictive policyで拒否し、原本上書き/削除APIは追加しない。共有anon JWTだけでキャッシュ原本へ到達する旧経路を閉じる。既存cacheはSQLだけでは消えないため、検証bucketのみCDN purge後、旧URL拒否と正規原本読取・履歴保持を確認した。

非browser130/130、対象gateway/client unit、実Supabase SQL権限・scope・expiry検証、実Chromium初回＋2回更新/応答消失復旧/元baseline保持、warm後の無権限拒否と独立process期限切れ拒否を検証。原本/各DB/streamは非原子的で、送出済みbytesの回収や転送中の即時失効は保証しない。全手順・advisor・live試験と制限は[CLOUD_FIRST_STAGING.md](CLOUD_FIRST_STAGING.md)。本番への適用、通常UI、他PC書込み参加、大容量性能は未完了。新HEAD CIを別途確認する。

## Stage 2Z-6G：閲覧操作の隔離接続

最新6F CI全ジョブ/明示browser/packaging成功後、一覧→選択→最新文書と全原本の検証→設定/注釈の表示を検証用画面へ接続した。通常manager/viewerの書込み経路やDBには接続しない。別PC相当の新しいbrowser contextでも初回履歴なしに閲覧できるが、現在の鮮度・編集・保存の許可は付与しない。全履歴/初回fence/baselineは不変。実stagingの既存合成projectを2 contextからクリック操作して一致を確認。本番への反映なし。詳細は[CLOUD_FIRST_PREVIEW.md](CLOUD_FIRST_PREVIEW.md)。

## Stage 2Z-6H：保存/復旧の統合操作

CloudUpdateWorkflow.runReservedUpdateは既存予約の厳密proofをawait前固定し、現行journal状態に応じて既存Bindingのfresh送信・受領復旧・検証採用・解決・終了を実行する。既定recoverは未試行要求を送信せず、明示sendだけが初回送信を一度実行する。試行があればsend指定でも同一request受領照会へ進み、不在なら要求/claim/予約を保持して停止する。postcommit失敗・取消をrollback扱いせず、同一proofから再開する。終了済みはrequest別歴史復旧でありfresh/edit権限ではない。DB/SQL/通常UI/閲覧画面を変更しない。詳細・停止状態表は[CLOUD_FIRST_WORKFLOW.md](CLOUD_FIRST_WORKFLOW.md)。

## Stage 2Z-6I：操作可能な合成データ編集画面

独立検証環境のworkbenchへ、合成project初回保存、名称/メモのdraft CAS、明示クラウド保存、応答消失後の同一要求復旧、次世代draft開始をボタンで接続した。catalogはID/再試行メタデータだけで権限ではない。再起動/二タブstale/入力保持と原本履歴を実runtimeで検証する。通常MSI UI・別PC書込み参加・本番へ有効化しない。手順・境界・残作業は[CLOUD_FIRST_WORKBENCH.md](CLOUD_FIRST_WORKBENCH.md)。

## Stage 2Z-6J / 6K-A：検証環境と通常形式の保存adapter

6Jは通常manager/MRM/viewer用の不足schemaを独立stagingへ保持検証付きで追加し、合成データを実画面で操作した。[検証環境手順](CLOUD_FIRST_STAGING_APP.md)を参照。

6K-AはCloudManagedEditorを追加。内部fresh Base照合＋既存draft/selection完全一致＋予約不存在でsessionを開き、表示projectと一緒に取得したexpectedDraft全rowを必須としてBase.updateDraftへ接続する。同一session内でも古い表示rowを新しい期待値へ読み替えない。固定manifestと元blob bindingを保持し、原本変更/旧公開field/未知fieldを拒否。応答消失やquota後は同一command/document/期待rowで復旧、履歴や原本は削除しない。実Baseによる原本readのみ公開し、send/publish/deleteはない。通常画面の保存ボタン/autosaveにはまだ接続しておらず、原本追加を含む編集UIや別PC参加の権限を付与しない。Base9/journal8、初回fence/baseline、Local only/公開リンクは不変。[adapter契約と回帰試験](CLOUD_FIRST_MANAGED_EDITOR.md)を参照。

## Stage 2Z-6K-B：通常MSIビューアーの管理下書き接続

独立staging launcherだけに通常viewerから生成するcloud-editor経路を追加。内部fresh照合後に既存draftを開き、通常の名称/メモ編集とautosaveをCloudManagedEditorのexact CASへ接続する。失敗commandを固定して先にretryし、後続入力はその成功後に別commandへ進む。原本readは実Base検証、全ProjectStorage APIを拒否からallowlistへ置換し、旧DB/原本書換え/公開へのfallbackをしない。明示クラウド保存は同一originの既存workbench workflowへ戻って実行する。新規合成fixtureは32×16 MSI二成分とHEで、既存原本を変更しない。

実Chromiumと独立SupabaseでMSI表示→通常編集→下書き保存→再読込→クラウド保存→次cycleを検証。通常Local only/MRMと既存workbenchの回帰も確認する。Base9/journal8・初回fence/baseline・全履歴原本保持。通常buildには追加せず、本番/他PC書込み参加/原本追加・差替え/全科学的UI操作と大容量性能は未完了。未commit入力はメモリ保持で、クラッシュ耐久性を主張しない。詳細は[CLOUD_FIRST_MANAGED_VIEWER.md](CLOUD_FIRST_MANAGED_VIEWER.md)。
