# Stage 2Z — 通常クラウド保存とキャッシュ更新の設計案

本書はStage 2Yに続く通常保存の設計案である。2Z-1の独立した最新cloud候補の読み取り・完全性検証を実装した。複数要求journalはclaim/readと受領保持CASのみ部分実装。2Z-3でimmutable snapshotの隔離永続化・fresh再照合・履歴付きbase選択CASを、2Z-4Aで隔離draftと編集履歴CASを追加した。2Z-4Bでdraftの特定世代と保存要求ID・payloadを固定する永続予約、2Z-4C/Dで初回履歴と予約を結ぶ証跡と更新journalへの低レベルclaimを追加する。2Z-4Eで現行authority確認とjournal接続を追加した。2Z-5Dで開発専用の一回送信、2Z-5Eで受領済み結果の全原本/science再取得検証を接続した。cacheとしての採用は未実装であり、通常UIも有効化しない。実装済みという記載は、実Supabase検証や本番利用の完了を意味しない。PR #295はDraftを維持し、mainへのマージ、本番SQL・Storage変更、既存研究データの移行を行わない。

## 現行コードから確認できる前提

- `cloud-pending-journal.js`はcloud UUIDをkeyとする一行の初回要求を保持する。Stage 2Yでresolvedになっても元rowを保持し、同じcloud/local IDの初回要求を拒否する。
- `cloud-authority.js`と既存marker/fenceは初回revision 1の履歴に結び付く。authorityはcloud identityを選択するが、そのlocal baselineを最新キャッシュとして常時利用する許可にはならない。
- `cloud-save-preflight.js`の`withPrepared`は借用lease内の原本hash・科学的復元と、exact local baselineの不変性を確認する。通常編集可能なクラウド作業領域のライフサイクルは持たない。
- `cloud-private-client.js`と`supabase/cloud_private_v1.sql`には任意の期待revisionに対する保存CAS、request IDと完全一致payloadによる受領復旧、request別prefixへのimmutable原本アップロードがある。2Z-5Dで開発専用senderへ接続したが、通常UIの保存と結果採用への統合はまだない。
- `project-store-safety.js`の`readCloudAuthority`は初回markerのlocal revisionと記録時刻にbaselineを結び付ける。単にprojectを最新cacheへ書き換えると、この検証条件を破る。cacheを更新する前に、初回authority履歴と現行cacheの管理を分ける必要がある。
- 現在のread sessionは観測したrevisionに対応するが、他端末の更新を止めるlockではない。

## 守る条件

1. 正本は選択済みcloud UUIDに一本化する。初回移行時のfenced baselineを通常編集のために解除しない。
2. 編集を始める際のcloud revisionを明示し、保存はそのrevisionに対するCASとする。競合した編集を自動的に新revisionへ付け替えて送信しない。
3. 初回履歴を含む全requestのID・payload・digest・receipt・検証・解決履歴を保持する。未解決要求を新request IDで置き換えない。
4. 次の保存の許可は、履歴rowの`resolved`だけから導かない。現在のauthority、検証済みbase、保存対象draft、未解決要求の不存在を確認する。
5. remote保存済み・local未反映の途中状態を扱う。通信失敗が「未保存」を意味するとは推測しない。
6. キャッシュの置換、古いblobの回収、原本の削除を一つの工程へまとめない。新内容の検証と採用が終わるまで、復旧に必要な原本を保持する。

## 状態とデータの分離

| 領域 | 保存するもの | 制約 |
|---|---|---|
| 初回移行履歴 | Stage 2Yのresolved rowとauthority/fence/marker | 既存証跡を保持し、通常保存で再利用・削除しない。 |
| 検証済みcloud snapshot | cloud UUID、revision、文書・manifestのdigest、検証した原本参照 | 他端末の更新により古くなる。検証したrevisionを明示する。 |
| 作業コピー／draft | base revision、編集内容、原本参照、編集世代 | 正本ではなく未保存の作業である。古いbaseを隠さない。 |
| 保存予約 | 特定draft世代・baseSelection・request ID・cloud用payload | base DB内でdraftと原子的に固定。更新journalのclaimや送信権限とは別。 |
| 履歴対応証跡 | 初回履歴・origin local identity、予約全体・workingCopy identity、各digest | 初回保全baseline、draft世代、cloud revisionを区別。現在authorityやfresh原本の証明ではない。 |
| 保存要求履歴 | request IDごとのimmutable payload、状態、receipt、検証・解決証跡 | 送信前に永続化。要求内容を後から変更しない。 |
| active claim | cloud/local identityと進行中request ID | 同一端末の複数タブが同時に別要求を送らないよう、履歴作成と同じtransactionで排他する。 |

専用の開発用journal DBでrequest IDをkeyとする履歴storeとactive claimを同じrowに管理する隔離試作を行う。2Z-4DのDB v2では従来8フィールド要求と予約証跡形式を同じcatalogで排他する。初回journalの形式と既存履歴を保持する一方、base/project DBとの間は別transactionになる。履歴とclaimの整合、初回履歴と現行authorityの再確認、クラッシュ時の安全な再接続を扱うorchestratorが必要である。

同じDBへの追加による原子性との比較、将来のcache/draftの所有範囲、既存DB upgradeとの互換性を調べたうえで最終方式を確定する。本書だけを根拠に実データDBを移行しない。

## 段階的な実装

### 2Z-1：最新cloud候補の読み取り専用検証（実装済み）

`viewer/cloud-latest-candidate.js`の`CloudLatestCandidate.verifyLatestCloud`として、最新cloud文書と全原本から独立した候補を復元・検証する開発専用APIを実装した。詳細は[Stage 2Z-1](CLOUD_FIRST_STAGE2Z1.md)を参照する。初回履歴、journal、project DB、cache、draftへ書き込まず、通常UIも接続しない。元端末のauthorityやpending journalを必要としない独立coreであり、candidateの永続採用・編集・保存権限は与えない。

