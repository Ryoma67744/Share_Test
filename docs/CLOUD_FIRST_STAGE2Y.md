# Stage 2Y — 初回保存要求の解決と履歴保持

Stage 2Xでクラウド正本の選択を記録した後、初回保存要求を`pending`から`resolved`へ進める開発専用の処理を追加する。元の要求を削除せず、同じjournal rowに解決証跡を追加する。解決は初回保存の履歴上の完了を意味し、ローカルキャッシュの鮮度、通常編集、次の保存の許可を意味しない。

PR #295はDraftを維持する。通常UIへの接続、本番SQL・Storage設定の適用、既存研究データの移行はこの段階の対象外である。

## 対象と前提

- 初回要求の`expectedRevision === 0`、保存受領revision 1に限定する。
- Stage 2Xのdurable authority、exact marker、write fenceと元のpending rowが必要。authorityが存在しない場合に、この処理からauthorityを作成しない。
- project DBはversion 7、writer protocol 1を要求するStage 2Xの読み取り・検証経路を使用する。通常storeの書き込み制限を解除しない。
- `CloudPendingJournal.create({enableCloudResolutionDevelopment: true})`が`resolveVerifiedAuthority`を公開する。
- orchestrationは`CloudPendingResolution.resolveVerifiedPending({...args, enableDevelopment: true})`を使用する。既存manager/viewerはこのAPIへ接続しない。
- 実装は`viewer/cloud-pending-journal.js`と`viewer/cloud-pending-resolution.js`に置く。Stage 2Xそのものの新規authority選択動作は変更しない。

## 保持する履歴

journal DBのschema versionは1、object storeは従来の`pending`、keyはcloud `projectId`のままとする。`resolved`になってもrowを削除せず、同じcloud UUIDに新しい初回要求を入れる空きを作らない。

保持する元の内容：

- `protocol`、`projectId`、`createdAt`
- `input`全体：request ID、cloud/local ID、期待revision、科学的文書、原本manifest、asset paths等
- 既存の任意の`verification`証跡

変更する内容は`state: 'resolved'`と、以下の`resolution`の追加だけである。

| フィールド | 内容 |
|---|---|
| `protocol` | `1` |
| `kind` | `cloud-authority-resolution-development` |
| `authority` | Stage 2Xで記録済みのauthority全体の完全一致コピー |
| `observedRevision` | 解決前のfresh verificationで観測したcloud revision |
| `cacheState` | その観測時の`verified-at-observation`または`refresh-required` |
| `resolvedAt` | journal transactionで最初に解決した時刻 |

`authority`はcloud/local/request ID、元payloadのSHA-256、検証済みrevision、local revision、marker、fence、最小receipt、DB/writer version、cache policy、authority記録時刻を含む。authority・marker・fence・receiptと解決証跡は厳密なフィールド集合を検査し、認証情報や余分なcapabilityを受け入れない。任意の`verification`がある場合は同じmarkerに結び付いていなければならない。

## Fresh verificationから解決まで

`resolveVerifiedPending(args)`の未解決要求に対する手順：

1. journalの元rowと、project DBのauthority/baselineを読み取る。
2. `CloudAuthority.verifyRecordedAuthority(args)`を実行する。元payload digest、receipt、科学的復元、local原本、marker/fence、version barrier、editing session/recovery draftの不存在を検証する。cloud revision 1の場合は全remote原本も再取得・照合する。
3. fresh verificationのauthorityが、最初に読んだdurable authorityと完全一致することを確認する。
4. journal row、authority、local baselineを再読し、変化を拒否する。
5. journalの`resolveVerifiedAuthority({expectedRow, authority, observedRevision, cacheState})`で完全一致CASを実行する。
6. 返された解決履歴を厳密に検査し、元payload digestを再計算する。journalとproject DBを再読し、authority/baselineの変化や異なるjournal rowを成功扱いしない。

返り値は次の形である。

```js
{
  state: 'cloud-authority-resolved',
  resolution,                       // 保存された履歴証跡
  cacheState: 'revalidation-required',
  alreadyResolved: false           // 最初からresolvedを読み取ったretryならtrue
}
```

トップレベルの`cacheState`は常に`revalidation-required`である。`resolution.cacheState`は過去の観測結果なので、現在のキャッシュ利用可否と混同しない。

## Journal内で原子的に行うこと

`resolveVerifiedAuthority`は引数を非同期処理の前にコピーする。単一readwrite transaction内で現在のrowを読み、次を確認する。

- 元rowがprotocol、identity、初回revision、文書schema、任意のverificationを満たす。
- authorityの構造と、元の要求・marker・fence・receiptとの結び付きが有効である。
- `observedRevision`は1以上であり、`cacheState`はそのrevisionに対応する。
- 現在のpending rowが、`expectedRow`と完全一致する。キーの有無と配列順序も比較する。

すでにresolvedなら、保存済みrowから解決情報を除いた元pendingが`expectedRow`と完全一致し、authorityも完全一致する場合だけ、最初の解決履歴をそのまま返す。二つのタブで同じ要求を解決した場合も、最初の時刻・観測結果を後から上書きしない。異なる元rowまたはauthorityは拒否する。

