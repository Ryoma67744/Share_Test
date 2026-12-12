# Stage 2Z-6G — isolated read-only cloud preview

This is the first visible, explicitly opted-in cloud browsing surface. It lets an operator enter the staging password, list projects, and click a saved project to verify the latest document and every original before displaying the project name, observed revision, section/ROI counts and serialized scientific settings/annotations. It does **not** render the full MSI/image viewer, edit, save, import into the normal app or grant another PC write authority.

## Launch

Run from the repository with Node. The private external JSON configuration needs only `baseUrl` and `anonKey`. The only admitted origin is the reviewed independent staging project `https://vpxctpsepiiztljgacgo.supabase.co`. Never put a master password or service-role key in a repository file. The server explicitly selects the two public fields even if the operator's existing private config has additional fields.

```sh
CLOUD_STAGING_CONFIRM=vpxctpsepiiztljgacgo \
CLOUD_STAGING_CONFIG=/absolute/path/to/private-staging-config.json \
node tools/cloud-preview.cjs
```

Open the printed `http://127.0.0.1:<port>` address on that machine. Enter the staging password in the page, choose **一覧を取得**, then select a saved synthetic project. A revision-0 project is identified as not initially saved and cannot be opened. **取得を中止** cancels an in-flight read. **表示とパスワードを消去** clears the list, displayed document and password. Stop the Node process to stop serving the preview.

The server binds only loopback on an allocated port; it cannot serve remote PCs. Each PC would run its own checkout/server and authenticate independently. The two-context live test below validates browser-state independence, not physical multi-PC deployment.

## Boundaries

- `viewer/cloud-preview.html`, `.css`, `.js` are served only by an exact static resource allowlist. The normal application entrypoints and web/offline distribution inventory are unchanged. There is no automatic production navigation or publication.
- Explicit development configuration plus the exact staging URL is required. Missing/disabled/production configuration leaves the list button disabled. Offline application mode is refused. Normal production `runtime-config.js` is not served or used.
- The controller exposes list/get/read-session/download only. RPC transport admits exactly the three read-related RPC names. Downloads use the Stage 6F POST gateway; no direct-Storage fallback is added. The original client factory remains a shared module, not a security boundary against arbitrary same-origin code.
- Existing `CloudLatestCandidate.verifyLatestCloud` performs manifest byte counts/SHA-256, scientific round-trip, full original-document comparison, and final remote re-read with its existing per-original/aggregate 256 MiB limits. Only its successful detached result is displayed. List metadata alone never becomes a verified document or editing permission.
- Verification is an observation, not a lasting freshness guarantee. Reopening obtains and verifies another observation. A concurrent later server update is not prevented by viewing.
- No IndexedDB, localStorage, sessionStorage, journal, authority, draft or adoption writes are performed by this UI. Read-session issuance does create the normal expiring server capability row: “read-only” means no project/original changes, not zero server SQL writes.
- The password exists only in the input and active asynchronous call memory. It is not put in URLs, public config, logs, exception text or persistent browser storage. Disconnect and pagehide clear the visible password and results; JavaScript cannot promise immediate memory zeroization or erase credentials already admitted to an in-flight request.
- Every new operation, password change, cancellation, offline event and disconnect invalidates older operation generations. Late replies cannot restore stale contents or supersede a later selection. Failure clears the candidate; no last-known view is presented as fresh.
- Remote names/settings are inserted with `textContent`, never interpreted as HTML. Upstream error messages are not displayed. Loopback requests require the exact Host and same Origin when present; cross-site requests, POST writes and unlisted/query-string paths are rejected. CSP disallows embedding, external scripts, forms, objects and arbitrary network destinations; responses are no-store.
- Existing project databases, originals, frozen initial authority/baseline/fences, Local only, public links and all Base/journal history remain untouched. No server migration or Edge change is required by this stage.

## Validation

Parent `e87ee8f3c4c10d032fc0b0005f09dd02b4760b21`, [CI 48747544760 attempt 1](https://github.com/Ryoma67744/Share_Test/actions/runs/48747544760): Ubuntu, Windows and PostgreSQL completed/success, including explicit Chromium steps and Windows packaging, before Stage 6G code changes. The existing continuation task was paused and all available run records were completed.

`cloud_preview_server_regression.cjs` checks staging-only startup, public-field projection, exact resource boundaries, hostile Host/Origin/cross-site refusal, no POST endpoint and no-cache/CSP headers. `cloud_preview_browser_regression.cjs` uses the actual page, private client and integrity/scientific validation with synthetic remote responses: text-safe names, revision-0 refusal, corrupted originals, revision races, offline/cancel, competing selections, authentication/malformed lists, disabled configuration, no local persistence, and disconnect/reload clearing. A new explicit Chromium CI step runs on both OS jobs.

Live validation uses `tests/cloud_preview_live_staging.cjs`, explicitly opted in and excluded from normal CI discovery. On 2026-12-11 18:23:14 JST, two independent real Chromium contexts clicked list/open for the existing synthetic project `bb211f9b-5314-4d95-962f-940e8d05a926` on the real staging service. They displayed identical scientific content after real document/asset verification without an originating project DB or journal. Disconnect cleared the content/password. The test transport allowlist refused all project/original write routes. No production requests or research data were used.

The live transport uses the executor's Node HTTPS proxy to carry browser requests unchanged; this validates actual RPC/gateway responses and page controls, but does not claim that direct browser networking/CORS in every deployment has been qualified.

```sh
NODE_USE_ENV_PROXY=1 \
CLOUD_STAGING_CONFIRM=vpxctpsepiiztljgacgo \
CLOUD_STAGING_CONFIG=/absolute/path/to/private-staging-config.json \
CLOUD_STAGING_PROJECT_ID=<existing-synthetic-project-uuid> \
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/chromium \
node tests/cloud_preview_live_staging.cjs
```

Local non-browser/hosted MCP regressions passed **131/131**. The final real Chromium UI regression, syntax checks and review of cancellation/generation guards, read-only routing and staging resource boundaries passed. This commit's CI results are recorded in the PR after push. No assertions were weakened or skipped. Remaining work: full viewer rendering and managed editing UI, independent-PC write admission, staging application baseline, production gateway rollout and large-file/performance qualification. This preview is not completion of normal multi-PC editing.