- `getProject`でcloud identity、revision、文書とmanifestを取得・検査する。
- 同じrevision用の`readSession`と`download`を用い、manifestのbyte countとSHA-256で全原本を照合する。
- `cloud-document.js`の`restoreCandidate`で独立した候補を作り、`cloud-scientific-restore.js`のalignment/ratio検証と再シリアライズ照合を行う。元の科学的フィールドを欠落させない。
- 完了前にcloudを再取得し、同じrevision・文書・manifestであることを確認する。途中更新、原本不一致、取消、offline、取得上限超過は成功にしない。
- 結果は観測時点で検証した候補とrevisionであり、永続的な最新保証、local採用、編集権限、新しい保存要求の許可ではない。

合成transportによる回帰テストを追加する。実Supabase接続は隔離環境を確認した後に行う。既定の原本単体・合計上限は各256 MiBであり、最大メモリ消費の保証ではない。研究データ文書・原本は変更しないが、実環境のread session RPCは一時的なcapabilityをserverに記録する。実行結果は対象commitごとに確認する。

### 2Z-2：複数要求journalの隔離試作（claim/readと受領保持を部分実装）

[Stage 2Z-2A](CLOUD_FIRST_STAGE2Z2.md)で、合成DBを対象としたimmutable要求行とactive claimの原子的追加・読取を実装した。Stage 2Z-2Bで完全一致CASによる受領保持を追加した。2Z-4Dで予約証跡全体を保持する`claimReserved`とその完全一致retryをDB v2へ追加し、従来形式と同じcloud/local/request排他を適用する。受領だけではpendingもactive claimも解除しない。解決・claim解除は未実装。通常UI・remote送信へは接続しない。

- request IDごとのimmutable要求履歴と、同一cloud/localに一つだけのactive claimを同じtransactionで追加する。
- 初回resolved履歴・authorityへの結び付きを明記し、渡された証跡だけでfresh verificationが済んだとは扱わない。
- 同一request IDの別payload／証跡を拒否する。従来`claim`は再claimを拒否し、予約形式`claimReserved`は完全一致時だけ最初の時刻とreceiptを保持した履歴を返す。どちらも送信許可にはしない。
- 解決とclaim解放は、対応する受領・検証・採用証跡を要求する。履歴を削除せず、応答消失後の再読を可能にする。
- quota abort、重複claim、stale CAS、二タブ、reload、途中停止、入力の非同期変更を検証する。

初回resolved rowを新形式へ無断で移動したり、空きrowに戻したりしない。要求IDとcloud/localのunique制約・履歴参照方式は、試作の結果を踏まえて確定する。

### 2Z-3：検証済みcloud候補のbase管理（保存・再検証・履歴付き選択CASを実装）

[Stage 2Z-3A](CLOUD_FIRST_STAGE2Z3.md)の`CloudBaseStore`で、隔離DBへのimmutable snapshot追加と再起動後の全原本・科学的再検証を実装した。2Z-3Bで保存snapshotを現行cloud文書・全原本と照合する読み取り専用fresh gateを追加した。2Z-3Cで隔離base DB v2にselectionHeads/selectionHistoryを追加し、旧選択row全体のCASと世代管理、immutable履歴、offline完全一致retryを実装した。project/世代の一意indexと連続履歴の検査によりheadの欠落や巻き戻しを拒否する。対象projectの履歴を全件読む開発版であり、大量履歴への性能は未検証。新しい選択は内部でfresh検証し、headと履歴を単一transactionで記録する。古い操作のretryは履歴を返すだけでheadを巻き戻さない。commit後とreadSelectionでも原本・科学的内容を再検証する。2Z-4Aでdraftを同じbase DBへ接続したが、更新journalへの採用証跡の接続は未実装。選択headも過去の観測であり、戻り値は常にrevalidation-requiredとし、編集・保存や排他解除の許可にはしない。

- 2Z-1の読み取り専用検証を、候補の永続化・採用プロトコルへ接続する。認証付きでcloud文書を取得し、schema、cloud ID、revision、manifestを検証する。
- 全原本を検証可能な仮領域へ取得し、SHA-256とbyte countを確認する。科学的復元と再シリアライズも照合する。
- 全転送後にremote文書を再取得し、検証対象revisionと文書が不変か確認する。変化していれば候補を最新として採用しない。
- snapshotに観測revisionとdigestを結び付ける。後の編集・保存時にはそのbaseの古さを再確認する。
- 途中失敗した候補で現在の安全なコピーを置き換えない。大容量処理の制限は別途測定し、単純に上限を上げない。

### 2Z-4：管理された作業コピー・保存予約・履歴対応証跡（2Z-4A–Dの隔離試作）

[Stage 2Z-4A](CLOUD_FIRST_STAGE2Z4.md)でbase DB v3にdraftHeads/draftHistoryを追加した。新規beginDraftは内部fresh再照合と選択CASを要求し、作成済みdraftは固定base・owner・原本manifestのもとでoffline編集CASできる。編集documentの全科学的round-trip、immutable command履歴、exact retry、世代・headの整合性を確認する。draftが残る間は新しいbase選択を拒否し、既存snapshot・初回fenceを保持する。2Z-4Bでは現行DB v4へsaveReservationsを追加し、fresh照合後に特定draft全row・selectionのCASと保存予約addを同じtransactionで行う。予約中は新しい編集を拒否し、保存対象を固定する。同じrequestの完全一致retryはofflineで元履歴のみを返す。2Z-4C/Dは初回履歴と予約の対応証跡を作り、更新journalへ低レベルclaimとして保持する。通常UI、cloud送信、現行authority確認を含むorchestration、解決・claim解除は未実装。以下のうち利用者向け競合処理と実送信要求との連携は後続工程である。

