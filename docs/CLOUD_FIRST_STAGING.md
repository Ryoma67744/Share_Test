# Cloud-first isolated Supabase validation

## Stage 2Z-6J: ordinary application staging baseline

The previously missing legacy application schema has now been installed on the
same isolated branch with guarded atomic replay and retained cloud history.
All 27 public tables have RLS. Actual ordinary manager/MRM save-reload and
Local only viewer operations, plus the managed cloud workbench, were tested
against staging. See [CLOUD_FIRST_STAGING_APP.md](CLOUD_FIRST_STAGING_APP.md) for
exact migrations, guards, launch instructions, validation and remaining scope.
The cloud-only descriptions below record earlier stages. Ordinary MSI cloud
editing, independent-PC write enrollment and production rollout remain unfinished.

## Stage 2Z-6F: reviewed staging remediation

The user approved staging access-control remediation and production aggregate-only inspection after the failure below. Production `cloud_projects_v1`, `cloud_save_receipts_v1` and `cloud-originals-v1` object counts were all **0** on 2026-12-11. This is a point-in-time count, not an audit of historical exposure or of unrelated legacy storage. No production schema, function, object, research row or app deployment was changed in Stage 6F.

The staging branch received `20261211083254_cloud_storage_gateway_v1` and Edge function `cloud-originals-v1` version 1 with JWT verification enabled. Its source is `supabase/functions/cloud-originals-v1/` and the mandatory SQL supplement is `supabase/cloud_storage_gateway_v1.sql`. The original SQL baseline remains reproducible, with a prominent warning that it is not sufficient for deployment.

### Access boundary

- All public anon/authenticated SELECT and INSERT paths into this bucket are closed by restrictive RLS policies, even if unrelated permissive policies exist. Original UPDATE/DELETE guards are retained. Other buckets are unaffected.
- The client uses POST `/functions/v1/cloud-originals-v1/read` and `/write`, with capability/project/path/revision or byte count in headers. It has no direct-Storage fallback. Capabilities do not enter URLs. Offline refusal, manifest byte/hash verification and revision CAS remain unchanged.
- The Edge server calls the service-only `cloud_gateway_authorize_v1` before Storage access and again before returning a response. Authorization binds the token hash, expiry, project, current revision, read/upload role, committed manifest or current uncommitted request prefix. An upload token cannot read, a read token cannot write, and a committed request cannot upload again.
- The runtime-injected service-role credential stays inside Edge. Client headers are never forwarded as privileged upstream credentials. Upstream errors, redirects, ETags, cookies and caching headers are not relayed. Responses use `no-store` for browser/CDN/surrogate caches. GET, conditional/range reads, arbitrary URLs/buckets, unsafe paths and query parameters are refused.
- Upload uses `x-upsert:false`; there is no overwrite/delete API. Transfer streams are bounded at 256 MiB and do not assemble the full file in Edge memory. Uploads require an exact declared byte count. Failures after upload retain immutable objects; the normal manifest hash/science verification still controls adoption.
- PostgreSQL authorization, Storage and streamed transfer are not a single transaction. A token can expire or a revision can advance after the final authorization check, during an already admitted stream. No instantaneous revocation of bytes already delivered is claimed. Large-file throughput, hosted duration/memory limits and resumable transfers remain unqualified.

### Legacy cache invalidation and retention

