# Stage 2Z-6K-B — ordinary MSI viewer on managed staging drafts

The staging launcher now serves `/viewer/cloud-editor.html`, generated in memory
from the ordinary viewer. It displays original MSI images and connects ordinary
project-name/memo edits and autosave to the reviewed `CloudManagedEditor`
adapter. Cloud submission remains an explicit action in the same-origin
workbench. This is an isolated development route, not a production deployment
or independent-PC write enrollment.

## Operate

Start `tools/staging-app.cjs` using the private configuration and explicit
staging confirmation in [CLOUD_FIRST_STAGING_APP.md](CLOUD_FIRST_STAGING_APP.md).
On the machine running that server, open
`http://127.0.0.1:8796/cloud-workbench.html`. Enter the staging password, create a
synthetic workspace, then follow **通常ビューアーでMSIを表示・名称とメモを編集**. New synthetic
workspaces contain a one-pixel HE image and a deterministic 32×16 CSV MSI source
with two channels; existing workspaces/originals are not rewritten.

Enter the password again to verify the current remote, all originals and the
managed draft before opening. Edit the ordinary project-name or memo controls.
Autosave or **下書きを保存／再試行** records a local managed draft; the status explicitly
says it has not yet been submitted to the cloud. Follow **クラウド保存・復旧画面へ**
after local saving succeeds, reopen the same workspace, and use **クラウドへ保存**.
After the validated workflow completes, **次の編集を開始** opens the next cycle.
Keep the same browser profile and port. Port 8795's standalone workbench has a
separate catalog and does not expose this ordinary-viewer link.

A second tab with an older displayed draft cannot overwrite the first tab.
Failure preserves the text and exact failed command in memory. Retry submits
that same command/document/expected row first; edits made afterward become a
new command only after that retry succeeds. Uncommitted screen input is not a
crash-durable draft: beforeunload warns about outstanding work, but browser/OS
termination can still lose uncommitted input. Copy it before discarding a stale
tab or reloading after failure. Already committed originals/history remain.

## Storage and capability boundary

The managed flag is immutable and injected only into the staging route. The
bootstrap requires loopback HTTP, the exact route/query shape and the fixed
staging URL. Missing/invalid bootstrap fails before ordinary project storage
opens. Initialization replaces every `ProjectStorage` method with a rejecting
function, then installs only scoped draft reads/writes, verified original reads,
empty archive-recovery queries and ephemeral derived-index access. It never
opens `desi-projects`. Original repair does not fall through to legacy Storage.

The bridge associates each displayed project object with its exact draft row.
It does not fetch a newer row to authorize a stale edit. It freezes command
input before asynchronous work and preserves pending-command identity across
quota/error retries. Non-plain or hidden/accessor root project fields are
rejected before cloning; the adapter applies its document/manifest checks.
Draft generation is never used as the original local storage revision.

Original import/add/delete/replacement, legacy publication, MRM registration
and archive transfer are unavailable in this route. Complete storage replacement,
fixed-manifest validation, the legacy client guard and explicit publish refusal
are the persistence boundary; hidden controls alone are not relied upon. Unknown
or unsupported project fields fail closed. Ordinary Local only/public-link
routes retain their previous storage/authentication behavior. No managed script
or route is added to the normal production/offline build inventory.

The workbench's existing authority, fresh base verification, request reservation,
server revision CAS, receipt recovery, adoption and termination remain mandatory.
Opening a viewer does not grant sending authority. `revalidation-required`
remains in force. Base9/journal8, initial fence/baseline and all originals/history
are unchanged. Browser DBs and remote requests remain non-atomic. Session owner
identity is coordination, not authentication against arbitrary same-origin code.

## Validation and limitations

Parent `0951bf5f587e212f23c75eff5ccfc3de8c7023aa`, CI `48773255860` attempt 1,
completed successfully on Ubuntu/Windows/PostgreSQL, including explicit browser
steps and Windows packaging, before implementation.

`tests/cloud_managed_viewer_browser_regression.cjs` uses real Chromium and
IndexedDB. Its default synthetic transport is an explicit step in both OS CI
jobs. It exercises actual 32×16 MSI rendering, ordinary name/memo controls,
quota rejection and exact failed-command retry before newer input, stale-tab
input retention, reload, original/legacy-write refusal, handoff to cloud save,
and opening the next cycle. It rejects any ordinary project DB opening and
any network destination/RPC outside the explicit staging allowlist.

Live mode requires `CLOUD_MANAGED_VIEWER_LIVE=1`,
`CLOUD_STAGING_CONFIRM=vpxctpsepiiztljgacgo`, private `CLOUD_STAGING_CONFIG`, and
Chromium. HTTPS is relayed through the executor's Node proxy; this does not
independently qualify every user's browser/proxy/CORS environment. The actual
staging run created only synthetic project
`f1980b81-8057-45a9-b422-def5daa871a1`; the repeat including quota recovery used
`cb85525a-5f4c-4ec4-9d6d-92bdfe82d43e`. Both displayed MSI, saved ordinary name/memo
edits, rejected a stale tab, reloaded, completed an explicit cloud update and
opened the next cycle. Two saves (initial plus update) succeeded. No originals,
research rows or production data were removed or changed.

Not yet qualified: every ROI/alignment/ratio/annotation operation in the ordinary
viewer, new/replaced original ingestion, independent-PC editing admission,
representative large-data performance, production security review/deployment.
Only the tested ordinary name/memo and generated MSI rendering paths are claimed.
A passing staging workflow is not completion of the production migration.

Local final validation: **137/137 non-browser tests passed**. Real Chromium
managed-viewer, existing workbench, ordinary staging manager/MRM/Local only,
and legacy publish regressions passed. The managed test also asserts the
generated image dimensions and raw MSI mean/max (32×16, 24/47). The final
legacy-sync-status guard was checked in the targeted synthetic Chromium rerun;
this display-only guard was added after the second live run began. Server
allowlist, syntax and diff checks passed. The offline-auth source assertion was
updated to require the additional exact managed-route exclusion while retaining
the offline/share conditions; no assertion was removed or weakened. During
test development, the immutable-history assertion was corrected to use the
actual `document.project.memo` schema. No timeout or skip was added. New HEAD CI
is required separately; parent CI success is not the new commit's result.