この低レベルAPIが証明するのはjournal内の完全一致CASだけである。別DBにあるauthorityの実在やcloud原本のfreshな検証を、呼出し引数の形だけで証明できない。実行経路には上記orchestrationが必要である。

## 再起動・通信断・別DB間の競合

project DB、journal DB、cloudは単一transactionにできない。Stage 2Xの借用lease内で行う科学的検証が完了した後にjournal CASへ進むため、この処理全体が一つの原子的な原本検証・解決transactionであるとは主張しない。解決前後の再読と、継続するwrite fence/authorityによる通常書き込み禁止を使う。

| 事象 | 動作 |
|---|---|
| authority未記録、不一致、原本不一致、fresh verification失敗 | pendingを解決しない。原本・fence・証跡を保持する。 |
| journal CAS開始前に通信断または取消 | pendingを保持する。新request IDや自動再送を作らない。 |
| journal CAS前に元rowが変化 | stale CASとして拒否する。新しいrowを上書きしない。 |
| journal transactionがabort | pendingのまま保持する。 |
| journal commit後に応答消失・取消・後続確認失敗 | resolved履歴を保持する。pendingへの巻き戻し、fence解除、ローカル正本への復帰をしない。 |
| 解決前後のproject DB観測が変化 | 成功を返さない。journalがcommit済みの可能性を保持し、再読による復旧へ進む。 |
| cloudがrevision 1より先へ進んでいる | 既存authorityに基づき初回要求の履歴を検証する。新revisionの科学的内容を検証済みとせず、`refresh-required`を履歴に記録する。 |
| 同一要求の二タブCAS | 同じ元row・authorityなら同じ最初の履歴を返す。別の証跡は拒否する。 |

resolved rowからのorchestration retryは、厳密な解決履歴、元payload digest、durable authorityとの一致、journalの安定性を確認する。過去のpendingを偽造してStage 2Xへ渡さず、クラウド通信も再送も行わない。この経路は履歴の再取得であり、local/remote原本のfreshな再検証や最新revisionの取得ではない。

`journal.recover`もresolved rowでは`resolved-history`を返し、receipt callbackを呼ばない。この低レベルの読み取りはproject DBの現行authorityまで検証するものではない。現在の保存先に関する判断には、orchestrationと後続の最新cloud検証が必要である。

post-CAS確認までに検出できなかった将来の状態変化を防ぐ分散lockは存在しない。したがって解決履歴は次の編集・保存権限を与えない。Stage 2Wと同様、任意の同一origin直接IndexedDB改変を排除するセキュリティ境界ではない。

## 既存の呼出し経路との互換性

- `read`は有効なpendingとresolvedを返す。不正なフィールドや不整合な履歴は拒否する。
- `record`は既存pendingの完全一致retryだけを許す。resolvedへの同じrequestの再記録も拒否する。
- `claimInitial`はpending/resolvedの両方を確認し、同じcloud UUIDまたはlocal IDの新しい初回要求を拒否する。
- `submitInitial`はjournalにrowがある場合、ネットワーク送信前に拒否する。解決済みだから初回送信を再開する経路はない。
- `retainVerification`はpending限定である。resolvedの履歴を後から変更しない。
- Stage 2Xや以前のpending専用復旧gateはresolvedをpendingとして扱わない。
- 旧journalコードは`state !== 'pending'`を拒否するため、resolvedを空きスロットと誤認して上書きしない。この範囲のためにjournal schemaを引き上げたりDBを再作成したりしない。

Local onlyの通常操作と既存公開リンクの実装を、この段階で切り替えない。対象クラウド正本のproject、project_index、原本blob、marker、fence、authorityは解決処理によって書き換えない。

## 回帰検証と残工程

```sh
node tests/cloud_pending_resolution_journal_regression.cjs
node tests/cloud_pending_resolution_regression.cjs
node tests/cloud_pending_resolution_browser_regression.cjs
node tools/test.cjs
```

journal単体では厳密なCAS、同一履歴のidempotence、構造不正・異なるidentityの拒否、元payload保持、新しい初回要求の拒否を検証する。orchestrationではfresh verification、通信断・取消、別DBの変化、応答消失後の履歴復旧を検証する。実Chromiumでは隔離されたproject/journal DBと合成原本を用い、複数タブ、reload、原本SHA-256と関連レコードの保持を検証する。browser suiteはGitHub Actionsの明示stepで実行する。

実行結果は対象commit、CI run、attemptごとに別途記録する。この文書だけを根拠にCIや実Supabase・本番検証を合格としない。

次は[Stage 2Z設計](CLOUD_FIRST_STAGE2Z_DESIGN.md)に従い、最新cloudの検証、複数要求の履歴と排他、管理された作業領域、2回目以降の保存・復旧を設計・検証する。解決済み初回rowを削除して次の要求を入れる実装は行わない。