- fencedな初回baselineを変更せず、検証済みcloud baseから明確に区別された作業領域を作る。
- 編集世代、base revision、原本参照、draftの所有権を永続化し、別タブの同時編集を扱う。
- 他端末の新revisionを検出しても、未保存draftを自動置換しない。競合を表示し、保存や再取得の選択を明示する。
- オフラインでは保存を送信しない。隔離試作では固定baseのdraft読取と保存予約前の編集を可能とする。通常UIでの許可範囲はUI接続前に定義する。再接続時に自動送信しない。

2Z-4Bの予約には純粋なcloud保存用6フィールドpayloadとその専用digest、draft全row/digestを保持する。document.originalManifest.requestIdだけを新IDへ変え、元の原本path・bytes・SHA-256・科学的内容を保持する。予約は送信許可や現在cacheの鮮度保証ではなく、常にrevalidation-requiredとする。削除・解放APIはない。remote最終確認後の競合は将来の保存時fresh照合とserver CASで扱う。

更新journalのactiveLocalIdは初回resolved履歴のorigin local IDに固定される。2Z-4C/Dの証跡はoriginとworkingCopyを分け、draftIdやdraft.generationをlocalId／expectedStorageRevisionへ便宜的に代入しない。6フィールドpayloadのdigestと初回8フィールドpending digestも別に保持・検証する。予約を先に固定してjournalへclaimし、commit前後の停止でも同じrequestへ接続する。別DBの予約とclaimを一つのtransactionにするものではなく、予約はclaim後も保持する。現行authority・初回journal再読・現在の予約確認は次工程のorchestratorで扱う。予約や履歴証跡だけで既存journalを解決したり、claimを解除したりしない。

### 2Z-5：通常保存のorchestration（未実装）

1. current authority、初回履歴、検証済みbase、draft世代、active claimの状態を確認する。
2. 借用leaseで原本と科学的文書を固定・検証し、保存payloadを作成する。
3. 最新cloud revisionを確認する。baseと異なれば競合として停止する。
4. request IDとpayloadのimmutable履歴、active claimを送信前に原子的に記録する。
5. request専用prefixへ原本をuploadし、base revisionを使ってremote CAS保存する。
6. receipt、保存文書、全remote原本、ローカルdraft世代を照合する。
7. 保存結果を検証済みcache候補として採用する。project DBとjournal DBの非原子性を前提に、採用証跡と再起動復旧を設計する。
8. 採用証跡を確認した後にのみ履歴を解決し、active claimを解放する。保存中に新しい編集があれば、それを保存済みとして扱わない。

通信切断や受領応答消失では、元requestの完全一致payloadでreceiptを読み取る。receipt不存在だけで新しいrequestを作らず、不確定な要求を残す。exact retryの必要性・許可条件はserverのidempotenceとupload/session期限を調査して決める。自動の新規再送は導入しない。

## 競合・復旧の検証条件

- 同じrevisionを編集した別端末の一方だけがCAS保存でき、他方はdraftを保持して競合となる。
- upload中・remote commit直後・receipt受領後・cache採用直後・journal解決直後のクラッシュから、重複保存や未保存draft消失なしに復旧できる。
- remote更新後も過去receiptの履歴を識別できる。最新文書の検証を過去receiptで代替しない。
- 処理取消、期限切れ、offline、quota、原本不一致、partial uploadで安全な旧コピーと履歴を保持する。
- 古い管理クライアント、mixed assets、異なるDB version、別タブediting session/recovery draftを拒否する条件を維持する。
- 原本参照のlease/GC、復旧候補の孤立、同じblobを参照する他プロジェクトへの影響を確認する。
- Local only、既存公開リンク、archive import/export、alignment・ratio等の科学的データ互換性を回帰確認する。

## UI・実環境へ進む前の未確定事項

- 複数DB間のorchestration、採用証跡と旧クライアント対策。base DB v4の選択・draft世代CASと保存予約、更新journal v2の履歴対応証跡とclaimを実装するが、現行authority・初回journal再読、実送信要求や権限管理には未接続。
- cloud最新snapshotとdraftの採用を結ぶ永続証跡、複数DB間での中断・復旧手順。
- 認証権限のUI、競合時の利用者操作、offline時に許可する操作。
- 大容量MSIの合計サイズ・メモリ・ブラウザ容量・転送再開・partial uploadの扱い。
- 独立Supabaseステージングの利用可能性と、DB/RLS/RPC/Storage/複数端末の実動作検証。

これらの実装・合成データ回帰・隔離環境検証を経る前に、通常保存を本番有効化しない。

### Stage 2Z-4C/Dの追加境界

CloudUpdateProvenanceの読み取り専用adapterで、初回resolved履歴のdigest・identityと実CloudBaseStoreの検証済み予約を結び付ける。origin frozenStorageRevisionとdraft generationは別フィールドで保持する。返す証跡はhistoricalかつrevalidation-required。2Z-4Dは`validatePrepared`による厳密な構造検査と`verifyPrepared`による各digestの再計算、更新journalの`claimReserved`による永続保持を追加する。Baseのexport `validateReservationRecord`は構造検査だけであり、原本BlobのSHA-256や科学的復元の代替ではない。

更新journalのread/claimは保存済みmetadataの整合性だけを検証する。snapshotSha256／previous*Sha256は包含するdigestに固定した履歴参照であり、証跡にない過去snapshot・直前rowの再検証ではない。現在の原本・科学的内容・remote baseのfresh再照合と、初回project DBの現行authority・初回journalの再読は後続orchestratorで行う。base DBとjournal DBの間で停止しても予約を解放せず、同じIDのread／完全一致retryで履歴を回復する。送信、採用、履歴解決、claim／予約解除は未実装。実行結果は対象HEADのCIで確認し、詳細はStage 2Z-4文書を参照する。

### Stage 2Z-4Eの追加境界

