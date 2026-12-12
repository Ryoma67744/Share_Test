# Stage 2W — managed legacy-client version barrier

This development stage introduces project DB version 7 and writer protocol 1. The manager and viewer use the same `ProjectStoreSafety.createDatabaseConnection` implementation. It addresses the fixed-v6 writer gap identified in [Stage 2V](CLOUD_FIRST_STAGE2V.md). PR #295 remains Draft; this stage does not enable private cloud storage in the normal UI, adopt cloud authority, resolve pending requests, apply production SQL, or migrate research data.

## Connection contract

- The HTML expects the matching module version, writer protocol and connection API before any project DB open. Mixed new HTML/old safety code fails closed. Both pages use the same cache revision for the safety script.
- The connection requests the explicit schema version 7. The upgrade creates only any missing known stores; it does not rewrite existing projects, scientific fields, summaries, recovery drafts, pins, jobs, preferences, cache rows or original records.
- A cooperative old connection receives `versionchange` and closes. Its fixed-v6 reopen then fails. A future-schema or database-deletion version change closes the new connection and prevents that page from silently reopening with stale code; no forced reload discards unsaved editor memory.
- `blocked` rejects the requested operation explicitly. IndexedDB open requests cannot be cancelled at that point. If an abandoned request later receives `onupgradeneeded`, its version-change transaction is aborted; a late successful handle is closed. It must not upgrade the DB after reporting failure or overwrite a newer cached connection attempt.
- A failed non-terminal open may be retried explicitly after the blocker is removed. A future-schema `VersionError` must not trigger a versionless open, downgrade, database deletion or recreation.
- Installing a development cloud write fence requires `transaction.db.version === 7` inside the same transaction. Missing/older version evidence fails with `CLOUD_FENCE_VERSION_BARRIER`. This checks the local version prerequisite only; it is not cloud authority proof.

## Metadata and compatibility

`renameBlob` now checks all projects referencing the blob and their fences inside the same transaction as the filename update. A fenced reference rejects the operation even if another unfenced project shares the blob. Original bytes remain immutable. Unfenced Local only projects retain their ordinary edit, save, import/export and deletion paths.

The existing publication protocol, public links, manifest/SHA-256 verification, lease/recovery retention and pending payload are not replaced. The pending journal is a separate DB; the project upgrade and journal operations are not a cross-database atomic transaction. Existing development markers/fences are retained, but none proves authority adoption.

## Validation

The regression sources in this change cover:

| Area | Required evidence |
|---|---|
| Deterministic open lifecycle | Exact version/protocol validation; blocked rejection; late upgrade abort; late-success close; retry isolation; future-version refusal; upgrade exception handling. |
| Real legacy/new Chromium tabs | Frozen legacy code works at v6 before the test, closes on upgrade, and cannot update/delete/reopen afterward. |
| Blocker and explicit retry | An old connection that refuses to close makes the new request fail. Closing it later does not silently upgrade the DB; a fresh explicit attempt can proceed. |
| Mixed cached assets / future schema | Old safety code with new HTML is rejected before opening. Old fixed-version HTML cannot open v7. A v7 client cannot open a future schema by dropping the version argument. |
| Data preservation and ordinary use | Existing project/scientific fields, originals, recovery state, preferences and derived rows survive the upgrade; unfenced projects remain usable, fenced projects remain protected, and reload/multiple tabs preserve the behavior. |
| Fence and metadata | Fence creation refuses missing/v6 DB evidence; a filename update through a shared original cannot bypass a project fence. |

Run from the repository root:

```sh
node tests/project_database_connection_regression.cjs
node tests/cloud_write_fence_regression.cjs
node tests/project_store_safety_browser_regression.cjs
node tests/project_database_connection_browser_regression.cjs
node tests/blob_load_lease_browser_regression.cjs
node tools/test.cjs
```

The new browser suite is an explicit GitHub Actions step; it is not discovered by the non-browser test runner. Validation outcomes must be associated with the exact commit and CI attempt. This document does not mark a pending CI run, real Supabase behavior, or production migration as passed.

Local pre-commit validation on 2026-12-09: `node tools/test.cjs` passed 121/121 tasks, including the new connection lifecycle regression and connector self-test. Browser-test syntax and whitespace checks passed. Chromium runtime validation is delegated to the PR's GitHub Actions run; a local browser run is not claimed.

## Operational and guarantee limits

Save/export important work and close old tabs before using a build that upgrades the DB. If an upgrade is blocked, finish the old tab's work before retrying. Never erase the DB to clear a version error. See [local upgrade instructions](LOCAL_STORAGE_UPGRADE.md).

An upgraded DB cannot be opened by the old v6 build. A rollback must retain a v7-capable connection module, the writer compatibility check and the existing fence/CAS protections. Do not downgrade the schema or recreate the DB. This change does not automatically roll back a database version.

The barrier covers known fixed-version application writers. It does not exclude arbitrary same-origin/versionless IndexedDB writers. The readonly MRM lookup and derived index/cache paths identified in Stage 2V remain intentional exceptions. Before cloud authority adoption, the separate authority state machine must establish its own fresh verification and recovery protocol, including this managed-client prerequisite; Stage 2W alone is not adoption permission.
