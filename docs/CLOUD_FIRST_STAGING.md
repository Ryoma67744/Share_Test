# Cloud-first isolated Supabase validation

## Release blocker: live Storage authorization test failed

The 2026-12-11 live run completed initial upload/save/authority resolution and two subsequent edit/save/adoption/termination cycles (revisions 1, 2 and 3). The first update deliberately lost its successful save response, refused a resend and recovered the exact receipt. The frozen origin history/baseline stayed equal. However, the final missing-capability original read returned HTTP 200, so the complete live run **failed**. Do not enable normal UI or release this storage authorization design on the basis of green synthetic CI.

A separate Node process reproduced the failure on the same synthetic original with the public anon Authorization/apikey but without `x-cloud-token`: HTTP 200, `cf-cache-status: HIT`, `vary: Authorization, apikey`, `cache-control: private, no-cache`, and the exact synthetic bytes. A fresh query-string cache probe without the capability returned HTTP 400 / `NoSuchKey`, `cf-cache-status: BYPASS`. A request without Authorization was rejected. PostgreSQL `_cloud_asset_allowed_v1(null, ..., false)` returned false and the expected six policies were present. These observations support a CDN cache/authorization-context mismatch, not a missing SQL policy. An ordinary fetch `cache: no-store` did not prevent the cached unauthorized response.

The shared anon JWT does not distinguish separate custom capability headers in the observed cache key. Query-string cache busting in the legitimate client is **not** a security fix: it cannot force unauthorized clients to bypass an already warmed URL. Nor does merely lowering browser cache duration repair the authorization boundary. An access-checked server/Edge route with direct Storage access unavailable to public callers, or a properly scoped user-JWT/signed-access design, requires review and independent negative tests before release. No such runtime or production change was made automatically after this finding.

The official [private-bucket cache guidance](https://supabase.com/kb/troubleshooting/storage-private-bucket-files-still-accessible-after-remove-access-or-logout) describes cached responses bypassing current access checks and offers signed URLs or a custom access-checking server route. [Smart CDN documentation](https://supabase.com/docs/guides/storage/cdn/smart-cdn) explains JWT/signed-token cache behavior. These references support investigation; they are not proof that a proposed replacement is already safe.

Only synthetic staging content was used. Production exposure was not tested. A read-only production aggregate-count query was rejected by automatic approval review; it was not retried through another route. The earlier production deployment's empty-cloud counts are historical evidence, not proof of the current production contents. Keep the task paused at this authorization boundary pending the user's decision on remediation and any production inspection.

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

Security/performance/health checks completed on the branch. The eight guarded SECURITY DEFINER cloud functions are intentionally callable by anon/authenticated; four RPC-only credential/cloud tables have RLS with no direct policies. These warnings require review of the explicit master-password and scoped-capability checks, not an assertion that the advisor is clean. The private bucket retains six scoped/immutable policies. The advisor also reports an unindexed session project foreign key and fixed Auth connection allocation; no production tuning was attempted.

References: [anon privileged functions](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable), [authenticated privileged functions](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable), [RPC-only RLS tables](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy), [foreign-key index](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys), [deployment configuration](https://supabase.com/docs/guides/deployment/going-into-prod).

## Remaining boundaries

This environment validates the cloud protocol, not the entire current application. Normal UI/build wiring, independent write admission from a different PC without origin history, complete application baseline replay and release validation remain separate work. The branch automation may continue to show `MIGRATIONS_FAILED` for its initial replay despite successful manual cloud-subset migrations and API tests. No branch merge, PR merge/Ready conversion, ordinary UI activation or production publication is part of this test.
