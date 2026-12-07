# Cloud-first stage 2A — private persistence (development only)

This stage introduces an isolated master-only data store, stable UUID identity, private Storage bucket `cloud-originals-v1`, one-hour project/request-scoped asset capability, immutable original writes, and revision-CAS saves with idempotent receipts. It does **not** replace any current project, credential, share URL, workspace tree, or public Storage object. Existing published data remains in the legacy `atlases` bucket. No frontend currently uses the new protocol.

## API contract
- `create_cloud_project_v1`: create-only UUID, revision 0, authenticated by existing master password.
- `list_cloud_projects_v1`, `get_cloud_project_v1`: master-only catalog and document.
- `request_cloud_asset_session_v1`: known revision, immutable request prefix; token is returned once and stored hashed; send via `x-cloud-token` header, never public URLs.
- `save_cloud_project_v1`: compare-and-swap expected revision, reject missing/cross-project/uncommitted-other-request originals, immutable receipt for exact retry. Document is an opaque JSON object; its explicit asset manifest is authoritative. The client must validate document references and serialize scientific metadata before any deployment.

## Deployment gates
Run the disposable PostgreSQL CI tests. Separately verify actual Supabase Storage HTTP authenticated download/upload with custom headers, RLS, CORS, service configuration, cache behavior, bucket privacy and production schema compatibility in staging. Do not apply SQL to production, expose private project links, or migrate data before these gates. No direct public URL can be used for this bucket. Session/token cleanup, paginated catalog, project migration, backup retention, scoped sharing/export bridge, full frontend integration, and schema-aware document validation remain follow-up work. No project deletion API is provided. No legacy Storage privacy improvement is implied by this branch.

Rollback before frontend adoption: leave isolated tables/bucket unused; do not delete or drop objects if populated. Do not modify existing published records.

A separate 15-minute read-only capability now limits reads to committed asset references; read tokens cannot authorize writes. The candidate `viewer/cloud-private-client.js` transport uses explicit authenticated Storage endpoints, no redirect, no public URL, scoped tokens in headers, immutable POST (no upsert), and no network in offline mode. It is not wired into the active viewer or distribution yet; actual Supabase HTTP behavior remains a staging gate.
