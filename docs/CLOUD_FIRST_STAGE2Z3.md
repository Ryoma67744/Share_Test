# Stage 2Z-3A〜3C — 検証済みcloud snapshotと履歴付きbase選択

`viewer/cloud-base-store.js`は、Stage 2Z-1の独立候補を隔離された開発用IndexedDBへimmutable snapshotとして保存し、再起動後に原本・科学的内容を再検証して取り出す。Stage 2Z-3Cでは、保存済みsnapshotを基準として選ぶ履歴と世代を同じ隔離DBに記録する。選択headは過去の検証結果を指すものであり、最新cacheの保証、authority採用、通常保存、更新要求の解決・claim解除は実装しない。隔離draftの作成・ローカル編集は後続の[Stage 2Z-4A](CLOUD_FIRST_STAGE2Z4.md)に記載する。選択履歴だけでdraft作成やcloud送信を許可しない。通常UIに接続せず、PR #295はDraftを維持する。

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
await bases.revalidate({snapshotId, client, masterPassword, signal});
const previous = await bases.readSelection(projectId, {signal});
await bases.select({
  selectionId, projectId, snapshotId,
  expectedSelection: previous?.selection ?? null,
  client, masterPassword, signal
});
```

snapshotIdは呼出し側が送信前に選んだUUIDであり、cloud保存のrequest IDではない。DB名は`cloud-base-dev-`接頭辞を要求し、既存project DB・初回journal・更新journalを開かない。2Z-3A/3Bはversion 1の`snapshots` storeを使用した。2Z-3Cではversion 2へ追加upgradeし、既存のsnapshotIdをkeyとする`snapshots`を保持したまま`selectionHeads`と`selectionHistory`を追加する。最新の2Z-4Aではversion 3へ追加upgradeし、draftHeads/draftHistoryも同じDBへ保持する。snapshotの変更・削除APIはない。cloud projectごとの選択headを記録するが、local project/更新journalとの採用証跡への接続や最新cacheの保証は後続工程とする。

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

cloud確認、snapshot DB、project DB、初回/更新journal DBは単一transactionにならない。2Z-3Aは一つのsnapshot rowを原子的に保存する。2Z-3Cは同じsnapshot DB内の選択headと履歴を原子的に記録する。2Z-4Aでは同じDB内のdraft世代と選択固定も原子的に扱う。cloudの確認や別project/journal DBとの採用証跡を含む原子性は保証しない。

既定の原本単体・合計上限は各256 MiB。これは原本byte countのguardであり、ブラウザの最大メモリやIDB quotaの保証ではない。保存前再検証とIDB structured cloneにもメモリ・時間を要する。全snapshotの累積容量制限、GC、disk-backed/resumable転送、複数GBの実運用は対象外。上限だけを引き上げて対応済みとしない。

## 検証と残工程

`tests/cloud_base_store_regression.cjs`と明示的なCI browser stepの`tests/cloud_base_store_browser_regression.cjs`を使用する。すべて合成文書・合成blob・合成transportと隔離DBで検証し、実Supabaseや既存研究データを使わない。テスト結果は対象HEADのCIで確認し、この文書だけで合格扱いしない。

Local only、公開リンク、初回fence/authority、project/index/blob、既存journalの実装は変更しない。2Z-3Cでsnapshotを選択するCAS・世代管理を実装した。2Z-4Aで隔離draftとの結び付けを追加した。更新保存後の検証済み採用証跡は未実装である。履歴解決・claim解除は必要な採用証跡とfresh検証がそろってから接続する。

## Stage 2Z-3B — base選択前のfresh再照合gate

`revalidate({snapshotId,client,masterPassword,signal})`を追加した。保存済みrowと原本をまずローカルで再検証し、同じcloud IDについて認証付き取得を行う。最初と最後のremote文書が保存済みの7フィールドと完全一致する場合に限り、Stage 2Z-1を通して全remote原本のSHA-256/byte countと科学的round-tripを照合する。新revision・同revision内の文書変更・更新時刻やasset順の変更は拒否する。最初のremote比較で不一致ならダウンロードしない。

remote検証後に同じlocal rowを再読する。ID、記録時刻、snapshot digest、元文書の変化を拒否し、原本と科学的内容も再検証する。途中の別タブ直接改変や破損を成功扱いしない。snapshotは書き換えず、readwrite transactionを使用しない。失敗しても元snapshotを保持し、別revisionへ自動差し替えしない。

成功結果は`state: cloud-base-revalidated`、snapshotId、projectId、observedRevision、snapshotSha256、`cacheState: revalidation-required`。これは二つの照合時点の証跡であり、最新状態をロックするものではない。認証情報・原本・復元projectは証跡に含めない。返り値の構造やdigestだけから後続の編集・保存権限を付与してはならない。

### 次の永続CASへ接続する設計条件

- current-baseの世代とsnapshot ID/digestを同じDB transactionで確認する。snapshotのimmutable rowは上書きしない。
- current-base選択の記録をauthorityや編集許可と混同しない。初回のfenced baselineは固定したまま保持する。
- 選択前のfresh gateをorchestrator内で実行し、その直後のCASは期待する旧世代・snapshot・未解決要求・draft世代に結び付ける。古いgate結果だけを引数に渡して成功させない。
- cloudの最終確認とlocal CASは原子的ではないため、選択済みbaseにも観測revisionを明記する。保存時点で再照合とserver revision CASを必須とする。
- 新storeやDB versionを導入する場合は旧clientの接続、blocked/versionchange、既存immutable snapshotの保持を実ブラウザで検証する。
- project/journalとの複数DB間停止を扱うdurable採用証跡が揃うまで、更新要求の解決・claim解除へ接続しない。

2Z-3B時点ではこのfresh gateまでを実装した。履歴付き選択の永続CASは下記2Z-3Cで追加した。draft管理は2Z-4Aで隔離試作を追加し、更新保存の採用証跡は未実装。単体試験でremote変更・全remote原本破損・通信断・ローカルrow/原本の途中改変・取消・無書込みを検証し、既存browser suiteにも再照合と失敗時snapshot保持を追加した。実Supabase接続はしていない。


## Stage 2Z-3C — 履歴付きbase選択の永続CAS

### 所有範囲とversion 2

`select`と`readSelection`を追加する。選択は隔離DB内でcloud projectIdごとに管理し、初回authorityが固定したlocal baseline、write fence、原本を変更しない。既存の初回resolved rowや更新要求のpending/active claimも操作しない。選択履歴だけを更新保存の採用証跡に流用してはならない。

| Store | keyPath | 用途 |
|---|---|---|
| `snapshots` | `id` | 既存のimmutable snapshot・原本。上書きしない。 |
| `selectionHeads` | `projectId` | そのcloud projectについて最後に記録した選択row。 |
| `selectionHistory` | `id` | selectionIdごとのimmutable選択履歴。`add`のみ。 |

`selectionHistory`にはprojectId用の`byProject` indexと、`[projectId, generation]`の一意index `byProjectGeneration`を設ける。同じcloud projectの同一世代を別selectionIdで二重記録できない。

v1→v2 upgradeはstore/indexの追加だけであり、snapshotをコピーし直したり削除したりしない。接続はversionchangeで閉じる。blockedになったopenは失敗し、遅れて届くupgradeはabort、成功接続も閉じる。upgrade後に固定version 1でopenする旧base-store clientはVersionErrorとなる。これは開発用base DBの互換性境界であり、production project DBのversionを変更しない。

### 選択rowと返り値

headと履歴には同じ厳密なrowを保存する。

- `id`: selectionId。呼出し側が選ぶUUID。snapshotIdやcloud保存のrequest IDとは別の操作識別子。
- `protocol: 1`, `kind: cloud-base-selection-development`, `projectId`
- `generation`: 1から始まる正の安全整数。期待する旧選択の世代に1を加え、整数上限を超える更新は拒否。
- `previousSelectionId`, `previousSelectionSha256`: 初回はともにnull。以降は旧選択IDと、旧rowのcanonical JSONに`cloud-base-selection-v1\n`を前置したSHA-256。
- `snapshotId`, `snapshotSha256`, `observedRevision`: 対象snapshotとの完全性・revisionの結び付け。
- `selectedAt`: 最初に記録した時刻。完全一致retryでは変更しない。
- `cacheState: revalidation-required`

成功結果は`{state: 'recorded-cloud-base-selection', cacheState: 'revalidation-required', selection}`。新規選択、履歴の再取得、`readSelection`のいずれも過去の観測を返す。結果に`current`や編集・送信許可を付けない。`selectionHeads`は記録上の最新選択を示すだけで、返却時のcloud revisionや別タブのheadが不変であることは保証しない。認証情報、session capability、原本、復元projectは選択rowに記録しない。previousSelectionSha256は元の期待rowとの完全一致retryに使用する。readSelectionでは過去全履歴のdigestを再計算する監査までは行わない。

### 新しい選択

1. `expectedSelection`を最初の非同期処理前に複製・厳密検証する。未指定は拒否し、初回だけ明示的なnullを使用する。projectIdが異なる旧選択は拒否する。
2. readonly transactionでhead、headに対応する履歴、要求selectionIdの既存履歴、対象snapshot、対象projectの全選択履歴を取得する。世代が1から連続し、previousSelectionIdが直前の履歴を指すこと、headが最後の履歴と完全一致することを確認する。headが欠落して履歴だけ残った状態や、headを過去の正当なrowへ巻き戻した状態も拒否する。
3. 既存の同一操作履歴がなければhead全体をexpectedSelectionと比較する。世代だけを比較せず、古い時刻やsnapshot等が異なる期待値も拒否する。snapshotのcloud IDが入力projectIdと一致することを通信前に確認する。
4. 内部でfresh再照合を実行し、対象snapshotと現行remote文書・全原本・科学的内容を検証する。呼出し側から過去の検証結果だけを渡して選択するAPIは設けない。
5. `snapshots`、`selectionHeads`、`selectionHistory`の単一readwrite transactionでhead/履歴、期待する旧row、snapshotの結び付け・metadataを再確認する。新履歴の`add`とheadの`put`を同じtransactionで行う。
6. commit後に対象snapshotを再読し、digest・全原本・科学的内容を再検証してから結果を返す。通信やhashをIDB transaction中にawaitしない。

同じ旧headから二タブが異なるselectionIdを記録した場合、一方のみが進められ、他方は`CLOUD_BASE_SELECTION_STALE`となる。後続選択は選択履歴の世代を進める記録であり、同じsnapshotを再選択する場合も新しいselectionIdならfresh検証とCASが必要となる。

### 再試行・障害復旧

同じselectionIdの履歴をfresh通信より先に確認する。projectId、対象snapshotId、世代、元のexpectedSelection ID/digestが一致し、対象snapshotをローカルで再検証できるときだけ、記録済みの同じ履歴を返す。異なる対象・旧選択でのID再利用は`CLOUD_BASE_SELECTION_REPLAY`として拒否する。別cloudへの同一IDの流用も拒否する。

この再試行はoffline、remote更新後、headが後の世代へ進んだ後でも履歴の確認として利用できる。headを再度書き込まず、過去の選択へ巻き戻さない。freshな選択成功や送信許可を意味しない。

`readSelection(projectId)`はネットワークを使わず、同じreadonly transactionでhead・対象projectの全選択履歴・対象snapshotを取得する。headも履歴もなければnull。存在する場合は厳密構造、連続世代・直前ID参照、head/最新履歴の完全一致、snapshotの結び付け、snapshot digest、全原本SHA-256/byte count、科学的round-tripを検証して履歴結果を返す。欠落や破損を自動で修復・削除しない。

| 境界 | 動作 |
|---|---|
| 新規選択前のremote変更・原本破損・通信失敗 | headと履歴を更新しない。既存snapshotを保持。 |
| stale CAS・異なるID再利用 | 既存head、全履歴、原本を保持して拒否。 |
| quota・transaction abort | headと履歴の両方をrollback。片方だけ記録しない。 |
| commit直後の取消・応答消失 | 永続head/履歴を保持。同じselectionIdと元の引数で履歴を再取得。 |
| commit後の原本再検証失敗 | 成功結果を返さないが、既にcommitされたhead/履歴を削除・巻き戻さない。履歴が存在し得る未確定結果として扱う。 |
| headと履歴の不一致・対象snapshot破損 | readSelection/retryを拒否。自動再選択しない。 |

### 原子性の限界と後続の接続条件

remoteの最終読み取りとlocal CASは同じtransactionにできない。remoteが直後に更新されてもこの選択記録は観測revisionの履歴として残る。将来の保存時にfreshなbase照合とserver revision CASが必要であり、この工程では通常保存を実装しない。

snapshotのmetadata比較は原本Blobの同一性を証明しない。任意の同一origin writerがhash後・CAS前に同サイズBlobを直接差し替えた場合、metadata比較だけでは検出できず、選択head/履歴のcommit後に再検証で拒否する場合がある。commit後の原本再検証と`readSelection`の再hashで検出するが、その後も任意writerによる変更を排除するセキュリティ境界ではない。既知APIはsnapshotを上書きしない。原本未検証状態の編集・送信を許可しない前提を保ち、履歴があることだけでfreshnessや採用を認定しない。

開発版は対象projectの全選択履歴を読み出し、世代順に並べて構造を検査する。履歴数に比例する読取メモリを要し、並べ替えコストも生じるため、長期運用での履歴量・性能上限は未検証。履歴のGC・削除や本番向けの集約方式は導入していない。

2Z-3C時点で未実装だったdraft世代管理は、2Z-4Aで同じDB内の隔離試作として追加した。local projectとの対応、未解決更新要求、更新保存後の採用証跡との連動は未実装である。複数DB間の停止・再起動から復旧可能なプロトコルへ接続するまで、選択履歴をauthority変更、cloud送信、要求解決、claim解除、通常UI接続に使用しない。

### 追加回帰試験

単体試験に、同じ旧headからの競合、完全一致offline retry、head進行後の履歴再取得、ID再利用拒否、旧rowの完全一致、project不一致、呼出し元引数の途中変更、世代上限、quota rollback、commit直後取消、remote/原本変更、CAS直前metadata改変、同サイズBlob改変後の未確定記録保持、head/履歴破損、履歴を残したhead欠落、過去headへの巻き戻しを追加する。

実Chromium試験には、二タブ競合、再読込、応答消失後のoffline retry、履歴による巻き戻し防止、snapshot・科学的内容の保持、原本破損拒否、v1 snapshotを保持した追加upgrade、versionchange、blockedからの復旧、固定v1再接続拒否を追加する。すべて隔離した合成DB・合成transportを使用する。追加テストの存在は実行合格を意味せず、合格状況は対象HEADの実行結果で確認する。

## Stage 2Z-4A以降の選択制約

最新DB versionは3であり、選択transactionはdraftHeads/draftHistoryも含めて整合性を確認する。作業draftが残っている場合、新しいselectはCLOUD_DRAFT_BUSYで拒否する。同一selectionIdの完全一致historical retryはheadやdraftを書き換えないため利用可能である。既存snapshot・選択履歴は保持し、draftの終了・解除APIはまだ設けない。詳細は[Stage 2Z-4A](CLOUD_FIRST_STAGE2Z4.md)を参照する。上記のv2構造・導入経緯は2Z-3C時点の記録である。
