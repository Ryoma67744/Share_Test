# Stage 2Z-6I — operator-driven synthetic cloud editing

The isolated workbench now exposes initial save, managed draft editing, explicit cloud save, receipt-only recovery and next-cycle creation as clickable operations. It uses the real initial-authority/Base/journal/workflow modules and the staging gateway. The first editable fields are project name and memo; all other scientific fields and original bindings are retained and verified by the existing draft protocol.

This is a synthetic-data validation surface, **not completion of the ordinary MSI viewer integration or independent-PC editing**. It creates fresh generated HE and 32×16 two-channel CSV MSI originals instead of importing research files (the MSI fixture was added in Stage 6K-B). The normal application, Local only, public links, production configuration and initial frozen baselines are not changed.

## Run and operate

```sh
CLOUD_STAGING_CONFIRM=vpxctpsepiiztljgacgo \
CLOUD_STAGING_CONFIG=/absolute/path/to/private-staging-config.json \
node tools/cloud-workbench.cjs
```

Open `http://127.0.0.1:8795` in the same browser each time. The external configuration supplies the reviewed staging `baseUrl` and public `anonKey` only; the server projects those fields and does not serve the config file/password. Enter the staging password in the page. Keep the same origin/port/browser profile to recover persisted work; `CLOUD_WORKBENCH_PORT` can select another fixed port but its browser storage is separate.

1. Choose **合成プロジェクトを新規作成**. A unique workspace identity is durably recorded before initial save. The generated original, initial local project, remote project and initial journal are retained on failure.
2. Edit the name/memo. **下書きを保存** records an exact-generation local draft and performs scientific/original verification; it does not send a cloud save.
3. **クラウドへ保存** reserves the exact draft and invokes the Stage 6H workflow. After reservation, editing is disabled. An existing attempt can only recover its receipt, never send again.
4. After interruption/reload, enter the password, choose **このブラウザの一覧を読む**, select the same workspace and **開く** or **保存状態を復旧**. An absent receipt remains unresolved. Do not create a replacement request for that workspace.
5. After complete adoption/termination, **次の編集を開始** captures/revalidates the current remote and invokes the existing generation-linked next-cycle operation. Historical completion is not a freshness permission.

A failed local edit keeps its uncommitted text on screen and reports that it was not confirmed. Copy text you need before explicitly reopening. Cancel may occur after a durable commit: originals, pending requests and history remain. Disconnect/pagehide clears visible content/password; it does not erase any database. No password is stored in the workspace catalog, draft, request, URL or public config.

## Data boundaries and concurrency

The workspace catalog contains only IDs. It is navigation/retry metadata, not proof or authority. Per-workspace project, initial journal, Base and update databases use explicit development namespaces; `desi-projects` is not opened. All actual authority, original hashes/bytes, scientific content, receipt and CAS checks continue through existing modules. Planned request IDs are stored with the exact draft-command key; next-cycle IDs are stored against the predecessor request. A catalog failure cannot authorize a send. The owner ID is same-origin coordination, not per-user authentication.

Draft edits use the row displayed by that tab as the expected value. Another tab's update therefore causes a stale-CAS refusal instead of silently taking the latest row and overwriting its edits. Browser restart retrieves actual verified stores. A second browser profile has no originating history and no editable workspace; the separate read-only preview remains available for reading remote projects. No origin proof is fabricated or copied from another PC.

Initial submit never runs again when its initial journal row exists. Recovery queries that same request and performs the existing marker/fence/authority/resolution operations. Interrupted remote creation retains the catalog identity and checks the same remote ID on reopen. Original write/update/delete or history cleanup APIs are not exposed in this UI. Snapshot/catalog-only and cross-database interruption states are retained; separate databases, RPCs and streams are non-atomic.

The server binds loopback, uses exact resources/Host/Origin/method checks and CSP/no-store headers, and admits only the reviewed staging URL. Normal web/offline build inventories are unchanged. The UI lists local workspaces, not every remote project as editable. It does not add source files, remove sections, edit ROI geometry, enroll independent PCs, publish links or deploy to production.

## Validation

Parent `d0683dee1ee3f6b8fc7e1114349c7f2a6eb3c3d3`, [CI 48758093674 attempt 1](https://github.com/Ryoma67744/Share_Test/actions/runs/48758093674): Ubuntu/Windows/PostgreSQL, explicit Chromium and Windows packaging all completed/success before these code changes. The existing continuation automation is paused; no unfinished recorded run was observed.

The server regression covers explicit staging scope, secret-field projection, exact resources, Host/Origin, CSP and method refusal. The real Chromium workbench test clicks creation, local edit, reload/reopen, failed response after successful send, receipt-only recovery, a second edit/save cycle and another tab's historical recovery. It checks stale edits retain typed text, password exclusion from all development databases, disconnect clearing, and no write admission in a fresh browser context. The same test has an explicit live mode using real staging RPC/gateway HTTPS through the executor's Node proxy; that relay does not qualify every production browser/CORS deployment. All data is generated synthetic content.

```sh
NODE_USE_ENV_PROXY=1 CLOUD_WORKBENCH_LIVE=1 \
CLOUD_STAGING_CONFIRM=vpxctpsepiiztljgacgo \
CLOUD_STAGING_CONFIG=/absolute/path/to/private-staging-config.json \
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/chromium \
node tests/cloud_workbench_browser_regression.cjs
```

CI runs synthetic transport only on both OS jobs, with actual IndexedDB/runtime modules. The explicit environment opt-in is required for live tests. Local verification: **133/133 non-browser tests passed**; real Chromium workbench tests passed with both synthetic transport and actual staging HTTPS. The live test created only synthetic project `d4629576-fe90-46b7-8709-335722fd0ba0`, completed three server saves (initial plus two updates), and recovered the intentionally lost save response without an extra send. Syntax/diff review passed. New-commit CI results are recorded in the PR; parent CI must not stand in for them.

## Remaining release work

The normal MSI viewer's project opening, local autosave, derived caches and legacy automatic publication need a reviewed cloud-working-copy adapter. Merely importing a detached candidate or removing the initial fence is not valid. Independent-PC write admission needs its own explicit enrollment evidence instead of a fabricated initial migration receipt. Full application baseline replay is also pending: current staging has only cloud/master-gate tables, and its original branch replay remains `MIGRATIONS_FAILED` despite healthy cloud API operation. Production gateway rollout and transfer/memory/performance qualification remain separate release gates. This workbench does not resolve those remaining items.

## Stage 6K-B update

The staging application launcher now hosts this workbench at port 8796 alongside
a managed ordinary-viewer route. Its optional link opens only an existing active
draft with no save reservation. Standalone port 8795 remains a separate origin.
The normal application schema baseline was completed in Stage 6J; the historical
branch replay failure above does not describe current missing schema. The
managed adapter and ordinary name/memo save integration are implemented; broader
scientific UI coverage, original ingestion, independent-PC enrollment, performance
and production release remain. See [managed viewer](CLOUD_FIRST_MANAGED_VIEWER.md).