CloudUpdateBindingで、現行初回authority/baseline、初回resolved journal、実Base予約・原本/scienceの照合をclaimReservedの前後に接続した。完全一致expectedProvenanceだけで同一requestを回復し、記録後の取消/変化でも履歴を保持する。別DBの原子的commitやremote freshnessを保証しない。次は保存時remote base照合・server CASと受領復旧、結果採用証跡を実装する。通常UI、送信、claim/予約解除は未実装。

### Stage 2Z-5Aの追加境界

verifyReservedBaseで現行bindingと実Base.revalidateを接続し、選択snapshot/remote文書・全原本/scienceを照合する。receipt保持済み要求は照合開始前・後とも受領復旧専用として拒否する。常にrevalidation-requiredであり、送信処理や送信試行の排他は未実装。SQLは現行asset_pathsの再利用を許容することを確認した。既存原本pathを保持する予約payloadを、根拠なく新request prefixへ変更しない。次工程は永続送信試行管理とserver CAS/受領復旧/結果採用である。

### Stage 2Z-5Bの追加境界

更新journal v3のrecordSendAttemptは予約row全体CASで試行証跡を一度だけ追加する。同じIDでも再実行は復旧専用として拒否し、時間切れや別IDによる取り直しを行わない。二タブの一方だけが記録でき、取消/応答消失後も元row/claim/予約を保持する。verifyReservedBaseも試行済み要求を前後で拒否する。v1/v2からの追加upgrade、旧固定version拒否、receipt追加時の試行保持を回帰対象とした。

この低レベルAPI単体はfresh検証も実送信もしない。記録したのに未送信で停止する場合を安全側へ分類するため、復旧可能性の改善は次工程で扱う。次は統合sender内でfresh照合→試行CAS→server revision CASを接続し、同一requestの読取専用receipt復旧を作る。試行証跡や過去gate出力を持ち回って送信するAPIにはしない。receipt不存在だけで再送・解除しない。結果採用/解決/解除の永続証跡は別途必要である。

### Stage 2Z-5Cの追加境界

実送信に先立ちrecoverReservedReceiptで同一request/完全一致payloadの読取専用RPC照会を接続。現在bindingと初回baselineを前後比較し、receiptを厳密CASで保持する。不在でも試行/claim/予約を保持して再送しない。受領証跡は結果採用や最新remote原本検証を意味しない。次は統合senderと保存結果の検証・採用。詳細と合成テスト範囲はStage 2Z4を参照。

### Stage 2Z-5Dの追加境界

sendReservedが内部fresh検証・一方向試行CAS・server revision CAS保存を接続する。予約の既存asset pathsを再利用しsessionだけを取得する。試行後の失敗は元requestの読取復旧へ進み再送しない。受領保持までで、保存結果全原本/scienceの再取得検証、採用、解決/解除は未実装。非原子的なlocal DB/remote間の制約を維持する。通常UI・本番・実データには未接続。詳細はStage 2Z4文書。


### Stage 2Z-5Eの追加境界

verifyReservedResultは保持済み試行/receiptと現行bindingを必要とし、同一requestの受領再照会、予約payload/receiptに完全一致するremote文書、全原本SHA/bytes・scientific roundtripを検証する。前後のremote取得とlocal再照合の間に更新があれば拒否する。別端末が後続revisionへ進んだ場合は古いreceiptの結果をcurrentとして採用しない。返す観測はrevalidation-requiredで、永続採用証跡やcache更新、履歴解決/claim/予約解除は未実装。非原子的な確認境界を維持し、通常UI・本番・実データには未接続。次は特定の検証済み結果snapshotと採用証跡の永続化・中断復旧を設計する。

### Stage 2Z-5F-Aの追加境界

Base.captureExpectedはawait前固定した厳密7フィールドの期待snapshotだけを保存し、同一IDの競合・中断後には保存rowとremoteの全原本/scienceを再検証する。既存rowを上書きせず、postcommit失敗でも保持する。期待値はreceipt/authority検証の代替ではなく、出力は常にrevalidation-required。5Eとの接続、requestとsnapshotの一意な対応、永続採用証跡、複数DBの中断復旧は未実装。remote更新とBase DBのcommitは非原子的であり、最後の観測をcurrent cacheや新規送信権限としない。次工程で現行binding/receiptと対応証跡を接続するまで、初回fence・journal・claim・予約を変更しない。

### Stage 2Z-5F-Bの追加境界

`captureReservedResult`は現行binding・同一request受領再照会・5Eの全remote原本/science検証を内部実行し、receipt/予約payloadに固定したsnapshotをrequest IDで`captureExpected`へ保存する。更新journal v4の`recordResultSnapshot`は同じpending rowへの厳密対応追加CASであり、receipt/payloadから期待snapshot digestを再計算する。同一retryで初回時刻と証跡を保持し、Base保存のみ／対応記録済みの途中状態を区別して復旧する。記録後も実Base/remoteとbindingを再照合する。v1/v2/v3履歴を保持し、古い固定version接続を拒否する。

対応証跡は歴史的参照であり、採用完了・current cache・fresh権限ではない。低レベルjournal APIは他DBの実在を保証しない。全DB/remoteは非原子的で、postcommit失敗でもsnapshot/対応/receipt/claim/予約を保持する。後続remote revisionを古い保存結果として取り込まない。初回authority/fence/baseline、通常UI、Local only、公開リンクは変更しない。次は特定snapshotと対応履歴に基づく採用手順・採用証跡を設計する。解決/解除はまだ行わない。

### Stage 2Z-5G-A：採用準備と原子的遷移の境界

`prepareResultAdoption`は内部5F-Bのfresh検証を経て、origin（初回identity）、source（旧selection/draft世代とowner）、target（結果snapshot）、expectedJournal全rowをdomain-separated digest付きproposalへ固定する。hash後もbinding/journal/baselineを再照合する。出力はdetachedなprepared-reserved-update-adoption/revalidation-requiredで、永続採用やfresh権限ではない。

