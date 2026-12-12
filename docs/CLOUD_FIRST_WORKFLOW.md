# Stage 2Z-6H — one reserved-request save/recovery workflow

The UI needs one save/recovery operation instead of manually calling send, receipt recovery, result adoption, resolution, closure and both terminations. `CloudUpdateWorkflow.runReservedUpdate` coordinates those existing verified operations for **one already reserved origin-identity request**. It creates no draft, reservation, request ID, authority or edit permission. The read-only preview remains read-only; normal UI integration and independent-PC write admission are still separate work.

## Contract

Load `cloud-update-workflow.js` after `cloud-update-provenance.js` and `cloud-update-binding.js`, or require it from Node. Supply the same trusted adapters and exact provenance required by Binding. Development opt-in is mandatory. The complete proof and scalar options are fixed before the first await.

```js
await CloudUpdateWorkflow.runReservedUpdate({
  enableDevelopment: true,
  expectedProvenance,
  storage, initialJournal, baseStore, updateJournal,
  client, masterPassword, signal,
  mode: 'recover' // default; never sends an unattempted request
});
```

Only an explicit save action passes `mode: 'send'` and an `attemptId` to the existing sender. Its fresh origin/Base verification, durable attempt CAS and server revision CAS remain authoritative. A prior preparation, observed snapshot, resolved row or UI output never replaces those checks.

| Durable entry state | Behavior |
|---|---|
| Reservation only / pending without attempt, recover mode | Bind the exact reservation to the journal if necessary; return `reserved-update-awaiting-explicit-send` without sending |
| Pending without attempt, send mode | Invoke the existing fresh sender once, then verify/adopt/resolve/close |
| Pending with attempt, either mode | Recover the same request's receipt; **never resend**, even if the user clicks save again |
| Attempt exists, receipt absent | Return `reserved-update-needs-receipt-recovery`; retain request, claim, reservation and attempt. No replacement request or inferred rollback |
| Pending with retained receipt | Re-query receipt, freshly verify/adopt the exact result, then resolve/close |
| Resolved / closure intent / Base closure only | Resume existing exact closure operations; no send or attempt creation |
| Journal claim terminated, Base reservation not terminated | Existing reservation termination performs its required fresh checks |
| Both terminations complete, including a later editing cycle | Recover immutable request-addressed history without reopening claims or requiring current-head freshness |

A pending receipt without a send attempt is rejected. Wrong request/proof, stale or corrupted evidence, unavailable originals, remote revision advancement, quota, cancellation and underlying errors propagate. There is no error retry loop, cleanup, ID regeneration, clock-based expiry, automatic resend or claim release outside the existing evidence-bound APIs.

Success is `completed-reserved-update-workflow` with request ID and the verified final row/history. All outcomes carry `cacheState: 'revalidation-required'`. “Completed” describes that request's durable historical lifecycle, not the freshness of a future editor/cache or permission for another save. Starting another cycle still requires `beginNextWorkingCopy` and its own fresh verification/generation CAS.

## Interruption and concurrency

Separate project/initial/Base/update databases, remote RPCs and original streams remain non-atomic. Each delegated operation checks its own exact state. Cancellation after a durable step or an exception after a successful server save does not undo that step. The caller retains the same proof/request and invokes this workflow again after examining the reported outcome. It must not create a new request to bypass an unresolved one.

Two tabs can both enter the coordinator. Existing journal attempt CAS permits only one sender; a losing tab can return a stale/recovery error or a receipt-recovery outcome. Callers must not interpret such an error as proof that nothing committed. Completed retries preserve initial timestamps and every original/history row. The coordinator does not issue a distributed lock or guarantee completion if the remote result has already advanced beyond the retained receipt.

The default recovery operation may persist a missing claim, receipt, adoption or closure; it is not a read-only API. It never sends an unattempted save. Historical recovery after completion remains network-free through existing request-history verification. Credentials are passed to existing operations in memory only and are absent from the workflow's returned status data. Adapter objects remain trusted same-origin code, not an authentication boundary.

## Validation and boundaries

Parent `e6923368bc65ed51693743588cbd8f68e4bb1524`, [CI 48754090288 attempt 1](https://github.com/Ryoma67744/Share_Test/actions/runs/48754090288): Ubuntu, Windows, PostgreSQL and all explicit Chromium/Windows packaging steps completed/success before implementation. No unfinished recorded automation run was observed; the existing task remains paused.

The dispatcher unit injects a postcommit failure at every delegated stage, checks restart recovery without resending, default no-send behavior, absent-receipt retention in both modes, frozen input, changed identity and cancellation after send. These are dispatcher tests with synthetic adapters; they do not replace real provenance or database verification.

The existing real Chromium update-journal regression adds end-to-end coordinator cycles using actual project/Base/initial/update databases and validated provenance: lost server response, receipt absence, quota during result adoption, reload, completed two-tab retries and concurrent first-send admission. Existing underlying single-operation assertions remain intact. Initial authority/baseline, originals and all older request histories remain unchanged and recoverable.

The opt-in real staging runner also uses the coordinator for a new explicit send and for receipt/adoption/closure recovery. It retains all existing missing-capability, warmed gateway, immutable-upload and stale-CAS assertions. Only generated synthetic projects are created; no production or research data is used. On 2026-12-11 JST, all 13 live checks passed on synthetic project `9819f391-7195-4602-8449-f2309104b364` (initial revision 1, updates 2 and 3). The non-browser/hosted MCP suite passed 132/132; targeted dispatcher tests were re-run after adding bind/receipt response-loss cases and passed. The final real Chromium regression also passed, including four next-working-copy cycles and simultaneous workflow first-send calls with exactly one server save. New-commit Ubuntu/Windows/PostgreSQL results must be checked separately; parent success is not the result for this change.

No DB version, SQL, Edge gateway, normal application entrypoint or read-only preview permission changes are introduced. Next: connect managed origin working copies and these status outcomes to explicit UI save/recover controls, then validate independent-PC write admission separately. Do not route a detached read-only candidate into the normal Viewer's local save/automatic publication path.
