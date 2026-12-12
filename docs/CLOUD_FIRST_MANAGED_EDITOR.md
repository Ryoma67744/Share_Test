# Stage 2Z-6K-A — managed editor storage adapter

`viewer/cloud-managed-editor.js` connects the viewer's detached project **data
format** to an existing CloudBaseStore working draft. It does not yet replace
the ordinary viewer's ProjectStorage, wire its toolbar/autosave, or grant cloud
send permission. It is development opt-in and is not in the normal web build
resource list. Base v9 and update-journal v8 are unchanged.

## Opening a session

`CloudManagedEditor.open` requires `enableDevelopment: true`, the real Base
instance, cloud project ID, complete expected draft row and the read client /
master password. It fixes the expected row before awaiting anything, requires
the existing draft and current selection to match exactly, and refuses an
active reservation. It internally calls Base.revalidate for that selection's
snapshot, checks project/revision/snapshot/digest correspondence, reads the
verified original snapshot, then rechecks draft/selection/reservation. It never
creates a draft from a snapshot, historical completion marker or active=null.

The existing Base methods verify strict stored structure/digests, all original
bytes, scientific round-trip and exact document equivalence. The dependency is
trusted application code, as in the existing binding/provenance adapters; this
is not authentication against a malicious same-origin writer replacing code or
storage. Opening is an observation across separate transactions and remote
requests, not a distributed lock or continuing claim of freshness.

The session exposes only readProject, readOriginal, saveProject and close.
readProject returns a detached project and its complete draft row. readOriginal
accepts only IDs in that verified snapshot and rechecks actual Base originals
and current draft state around its read. No original write/delete, legacy
publication, local-project mutation, recovery dismissal or lease mutation API
is exposed. Closing prevents further operations; it does not erase anything.

## Saving local edits and recovering uncertain writes

saveProject takes an explicit UUID command ID, a detached project and the full
expectedDraft row that accompanied that displayed project. It fixes the
serialized document and complete expected draft before awaiting, retaining
the original label-to-blob bindings and manifest. Changing a blob ID, adding or
removing an original reference, private transport/publication fields, runtime
objects or a storageRevision field is rejected. It does not silently strip
scientific or unknown fields to make a save pass. Even after another successful
save in the same session, an older displayed row is rejected; the adapter never
substitutes its newer internal cursor for the caller's old expected row. ROI,
alignment, ratio and
other reviewed JSON scientific metadata flow through the existing serializer
and Base scientific validation.

The serializer's temporary storageRevision=0 exists only on a detached copy for
pure serialization, as in Base's scientific validation. It is never returned,
persisted as a local project revision, inferred from draft.generation, or used
as the frozen origin baseline. Draft command generation and cloud base revision
remain separate.

Base.updateDraft performs the actual immutable history add/head CAS. One
session permits one in-flight save. A failure keeps the exact command/document/
expected-row tuple in memory; a different command or changed content is refused
until the caller retries the same operation or closes/reopens. A successful
retry preserves the first command row and timestamp. The adapter rereads the
current draft after commit: an exact historical retry does not roll back or
silently accept a later head. A stale result requires reopening and reviewing
current state. No automatic merge is attempted.

The retry tuple is session memory, not a new durable journal. Base's committed
command history is durable. After process loss, reopen with the actual complete
draft row and fresh remote verification; do not manufacture a retry command or
assume uncommitted screen input survived. A future UI must retain unsaved input,
display uncertainty and use the stable command ID while retrying. Quota abort
does not advance the head. Postcommit cancellation, response loss or corrupted
original detection does not remove committed history or restore an old head.

Existing sessions can save local draft changes offline through Base CAS. They
cannot claim the remote is still current. Reopening requires fresh remote
verification; a later remote revision fails closed. Actual cloud send must
still use the existing reservation/workflow path with fresh base checks,
one-attempt persistence, server revision CAS and receipt recovery.

## Regression coverage and remaining integration

The non-browser suite uses the actual Base implementation with its transaction
fixture. It checks ROI/alignment edits and unchanged ratio/manifest/originals,
input freezing, two editors, stale rows, reservations, quota, lost successful
responses, exact retry, closed/cancelled sessions, concurrent calls, remote
changes during open, local/remote same-size corruption, and preservation after
postcommit failure. Existing Base test fixtures are exported behind a
require.main guard; running those tests directly still executes every previous
assertion.

The added explicit Chromium CI step runs on Ubuntu and Windows. It uses actual
IndexedDB in two tabs and synthetic remote content, covering edit CAS, reload,
lost commit response, quota rollback/retry, offline local edits, fresh-open
refusal, original-ID substitution, reservation exclusion and byte retention.
It does not claim normal MSI pixel rendering, UI toolbar integration or live
Supabase testing of this new adapter. Development fixture fixes corrected a
missing callback delimiter and DOMException's numeric code/name handling;
runtime assertions and timeouts were not weakened.

Local validation: all 137 non-browser checks passed; the affected editor unit
was rerun after the final explicit expected-row/envelope checks. The real
Chromium editor regression passed with `/tmp/chromium`. Syntax and diff review
passed. CI for this stage's new HEAD is separate from parent `ad012b50`, whose
run `48769615047` attempt 1 passed PostgreSQL, Ubuntu, Windows, every applicable
explicit browser step and Windows packaging before implementation began.

Next: wire an explicitly isolated ordinary-viewer route to this adapter, replace
legacy autosave/publication indicators and guard unsupported original-changing
controls. The ordinary viewer currently adds publishEditEpoch and routes writes
through the original ProjectStorage; those paths must not be passed unchanged
to this adapter. Preserve Local only and existing public links. Then exercise
real synthetic MSI rendering/edit/save/reload and the cloud update workflow in
that route. Separate-PC write enrollment, representative large-data performance
and production security/deployment remain. Repeated whole-snapshot verification
has not been optimized or qualified for large datasets. No Supabase DDL/data,
production UI, initial authority/fence/baseline or research original changes are
part of this stage.
