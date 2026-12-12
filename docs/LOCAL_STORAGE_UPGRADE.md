# ローカル保存 DB v7 / Local storage DB v7

以下の v7 手順は PR #295 の開発版に対するものです。本番反映済みを意味しません。v7 は既知の旧クライアントによる書き込みを防ぐための更新であり、クラウドを正式な正本に切り替える操作ではありません。

## 更新手順

1. 旧版を開いているタブで保存を終え、重要なデータを原本付き Export ZIP として保管します。IndexedDB 内のコピーだけをバックアップにしないでください。
2. 旧版の管理・ビューアタブで保存・書き出しを終えて閉じてから、新版を開きます。接続を終了しない別タブが残る場合は、更新要求を失敗として終了します。そのタブを閉じた後に明示的に再試行してください。再読込で未保存編集を失わないよう、先に保存してください。アプリが強制的にページを再読込することはありません。
3. DB `desi-projects` を v7 に更新します。既存の project/blob 内容、位置合わせ・Ratio 設定、復旧情報、preferences は書き換えません。旧 project の revision 欠損は読込時だけ `0` と扱い、最初の保存で原子的に版を進めます。
4. 全クライアントを更新してください。旧 v4/v5/v6 固定クライアントは更新後の DB を開けません。古い無条件上書き、下書き設定やクラウド移行用の書き込み制限を無視した保存を防ぐための動作です。ブラウザーのデータを消さず、未保存内容の扱いを確認してから新版へ再読込してください。

v7 は管理画面とビューアの共通接続処理を使用します。画面と保存モジュールのバージョン・writer protocol が一致しない場合や、DB がこの版より新しい場合は、保存を進めずエラーにします。キャッシュされた古い保存モジュールへフォールバックしたり、バージョン指定を外して接続したりしません。更新待ちで失敗した要求が、後から勝手に DB を更新することも防ぎます。

Local only プロジェクトは引き続き参照・編集できます。開発用に書き込み制限を設定したプロジェクトだけがその制限の対象です。制限されたプロジェクトが参照する原本は、他のプロジェクトと共有されていてもファイル名を変更できません。クラウド保存要求の pending journal は別の DB に保持され、この更新では解決・削除しません。

この仕組みは既知の固定バージョンの旧アプリを排除するものです。同じ origin の任意のスクリプトが IndexedDB を直接書き換えることまで、DB バージョンだけで禁止できるものではありません。

## 既存の v5/v6 保存・復旧機能

v5 は `project_recovery`、`blob_pins`、`archive_jobs` を追加します。保存は project と一覧索引を同じ transaction で確定し、保存元の `storageRevision` が一致しないと永続下書きに退避します。削除済み ID を古い編集から復活させません。新規作成・ZIP/サーバ取込は create-only で、ID 衝突時は新しい ID を発行します。

v6 はブラウザー単位の `preferences` を追加します。回復用下書きの自動作成は初期 ON で、管理画面・master ビューア上部の **回復・設定** から変更できます。この入口は 0 件でも利用でき、既存の下書きの確認・復元にも使えます。各保存 transaction が最新の設定を読むため、別タブにも適用されます。OFF では新しい競合下書きと編集セッションの project コピーを作りませんが、CAS による競合拒否と編集中の原本 pin は維持します。既存の下書きは設定変更で削除しません。設定は project や共有・ZIP のデータには含めません。

回復 UI は通常時に右下へ表示せず、新たな回復項目・保存競合・回復情報の読み込み失敗がある場合だけ閉じられる通知を表示します。OFF 時の競合も、編集が退避されていないことを通知します。閉じても下書きは削除しません。同一ページ内の focus 等で同じ項目を再通知せず、項目の更新や新たな競合は再通知します。ページ再読み込み時は未解決の下書きを再通知します。以前のこの UI 調整自体は DB バージョン、保存処理、原本の保持・削除条件を変更していません。

終了した編集セッションは Web Lock を取得した状態で確認します。正常保存後の revision が一致し、保持原本も全て保存済み project が参照している場合は重複した回復候補を除去します。OFF で作られたコピーなしのセッションは、他の project・下書き・job 等が参照していない原本だけを解放します。古いセッション、未保存の追加原本、生存状態が不明なセッションはこの重複整理の対象にしません。

回復した下書きは新 ID と共有先を持たないコピーになります。編集中の原本は project の読込と同じ transaction で pin し、同じタブで追加した原本も保存前から保持します。正常な切替・終了では保持を解放します。終了処理が完了したか不明な場合は保持が残り、Web Locks によって他の生存タブが使っていないことを確認した上で、管理画面から復元・明示破棄できます。期限だけで消しません。Web Locks が利用できない環境では閉じたタブの自動判定・解放を行わず、安全側で保持します。

原本の blob ID は不変です。ファイル差替えは新 ID を使い、同 ID の bytes 上書きを拒否します。ファイル名だけの変更は専用 API で更新します。全削除/GC は project、下書き、tab/job pin、archive staging の参照を確認します。参照がある間は、削除操作後もディスク使用量がすぐ減らないことがあります。

## ロールバック

