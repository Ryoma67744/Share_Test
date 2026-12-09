# Stage 2V — local writer audit

Audit baseline: PR #295 at `b4064918b685e67c6a39f6e6d992f57c29d69769`; legacy main at `ed327edbd52943d20be19118515588bbdc32e6fb`. This is a source audit of application-owned IndexedDB access, not evidence of data loss and not a security boundary against arbitrary same-origin code. Production data, Supabase, and the pending journal were not migrated by this audit.

## Confirmed legacy gap

Both manager and viewer used `desi-projects` version 6 at the two commits above. Their HTML blobs were identical. Legacy main's `ProjectStoreSafety` does not read `cloud-write-fence-v1:*`; a legacy tab can read the latest storage revision and then update or delete that project. Legacy `deleteProject` can also delete originals that have no remaining references. A new preference row alone does not trigger an IndexedDB version change. Consequently the Stage 2S/2T fence is not sufficient for cloud authority adoption while known v6 writers can still connect.

The pre-existing `onversionchange` handlers already close the connection and clear its cached Promise. The pre-existing `onblocked` handlers only notify and keep waiting. These handlers were not absent; they did not establish a new version boundary for the cloud fence.

## Application-owned access inventory

Function names below identify the audited boundaries; line numbers change as the connection implementation is updated.

| Entry point | Stores or data affected | Existing guard / Stage 2W action |
|---|---|---|
| `index.html` and `viewer/index.html`: `ProjectStorage.open` | Project DB connection and schema | Stage 2W uses a shared explicit-v7 connection and checks the matching storage module/writer protocol. Known fixed-v6 clients cannot reopen v7. |
| `project-store-safety.js`: `getProject` with activation, `putProject`, `patchProject`, `deleteProject` | Projects, summaries, editing pins, recovery state; referenced originals during deletion | Fence check in the same transaction as the operation; project revision CAS remains. Creation remains create-only where required. |
| `recordPublishReceipt`, `recordPublishRejection` | Local publication state | Delegate to `patchProject`, including its fence and CAS boundary. |
| `replaceProjectFromServer`, `repairProjectAlignment` | Project/scientific state, independent backup, image references | Fence check and exact baseline/lease checks inside the transaction. Preserve the existing atomic backup/repair behavior. |
| `putBlob` | Original bytes and usage pins | Existing blob IDs cannot be overwritten. New identity is required for different bytes. |
| `renameBlob` | Original record's `filename`, not bytes | Baseline lacked a fence check. Stage 2W checks all referencing projects in the same `projects`/`preferences`/`blobs` transaction; a reference from any fenced project rejects the rename. |
| `deleteBlob`, `deleteProject`, `discardRecovery`, inactive session/lease reclamation | Original deletion | Recompute references from projects, recovery drafts, pins and archive jobs; ownership and Web Lock checks apply to the relevant cleanup paths. Fencing does not replace reference retention. |
| `beginBlobLease`, `pinBlobLease`, `getBlobWithLease`, `finishBlobLease`, `pinBlobs`, `releaseBlobPins` | Usage/ownership pins and load-owned original lifetime | Lease identity/owner checks and live-session handling; cleanup retains still-referenced originals. These are retention bookkeeping, not project authority adoption. |
| `restoreRecovery` | New project plus summary; recovery source removed after restoration | Allocate a new unused ID and detach sharing state. Does not overwrite the fenced source project. |
| `setRecoveryEnabled` | Browser-wide recovery preference; editing pin metadata | Explicit preference change, not project data deletion or cloud fence removal. Existing recovery drafts remain. |
| Manager `listSummaries`, viewer `listProjects` backfill | `project_index` | Direct `clear`/`put` of derived summaries, using the project scan and summary rebuild in one transaction. Project/scientific records are read, not rewritten. Uses the shared v7 connection in Stage 2W. |
| Viewer `putPqIndex`, `deletePqIndex` | `pq_index` | Direct derived parquet-index cache writes, not original-file writes. Uses the shared v7 connection in Stage 2W. |
| `viewer/project-archive.js`: `withImport` | New project, staging blobs, pins, archive jobs | Forces `createOnly: true`. Cleanup uses owner-qualified `deleteBlob` plus reference checks. Import/export recovery uses Web Locks and retains uncertain live work. |
| `offline/local-mrm.js`: `visitLocalProjects` | `projects` read only | Intentional versionless open; aborts `onupgradeneeded` so an absent DB is not created, uses a readonly cursor and closes on `versionchange`. This is not a writer and is not removed by Stage 2W. |
| `viewer/tic-cache.js` | Separate `desi-render-cache` DB, `tic` store | Disposable rendered-image cache. No project/original stores or shared transactions. |
| `viewer/cloud-pending-journal.js` | Separate `desi-cloud-pending-v1` DB, `pending` store | Exact pending input, request claim and verification CAS; no pending resolution/deletion API. The project DB upgrade must not change this DB. |

## Cached clients and scope

The non-vendor application JavaScript/HTML scan found no service-worker registration. Browser HTTP caches and already-loaded tabs still matter: new HTML paired with old safety code must fail before opening a writable database. Stage 2W therefore checks module version, writer protocol and the required connection API, as well as using a consistent script cache revision.

Schema versioning excludes the known application clients that open a fixed older version. A same-origin script can still call `indexedDB.open('desi-projects')` without a version and write directly. IndexedDB versions are not permissions. The retained derived-cache writers and readonly MRM reader above are reviewed exceptions; no guarantee is made for injected scripts, developer-console writes, extensions, unknown forks or unreviewed future writers. Such access remains outside the managed-client guarantee and must not be used as evidence that cloud authority is safe.

## Follow-up gate

Stage 2W addresses the managed legacy client and metadata-rename gaps. Its tests must cover real old/new tabs, blocked/late opens, mixed assets, future schema refusal and preservation of originals/scientific records. Authority transition, pending resolution, ordinary cloud saves and actual Supabase staging validation remain separate unfinished steps. Do not merge or deploy PR #295 on the basis of this audit alone.