現行Baseはdraftと現在selection、予約と現在draftの一致を検査するため、selectionのみの更新は禁止する。次の採用実装は旧状態の完全一致CAS・結果snapshot照合・immutable採用履歴追加・作業状態終了をBase内の単一transactionにまとめ、履歴と原本を保持する必要がある。journal解決は別DBのため採用済み/journal未解決の復旧を設計する。今回DB version、selection、draft状態、claim/予約は変更しない。過去proposalの再利用で現在原本/remote確認を省略するAPIは持たない。


### Stage 2Z-5G-B: atomic Base adoption and retained closure

Base v5 adds immutable `resultAdoptions`, unique per project while journal resolution is pending. The integrated `adoptReservedResult` freshly prepares the receipt-bound result, verifies both original sets, then CASes the old selection/draft/reservation and target metadata in the same Base transaction that adds adoption history and advances selection. The adoption record closes old work without deleting draft heads/history, reservations or originals. Historical reservation reads continue against the old snapshot so cross-DB binding/recovery remains possible. New drafts remain blocked.

Precommit and postcommit guards compare the current authority/baseline and full pending journal. Remote/DBs remain non-atomic; a postcommit failure leaves historical adoption, never a fresh permission or a rollback claim. Exact request retries revalidate remote and retain the original adoption timestamp. Offline readResultAdoption verifies local evidence and bytes only. Journal resolution, claim/reservation release and another edit cycle remain unimplemented. See CLOUD_FIRST_STAGE2Z4.md for the schema and interruption matrix. Staging/UI/production remain disconnected.

### Stage 2Z-5G-C: verify adoption against the exact pending journal

`verifyResultAdoption` requires an existing Base adoption, freshly reconstructs the receipt-bound proposal from the current pending row, and compares its digest with the recorded adoption reference. It verifies strict adoption structure, adoption/previous-selection domains, target snapshot identity/revision/digest, current selection and closed draft, then rereads adoption/binding/journal/baseline. Historical evidence is retained on all failures. It neither creates adoption nor resolves/releases a request; internal preparation may perform existing exact snapshot/association retries. The output remains revalidation-required and must not become a reusable resolution capability. Base5/journal4 are unchanged. Next: exact resolution CAS and already-resolved recovery without new edit permission.

### Stage 2Z-5G-D: exact resolution and historical recovery

Update journal v5 preserves the original pending envelope and adds a strict full-adoption resolution via exact CAS. Proposal verification reconstructs the original pending state, never hashes the resolved envelope as a new proposal. The integrated first resolution freshly verifies the receipt-bound adoption, guards current Base/authority/binding after asynchronous hash verification and before transaction, and rereads evidence afterward. Already-resolved requests use a network-free historical recovery path with actual local Base byte/science verification. Every output remains revalidation-required; later remote revisions are not identified as old receipt results or asserted current.

Claims, reservations, source/result originals and all histories remain retained. No next editing cycle or claim release is enabled. Separate DB/remote non-atomicity and postcommit ambiguity persist. Next: evidence-bound claim/reservation closure and multi-cycle generation/history management, without interpreting historical resolution as current freshness or send permission. Staging/UI/production remain disconnected.

### Stage 2Z-5H-A: fresh resolved-result verification before closure

`verifyResolvedResultForClosure` requires an already-resolved request before invoking historical recovery, rechecks the exact receipt using the reserved payload, and uses actual Base revalidation against the adopted result snapshot. It then compares complete recovered history and the initial baseline across the network boundary. Later remote revisions or corrupt originals fail closed while preserving all histories/claims/reservations. Base5/journal5 stay unchanged. This is a revalidation-required observation, not durable closure, release permission or another editing cycle. Future closure must invoke fresh verification internally and persist evidence with recoverable cross-DB ordering; it must not accept this old output as a capability.

### Stage 2Z-5H-B: durable closure intent, with claims retained

Update journal v6 adds a strict closureIntent to a resolved request via exact CAS. It binds the complete original resolved envelope and adoption digest with separate digest domains, preserves first timestamps and all active claims, and verifies the association on read. Original pending reconstruction excludes the later resolution/intent fields so the adoption proposal remains unchanged. The integrated recordResolvedClosure invokes fresh resolved-result verification internally for first recording, then checks actual Base/authority/history after journal hashing and around commit. Existing intent recovery is network-free historical verification with local original/science checks, never fresh permission.

No reservation or claim is released; no next cycle is enabled. Cross-DB interruption is now distinguishable as resolved-only versus intent-recorded, both retaining all bytes and histories. Future Base closure correspondence and journal claim termination must preserve that evidence and use recoverable ordering; a historical intent alone cannot authorize editing/sending or assert current remote freshness. See Stage 2Z4 for the strict schema and recovery matrix. Base5 stays unchanged; v1-v5 update history upgrades to journal6 with old fixed-version/blocked refusal. UI/staging/production boundaries remain.

### Stage 2Z-5H-C: exact Base closure preparation

prepareBaseClosure requires an existing intent-bearing resolved request; it never creates the missing intent. It internally revalidates the exact receipt-bound remote result and actual local Base evidence, binds the complete journal/adoption and origin identities into a domain-separated proposal, and rechecks actual Base/history/baseline after hashing. It returns a memory-only revalidation-required proposal, not a durable Base closure or release capability. Base5/journal6 and all active claims/reservations remain unchanged.

The subsequent commit protocol must add immutable Base closure correspondence under exact adoption/selection/old-work CAS before recording journal claim termination. A Base-only committed state must recover with the same request and preserved originals/history. Current project-unique adoption and old draft/reservation assertions must be separated into historical and active views before another cycle is enabled. No past proposal or intent can replace fresh verification or authorize editing/sending. Detailed ordering and unimplemented boundaries are in Stage 2Z4.

### Stage 2Z-5H-D: immutable Base closure correspondence