Closing SQL access did **not** remove the already warmed Stage 6E URL: an independent probe still received HTTP 200/HIT. Legitimate-client cache busting was not used as a security workaround. The documented [CDN purge API](https://supabase.com/docs/guides/storage/cdn/purge-cdn-cache) queued invalidation of only the staging `cloud-originals-v1` bucket; this is cache invalidation, not object deletion.

The maintenance call ran inside a temporary staging-only Edge function with JWT verification, a random maintenance capability whose digest alone was deployed, a ten-minute expiry and a hard-coded staging origin/bucket. After successful queueing, it was replaced with version 2 that always returns HTTP 410 and contains no secrets, upstream requests or mutation path. No service key was exported to the executor or browser. Previously warmed authenticated/public object URLs subsequently denied access. A fresh authorized gateway read still returned the exact old synthetic bytes. Existing browser-downloaded bytes cannot be recalled; cache-purge propagation is not instantaneous or globally proven by one test location.

### Validation and remaining release work

- Parent HEAD `0b96f0dcc62eddcafcbb9e568a36739005658ba8`, CI [48743397652 attempt 1](https://github.com/Ryoma67744/Share_Test/actions/runs/48743397652): all three jobs, explicit Chromium steps and Windows packaging succeeded before code changes.
- Local non-browser/hosted MCP suite: **130/130 passed**. Gateway regressions cover fresh denial before warmed upstream access, a second authorization failure, credential isolation, strict input/method/path checks, no-cache headers, unavailable/forged auth responses, size/truncation/cancellation and immutable upload headers. Private-client transport regression passed.
- Real staging PostgreSQL checks passed for service-only execution, exact scope/read-write/revision/expiry checks; synthetic mutations were rolled back. The existing CI PostgreSQL job now also tests the upgrade twice, row retention and direct anon/authenticated denial despite unrelated permissive policies. Local `psql` is unavailable, so that full multi-session job awaits this commit’s CI and is not claimed locally.
- Real Chromium and real Supabase completed initial upload/save and two subsequent cycles, response-loss recovery without resend, adoption/claim/reservation closure, original-path reuse and unchanged initial history/baseline. Warmed gateway reads were denied for missing/wrong tokens, stale revision and foreign paths; direct Storage also denied a valid capability, read tokens could not upload, and stale server CAS was refused.
- The final live run completed at 2026-12-11 17:42:17 JST with synthetic project `bb211f9b-5314-4d95-962f-940e8d05a926`, revisions 1–3. A duplicate upload to the same original path was refused while the upload session was still valid; subsequent exact hash verification confirmed no overwrite. All twelve required live checks passed.
- An independent process successfully read an original, then its exact read session was expired administratively in staging. The identical gateway request returned 403/no-store. After CDN invalidation, the previously vulnerable direct URLs also denied access while authorized original reads still worked.
- Security/performance/health advisor coverage is complete. Guarded public SECURITY DEFINER warnings decreased from eight to seven because the old asset helper is no longer public. The new gateway RPC is service-only. The existing RPC-only RLS-table, foreign-key index and Auth allocation observations remain; this is not a zero-warning claim.

This resolves the observed capability/cache failure in the inspected staging paths. It is not production rollout or full multi-PC completion. Apply and verify the SQL supplement, Edge route and cache invalidation procedure before admitting cloud traffic to any other environment. Normal UI/build wiring, other-PC write admission, full application baseline replay, production rollout and performance qualification remain separate work. Current commit CI is reported in the PR after push.

## Historical Stage 6E blocker: live Storage authorization test failed

The 2026-12-11 live run completed initial upload/save/authority resolution and two subsequent edit/save/adoption/termination cycles (revisions 1, 2 and 3). The first update deliberately lost its successful save response, refused a resend and recovered the exact receipt. The frozen origin history/baseline stayed equal. However, the final missing-capability original read returned HTTP 200, so the complete live run **failed**. Do not enable normal UI or release this storage authorization design on the basis of green synthetic CI.

A separate Node process reproduced the failure on the same synthetic original with the public anon Authorization/apikey but without `x-cloud-token`: HTTP 200, `cf-cache-status: HIT`, `vary: Authorization, apikey`, `cache-control: private, no-cache`, and the exact synthetic bytes. A fresh query-string cache probe without the capability returned HTTP 400 / `NoSuchKey`, `cf-cache-status: BYPASS`. A request without Authorization was rejected. PostgreSQL `_cloud_asset_allowed_v1(null, ..., false)` returned false and the expected six policies were present. These observations support a CDN cache/authorization-context mismatch, not a missing SQL policy. An ordinary fetch `cache: no-store` did not prevent the cached unauthorized response.

The shared anon JWT does not distinguish separate custom capability headers in the observed cache key. Query-string cache busting in the legitimate client is **not** a security fix: it cannot force unauthorized clients to bypass an already warmed URL. Nor does merely lowering browser cache duration repair the authorization boundary. An access-checked server/Edge route with direct Storage access unavailable to public callers, or a properly scoped user-JWT/signed-access design, requires review and independent negative tests before release. No such runtime or production change was made automatically after this finding.

The official [private-bucket cache guidance](https://supabase.com/kb/troubleshooting/storage-private-bucket-files-still-accessible-after-remove-access-or-logout) describes cached responses bypassing current access checks and offers signed URLs or a custom access-checking server route. [Smart CDN documentation](https://supabase.com/docs/guides/storage/cdn/smart-cdn) explains JWT/signed-token cache behavior. These references support investigation; they are not proof that a proposed replacement is already safe.

Only synthetic staging content was used. Production exposure was not tested. A read-only production aggregate-count query was rejected by automatic approval review; it was not retried through another route. The earlier production deployment's empty-cloud counts are historical evidence, not proof of the current production contents. At Stage 6E the task paused at this authorization boundary; the later explicit approval and Stage 6F remediation are recorded above.

## Environment and scope

The user approved creating the cost-confirmed, data-free Supabase development branch on 2026-12-11. The branch is `cloud-first-pr295-staging`, ID `b364ceb3-a46f-4dd0-a032-0f34d36bf38f`, project ref `vpxctpsepiiztljgacgo`, parent `pxlrlhtcvwkqnlryencs`. Creation returned `with_data: false`, `is_default: false`, `persistent: false`. No production data or Storage objects were copied. The branch project was reported `ACTIVE_HEALTHY` by `list_branches`; `get_project` returned not found for this preview ref while branch-scoped SQL, migrations, issues, API URL and keys worked.

The automatic parent migration replay reported `MIGRATIONS_FAILED`. Inspection found zero public tables, zero application migrations, zero Storage objects and zero Auth users. The parent's recorded migrations begin with `section_ordinal_hotfix`, while the repository's original `schema.sql` and `share_locks.sql` baseline is not present in that recorded history. This is not a fully reconstructed application environment. Do not merge this branch into production or treat its manually provisioned subset as a complete production baseline.

For cloud-protocol validation, the empty branch was provisioned explicitly with:

- `20261211080322_staging_cloud_master_gate`: the `master_credentials`, `set_master_password` and `_verify_master_pw` definitions from `supabase/share_locks.sql`, plus `pgcrypto` in `extensions` and explicit PUBLIC table revocation. RLS remains enabled and direct credential/function access is denied. No constant password or bypass was added to the function.
- `20261211080535_staging_cloud_private_v1`: exact `supabase/cloud_private_v1.sql` from HEAD `9d24cf48253e62b1341a79a5cc8438bf05a50a71`, SHA-256 `51808bc1ada6c8bb4599c2c475a859a0dfb133e1079740e46be242c0c99a51cd`.
- A fresh random staging-only master password was initialized through the SQL-only setter. The production password was not read or reused. Credentials are not committed; a later isolated test may rotate this staging password through the same administrative setter.

Only this staging project's schema and synthetic rows were written. No parent/project research row, original, public link, production credential or production schema was changed in this validation.

## Reproducible live browser test

`tests/cloud_live_staging.cjs` is an explicit opt-in runner, excluded from ordinary regression discovery. It refuses every project except the reviewed staging ref and requires `CLOUD_STAGING_CONFIRM` to match. It creates a new synthetic project/request namespace on each run and retains all server objects and receipts; it has no cleanup/delete path.

Supply a private JSON file outside the repository with `baseUrl`, `anonKey` and `masterPassword`. The URL must be exactly `https://vpxctpsepiiztljgacgo.supabase.co`. The key is the branch's public anon key, not a service-role/secret key. Keep this file out of logs and git.

```sh
NODE_USE_ENV_PROXY=1 \
CLOUD_STAGING_CONFIRM=vpxctpsepiiztljgacgo \
CLOUD_STAGING_CONFIG=/private/path/staging-config.json \
CLOUD_STAGING_REPORT=/private/path/staging-report.json \
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/chromium \
node tests/cloud_live_staging.cjs
```

Real Chromium runs the actual project storage, initial-save, authority, journal, Base and update-binding modules with real IndexedDB. A restricted Playwright route relays HTTPS through the executor proxy to the exact staging origin, forwarding request/response bodies without synthetic responses. The actual CloudPrivateClient performs PostgREST RPC and private Storage requests using the same anon/capability contracts as the app. This relay does not validate a production browser's DNS/proxy/CORS deployment configuration.

The live test exercises a wrong master password, original upload, initial revision-1 save, downloaded original hash/scientific reconstruction, initial authority and resolution, two subsequent edit/save/adopt/close cycles, unchanged initial baseline/history, lost save response followed by resend refusal and exact receipt recovery, direct-table denial, missing-capability original denial and stale server revision CAS rejection. Synthetic bytes represent a small HE source; this is not a large scientific dataset or performance qualification. Detailed numeric/scientific-content and multi-tab coverage remains in the regression suite.

## Security observations

Security/performance/health checks completed on the branch. The eight guarded SECURITY DEFINER cloud functions are intentionally callable by anon/authenticated; four RPC-only credential/cloud tables have RLS with no direct policies. These warnings require review of the explicit master-password and scoped-capability checks, not an assertion that the advisor is clean. At Stage 6E the private bucket had six scoped/immutable policies; Stage 6F replaces them with four direct-access/immutable guards. The advisor also reports an unindexed session project foreign key and fixed Auth connection allocation; no production tuning was attempted.

References: [anon privileged functions](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable), [authenticated privileged functions](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable), [RPC-only RLS tables](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy), [foreign-key index](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys), [deployment configuration](https://supabase.com/docs/guides/deployment/going-into-prod).

## Remaining boundaries

Stage 6J subsequently completed the application baseline replay and an isolated launcher for ordinary application checks. Normal MSI cloud-edit wiring, independent write admission from a different PC without origin history and release validation remain separate work. The branch automation may continue to show `MIGRATIONS_FAILED` for its initial replay despite successful manual migrations and API tests. No branch merge, PR merge/Ready conversion or production publication is part of this test.
