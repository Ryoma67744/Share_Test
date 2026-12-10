# Stage 2Z-2A — 更新要求の履歴とactive claimの隔離試作

`viewer/cloud-update-journal.js`は開発専用のclaim/readだけを実装する。通常保存、remote送信、cache採用、claim解除・履歴解決は未実装である。PR #295はDraftを維持し、本番や既存研究データへ適用しない。

## APIと永続化

`CloudUpdateJournal.create({indexedDB,dbName,enableDevelopment:true,subtle})`で作成する。dbNameは明示的な`cloud-update-dev-`接頭辞を要求し、既存project DB・初回pending DBを開かない。DB version 1の`requests` storeにrequest IDをkeyとする行を追加する。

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