Base v6 adds resultClosures without removing or modifying old records. recordResultClosure binds adoption/intent/proposal hashes, checks exact adoption/current selection/old draft/reservation and target metadata in one eight-store transaction, and adds an immutable domain-digested record. Reads validate the digest, actual adoption and both sets of original/scientific content. Exact retries keep the original timestamp; mismatched correspondence fails. The low-level hash inputs do not authenticate another DB or grant freshness.

Binding.recordBaseClosure internally prepares fresh receipt/remote/Base correspondence on every call, then checks current journal/history/authority/baseline after Base hashing and around commit. A Base-only committed record with the journal claim still occupied is a recoverable state. Postcommit cancellation, later remote revision or corruption leaves the evidence intact. Every return remains revalidation-required. Reservation/claim termination and subsequent editing remain disabled; historical/active separation and evidence-bound journal termination are the next steps. Base6/journal6, no production/UI activation or staging claim. See Stage 2Z4 for the schema, recovery states and regression coverage.

### Stage 2Z-5H-E: verify existing Base closure against current journal

verifyBaseClosure requires actual existing Base closure evidence without creating it. Internal fresh preparation revalidates receipt, remote and local originals/science, authority/history and exact journal/adoption correspondence. The verifier compares request/project/adoption/intent/proposal identities, independently hashes the strict closure row, rereads actual Base evidence and checks current local history, complete journal and baseline after hashing. Structural validateClosureRecord alone grants no integrity or freshness.

The result remains revalidation-required; no release or new editing is enabled. Before claim termination, the original active identity fields must remain reconstructible for immutable pending/resolved/intent digests and exact historical recovery. Base6/journal6, all originals/history/occupancy retained. Cross-DB/remote observations are not an atomic lock. Staging/UI/production boundaries remain unchanged.

### Stage 2Z-5H-F: journal claim termination preparation

Journal.prepareClaimTermination verifies the entire intent-bearing resolved history and exact Base closure correspondence, then binds original active identities, complete Base closure and the occupied-history digest into a domain-separated termination preparation. A final actual journal read must still equal the frozen input. Binding.prepareClaimTermination invokes fresh Base closure verification internally and checks actual Base/history/journal/baseline again after journal preparation. No persistent termination or release occurs; Base6/journal6 remain unchanged.

Future CAS must retain originalClaims so the original occupied pending/resolved/intent envelopes and proposal hashes remain reconstructible after active fields are removed. Catalog/read/retry must distinguish historical identity from active exclusion before new claims are allowed. A prepared digest is not fresh authority or a lock. All original bytes/history/claims remain; UI/staging/production boundaries remain unchanged.

### Stage 2Z-5H-G: evidence-bound journal claim termination

Journal v7 atomically adds immutable claimTermination evidence and removes only the active identity fields from the same resolved row. Original identities reconstruct the occupied history for all existing pending/resolved/intent/proposal digests. The terminal record binds the full Base closure, occupied-history digest and first termination time; read and retry revalidate the correspondence. Catalog active uniqueness excludes terminated rows, while a separate next-cycle guard still refuses new claims sharing a historical cloud/origin-local identity. Same-request retries are history reads, never reclamation or send permission.

Binding.terminateReservedClaim internally verifies fresh Base closure on the first transition, checks actual Base/history/journal/baseline after hashing through beforeCommit, performs exact CAS, then rereads all local evidence. An already terminated request recovers without network while still verifying actual Base originals/science, adoption/selection/closed draft, closure, authority and complete journals. Postcommit failures preserve terminal history. Cross-DB/remote observations remain non-atomic. Base v6 reservation/old draft/adoption/closure and all original bytes/initial fence/baseline stay intact. New editing and next-cycle claims remain disabled pending Base reservation termination and generation management. No UI/production activation or staging claim.

### Stage 2Z-5H-H：予約の論理終了と履歴の分離

Base DBv7のreservationTerminationsはrequest別のimmutable終了証跡を追加する。Binding.terminateReservedReservationは終了済みjournalを要求し、初回は同一request receipt/結果remoteのfresh照合と実Base/authority/全journal照合を内部実行する。Baseで元adoption/closure/current selection/旧draft/予約全rowと結果metadataのexact CASを行い、終了rowを単一transactionでaddする。journal終了全row、元予約、Base closureをdomain digestで結び、hash後guardとpostcommit再読で別DB変化を検査する。postcommit失敗は終了取消ではない。

readActiveSaveReservationだけが検証済み終了後にnullを返す。従来readSaveReservationは元rowを返して歴史的provenanceの復旧を維持し、全原本・旧draft・採用・closure・初回fence/baselineを保持する。終了済み同一requestは実原本/scienceと全対応をoffline再検証し、後続remoteを古い保存結果と混同しない。markerやactive=nullはfresh edit/send権限ではない。

DB/remote間に原子性はなく、journal終了済み/Base予約未終了、Base終了済み/応答不明を同一requestで復旧する。次編集サイクルのためのrequest別歴史読取、世代CAS、active pointerおよびproject unique制約の移行は後続工程である。現状のunique indexと旧draft headは維持し、新規claim/新編集を拒否する。通常UI・本番未接続、独立ステージング未検証。

### Stage 2Z-6A：current pointerと独立した要求履歴

Base.readRequestHistoryはproject/request IDで元予約と直接参照するdraft/selection、採用・closure・終了、両snapshotを同じreadonly transactionで取得する。全対応/domain・原本/scienceを検証し、非同期検証後の再読と再検証で変化を拒否する。current headsに依存せず、次世代への遷移後も同じrequestを復旧するための基盤である。Base/journal7維持。新規編集/claim/送信権限はまだ与えず、通常UIへの接続やunique indexの緩和は行わない。詳細はStage 2Z4末尾を参照。