DB を旧版に戻したり削除したりしないでください。アプリを戻す場合も v7 の共通接続処理、画面と保存モジュールの互換性確認、下書き設定、write fence と CAS 境界を保持したビルドが必要です。旧 v6 コードをそのまま再配布するとローカル DB を開けなくなります。復旧のために DB を削除・再作成したり、schema version を引き下げたりしないでください。サーバ側 publish CAS / legacy writer 遮断は別の SQL 移行であり、このローカル DB 更新だけでは代替できません。v7 の接続対策に追加のサーバ SQL は不要です。

## 公開時の位置合わせ欠落の復旧（v2026-12-03.1）

通常のローカル編集画面には、共有先専用の master／共有の位置合わせ切替を表示しません。共有用の控えがない状態で切替が実行されても、ローカルの位置合わせを消さないようにしています。

「位置合わせの復旧が必要」と表示された場合は、**未公開の変更**を開きます。公開版・現在の内容・前回の送信内容を別々に比較します。現在の内容に欠落がある場合、原本の識別情報、切片ID、座標グループ、変換の互換性を確認できたものに **欠落した位置合わせを復元** が表示されます。

復元はローカルの全切片・ROI・Memo・現在の画像を保持し、不足する位置合わせと必要なHE/IF原本だけを補います。復元前のプロジェクトは共有先から切り離した独立コピーとしてProjectsに残します。コピー作成と修復を同じ保存処理で確定するため、容量不足や別タブの編集があれば両方とも反映しません。異なるHE/IF原本、新しいローカル位置合わせ、未確認の座標系などがある場合は、自動補完を止めて理由を示します。

復元後は **位置合わせ復元済み・公開の確認待ち** になります。クリックして公開版と比較し、内容を確認してから公開してください。復元だけでは公開版番号を進めません。古い送信の成功結果を先に確認した上で、新しい要求IDと現在の内容を使って公開します。別PCで公開版が変わった場合は再比較が必要です。

サーバーが位置合わせ欠落を確定して拒否した送信内容は、自動・手動の通常再送から除外します。通信断で結果が分からない場合は、同じ要求IDの完了記録を照会する従来の処理を維持します。今回の変更に追加のDB移行・SQLの適用は不要です。

## English operational notes

The v7 instructions describe the PR #295 development build, not a completed production rollout or cloud authority migration. Finish saving in old tabs, export important projects with originals, close the old tabs, and then load the new build. The v7 upgrade keeps existing project/scientific data, originals, recovery records and preferences intact. Legacy projects receive a read-only revision-zero token; their first successful save advances the revision atomically. Do not erase browser data when an old fixed-v4/v5/v6 page reports a version error: preserve unsaved work before updating/reloading the page.

Manager and viewer use one explicit-version connection implementation and require a matching storage module/writer protocol. An incompatible cached module or future DB schema fails closed; there is no versionless fallback. A blocked upgrade fails explicitly. Close the blocking old tabs after saving their work, then retry. The abandoned request cannot silently upgrade the DB later. A future/deletion version change closes the connection and requires updated page code, without forcing a reload that would discard editor memory.

Unfenced Local only projects remain usable. A filename change is refused when any fenced project references that blob, including a blob shared with an unfenced project. The separate cloud pending journal is neither resolved nor deleted by this upgrade. This barrier excludes known fixed-version legacy application writers; it is not an access-control boundary against arbitrary same-origin/versionless IndexedDB writes.

Project saves and summaries commit together using an expected revision. Conflicting edits become durable recovery drafts when automatic recovery is enabled (the default). DB v6 adds a browser-wide preference, read within each save transaction. When disabled, conflicts still fail without overwriting the saved project, but no new recovery snapshot is made. Existing drafts remain available. This preference is not exported or published. Deleted projects cannot be resurrected by stale saves. Creation and import are create-only; an ID collision allocates a fresh local ID. Recovery produces an independent, unlinked copy.

The **回復・設定** (Recovery and settings) entry near Help at the top of the manager and master viewer remains available with zero drafts. The bottom-right notification appears only for a new recovery item, a save conflict (including conflicts with recovery off), or a recovery-information read failure. Dismissing it does not delete drafts. Focus changes on the same page do not repeat an acknowledged item; updated items and new conflicts notify again. Reloading the page notifies again if unresolved drafts remain. That earlier UI change itself did not change the DB version, save operations, or original-file retention and deletion rules.

Editing-tab pins are created atomically with project reads and retain newly added originals before their project save. Normal switching/closing releases retention; uncertain or abnormal termination leaves a durable snapshot. Web Locks prevent recovery/discard of live sessions. Closed sessions can be restored or explicitly discarded in the manager. There is no expiry-based deletion; without Web Locks, uncertain sessions remain retained. Every original deletion checks projects, recovery drafts, session/job pins and archive staging references.

DB v6 omits redundant ended-session snapshots only when a successful-save marker, the current revision and all retained originals agree. Snapshot-free sessions created with recovery disabled retain originals while active; cleanup holds their Web Lock and rechecks every reference. Legacy/unknown sessions and unsaved extra originals remain protected.

Blob IDs identify immutable original bytes; replacements require a new ID. Filename-only changes use a metadata patch with the fenced-reference guard. Disk usage may remain until dependent tabs/jobs or recovery drafts release their references. For rollback, keep the v7-capable connection, module compatibility check, recovery preferences, write fence and CAS boundary: never downgrade, delete or recreate the database. A fixed-v6 build cannot reopen an upgraded DB. Server publish CAS and disabling legacy writers require their own SQL migration; this v7 connection change requires no additional server SQL.
