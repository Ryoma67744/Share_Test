# Stage 2Z-6J — existing application on isolated staging

The ordinary manager, MRM page and viewer can now be served against the reviewed
staging project `vpxctpsepiiztljgacgo`. This completes the missing application
schema in that environment and supplies a staging-only launcher. It does **not**
admit a second PC to write or deploy the application to production. Stage 6K-B
adds a separate managed ordinary-viewer route described in
[CLOUD_FIRST_MANAGED_VIEWER.md](CLOUD_FIRST_MANAGED_VIEWER.md).

## Reconstructing the missing baseline

The preview branch's initial automated replay failed because the parent's
recorded migration history did not include the original application baseline.
Resetting that branch would discard retained synthetic cloud receipts/originals.
Instead, `supabase/staging-baseline.json` pins the ordered SHA-256 of 16 source
files from commit `29f6005af8bf91e45ee4df4635f194fa1c045ead`.
`tools/staging-baseline.cjs` builds a single reviewed SQL transaction. It requires
the explicit staging ref, the exact four-table cloud-only public schema, the
private cloud bucket and the mandatory gateway guards. It refuses a full or
partially populated legacy schema. It has no deployment/reset/seed/cleanup API.

Before replay, share locks protect the existing credential/cloud tables and
Storage metadata. Internal before/after fingerprints cover all credential rows,
cloud projects, sessions, receipts, Storage object metadata, the cloud bucket,
cloud policies and cloud function definitions/ACLs. No password/hash is returned.
The final guard requires unchanged protected state, RLS on all public tables,
and denied anon access to administrative setters and the service-only gateway.
The legacy `atlases` bucket follows the original schema's public-link contract;
no objects are copied into it. No cloud SQL, initial password setter or data
seed is replayed. Locks do not make remote Storage bytes and SQL transactional.

Actual staging migrations on 2026-12-11:

- `20261211104847_staging_application_baseline_v1`: the initial guarded bundle,
  SHA-256 `a2cdc64019114d30d75833f5bdbe2c8628d3f2c466dba30a9517bf56b4f21608`.
- `20261211105244_staging_mrm_helper_search_path`: sets the internal pure
  `_mrm_array_union(text[],text[])` helper's search path to `pg_catalog`.
  The current generator includes this supplement in its transaction, so its
  combined output hash differs from the first deployed bundle above.

Immediately after baseline installation, the existing 5 cloud projects,
15 receipts and 5 original metadata rows were retained. All 27 public tables
had RLS enabled. Later live synthetic tests add their own rows; these counts
are installation evidence, not an invariant count for future runs. The old
branch automation failure status is historical; no branch merge/reset was used.

## Running the actual application against staging

Use a private JSON configuration outside the repository containing `baseUrl`
and the staging public `anonKey`. Live tests also require `masterPassword`.
Never supply a service-role key. The launcher serves the reviewed web build inventory plus explicit staging-only
workbench/managed-viewer resources, verifies vendor checksums, and replaces the served
runtime config in memory. It does not modify the production config file.

```sh
CLOUD_STAGING_CONFIRM=vpxctpsepiiztljgacgo \
CLOUD_STAGING_CONFIG=/private/path/staging-config.json \
node tools/staging-app.cjs
```

Open the printed `http://127.0.0.1:8796` **on the machine running the command**.
The origin is separate from the synthetic cloud workbench's port 8795 and any
production origin. Keep the same port to retain this browser's local projects.
This is not a hosted deployment or a URL accessible from a different computer.
Only the public key enters the served config; the launcher never serves the
master password or the private JSON file. The ordinary application's existing
authentication/storage behavior is unchanged. Its CSP permits its existing
inline code and Blob workers, while network requests are restricted to staging
and the local app origin. Host, Origin and HTTP-method checks reject foreign
origin access. Local only remains available.

## Validation

The following actual Chromium tests passed against isolated Supabase using
synthetic data only:

- Ordinary manager: wrong-password rejection and correct-password login;
  workspace/MRM reads; one synthetic MRM record saved through the ordinary
  form into the archive shelf and verified after reload.
- Ordinary manager/viewer: a Local only project created through the form,
  opened in the viewer and reloaded with its synthetic note retained. No
  project publication or cloud draft-edit integration was exercised here.
- Cloud workbench after schema installation: initial save, frozen origin,
  stale-tab refusal, restart, lost successful response, receipt recovery with
  no resend, and a second managed update cycle. Three total saves succeeded
  for synthetic project `3547ec0f-c0d1-4ef1-aa47-cfe8bfa32bb1`; originals and
  histories were retained.

`tests/staging_app_browser_regression.cjs` defaults to a synthetic transport in
both CI operating systems. Real staging execution requires
`CLOUD_STAGING_APP_LIVE=1`, the same explicit staging confirmation/config, and
Chromium. It permits only an enumerated RPC list and one newly generated
`SYNTHETIC-STAGING-UI-*` MRM write. It does not delete its synthetic record.
The live route relays HTTPS through Node's proxy; this does not independently
qualify a user's browser DNS/proxy/CORS setup.

`tests/staging_baseline_scenario.cjs` exercises the same full SQL bundle in
PGlite and a dedicated disposable PostgreSQL 17 CI database. It verifies real
bcrypt authentication, injected end-of-transaction failure/rollback, successful
replay, cloud/original retention, helper search path, RLS, denied direct original
access and refusal to repeat the baseline. The PostgreSQL runner refuses remote
hosts and any database name other than `share_test_ci_baseline`; it must never
run against Supabase. Local PGlite coverage is separate from CI PostgreSQL
completion and does not prove multi-session concurrency.

Local validation completed: the full non-browser run passed 135/135 before the
new full-schema PGlite test was added; that additional test passed separately
(total current inventory: 136). The staging server test, mocked Chromium test,
real-staging Chromium tests, syntax checks and diff review passed. Standalone
PostgreSQL 17 and the full Ubuntu/Windows browser matrix are CI checks; no local
PostgreSQL server/client was available. Latest-commit CI must be checked separately.

## Remaining release boundaries

CI follow-up: run `48769110282` attempt 1 reached and passed the baseline
installation/retention checks, then failed in the expected repeat-refusal case
because `spawnSync` wrote a large stdin payload after `psql` had already exited
on the guard (`EPIPE`). The transport failure was reproduced locally. The
PostgreSQL runner now supplies a mode-0600 temporary SQL file with `-f`, removes
only its own temporary directory, and keeps every SQL/error/retention assertion
unchanged. This is the first correction of this CI harness issue; a new HEAD
requires its own complete CI result. No Supabase/runtime change was needed.

Security/performance/health checks completed. The helper search-path warning
was removed. The legacy RPC surface adds advisor warnings: 84 callable
SECURITY DEFINER functions per public role, 26 RLS tables with no direct policy,
7 unindexed foreign keys and unused-index/Auth allocation notices at inspection.
Many RPCs intentionally use master-password or share-token checks. Do not
describe the advisor as clean or change these ACLs indiscriminately: full
production security/performance review remains required.

The default ordinary route still uses the existing local/legacy-publish path.
The separate Stage 6K-B managed route connects tested name/memo edits to cloud
drafts. Full scientific editing coverage, independent-PC write enrollment, representative data-size
performance tests and reviewed production deployment remain. Neither the
staging launcher nor a successful historical cloud workflow grants fresh
editing/sending authority. No production schema/app change, research migration,
original deletion, PR merge or Ready conversion is included in Stage 6J.