2026-12-11の公開環境調査で、オンライン設定の接続先は既存mainと同じMSI_Data_Shareであり、publicテーブル一覧には既存projects/sections/rois等が存在する一方、cloud_projects_v1/cloud_asset_sessions_v1/cloud_save_receipts_v1は見当たらなかった。新しい保存機能にはアプリ実装だけでなくsupabase/cloud_private_v1.sqlの追加サーバー契約が必要である。テーブル一覧のメタデータのみ確認し、研究データ本文/原本の取得、SQL適用、Storage変更は行っていない。UI公開の依頼を既存データ移行やサーバー構造変更の承認に読み替えない。

### Stage 2Z-6B：要求履歴と現在参照の物理的分離

Base v8にproject keyのrequestHeads（projectId/requestId/selectionGeneration）を追加し、予約/採用/closure/終了のbyProjectを非uniqueへ移行する。予約addと参照addは同一transaction。移行はcatalog構造検証とindex/参照の作成を原子的に行い、失敗時は旧schema/全履歴/原本を保持する。project単位の操作は参照とcatalogの完全一致を要求し、参照欠落を修復しない。request別の歴史読取はcurrent referenceから独立する。

物理的に複数履歴を保持できる構造となるが、次世代CAS未実装のため現時点のプロトコルでは同一projectの複数要求を拒否し続ける。終了後も最後の参照を保持し、active=nullや移行成功をfresh権限にしない。次は終了済み歴史・次selection/draft世代・journal次claimの対応条件を実装する。journal7/初回fence/baseline維持。通常UIへの接続はまだない。2026-12-11に別途明示承認されたSupabase基盤SQLは適用済みであり、開発用Base v8の変更と区別する。詳細・移行試験はStage2Z4末尾を参照。

### Stage 2Z-6C：完了要求のread-only復旧をcurrent headから分離

Binding.recoverCompletedRequestは固定proofとrequest IDを用い、実Base.readRequestHistoryと実updateJournal.readを照合する。元/結果原本science、全Base/journal domain、初回resolved履歴と現行authority/baselineを検証し、Base終了証跡のterminal-journal/reservation/終了row digestを再計算する。hash後の全証跡再読で変更を拒否。current selection/draft/request head、ネットワーク、claim/解決/終了の書込みAPIを必要としない。終了済みterminateReservedReservationも同経路へ接続し、既存出力と初回時刻を保持する。

これは次世代headが進んだ後にも過去の完了要求を読めるための前提であり、次世代headを進める実装ではない。欠落したheadも修復せず、履歴の成功やactive=nullをfresh edit/send権限としない。Base v8 / journal v7、複数要求catalog拒否、NEXT_CYCLE_REQUIRED、初回fence/baselineと全原本履歴を維持する。別DB再読の非原子性、同一origin依存の信頼境界、全原本反復読取の性能上限未測定を引き継ぐ。詳細はCLOUD_FIRST_STAGE2Z4.mdのStage6Cを参照。

### Stage 2Z-6D：終了済み要求から次サイクルへ

Base v9ではbeginNextDraftが実完了履歴・fresh remote snapshot・旧selection/draft/予約/採用/closure/終了rowを照合し、新selectionと新draftの履歴/headを同一transactionで進める。draft command世代はproject内で連続し、cycleStartが直前の要求終了・terminal journal・旧draft digestに固定される。新予約とrequestHeads更新も原子的。catalogは終了済み前要求と次cycleStartの対応がある連続列のみ許可し、全履歴を保持する。

更新journal v8は新cycleのclaim時に実terminal前要求の全row/digestとorigin・初回履歴・draft/selection世代を確認し、最新の関連前要求exact CASとactive排他を行う。旧cycleStartなしclaimのNEXT_CYCLE_REQUIREDは維持。Binding.beginNextWorkingCopy/bindReservedが別DBの実完了証跡とbaselineを記録前後に再検証し、通常保存はfresh base＋一回だけの試行記録＋server revision CASに接続する。過去gate・履歴・active=nullだけをfresh権限にしない。

前要求の結果より新しいremoteも、新しい検証済みselectionとして次作業の基準にできる。過去receipt結果の再解釈ではない。原本・初回fence/baselineは不変、postcommit失敗時も証跡を保持する。旧固定version writerは再接続不可。実Supabase認証付きE2E、通常UI、初回履歴を持たない別PCの書込み参加と大規模性能検証は未完了。詳細/合成回帰範囲はCLOUD_FIRST_STAGE2Z4.md参照。

## Stage 2Z-6E 実環境の停止境界

独立Supabase branchの合成原本で、共有anon JWT＋custom x-cloud-token方式がCDN cache HIT時にcapability欠落読取を拒否できないことを再現した。SQL RLS単独試験では検出されなかったため、通常UI/本番有効化の阻害として扱う。実live検証は不合格であり、cacheNonce追加やassert緩和による回避は禁止。毎回権限を確認するserver/Edge経路（公開クライアントから直接原本へ到達不可）またはuser JWT/署名accessの境界を再設計・独立検証するまで継続しない。詳細は[CLOUD_FIRST_STAGING.md](CLOUD_FIRST_STAGING.md)。


## Stage 2Z-6F：Storage権限とCDNキャッシュの実環境修正

明示承認後、本番の新規cloud project/receipt/originalは件数読取で全0を確認。本番書込みなし。検証branchにcloud_storage_gateway_v1.sqlとJWT検証ありEdge cloud-originals-v1を適用し、clientはPOST gatewayのみ使用。service-only RPCがcapability/期限/project/current revision/manifestまたは未commit request prefixを転送前後に確認する。anon/authenticatedの直接Storage read/insertはrestrictive policyで拒否し、原本上書き/削除APIは追加しない。共有anon JWTだけでキャッシュ原本へ到達する旧経路を閉じる。既存cacheはSQLだけでは消えないため、検証bucketのみCDN purge後、旧URL拒否と正規原本読取・履歴保持を確認した。

