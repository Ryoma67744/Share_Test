# Stage 2Z-4A — 隔離された作業draftと編集履歴CAS

`viewer/cloud-base-store.js`に`beginDraft`、`updateDraft`、`readDraft`を追加する。検証済みsnapshot・選択履歴と同じ開発用DB内に作業文書を置き、科学的内容の編集、世代CAS、操作履歴による再取得を試作する。通常UI、既存project store、初回authority/fence、更新journal、cloud送信には接続しない。PR #295はDraftを維持する。

この工程で編集できるのは、明示した`cloud-base-dev-*` DB内の作業draftだけである。初回authorityが固定したlocal baselineや研究データを編集可能に戻さない。選択履歴の存在だけでは新しいdraftを作れず、初回作成時に内部でfreshなcloud再照合を行う。作成済みdraftのローカル更新はofflineでも可能だが、cloud保存権限やcloudの現在revisionとの一致を意味しない。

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

## DB v3と所有範囲

DB v3はv1/v2のsnapshot・selection storeを保持し、以下を追加する。

| Store | keyPath | index・用途 |
|---|---|---|
| `draftHeads` | `projectId` | `byDraft(draftId)`はunique。同じcloud projectの現在の作業draftを一つ保持。 |
| `draftHistory` | `id` | commandId別のimmutable row。`byProject(projectId)`、uniqueな`byDraftGeneration(draftId, generation)`と`byProjectGeneration(projectId, generation)`。 |

履歴への書込みは`add`のみ。headと該当履歴には同じrowを保存する。draftの削除、終了、所有者移譲、自動失効、奪取、別draftへの切替APIはない。したがって本工程では、一つのcloud projectに作ったdraftは保持され続ける。これらの制限をUIから回避する処理を追加しない。

選択・draftのCASは`snapshots`、`selectionHeads`、`selectionHistory`、`draftHeads`、`draftHistory`を含む同じtransactionで検査する。draftがある場合、新しい`select`は`CLOUD_DRAFT_BUSY`で拒否し、作業中のbaseを差し替えない。過去のselectionIdの完全一致retryは書込みを行わず履歴だけを返すため利用可能である。

v1→v3およびv2→v3はstore/indexの追加upgradeであり、原本・既存選択履歴を消去しない。versionchangeで接続を閉じる。blockedは失敗とし、遅れたupgradeをabort、遅れた成功接続も閉じる。固定v1/v2で再openする旧base-store clientはVersionErrorとなる。既存production project DBのschema versionは変更しない。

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

初回の新しいdraft作成には認証付きのfresh再照合が必要である。作成済みdraftの`readDraft`と`updateDraft`はネットワークを使用せず、固定baseに対するローカル作業として実行する。offline中の編集はcloud保存済みにならず、再接続時の自動送信も行わない。他端末のcloud更新を確認する処理や競合UIは後続工程である。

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
- v1/v2からv3への追加upgrade、blocked/versionchange、固定旧versionの再接続拒否。

追加試験の存在はCIや実Chromiumの合格を意味しない。実際の結果は対象HEADの実行結果で確認する。実Supabase・既存研究データは使用しない。

残工程は、初回authority・更新要求とdraftの対応、保存要求中のdraft管理、保存結果の検証済み採用証跡、複数DB間停止からの復旧、競合の利用者操作、owner移譲とdraft終了、通常cloud保存・受領復旧、UI接続である。必要な採用証跡とfresh検証がそろうまで更新要求の解決・claim解除を実装しない。本番反映・研究データ移行は独立したステージング検証と所定の承認の後に扱う。