非browser130/130、対象gateway/client unit、実Supabase SQL権限・scope・expiry検証、実Chromium初回＋2回更新/応答消失復旧/元baseline保持、warm後の無権限拒否と独立process期限切れ拒否を検証。原本/各DB/streamは非原子的で、送出済みbytesの回収や転送中の即時失効は保証しない。全手順・advisor・live試験と制限は[CLOUD_FIRST_STAGING.md](CLOUD_FIRST_STAGING.md)。本番への適用、通常UI、他PC書込み参加、大容量性能は未完了。新HEAD CIを別途確認する。

## Stage 2Z-6G：独立した閲覧画面

検証環境だけを許可するloopback previewへ一覧・最新版取得・原本/科学的内容検証・設定/注釈表示を接続した。元PCのDB/初回authority/journalなしに動作する。既存LatestCandidateの全検証と最終remote照合の成功後だけ表示し、キャンセル/通信断/パスワード変更/別選択で古い応答を無効化する。パスワード/候補を永続化せず、編集/保存/ローカル採用は接続しない。read sessionのserver側記録は発生する。通常UI/build inventoryは未変更、他PCの書込み権限を与えない。独立2 browser contextと実Supabase合成データでクリック操作を検証。起動手順・境界・CIは[CLOUD_FIRST_PREVIEW.md](CLOUD_FIRST_PREVIEW.md)参照。

## Stage 2Z-6H：UI向けの同一要求ワークフロー

予約作成済みのorigin要求を対象に、明示初回送信と中断復旧をCloudUpdateWorkflowへ集約する。既定recover/試行済みでは再送せず、受領不存在は保持して停止する。fresh照合/serverCAS/各DB exact CASは既存Binding APIを必ず通る。完了出力は歴史であり新規編集/送信権限ではない。通常ViewerのopenProject/queueSave/autoPublishへdetached候補を流す方式は採用しない。既存閲覧UIは閲覧専用のまま。次は管理されたorigin作業コピーと保存/復旧ボタンの接続。他PC書込み参加は別途認証・採用設計が必要。[CLOUD_FIRST_WORKFLOW.md](CLOUD_FIRST_WORKFLOW.md)参照。

## Stage 2Z-6I：初回から次編集までの操作接続

合成データ限定のworkbenchで初回authority作成→draft編集→保存/復旧→次cycleを接続する。表示済みdraft全rowをCAS期待値に使い、他タブの新しいrowを無条件で取得して上書きしない。catalogが保存する初回/request/次cycle IDは再試行の手がかりであり、実Base/journal/authority確認を置換しない。初回journal存在時は再送しない。通常viewerの旧local自動保存/公開とは接続せず、別PC参加の初回履歴を偽造しない。詳細は[CLOUD_FIRST_WORKBENCH.md](CLOUD_FIRST_WORKBENCH.md)。

## Stage 2Z-6J：通常アプリの独立検証環境

同一staging branchへ不足していた通常アプリのbaselineを単一transactionで追加した。16ファイルのSHA固定、cloud-only schema前提、既存credential/cloud/receipt/session/原本metadata/guardの前後不変検査により、resetやcloud SQL再実行を行わない。全27public tableのRLSとservice-only gateway制限を保持。通常manager/MRM/viewerをstagingだけへ接続するloopback launcherを追加し、実画面で認証・合成MRM保存/再読込・Local only作成/再読込を確認。既存cloud workbenchの初回＋2回更新/応答消失復旧も実Supabaseで再検証した。通常MSI cloud編集adapter・他PC書込み参加・大容量・本番は未完了。詳細と再現手順は[CLOUD_FIRST_STAGING_APP.md](CLOUD_FIRST_STAGING_APP.md)。

## Stage 2Z-6K-A：通常プロジェクト形式から管理draftへの保存adapter

CloudManagedEditorは既存draft/selection/予約不存在と内部fresh Base検証を必須にし、通常viewer形式のdetached projectを固定原本manifest/label bindingでserializeしてBase.updateDraft exact CASへ接続する。元local storageRevisionとdraft世代を混同しない。原本変更・未知field・旧公開情報は削って許可せず拒否。応答消失等は同じcommand/document/期待rowのretryだけを許可し、後続headへ進んだ履歴をcurrentへ戻さない。原本readは実Baseを再検証、原本write/delete/旧publish/送信APIなし。Base9/journal8を維持。通常UIのautosave/ボタンへの接続は次工程であり本段階では未接続。詳細は[CLOUD_FIRST_MANAGED_EDITOR.md](CLOUD_FIRST_MANAGED_EDITOR.md)。

## Stage 2Z-6K-B：通常MSIビューアーの管理下書き接続

独立staging launcherだけに通常viewerから生成するcloud-editor経路を追加。内部fresh照合後に既存draftを開き、通常の名称/メモ編集とautosaveをCloudManagedEditorのexact CASへ接続する。失敗commandを固定して先にretryし、後続入力はその成功後に別commandへ進む。原本readは実Base検証、全ProjectStorage APIを拒否からallowlistへ置換し、旧DB/原本書換え/公開へのfallbackをしない。明示クラウド保存は同一originの既存workbench workflowへ戻って実行する。新規合成fixtureは32×16 MSI二成分とHEで、既存原本を変更しない。

実Chromiumと独立SupabaseでMSI表示→通常編集→下書き保存→再読込→クラウド保存→次cycleを検証。通常Local only/MRMと既存workbenchの回帰も確認する。Base9/journal8・初回fence/baseline・全履歴原本保持。通常buildには追加せず、本番/他PC書込み参加/原本追加・差替え/全科学的UI操作と大容量性能は未完了。未commit入力はメモリ保持で、クラッシュ耐久性を主張しない。詳細は[CLOUD_FIRST_MANAGED_VIEWER.md](CLOUD_FIRST_MANAGED_VIEWER.md)。
