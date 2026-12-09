/* Shared IndexedDB write boundary. No network and no scientific transformations. */
(function(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.ProjectStoreSafety = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
    'use strict';
// UI-only bindings: parameters keep user data separate from translation keys.
function uiT(source, params) { const api=globalThis.AppI18n; if(typeof params==='function')params=params(); return api ? api.t(source, params) : String(source).replace(/\{(\w+)\}/g,(token,k)=>params && Object.prototype.hasOwnProperty.call(params,k) ? String(params[k] ?? '') : token); }
function uiMsg(source, params) { return {__uiMessage:true,source,params}; }
function uiBind(element, message) { element.__uiMessageSource=message.source; const api=globalThis.AppI18n; if(api) api.setText(element,message.source,message.params); else element.textContent=uiT(message.source,message.params); return element; }
function uiAttr(element, name, message) { const api=globalThis.AppI18n; if(api) api.setAttribute(element,name,message.source,message.params); else element.setAttribute(name,uiT(message.source,message.params)); return element; }

    const VERSION = 7;
    const WRITER_PROTOCOL = 1;
    const referenceStores = ['projects', 'project_recovery', 'blob_pins', 'archive_jobs'];
    const clone = value => structuredClone(value);
    const revision = value => value == null ? 0 : Number.isSafeInteger(value) && value >= 0 ? value : null;
    const request = req => new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    const completion = tx => new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
        tx.onerror = () => {}; // abort carries the final transaction result
    });
    function upgrade(db) {
        for (const name of ['projects', 'blobs', 'project_index', 'pq_index', 'project_recovery', 'blob_pins', 'archive_jobs', 'preferences']) {
            if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, {keyPath: 'id'});
        }
    }
    // A fixed version excludes known older clients, not arbitrary same-origin
    // scripts. Both page wrappers also check this module's writer protocol so
    // cached, older JavaScript cannot open the new schema through a new page.
    function createDatabaseConnection({name,version,writerProtocol,indexedDB=globalThis.indexedDB,onBlocked}={}) {
        const failure = (code,message) => Object.assign(new Error(message || code),{code});
        if (version !== VERSION || writerProtocol !== WRITER_PROTOCOL || typeof name !== 'string' || !name) {
            throw failure('PROJECT_STORAGE_CLIENT_MISMATCH','The page and local storage writer are incompatible. Reload the current application without deleting browser data.');
        }
        if (!indexedDB || typeof indexedDB.open !== 'function') throw failure('PROJECT_STORAGE_UNAVAILABLE');
        let connection = null, pending = null, generation = 0, terminalError = null;
        const closeHandle = db => { try { db?.close(); } catch (_) {} };
        const changed = () => failure('PROJECT_STORAGE_VERSION_CHANGED','The local database changed version. Save any unsaved work separately and reload the current application without deleting browser data.');
        function open() {
            if (terminalError) return Promise.reject(terminalError);
            if (connection) return Promise.resolve(connection);
            if (pending) return pending.promise;
            const state = {generation:++generation,settled:false,cancelled:false};
            state.promise = new Promise((resolve,reject) => { state.resolve=resolve; state.reject=reject; });
            pending = state;
            const current = () => pending === state && generation === state.generation && !state.cancelled && !terminalError;
            const fail = error => {
                if (state.settled) return;
                state.cancelled = true; state.settled = true;
                if (pending === state) pending = null;
                state.reject(error);
            };
            state.cancel = fail;
            let req;
            try { req = indexedDB.open(name,version); }
            catch (error) { fail(error); return state.promise; }
            const abortUpgrade = () => { try { req.transaction?.abort(); } catch (_) {} };
            state.abortUpgrade = abortUpgrade;
            req.onupgradeneeded = () => {
                // Rejecting onblocked cannot cancel an IDBOpenDBRequest. Abort
                // its later upgrade rather than changing the database invisibly
                // after the caller has already received a failure.
                if (!current()) { abortUpgrade(); closeHandle(req.result); return; }
                try { upgrade(req.result); }
                catch (error) { fail(error); abortUpgrade(); closeHandle(req.result); }
            };
            req.onblocked = () => {
                if (!current()) return;
                fail(failure('PROJECT_STORAGE_UPGRADE_BLOCKED','A different tab is blocking the local database upgrade. Finish saving there, close it, and retry.'));
                try { if (typeof onBlocked === 'function') onBlocked(); } catch (_) {}
            };
            req.onerror = event => {
                event?.preventDefault?.();
                if (!current()) return;
                let error = req.error || failure('PROJECT_STORAGE_OPEN_FAILED');
                if (error.name === 'VersionError') {
                    terminalError = changed(); terminalError.name = 'VersionError'; error = terminalError;
                }
                fail(error);
            };
            req.onsuccess = () => {
                const db = req.result;
                if (!current()) { closeHandle(db); return; }
                if (db.version !== VERSION) {
                    terminalError = changed(); fail(terminalError); closeHandle(db); return;
                }
                db.onversionchange = event => {
                    const wasCurrent = connection === db;
                    if (wasCurrent) {
                        connection = null; generation++;
                        if (event.newVersion == null || event.newVersion > VERSION) terminalError = changed();
                    }
                    closeHandle(db);
                };
                db.onclose = () => {
                    if (connection === db) { connection = null; generation++; }
                };
                state.settled = true; pending = null; connection = db; state.resolve(db);
            };
            return state.promise;
        }
        function close() {
            generation++;
            closeHandle(connection); connection = null;
            if (pending) {
                const abandoned = pending;
                abandoned.cancel(failure('PROJECT_STORAGE_CONNECTION_CLOSED'));
                // The upgrade callback may have run already. Abort its active
                // transaction now, as well as rejecting any later callback.
                abandoned.abortUpgrade?.();
            }
        }
        return {open,close};
    }
    function collectBlobIds(project) {
        const ids = new Set();
        for (const section of (project && project.sections) || []) {
            for (const field of ['images', 'msiSeries', 'msiFiles']) {
                for (const entry of Object.values(section[field] || {})) if (entry && entry.blobId) ids.add(entry.blobId);
            }
        }
        for (const item of (project && project.meta && project.meta.roiMedia && project.meta.roiMedia.items) || []) {
            if (item && item.blobId) ids.add(item.blobId);
        }
        return ids;
    }
    function detach(project) {
        delete project.storageRevision;
        delete project.shareInfo; delete project.__share; delete project.__publishPending; delete project.publishEditEpoch;
        if (project.meta) {
            for (const k of ['shareInfo', '__share', '__publishPending', 'viewerPassword', 'adminPassword', 'masterPassword']) delete project.meta[k];
        }
        return project;
    }
    function conflict(message, details) {
        return Object.assign(new Error(message), {name: 'ProjectConflictError', code: 'LOCAL_PROJECT_CONFLICT'}, details);
    }
    const repairMetaKeys = ['alignment','alignmentMsiKey','alignmentSourceMode','perSourceAlign','alignmentFrameVersion','alignmentHeKey'];
    const repairWorldKeys = ['T_he_to_msi','T_he_to_msi_by_source','msi_um_per_px','alignment_raster_basis'];
    const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
        && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
    function sameValue(left, right, seen = new Map()) {
        if (Object.is(left,right)) return true;
        if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
        if (seen.has(left)) return seen.get(left) === right;
        seen.set(left,right);
        if (left instanceof Date || right instanceof Date) return left instanceof Date && right instanceof Date && Object.is(left.getTime(),right.getTime());
        if (left instanceof ArrayBuffer || right instanceof ArrayBuffer || ArrayBuffer.isView(left) || ArrayBuffer.isView(right)) {
            if (Object.prototype.toString.call(left) !== Object.prototype.toString.call(right)) return false;
            const bytes = value => value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer,value.byteOffset,value.byteLength);
            const a = bytes(left), b = bytes(right);
            return a.length === b.length && a.every((value,index) => value === b[index]);
        }
        if (Array.isArray(left) !== Array.isArray(right)) return false;
        if (!Array.isArray(left) && (!plainObject(left) || !plainObject(right))) return false;
        const keys = Object.keys(left), other = Object.keys(right);
        return keys.length === other.length && (!Array.isArray(left) || left.length === right.length)
            && keys.every(key => Object.prototype.hasOwnProperty.call(right,key) && sameValue(left[key],right[key],seen));
    }
    function preservesAlignment(before, after, key) {
        if (sameValue(before,after) || before == null) return true;
        if (plainObject(before) && !Object.keys(before).length) return true;
        if (key === 'editCounter' && Number.isSafeInteger(before) && before >= 0
            && Number.isSafeInteger(after) && after >= before) return true;
        if (!plainObject(before) || !plainObject(after)) return false;
        return Object.keys(before).every(name => preservesAlignment(before[name],after[name],name));
    }
    function repairScope(current, candidate) {
        const invalid = () => new Error('Invalid alignment repair: changes outside missing alignment and image data');
        if (!plainObject(candidate) || candidate.__summary || candidate.__importFailures
            || !Array.isArray(current.sections) || !Array.isArray(candidate.sections)
            || current.sections.length !== candidate.sections.length) throw invalid();
        const before = clone(current), after = clone(candidate), addedImages = [];
        // A legacy getProject read adds revision zero without writing it.
        before.storageRevision = revision(before.storageRevision);
        after.storageRevision = revision(after.storageRevision);
        // putProject advances this durable timestamp without rewriting the
        // editor object's timestamp. It is not an editable scientific field.
        delete before.updatedAt; delete after.updatedAt;
        const hasRepair = !sameValue(before,after);
        for (let index = 0; index < current.sections.length; index++) {
            const oldSection = current.sections[index], newSection = candidate.sections[index];
            if (!plainObject(oldSection) || !plainObject(newSection) || oldSection.id !== newSection.id) throw invalid();
            const oldMeta = oldSection.meta, newMeta = newSection.meta;
            if (oldMeta != null && !plainObject(oldMeta) || newMeta != null && !plainObject(newMeta)) throw invalid();
            for (const key of repairMetaKeys) if (!preservesAlignment(oldMeta?.[key],newMeta?.[key],key)) throw invalid();
            const oldWorld = oldMeta?.world_coords, newWorld = newMeta?.world_coords;
            if (oldWorld != null && !plainObject(oldWorld) || newWorld != null && !plainObject(newWorld)) throw invalid();
            for (const key of repairWorldKeys) if (!preservesAlignment(oldWorld?.[key],newWorld?.[key],key)) throw invalid();
            // Only the alignment subset of meta.world_coords may change;
            // section geometry, pitch, origin and unrelated meta stay exact.
            for (const record of [before.sections[index],after.sections[index]]) {
                const meta = record.meta;
                if (meta != null) {
                    for (const key of repairMetaKeys) delete meta[key];
                    if (meta.world_coords != null) {
                        for (const key of repairWorldKeys) delete meta.world_coords[key];
                        if (!Object.keys(meta.world_coords).length) delete meta.world_coords;
                    } else delete meta.world_coords;
                    if (!Object.keys(meta).length) delete record.meta;
                } else delete record.meta;
            }
            const oldImages = oldSection.images, newImages = newSection.images;
            if (oldImages != null && !plainObject(oldImages) || newImages != null && !plainObject(newImages)) throw invalid();
            for (const key of Object.keys(oldImages || {})) {
                if (!newImages || !Object.prototype.hasOwnProperty.call(newImages,key)
                    || !sameValue(oldImages[key],newImages[key])) throw invalid();
            }
            for (const [key,value] of Object.entries(newImages || {})) {
                if (oldImages && Object.prototype.hasOwnProperty.call(oldImages,key)) continue;
                if (!plainObject(value) || typeof value.blobId !== 'string' || !value.blobId) throw invalid();
                addedImages.push({sectionId:newSection.id,layer:key,blobId:value.blobId});
            }
            delete before.sections[index].images; delete after.sections[index].images;
        }
        if (!sameValue(before,after)) throw invalid();
        if (!hasRepair) throw new Error('Invalid alignment repair: nothing to restore');
        return addedImages;
    }
    function create(options) {
        const transaction = options.transaction;
        const uid = options.uid || (prefix => prefix + '_' + globalThis.crypto.randomUUID());
        const now = options.nowIso || (() => new Date().toISOString());
        const writerId = uid('writer');
        const sessionId = 'edit:' + writerId;
        // Explicit null models an environment without Web Locks, including in
        // test runtimes that now provide their own native navigator.locks.
        const locks = options.locks === null ? null : options.locks || (typeof navigator !== 'undefined' && navigator.locks);
        const blobLeases = new Map();
        const leaseError = () => Object.assign(new Error(uiT("この読み込みの原本保持は終了したか、別のタブが所有しています。")), {code:'BLOB_LEASE_OWNER'});
        function ownedLease(handle, allowClosed = false) {
            const state = handle && blobLeases.get(handle.id);
            if (!state || state.handle !== handle || (!allowClosed && (state.closed || state.closing))) throw leaseError();
            return state;
        }
        async function leaseRow(tx, handle) {
            const row = await request(tx.objectStore('blob_pins').get(handle.id));
            if (!row || row.kind !== 'blob-lease' || row.ownerId !== writerId) throw leaseError();
            return row;
        }
        function closeLease(state) {
            state.closed = true; state.closing = false;
            if (state.unlock) state.unlock();
        }
        async function beginBlobLease(settings = {}) {
            if (!['cloud-import','share-view'].includes(settings.kind)) throw new Error('Unknown blob lease kind');
            const handle = Object.freeze({id:'load:'+uid('lease')});
            const state = {handle,closed:false,closing:false,unlock:null};
            // Acquire the lifetime lock BEFORE publishing a durable lease row.
            // No unload/pagehide handler releases it: a BFCache page may return.
            if (locks) await new Promise((resolve,reject) => {
                const held = new Promise(release => {state.unlock=release;});
                locks.request('desi-blob-lease:'+handle.id, async () => {resolve();await held;}).catch(reject);
            });
            blobLeases.set(handle.id,state);
            try {
                await run(['blob_pins'],'readwrite',tx=>request(tx.objectStore('blob_pins').add({
                    id:handle.id,kind:'blob-lease',purpose:settings.kind,ownerId:writerId,
                    liveness:locks?'web-lock':'unknown',projectId:settings.projectId||null,blobIds:[],ownedBlobIds:[],updatedAt:now()
                })));
            } catch(error) {closeLease(state);throw error;}
            return handle;
        }
        async function pinBlobLease(handle, ids) {
            ownedLease(handle);
            return run(['blob_pins','blobs'],'readwrite',async tx=>{
                const row=await leaseRow(tx,handle), pinned=new Set(row.blobIds);
                for(const id of ids) {
                    if(!await request(tx.objectStore('blobs').get(id))) throw new Error(uiT("原本がありません: ")+id);
                    pinned.add(id);
                }
                row.blobIds=[...pinned];await request(tx.objectStore('blob_pins').put(row));
            });
        }
        async function getBlobWithLease(id, handle) {
            ownedLease(handle);
            // Reading before a separate pin transaction leaves a deletion gap.
            // Commit the borrowed reference before returning the original.
            return run(['blobs','blob_pins'],'readwrite',async tx=>{
                const row=await leaseRow(tx,handle);
                if(!id)return null;
                const record=await request(tx.objectStore('blobs').get(id));
                if(!record || !record.blob)return null;
                if(!row.blobIds.includes(id)) {
                    row.blobIds=[...row.blobIds,id];
                    await request(tx.objectStore('blob_pins').put(row));
                }
                // Borrowing never transfers ownership or rewrites Blob bytes.
                return record;
            });
        }
        async function removeLeaseRow(tx, row, discard) {
            await request(tx.objectStore('blob_pins').delete(row.id));
            if(discard) {
                const used=await usedBlobs(tx);
                // Only bytes created by this load may be reclaimed here.
                for(const id of row.ownedBlobIds||[]) if(!used.has(id)) await request(tx.objectStore('blobs').delete(id));
            }
        }
        async function finishBlobLease(handle, settings = {}) {
            const state=ownedLease(handle,true);
            if(state.closed)return false;
            if(state.closing)throw leaseError();
            if(settings.project) {
                if(settings.createOnly!==true)throw new Error('A cloud import must create a separate project');
                return putProject(settings.project,{createOnly:true,blobLease:handle});
            }
            state.closing=true;
            try {
                await run([...referenceStores,'blobs'],'readwrite',async tx=>{
                    await removeLeaseRow(tx,await leaseRow(tx,handle),settings.discard!==false);
                });
                closeLease(state);return true;
            } catch(error) {state.closing=false;throw error;}
        }
        async function reclaimInactiveBlobLeases() {
            if(!locks)return 0; // Unknown liveness is retained; there is no TTL.
            const rows=await run(['blob_pins'],'readonly',tx=>request(tx.objectStore('blob_pins').getAll()));
            let reclaimed=0;
            for(const row of rows) {
                if(row.kind!=='blob-lease'||row.liveness!=='web-lock')continue;
                await locks.request('desi-blob-lease:'+row.id,{ifAvailable:true},async lock=>{
                    if(!lock)return;
                    // Hold the liveness lock through the deletion transaction.
                    await run([...referenceStores,'blobs'],'readwrite',async tx=>{
                        const current=await request(tx.objectStore('blob_pins').get(row.id));
                        if(!current||current.kind!=='blob-lease'||current.liveness!=='web-lock'||current.ownerId!==row.ownerId)return;
                        await removeLeaseRow(tx,current,true);reclaimed++;
                    });
                });
            }
            return reclaimed;
        }
        let activeProjectId = null, sessionLock = null, unlockSession = null;
        async function ensureSessionLock() {
            if (!locks || sessionLock) return sessionLock;
            sessionLock = new Promise((resolve, reject) => {
                const held = new Promise(release => { unlockSession = release; });
                locks.request('desi-project-edit:' + sessionId, async () => { resolve(); await held; }).catch(reject);
            });
            return sessionLock;
        }
        async function sessionInactive(id) {
            if (!locks || id === sessionId) return false;
            return locks.request('desi-project-edit:' + id, {ifAvailable:true}, lock => !!lock);
        }
        async function recoveryEnabled(tx) {
            const preference = await request(tx.objectStore('preferences').get('recovery'));
            return !preference || preference.enabled !== false;
        }
        const getRecoveryEnabled = () => run(['preferences'], 'readonly', recoveryEnabled);
        async function setRecoveryEnabled(enabled) {
            if (typeof enabled !== 'boolean') throw new TypeError('Recovery preference must be a boolean');
            return run(['preferences','blob_pins'], 'readwrite', async tx => {
                await request(tx.objectStore('preferences').put({id:'recovery',enabled}));
                // A preference change is not permission to erase existing drafts
                // or another tab's (possibly already ended) recovery snapshot.
                if (!enabled && activeProjectId) {
                    const pins = tx.objectStore('blob_pins'), pin = await request(pins.get(sessionId));
                    if (pin && pin.kind === 'editing-session' && pin.projectId === activeProjectId) {
                        delete pin.project; delete pin.savedRevision;
                        pin.recoveryDisabled = true;
                        await request(pins.put(pin));
                    }
                }
                return enabled;
            });
        }
        async function writeSession(tx, project, extraIds = [], saved = false) {
            if (!project) return;
            const pins = tx.objectStore('blob_pins');
            const previous = await request(pins.get(sessionId));
            const ids = new Set([...collectBlobIds(project), ...extraIds]);
            // Retain new originals written before their project definitions are saved.
            if (previous && previous.projectId === project.id) for (const id of previous.blobIds || []) ids.add(id);
            const enabled = await recoveryEnabled(tx);
            const row = {id:sessionId,kind:'editing-session',projectId:project.id,
                liveness:locks?'web-lock':'unknown',blobIds:[...ids],updatedAt:now()};
            if (enabled) {
                row.project = clone(project);
                if (saved) row.savedRevision = project.storageRevision;
            } else row.recoveryDisabled = true;
            await request(pins.put(row));
        }
        async function run(names, mode, work) {
            const tx = await transaction(names, mode);
            const done = completion(tx);
            try { const value = await work(tx); await done; return value; }
            catch (error) { try { tx.abort(); } catch (_) {} await done.catch(() => {}); throw error; }
        }
        // A persisted development fence is respected even by non-opted-in
        // instances of this version. No ordinary project can create one.
        const fenceKey = id => 'cloud-write-fence-v1:' + id;
        const authorityKey = id => 'cloud-authority-v1:' + id;
        async function assertLocalWritable(tx,id) {
            const prefs=tx.objectStore('preferences');
            if(await request(prefs.get(fenceKey(id))) || await request(prefs.get(authorityKey(id))))throw adoptionError('CLOUD_LOCAL_WRITE_FENCED');
        }
        const saveRecord = async (tx, record) => {
            await request(tx.objectStore('projects').put(record));
            await request(tx.objectStore('project_index').put(options.indexRowFor(record)));
        };
        async function getProject(id, settings = {}) {
            if (!id) return null;
            if (settings.activate) await ensureSessionLock();
            const project = await run(settings.activate ? ['projects','blob_pins','preferences'] : ['projects'], settings.activate ? 'readwrite' : 'readonly', async tx => {
                const project = await request(tx.objectStore('projects').get(id));
                if (!project) return null;
                // Legacy revision zero is a read token, never a backfill write.
                if (project.storageRevision == null) project.storageRevision = 0;
                if (settings.activate) { await assertLocalWritable(tx,id); await writeSession(tx, project, [], true); }
                return project;
            });
            if (settings.activate) activeProjectId = project ? project.id : null;
            return project;
        }
        async function releaseProject() {
            activeProjectId = null;
            const retained = await run(['blob_pins'], 'readwrite', async tx => {
                const pins = tx.objectStore('blob_pins'), row = await request(pins.get(sessionId));
                if (row && !row.project && row.recoveryDisabled === true) return true;
                await request(pins.delete(sessionId)); return false;
            });
            if (unlockSession) unlockSession(); sessionLock = null; unlockSession = null;
            // Snapshot-free sessions must still be proven inactive before their
            // original pins are released. Without Web Locks they are retained.
            if (retained) await listRecoveries();
        }
        async function putProject(project, settings = {}) {
            if (!project || !project.id || project.__summary) throw new Error('putProject requires a complete project record');
            const record = clone(project); // Freeze BEFORE any await.
            if (options.prepare) options.prepare(record);
            if (Array.isArray(record.rois)) record.rois = record.rois.filter(r => !(r && r._collab));
            const expected = Object.prototype.hasOwnProperty.call(settings, 'expectedRevision')
                ? settings.expectedRevision : project.storageRevision;
            const load = settings.blobLease && ownedLease(settings.blobLease);
            if(load && !settings.createOnly)throw new Error('A cloud import must create a separate project');
            if(load)load.closing=true;
            let failure = null;
            let committed;
            try { committed = await run(load ? [...referenceStores,'project_index','blobs','preferences'] : ['projects', 'project_index', 'project_recovery', 'blob_pins','preferences'], 'readwrite', async tx => {
                const projects = tx.objectStore('projects');
                const lease = load && await leaseRow(tx,settings.blobLease);
                if(lease)for(const id of collectBlobIds(record))if(!await request(tx.objectStore('blobs').get(id)))throw new Error(uiT("取り込み原本がありません: ")+id);
                const active = !load && activeProjectId === record.id;
                if (settings.createOnly) {
                    while (await request(projects.get(record.id))) record.id = uid('proj');
                    await assertLocalWritable(tx,record.id);
                    record.storageRevision = 1; record.updatedAt = now();
                    await request(projects.add(record));
                    await request(tx.objectStore('project_index').put(options.indexRowFor(record)));
                    if (active && activeProjectId === record.id) await writeSession(tx, record, [], true);
                    if(lease)await removeLeaseRow(tx,lease,true);
                    return record;
                }
                await assertLocalWritable(tx,record.id);
                const current = await request(projects.get(record.id));
                const actualRevision = current ? revision(current.storageRevision) : null;
                if (!current || expected == null || revision(expected) == null || actualRevision !== expected) {
                    if (active) await writeSession(tx, record);
                    if (!await recoveryEnabled(tx)) {
                        failure = conflict(uiT("別のタブで更新または削除されています。回復用下書きの自動作成はOFFのため、今回の編集は退避していません。"),
                            {projectId:record.id,expectedRevision:expected ?? null,actualRevision,recovered:false});
                        return null;
                    }
                    const recoveryId = 'recovery:' + writerId + ':' + record.id;
                    const previous = await request(tx.objectStore('project_recovery').get(recoveryId));
                    const recoveryUpdatedAt = now();
                    await request(tx.objectStore('project_recovery').put({id: recoveryId, projectId: record.id,
                        project: record, expectedRevision: expected ?? null, actualRevision,
                        createdAt: previous ? previous.createdAt : recoveryUpdatedAt, updatedAt: recoveryUpdatedAt}));
                    failure = conflict(uiT("別のタブで更新または削除されています。今回の編集は回復用下書きに保存しました。"),
                        {projectId: record.id, recoveryId, recoveryUpdatedAt, expectedRevision: expected ?? null, actualRevision, recovered: true});
                    return null; // Commit the recovery without touching the authoritative project.
                }
                record.storageRevision = actualRevision + 1; record.updatedAt = now();
                await saveRecord(tx, record);
                if (active) await writeSession(tx, record, [], true);
                return record;
            }); } catch(error) {if(load)load.closing=false;throw error;}
            if(load)closeLease(load);
            if (failure) { if (options.onConflict) { try { options.onConflict(failure); } catch (_) {} } throw failure; }
            // Never advance the caller's token before durable commit.
            project.id = committed.id; project.storageRevision = committed.storageRevision;
            return committed;
        }
        async function patchProject(id, mutate, settings = {}) {
            return run(['projects', 'project_index','preferences'], 'readwrite', async tx => {
                await assertLocalWritable(tx,id);
                const current = await request(tx.objectStore('projects').get(id));
                if (!current) return {applied: false, project: null, reason: 'deleted'};
                const previousStorageRevision = revision(current.storageRevision);
                if (previousStorageRevision == null || (settings.expectedRevision != null && settings.expectedRevision !== previousStorageRevision)) {
                    throw conflict(uiT("別のタブで更新されています。最新の内容を確認してください。"), {projectId: id, actualRevision: previousStorageRevision});
                }
                const apply = mutate(current);
                if (apply && typeof apply.then === 'function') throw new Error('patchProject mutator must be synchronous');
                if (apply === false) return {applied: false, project: current, previousStorageRevision, storageRevision: previousStorageRevision};
                if (current.id !== id) throw new Error('patchProject cannot change project identity');
                current.storageRevision = previousStorageRevision + 1; current.updatedAt = now();
                await saveRecord(tx, current);
                return {applied: true, project: current, previousStorageRevision, storageRevision: current.storageRevision};
            });
        }
        async function replaceProjectFromServer(id, downloadedProject, settings = {}) {
            const assertCurrent=()=>{
                if(settings.assertCurrent){
                    const checked=settings.assertCurrent();
                    if(checked&&typeof checked.then==='function')throw new Error('Replacement guard must be synchronous');
                }
            };
            assertCurrent();
            if (!id || !downloadedProject || downloadedProject.__summary || !Array.isArray(downloadedProject.sections)) {
                throw new Error(uiT("サーバー版の完全なプロジェクトが必要です。"));
            }
            // Freeze all caller-controlled inputs before waiting for an IDB transaction.
            const record = clone(downloadedProject), expected = settings.expectedRevision;
            const expectedServer = settings.expectedServerRevision;
            const checkServer = Object.prototype.hasOwnProperty.call(settings, 'expectedServerRevision');
            const handle = settings.lease || settings.blobLease;
            const load = ownedLease(handle);
            if (!Number.isSafeInteger(expected) || expected < 0) throw conflict(uiT("取り込み前の保存版を確認してください。"), {projectId:id});
            if (options.prepare) options.prepare(record);
            const pending = project => !!(project.__publishPending || project.pendingPublish || project.shareInfo?.pendingPublish);
            const incoming = record.shareInfo;
            if (record.__importFailures || pending(record) || !incoming?.slug
                || !Number.isSafeInteger(incoming.serverRevision) || incoming.serverRevision < 0
                || (checkServer && (!Number.isSafeInteger(expectedServer) || expectedServer < 0 || incoming.serverRevision !== expectedServer))) {
                throw new Error(uiT("サーバー版の取得が未完了か、公開版番号を確認できません。"));
            }
            if (Array.isArray(record.rois)) record.rois = record.rois.filter(r => !(r && r._collab));
            record.id = id;
            load.closing = true;
            let result;
            try {
                result = await run([...referenceStores,'project_index','blobs','preferences'], 'readwrite', async tx => {
                    const projects = tx.objectStore('projects');
                    const lease = await leaseRow(tx, handle);
                    if (lease.purpose !== 'cloud-import') throw new Error(uiT("サーバー取り込み用の原本保持が必要です。"));
                    await assertLocalWritable(tx,id);
                    const current = await request(projects.get(id));
                    const actual = current ? revision(current.storageRevision) : null;
                    assertCurrent();
                    if (!current || actual !== expected) throw conflict(uiT("取得中に別のタブで更新または削除されています。取り込み直してください。"),
                        {projectId:id,expectedRevision:expected,actualRevision:actual});
                    if (pending(current)) throw conflict(uiT("未公開の変更または公開結果の確認中の処理があるため、サーバー版を反映できません。"),
                        {projectId:id,reason:'publish-pending'});
                    const share = current.shareInfo;
                    if (!share?.slug || share.slug !== incoming.slug
                        || (Number.isSafeInteger(share.serverRevision) && incoming.serverRevision < share.serverRevision)) {
                        throw conflict(uiT("共有先または公開版番号が変わっています。取り込み直してください。"), {projectId:id,reason:'server-version-changed'});
                    }
                    for (const blobId of collectBlobIds(record)) {
                        if (!await request(tx.objectStore('blobs').get(blobId))) throw new Error(uiT("取り込み原本がありません: ") + blobId);
                    }
                    assertCurrent();
                    // This is an explicit, independently listed backup, regardless of
                    // the optional automatic-recovery preference. Originals remain
                    // referenced by it even after the replacement drops those layers.
                    const backup = detach(clone(current)), stamp = now();
                    do { backup.id = uid('proj'); } while (await request(projects.get(backup.id)));
                    delete backup.pendingPublish;
                    if (backup.meta) delete backup.meta.pendingPublish;
                    backup.displayName = (backup.displayName || 'Project') + ' (サーバー版取り込み前 ' + stamp + ')';
                    backup.storageRevision = 1; backup.createdAt = stamp; backup.updatedAt = stamp;
                    assertCurrent();
                    await request(projects.add(backup));
                    await request(tx.objectStore('project_index').put(options.indexRowFor(backup)));
                    record.storageRevision = actual + 1;
                    record.createdAt = current.createdAt || record.createdAt || stamp;
                    record.updatedAt = stamp;
                    await saveRecord(tx, record);
                    if (activeProjectId === id) await writeSession(tx, record, [], true);
                    await removeLeaseRow(tx, lease, true);
                    assertCurrent();
                    return {project:record,backupProject:backup,previousStorageRevision:actual,storageRevision:record.storageRevision};
                });
            } catch (error) { load.closing = false; throw error; }
            closeLease(load);
            return result;
        }
        async function repairProjectAlignment(id, repairedProject, settings = {}) {
            const guard = settings.assertCurrent;
            const assertCurrent = () => {
                if (!guard) return;
                const checked = guard();
                if (checked && typeof checked.then === 'function') throw new Error('Alignment repair guard must be synchronous');
                if (checked === false) throw conflict('Alignment repair preview is no longer current', {projectId:id,reason:'stale-preview'});
            };
            assertCurrent();
            if (!id || !repairedProject || repairedProject.id !== id || repairedProject.__summary
                || !Array.isArray(repairedProject.sections)) throw new Error('A complete local alignment repair is required');
            // Keep both the candidate and CAS tokens fixed while IDB waits for
            // other tabs. A repair never adopts server publication bookkeeping.
            const record = clone(repairedProject), expected = settings.expectedRevision;
            // Read-only collaborator overlays are never local owned ROIs;
            // apply the same persistence normalization as putProject.
            if (Array.isArray(record.rois)) record.rois = record.rois.filter(row => !(row && row._collab));
            const expectedEpoch = settings.expectedEditEpoch, expectedSlug = settings.expectedSlug;
            const sourceRevision = settings.sourceRevision;
            const handle = settings.blobLease, load = handle && ownedLease(handle);
            if (!Number.isSafeInteger(expected) || expected < 0 || expected >= Number.MAX_SAFE_INTEGER
                || !Number.isSafeInteger(expectedEpoch) || expectedEpoch < 0 || expectedEpoch >= Number.MAX_SAFE_INTEGER
                || !Number.isSafeInteger(sourceRevision) || sourceRevision < 0
                || typeof expectedSlug !== 'string' || !expectedSlug) throw conflict('Invalid alignment repair baseline', {projectId:id});
            if (load) load.closing = true;
            let result;
            try {
                result = await run([...referenceStores,'project_index','blobs','preferences'], 'readwrite', async tx => {
                    const projects = tx.objectStore('projects');
                    const lease = load && await leaseRow(tx,handle);
                    if (lease && (lease.purpose !== 'cloud-import' || lease.projectId != null && lease.projectId !== id)) {
                        throw new Error('Alignment repair requires this project\'s cloud-import blob lease');
                    }
                    await assertLocalWritable(tx,id);
                    const current = await request(projects.get(id));
                    const actual = current ? revision(current.storageRevision) : null;
                    assertCurrent();
                    if (!current || actual !== expected || revision(current.publishEditEpoch) !== expectedEpoch
                        || current.shareInfo?.slug !== expectedSlug) throw conflict('Alignment repair baseline changed or was deleted',
                            {projectId:id,expectedRevision:expected,actualRevision:actual,reason:'repair-baseline-changed'});
                    const addedImages = repairScope(current,record);
                    if (addedImages.length && !lease) throw new Error('New alignment images require a cloud-import blob lease');
                    for (const image of addedImages) {
                        if (!Array.isArray(lease.blobIds) || !lease.blobIds.includes(image.blobId)) throw leaseError();
                        const original = await request(tx.objectStore('blobs').get(image.blobId));
                        if (!original || !original.blob) throw new Error('Alignment repair image original is missing: ' + image.blobId);
                    }
                    // Existing data, pending requests, credentials, server
                    // revision and image identities were compared unchanged.
                    // The independently listed copy pins every pre-repair
                    // original, even with automatic recovery disabled.
                    const stamp = now(), backup = detach(clone(current));
                    do { backup.id = uid('proj'); } while (await request(projects.get(backup.id)));
                    delete backup.pendingPublish;
                    if (backup.meta) delete backup.meta.pendingPublish;
                    backup.displayName = (backup.displayName || 'Project') + ' (位置合わせ復旧前 ' + stamp + ')';
                    backup.storageRevision = 1; backup.createdAt = stamp; backup.updatedAt = stamp;
                    record.storageRevision = actual + 1; record.updatedAt = stamp;
                    record.publishEditEpoch = expectedEpoch + 1; record.__publishPending = true;
                    record.shareInfo.alignmentRepairReview = {sourceRevision,repairedAt:stamp,repairedEditEpoch:record.publishEditEpoch};
                    assertCurrent();
                    await request(projects.add(backup));
                    await request(tx.objectStore('project_index').put(options.indexRowFor(backup)));
                    await saveRecord(tx,record);
                    if (activeProjectId === id) await writeSession(tx,record,[],true);
                    if (lease) await removeLeaseRow(tx,lease,true);
                    assertCurrent();
                    return {project:record,backupProject:backup,previousStorageRevision:actual,storageRevision:record.storageRevision};
                });
            } catch (error) { if (load) load.closing = false; throw error; }
            if (load) closeLease(load);
            return result;
        }
        async function recordPublishReceipt(id, receipt) {
            const nextRevision = receipt.serverRevision;
            const baseRevision = receipt.baseServerRevision;
            if (!receipt.slug || !Number.isSafeInteger(baseRevision) || baseRevision < 0
                || !Number.isSafeInteger(nextRevision) || nextRevision !== baseRevision + 1
                || !Number.isSafeInteger(receipt.publishedEditEpoch) || receipt.publishedEditEpoch < 0) throw new Error('Invalid publish receipt');
            return patchProject(id, project => {
                const share = project.shareInfo || {};
                const targetChanged = (share.slug || null) !== receipt.slug;
                if (targetChanged) {
                    const intent = share.pendingPublish;
                    if (!intent || intent.jobId !== receipt.jobId || intent.slug !== receipt.slug
                        || intent.previousSlug !== (share.slug || null) || intent.create !== true
                        || intent.baseServerRevision !== 0 || baseRevision !== 0) return false;
                }
                const previous = share.serverRevision;
                if (!targetChanged && Number.isSafeInteger(previous) && previous >= nextRevision) return false;
                project.shareInfo = targetChanged ? {} : Object.assign({}, share);
                // An older in-flight request can finish after the local repair.
                // Its receipt must not dismiss the repair's explicit review.
                if (share.alignmentRepairReview) {
                    const review = share.alignmentRepairReview;
                    if (Number.isSafeInteger(review.repairedEditEpoch) && review.repairedEditEpoch >= 0
                        && receipt.publishedEditEpoch >= review.repairedEditEpoch
                        && receipt.publishedEditEpoch <= (project.publishEditEpoch || 0)) delete project.shareInfo.alignmentRepairReview;
                    else project.shareInfo.alignmentRepairReview = clone(review);
                }
                for (const key of ['slug', 'serverRevision', 'url', 'isPublic', 'uploadedPaths', 'jobId', 'viewerPassword', 'adminPassword', 'blobPaths']) {
                    if (receipt[key] !== undefined) project.shareInfo[key] = clone(receipt[key]);
                }
                if (share.pendingPublish && share.pendingPublish.jobId === receipt.jobId) delete project.shareInfo.pendingPublish;
                if (receipt.publishedAt) project.shareInfo.lastSyncedAt = receipt.publishedAt;
                if (!project.shareInfo.publishedAt && receipt.publishedAt) project.shareInfo.publishedAt = receipt.publishedAt;
                if ((project.publishEditEpoch || 0) === receipt.publishedEditEpoch) delete project.__publishPending;
                else project.__publishPending = true;
            });
        }
        async function recordPublishRejection(id, expected, failure) {
            // Only a definitive commit-stage validation response is evidence
            // that this durable request did not publish. Never persist a raw
            // transport error: it may contain credentials or response bodies.
            if (!id || !expected || typeof expected.jobId !== 'string' || !expected.jobId
                || typeof expected.slug !== 'string' || !expected.slug
                || !Number.isSafeInteger(expected.baseServerRevision) || expected.baseServerRevision < 0
                || !failure || failure.kind !== 'server-validation-rejected'
                || failure.reason !== 'spatial_alignment_downgrade' || failure.code !== '0A000'
                || failure.stage !== 'commit') throw new Error('Invalid publish rejection');
            const identity = {jobId:expected.jobId,slug:expected.slug,baseServerRevision:expected.baseServerRevision};
            return patchProject(id, project => {
                const pending = project.shareInfo && project.shareInfo.pendingPublish;
                if (!pending || pending.jobId !== identity.jobId || pending.slug !== identity.slug
                    || pending.baseServerRevision !== identity.baseServerRevision) return false;
                pending.lastFailure = {kind:'server-validation-rejected',reason:'spatial_alignment_downgrade',
                    code:'0A000',stage:'commit',observedAt:now()};
            });
        }
        async function listRecoveries() {
            const result = await run(['project_recovery','blob_pins'], 'readonly', async tx => ({
                drafts:await request(tx.objectStore('project_recovery').getAll()),
                sessions:await request(tx.objectStore('blob_pins').getAll())
            }));
            const rows = result.drafts;
            for (const row of result.sessions) {
                if (row.kind !== 'editing-session' || !locks || row.liveness === 'unknown'
                    || (row.id === sessionId && sessionLock)) continue;
                await locks.request('desi-project-edit:' + row.id, {ifAvailable:true}, async lock => {
                    if (!lock) return;
                    // Keep the liveness lock until cleanup commits; probing and
                    // releasing it before the transaction creates a race.
                    const recoverable = await run([...referenceStores,'blobs'], 'readwrite', async tx => {
                        const pins = tx.objectStore('blob_pins'), current = await request(pins.get(row.id));
                        if (!current || current.kind !== 'editing-session' || current.liveness === 'unknown') return null;
                        if (current.liveness === 'web-lock' && !current.project && current.recoveryDisabled === true) {
                            await request(pins.delete(current.id));
                            const used = await usedBlobs(tx);
                            for (const id of current.blobIds || []) if (!used.has(id)) await request(tx.objectStore('blobs').delete(id));
                            return null;
                        }
                        if (!current.project) return null;
                        const saved = await request(tx.objectStore('projects').get(current.projectId));
                        const savedBlobIds = collectBlobIds(saved);
                        if (current.liveness === 'web-lock' && Number.isSafeInteger(current.savedRevision)
                            && current.savedRevision >= 0 && saved && revision(saved.storageRevision) === current.savedRevision
                            && current.project.storageRevision === current.savedRevision
                            && (current.blobIds || []).every(id => savedBlobIds.has(id))) {
                            // Only our explicit normal-save marker proves that
                            // this snapshot is redundant. Legacy rows and extra
                            // originals from an unfinished edit are retained.
                            await request(pins.delete(current.id)); return null;
                        }
                        return current;
                    });
                    if (recoverable) rows.push(recoverable);
                });
            }
            return rows.map(row => ({id:row.id,projectId:row.projectId,kind:row.kind || 'conflict',
                displayName:row.project.displayName || row.projectId,updatedAt:row.updatedAt,
                expectedRevision:row.expectedRevision,actualRevision:row.actualRevision}));
        }
        async function restoreRecovery(id) {
            const session = id.startsWith('edit:');
            if (session && !await sessionInactive(id)) throw new Error(uiT("この保持データは別のタブで使用中です"));
            return run(['project_recovery', 'projects', 'project_index','blob_pins'], 'readwrite', async tx => {
                const recoveryStore = tx.objectStore(session ? 'blob_pins' : 'project_recovery');
                const recovery = await request(recoveryStore.get(id));
                if (!recovery) return null;
                const project = detach(clone(recovery.project));
                do { project.id = uid('proj'); } while (await request(tx.objectStore('projects').get(project.id)));
                project.displayName = (project.displayName || 'Project') + ' (recovered)';
                project.storageRevision = 1; project.createdAt = now(); project.updatedAt = now();
                await request(tx.objectStore('projects').add(project));
                await request(tx.objectStore('project_index').put(options.indexRowFor(project)));
                await request(recoveryStore.delete(id));
                return project;
            });
        }
        async function discardRecovery(id) {
            const session = id.startsWith('edit:');
            if (session && !await sessionInactive(id)) throw new Error(uiT("この保持データは別のタブで使用中です"));
            return run([...referenceStores,'blobs'], 'readwrite', async tx => {
                const store=tx.objectStore(session ? 'blob_pins':'project_recovery');
                const row=await request(store.get(id));if(!row)return false;
                const candidates=session ? row.blobIds || [] : collectBlobIds(row.project);
                await request(store.delete(id));const used=await usedBlobs(tx);
                for(const blobId of candidates)if(!used.has(blobId))await request(tx.objectStore('blobs').delete(blobId));
                return true;
            });
        }
        async function usedBlobs(tx) {
            const used = new Set();
            for (const name of referenceStores) {
                for (const row of await request(tx.objectStore(name).getAll())) {
                    const ids = name === 'projects' ? collectBlobIds(row) : name === 'project_recovery' ? collectBlobIds(row.project)
                        : name === 'blob_pins' ? row.blobIds || [] : row.ownedBlobIds || [];
                    for (const id of ids) used.add(id);
                }
            }
            return used;
        }
        async function putBlob(record, settings = {}) {
            if (!record || !record.id || !record.blob) throw new Error('putBlob requires an original blob and ID');
            record = {...record}; // Freeze identity/metadata before the transaction await; Blob bytes are immutable.
            if(settings.lease)ownedLease(settings.lease);
            return run(['blobs','blob_pins','preferences'], 'readwrite', async tx => {
                const enabled = await recoveryEnabled(tx);
                if (settings.lease) {
                    const row=await leaseRow(tx,settings.lease);
                    row.blobIds=[...new Set([...row.blobIds,record.id])];
                    row.ownedBlobIds=[...new Set([...row.ownedBlobIds,record.id])];
                    await request(tx.objectStore('blob_pins').put(row));
                } else if (activeProjectId) {
                    const pins = await request(tx.objectStore('blob_pins').getAll());
                    const pin = pins.find(row => row.id === sessionId);
                    const jobOwned = pins.some(row => row.id !== sessionId && (row.blobIds || []).includes(record.id));
                    if (pin) {
                        if (!jobOwned) pin.blobIds = [...new Set([...(pin.blobIds || []),record.id])];
                        if (!enabled) {
                            delete pin.project; delete pin.savedRevision;
                            pin.recoveryDisabled = true;
                        }
                        pin.updatedAt = now();
                        await request(tx.objectStore('blob_pins').put(pin));
                    }
                }
                // Blob IDs are immutable original identities, including for cloud path reuse.
                const blobs = tx.objectStore('blobs');
                if (await request(blobs.get(record.id))) throw Object.assign(new Error('Blob ID already exists; use a new ID for a different original'), {code:'BLOB_ID_EXISTS'});
                await request(blobs.add(record)); return record.id;
            });
        }
        async function renameBlob(id, filename) {
            return run(['blobs','projects','preferences'], 'readwrite', async tx => {
                const blobs = tx.objectStore('blobs'), record = await request(blobs.get(id));
                if (!record) return false;
                // One original can be shared by several local projects. A
                // filename update must respect every referencing project's
                // fence, even when the caller is editing an unfenced copy.
                for (const project of await request(tx.objectStore('projects').getAll())) {
                    if (collectBlobIds(project).has(id)) await assertLocalWritable(tx,project.id);
                }
                record.filename = String(filename); await request(blobs.put(record)); return true;
            });
        }
        async function deleteBlob(id, settings = {}) {
            if (!id) return false;
            return run([...referenceStores, 'blobs'], 'readwrite', async tx => {
                if (settings.ownerId !== undefined) {
                    const original = await request(tx.objectStore('blobs').get(id));
                    if (!original || original.archiveOwnerId !== settings.ownerId) return false;
                }
                if ((await usedBlobs(tx)).has(id)) return false;
                await request(tx.objectStore('blobs').delete(id)); return true;
            });
        }
        async function deleteProject(id, settings = {}) {
            return run([...referenceStores, 'project_index', 'blobs','preferences'], 'readwrite', async tx => {
                await assertLocalWritable(tx,id);
                const project = await request(tx.objectStore('projects').get(id));
                if (!project) return false;
                if (settings.expectedRevision != null && revision(project.storageRevision) !== settings.expectedRevision) {
                    throw conflict(uiT("別のタブで更新されています。削除前に最新の内容を確認してください。"), {projectId: id});
                }
                const owned = collectBlobIds(project);
                await request(tx.objectStore('projects').delete(id));
                await request(tx.objectStore('project_index').delete(id));
                const used = await usedBlobs(tx);
                for (const blobId of owned) if (!used.has(blobId)) await request(tx.objectStore('blobs').delete(blobId));
                return true;
            });
        }
        async function pruneShareOrphans() {
            // An unleased blob may belong to a live older tab or unfinished
            // legacy import. Absence from project records does not prove death.
            return reclaimInactiveBlobLeases();
        }
        async function pinBlobs(id, blobIds, meta = {}) {
            return run(['blob_pins'], 'readwrite', async tx => {
                const previous = await request(tx.objectStore('blob_pins').get(id));
                if(previous && previous.kind==='blob-lease')throw leaseError();
                const ids = [...new Set([...(previous && previous.blobIds || []), ...blobIds])];
                await request(tx.objectStore('blob_pins').put({id, blobIds: ids, projectId: meta.projectId || null,
                    kind: meta.kind || 'job', updatedAt: now()}));
            });
        }
        const releaseBlobPins = id => run(['blob_pins'], 'readwrite', async tx => {
            const row=await request(tx.objectStore('blob_pins').get(id));
            if(row && row.kind==='blob-lease')throw leaseError();
            await request(tx.objectStore('blob_pins').delete(id));
        });
        const putArchiveJob = job => run(['archive_jobs'], 'readwrite', tx => request(tx.objectStore('archive_jobs').put(clone(job))));
        const getArchiveJobs = () => run(['archive_jobs'], 'readonly', tx => request(tx.objectStore('archive_jobs').getAll()));
        const deleteArchiveJob = id => run(['archive_jobs'], 'readwrite', tx => request(tx.objectStore('archive_jobs').delete(id)));
        // Development-only atomic baseline marker. It is not a cloud authority
        // switch: the caller must verify the exact remote request under a live
        // borrowed lease before calling, and must not clear the journal yet.
        const adoptionEnabled = options.enableCloudAdoptionDevelopment === true;
        const fenceEnabled = adoptionEnabled && options.enableCloudWriteFenceDevelopment === true;
        const authorityEnabled = fenceEnabled && options.enableCloudAuthorityDevelopment === true;
        const adoptionError = code => Object.assign(new Error(code), {code});
        const cloudUuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
        const markerKey = id => 'cloud-adoption-v1:' + id;
        const markerIdentity = m => ({localId:m.localId,projectId:m.projectId,requestId:m.requestId,remoteRevision:m.remoteRevision,expectedStorageRevision:m.expectedStorageRevision,payloadSha256:m.payloadSha256});
        function validMarker(m,id) {
            return m && m.id===markerKey(id) && m.protocol===1 && m.kind==='cloud-adoption-development' && m.projectId===id &&
                cloudUuid(m.projectId) && cloudUuid(m.requestId) && typeof m.localId==='string' && !!m.localId &&
                Number.isSafeInteger(m.remoteRevision) && m.remoteRevision>0 && Number.isSafeInteger(m.expectedStorageRevision) &&
                m.expectedStorageRevision>=0 && m.expectedStorageRevision<Number.MAX_SAFE_INTEGER &&
                m.adoptedStorageRevision===m.expectedStorageRevision+1 && typeof m.payloadSha256==='string' &&
                /^[0-9a-f]{64}$/.test(m.payloadSha256) && typeof m.committedAt==='string' && Number.isFinite(Date.parse(m.committedAt));
        }
        async function readCloudAdoptionMarker(projectId) {
            if(!adoptionEnabled || !cloudUuid(projectId)) throw adoptionError('CLOUD_ADOPTION_DISABLED_OR_INPUT');
            return run(['preferences','projects'],'readonly',async tx=>{
                const marker=await request(tx.objectStore('preferences').get(markerKey(projectId)));
                if(!marker)return null;
                if(!validMarker(marker,projectId))throw adoptionError('CLOUD_ADOPTION_MARKER_INVALID');
                const current=await request(tx.objectStore('projects').get(marker.localId));
                return {marker,state:current && revision(current.storageRevision)===marker.adoptedStorageRevision && current.updatedAt===marker.committedAt?'baseline-present':'reconciliation-required'};
            });
        }
        async function commitCloudAdoptionMarker({baseline,lease,projectId,requestId,remoteRevision,payloadSha256}={}) {
            if(!adoptionEnabled || !plainObject(baseline) || typeof baseline.id!=='string' || !baseline.id ||
                !Number.isSafeInteger(baseline.storageRevision) || baseline.storageRevision<0 || baseline.storageRevision>=Number.MAX_SAFE_INTEGER ||
                !cloudUuid(projectId) || !cloudUuid(requestId) || !Number.isSafeInteger(remoteRevision) || remoteRevision<=0 ||
                typeof payloadSha256!=='string' || !/^[0-9a-f]{64}$/.test(payloadSha256))throw adoptionError('CLOUD_ADOPTION_DISABLED_OR_INPUT');
            const frozen=clone(baseline);
            // Existing public/private authority, recipient copies and pending
            // publication require a different, explicitly reviewed protocol.
            const blocked=['shareInfo','cloudInfo','cloudProjectId','__share','__summary','__publishPending','__importFailures','pendingPublish','publishEditEpoch'];
            if(blocked.some(k=>Object.prototype.hasOwnProperty.call(frozen,k)||Object.prototype.hasOwnProperty.call(frozen.meta||{},k)))
                throw adoptionError('CLOUD_ADOPTION_EXISTING_AUTHORITY');
            const identity={localId:frozen.id,projectId,requestId,remoteRevision,expectedStorageRevision:frozen.storageRevision,payloadSha256};
            ownedLease(lease);
            return run(['projects','project_index','preferences','blob_pins','blobs','project_recovery'],'readwrite',async tx=>{
                const pin=await leaseRow(tx,lease);
                if(pin.purpose!=='cloud-import'||pin.projectId!==frozen.id||!Array.isArray(pin.blobIds)||!Array.isArray(pin.ownedBlobIds)||pin.ownedBlobIds.length)
                    throw adoptionError('CLOUD_ADOPTION_LEASE');
                for(const id of collectBlobIds(frozen)){
                    const record=await request(tx.objectStore('blobs').get(id));
                    if(!pin.blobIds.includes(id)||!(record?.blob instanceof Blob)||record.blob.size<=0)throw adoptionError('CLOUD_ADOPTION_ORIGINAL');
                }
                const preferences=tx.objectStore('preferences');
                const existing=await request(preferences.get(markerKey(projectId)));
                const current=await request(tx.objectStore('projects').get(frozen.id));
                if(!current)throw adoptionError('CLOUD_ADOPTION_BASELINE');
                if(current.storageRevision==null)current.storageRevision=0;
                if(existing){
                    if(!validMarker(existing,projectId)||!sameValue(markerIdentity(existing),identity))throw adoptionError('CLOUD_ADOPTION_MARKER_CONFLICT');
                    // A lost response may be retried only with the same original
                    // baseline, same request and same committed local snapshot.
                    const committed={...frozen,storageRevision:existing.adoptedStorageRevision,updatedAt:existing.committedAt};
                    if(!sameValue(current,committed))throw adoptionError('CLOUD_ADOPTION_BASELINE');
                    return existing;
                }
                if(!sameValue(current,frozen))throw adoptionError('CLOUD_ADOPTION_BASELINE');
                const all=await request(preferences.getAll());
                if(all.some(row=>typeof row.id==='string'&&row.id.startsWith('cloud-adoption-v1:')&&row.localId===frozen.id))
                    throw adoptionError('CLOUD_ADOPTION_MARKER_CONFLICT');
                const pins=await request(tx.objectStore('blob_pins').getAll());
                const drafts=await request(tx.objectStore('project_recovery').getAll());
                if(pins.some(row=>row.kind==='editing-session'&&row.projectId===frozen.id)||drafts.some(row=>row.projectId===frozen.id))
                    throw adoptionError('CLOUD_ADOPTION_LOCAL_EDIT');
                const committedAt=now();
                const marker={id:markerKey(projectId),protocol:1,kind:'cloud-adoption-development',...identity,adoptedStorageRevision:frozen.storageRevision+1,committedAt};
                if(!validMarker(marker,projectId))throw adoptionError('CLOUD_ADOPTION_MARKER_INVALID');
                // Atomic CAS: only the revision and timestamp change in the
                // project. The marker, index and revision commit together.
                const record={...frozen,storageRevision:marker.adoptedStorageRevision,updatedAt:committedAt};
                await saveRecord(tx,record);
                await request(preferences.add(marker));
                return marker;
            });
        }
        // A fence is only a local interlock, never an authority transfer. It
        // must not be installed by a production caller or used to clear pending.
        // The caller is responsible for fresh remote verification before CAS.
        async function commitCloudWriteFence({marker,baseline}={}) {
            if(!fenceEnabled || !validMarker(marker,marker?.projectId) || !plainObject(baseline) ||
               baseline.id!==marker.localId || baseline.storageRevision!==marker.adoptedStorageRevision ||
               baseline.updatedAt!==marker.committedAt)throw adoptionError('CLOUD_FENCE_DISABLED_OR_INPUT');
            const expected=clone(marker),frozen=clone(baseline);
            return run(['preferences','projects','blob_pins','project_recovery','blobs'],'readwrite',async tx=>{
                if(tx.db?.version!==VERSION)throw adoptionError('CLOUD_FENCE_VERSION_BARRIER');
                const prefs=tx.objectStore('preferences'),stored=await request(prefs.get(markerKey(expected.projectId)));
                if(!validMarker(stored,expected.projectId)||!sameValue(stored,expected))throw adoptionError('CLOUD_FENCE_MARKER_CHANGED');
                const current=await request(tx.objectStore('projects').get(expected.localId));
                if(!current||!sameValue(current,frozen))throw adoptionError('CLOUD_FENCE_BASELINE_CHANGED');
                const pins=await request(tx.objectStore('blob_pins').getAll()),drafts=await request(tx.objectStore('project_recovery').getAll());
                if(pins.some(p=>p.kind==='editing-session'&&p.projectId===expected.localId)||drafts.some(p=>p.projectId===expected.localId))
                    throw adoptionError('CLOUD_FENCE_LOCAL_EDIT');
                for(const id of collectBlobIds(current)){
                    const original=await request(tx.objectStore('blobs').get(id));
                    if(!(original?.blob instanceof Blob)||original.blob.size<=0)throw adoptionError('CLOUD_FENCE_ORIGINAL');
                }
                const key=fenceKey(expected.localId),existing=await request(prefs.get(key));
                if(existing){
                    if(existing.id!==key||existing.protocol!==1||existing.kind!=='cloud-write-fence-development'||!sameValue(existing.marker,expected)||!Number.isFinite(Date.parse(existing.createdAt)))
                        throw adoptionError('CLOUD_FENCE_CONFLICT');
                    return existing;
                }
                const fence={id:key,protocol:1,kind:'cloud-write-fence-development',marker:expected,createdAt:now()};
                await request(prefs.add(fence));return fence;
            });
        }
        async function readCloudWriteFence(localId) {
            if(!fenceEnabled||typeof localId!=='string'||!localId)throw adoptionError('CLOUD_FENCE_DISABLED_OR_INPUT');
            return run(['preferences'],'readonly',async tx=>{
                const fence=await request(tx.objectStore('preferences').get(fenceKey(localId)));
                return fence||null;
            });
        }
        // A binding chooses the cloud identity as authority; verifiedRevision
        // is historical, never a promise that the local cache is current.
        // Keep the permanent fence and pending request. This primitive cannot
        // validate a remote receipt or atomically transact with the journal.
        const exactFields=(value,fields)=>plainObject(value) && Object.keys(value).sort().join(',')===fields.slice().sort().join(',');
        const authorityFields=['id','protocol','kind','authority','projectId','localId','requestId','verifiedRevision','payloadSha256','localStorageRevision','marker','fence','receipt','dbVersion','writerProtocol','cachePolicy','committedAt'];
        const markerFields=['id','protocol','kind','localId','projectId','requestId','remoteRevision','expectedStorageRevision','payloadSha256','adoptedStorageRevision','committedAt'];
        function authorityMarker(value) {
            return exactFields(value,markerFields) && validMarker(value,value.projectId) && value.remoteRevision===1;
        }
        function authorityFence(value,marker) {
            return exactFields(value,['id','protocol','kind','marker','createdAt']) && value.id===fenceKey(marker.localId) &&
                value.protocol===1 && value.kind==='cloud-write-fence-development' && sameValue(value.marker,marker) &&
                typeof value.createdAt==='string' && Number.isFinite(Date.parse(value.createdAt));
        }
        function authorityReceipt(value,marker) {
            return exactFields(value,['protocol','id','request_id','revision','updated_at']) && value.protocol===1 &&
                value.id===marker.projectId && value.request_id===marker.requestId && value.revision===marker.remoteRevision &&
                typeof value.updated_at==='string' && Number.isFinite(Date.parse(value.updated_at));
        }
        function validAuthority(value) {
            return exactFields(value,authorityFields) && authorityMarker(value.marker) && authorityFence(value.fence,value.marker) &&
                authorityReceipt(value.receipt,value.marker) && value.id===authorityKey(value.marker.localId) && value.protocol===1 &&
                value.kind==='cloud-authority-development' && value.authority==='cloud' && value.projectId===value.marker.projectId &&
                value.localId===value.marker.localId && value.requestId===value.marker.requestId && value.verifiedRevision===value.marker.remoteRevision &&
                value.payloadSha256===value.marker.payloadSha256 && value.localStorageRevision===value.marker.adoptedStorageRevision &&
                value.dbVersion===VERSION && value.writerProtocol===WRITER_PROTOCOL && value.cachePolicy==='revalidate-before-use' &&
                typeof value.committedAt==='string' && Number.isFinite(Date.parse(value.committedAt));
        }
        function hasOtherAuthority(project) {
            const fields=['shareInfo','cloudInfo','cloudProjectId','__share','__summary','__publishPending','__importFailures','pendingPublish','publishEditEpoch'];
            return fields.some(key=>Object.prototype.hasOwnProperty.call(project,key)||Object.prototype.hasOwnProperty.call(project.meta||{},key));
        }
        async function assertAuthorityNoLocalEdit(tx,localId) {
            const pins=await request(tx.objectStore('blob_pins').getAll()),drafts=await request(tx.objectStore('project_recovery').getAll());
            if(pins.some(p=>p.kind==='editing-session'&&p.projectId===localId)||drafts.some(p=>p.projectId===localId))
                throw adoptionError('CLOUD_AUTHORITY_LOCAL_EDIT');
        }
        async function authorityContext(tx,expected,baseline) {
            if(tx.db?.version!==VERSION)throw adoptionError('CLOUD_AUTHORITY_VERSION_BARRIER');
            const prefs=tx.objectStore('preferences');
            const marker=await request(prefs.get(markerKey(expected.projectId))),fence=await request(prefs.get(fenceKey(expected.localId)));
            if(!authorityMarker(marker)||!sameValue(marker,expected.marker))throw adoptionError('CLOUD_AUTHORITY_MARKER_CHANGED');
            if(!authorityFence(fence,marker)||!sameValue(fence,expected.fence))throw adoptionError('CLOUD_AUTHORITY_FENCE_CHANGED');
            const current=await request(tx.objectStore('projects').get(expected.localId));
            if(!current||current.id!==expected.localId||current.storageRevision!==marker.adoptedStorageRevision||current.updatedAt!==marker.committedAt||
                baseline && !sameValue(current,baseline))throw adoptionError('CLOUD_AUTHORITY_BASELINE_CHANGED');
            if(hasOtherAuthority(current))throw adoptionError('CLOUD_AUTHORITY_EXISTING_AUTHORITY');
            const rows=await request(prefs.getAll());
            for(const row of rows){
                if(typeof row.id!=='string'||!row.id.startsWith('cloud-authority-v1:'))continue;
                if(!validAuthority(row))throw adoptionError('CLOUD_AUTHORITY_INVALID');
                if(row.id!==expected.id&&(row.projectId===expected.projectId||row.localId===expected.localId))throw adoptionError('CLOUD_AUTHORITY_CONFLICT');
            }
            return current;
        }
        async function commitCloudAuthority({baseline,lease,marker,fence,receipt}={}) {
            if(!authorityEnabled)throw adoptionError('CLOUD_AUTHORITY_DISABLED_OR_INPUT');
            // Freeze caller-owned evidence before the first asynchronous read;
            // the lease itself is an owner-bound handle and must not be cloned.
            const frozen=clone(baseline),bound=clone(marker),interlock=clone(fence),received=clone(receipt),handle=lease;
            if(!authorityMarker(bound)||!authorityFence(interlock,bound)||!authorityReceipt(received,bound)||!plainObject(frozen)||
                frozen.id!==bound.localId||frozen.storageRevision!==bound.adoptedStorageRevision||frozen.updatedAt!==bound.committedAt)
                throw adoptionError('CLOUD_AUTHORITY_DISABLED_OR_INPUT');
            if(hasOtherAuthority(frozen))throw adoptionError('CLOUD_AUTHORITY_EXISTING_AUTHORITY');
            ownedLease(handle);
            const identity={id:authorityKey(bound.localId),protocol:1,kind:'cloud-authority-development',authority:'cloud',projectId:bound.projectId,
                localId:bound.localId,requestId:bound.requestId,verifiedRevision:bound.remoteRevision,payloadSha256:bound.payloadSha256,
                localStorageRevision:bound.adoptedStorageRevision,marker:bound,fence:interlock,receipt:received,dbVersion:VERSION,
                writerProtocol:WRITER_PROTOCOL,cachePolicy:'revalidate-before-use'};
            return run(['preferences','projects','blob_pins','project_recovery','blobs'],'readwrite',async tx=>{
                const current=await authorityContext(tx,identity,frozen);
                ownedLease(handle);
                const pin=await leaseRow(tx,handle);
                if(pin.purpose!=='cloud-import'||pin.projectId!==bound.localId||!Array.isArray(pin.blobIds)||!Array.isArray(pin.ownedBlobIds)||pin.ownedBlobIds.length)
                    throw adoptionError('CLOUD_AUTHORITY_LEASE');
                await assertAuthorityNoLocalEdit(tx,bound.localId);
                for(const id of collectBlobIds(current)){
                    const original=await request(tx.objectStore('blobs').get(id));
                    if(!pin.blobIds.includes(id)||!(original?.blob instanceof Blob)||original.blob.size<=0)throw adoptionError('CLOUD_AUTHORITY_ORIGINAL');
                }
                const prefs=tx.objectStore('preferences'),existing=await request(prefs.get(identity.id));
                ownedLease(handle);
                if(existing){
                    if(!validAuthority(existing)||!sameValue(existing,{...identity,committedAt:existing.committedAt}))throw adoptionError('CLOUD_AUTHORITY_CONFLICT');
                    return existing;
                }
                const authority={...identity,committedAt:now()};
                if(!validAuthority(authority))throw adoptionError('CLOUD_AUTHORITY_INVALID');
                await request(prefs.add(authority));return authority;
            });
        }
        async function readCloudAuthority(localId) {
            if(!authorityEnabled||typeof localId!=='string'||!localId)throw adoptionError('CLOUD_AUTHORITY_DISABLED_OR_INPUT');
            return run(['preferences','projects','blob_pins','project_recovery'],'readonly',async tx=>{
                if(tx.db?.version!==VERSION)throw adoptionError('CLOUD_AUTHORITY_VERSION_BARRIER');
                const authority=await request(tx.objectStore('preferences').get(authorityKey(localId)));
                if(!authority)return null;
                if(!validAuthority(authority)||authority.localId!==localId)throw adoptionError('CLOUD_AUTHORITY_INVALID');
                const baseline=await authorityContext(tx,authority);
                await assertAuthorityNoLocalEdit(tx,localId);
                // Revision/time and durable evidence are checked atomically.
                // The caller still has to rebuild/hash the scientific payload.
                return {authority,baseline};
            });
        }
        return {getProject, releaseProject, putProject, patchProject, replaceProjectFromServer, repairProjectAlignment, recordPublishReceipt, recordPublishRejection, listRecoveries, restoreRecovery, discardRecovery,
            ...(adoptionEnabled?{commitCloudAdoptionMarker,readCloudAdoptionMarker}:{}),
            ...(fenceEnabled?{commitCloudWriteFence,readCloudWriteFence}:{}),
            ...(authorityEnabled?{commitCloudAuthority,readCloudAuthority}:{}),
            getRecoveryEnabled,setRecoveryEnabled,
            deleteProject, putBlob, renameBlob, deleteBlob, pruneShareOrphans, pinBlobs, releaseBlobPins, putArchiveJob, getArchiveJobs, deleteArchiveJob,
            beginBlobLease,pinBlobLease,getBlobWithLease,finishBlobLease,reclaimInactiveBlobLeases};
    }
    // Keep settings in the toolbar; only actionable recovery states float over the page.
    function mountRecoveryUi(storage, options = {}) {
        if (typeof document === 'undefined') return;
        let button = document.getElementById('local-recovery-button');
        if (!button) {
            button = document.createElement('button'); button.id = 'local-recovery-button'; button.type = 'button';
            button.className = 'btn';
            const anchor = document.getElementById('btn-help');
            if (anchor) anchor.before(button);
            else (document.querySelector('header') || document.body).appendChild(button);
        }
        button.hidden = false; button.style.display = '';
        uiBind(button, uiMsg("回復・設定"));
        button.setAttribute('aria-haspopup', 'dialog');
        const notice = document.createElement('div'); notice.id = 'local-recovery-notice'; notice.hidden = true;
        notice.setAttribute('role', 'alert');
        notice.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:99990;box-sizing:border-box;width:360px;max-width:calc(100vw - 28px);padding:12px 14px;background:#fff7ed;border:1px solid #c2410c;border-radius:6px;color:#7c2d12;font-size:13px;line-height:1.6;overflow-wrap:anywhere';
        const noticeText = document.createElement('p'); noticeText.id = 'local-recovery-notice-message'; noticeText.style.margin = '0 0 8px';
        const review = document.createElement('button'); review.id = 'local-recovery-review'; review.type = 'button'; review.className = 'btn'; uiBind(review, uiMsg("確認する")); review.style.marginRight = '8px';
        const dismiss = document.createElement('button'); dismiss.id = 'local-recovery-dismiss'; dismiss.type = 'button'; dismiss.className = 'btn'; uiBind(dismiss, uiMsg("通知を閉じる"));
        notice.append(noticeText, review, dismiss); document.body.appendChild(notice);
        let settingsUi = null, changing = false, refreshId = 0;
        let rows = [], pendingConflict = null, readFailure = null, dismissedReadFailure = null, visibleRowKeys = [];
        // Page-local acknowledgement: focus must not repeatedly interrupt the user.
        // Reload intentionally checks unresolved drafts again; no recovery data is modified.
        const acknowledgedRows = new Set();
        const rowKey = row => JSON.stringify([row.id, row.updatedAt]);
        const renderNotice = () => {
            const unseen = rows.filter(row => !acknowledgedRows.has(rowKey(row)));
            const message = pendingConflict?.message || (readFailure !== dismissedReadFailure ? readFailure : null)
                || (unseen.length ? uiT("確認が必要な回復用下書きが ") + unseen.length + uiT(" 件あります。内容を確認して復元または破棄できます。") : '');
            visibleRowKeys = message ? unseen.map(rowKey) : [];
            notice.hidden = !message;
            // Avoid re-announcing unchanged text whenever the window regains focus.
            if (noticeText.textContent !== message) uiBind(noticeText, uiMsg("{0}", () => [message]));
        };
        const dismissNotice = () => {
            visibleRowKeys.forEach(key => acknowledgedRows.add(key));
            // A conflict is shown immediately, before its list read completes.
            // Acknowledge that exact saved draft, not a later edit with the same ID.
            if (pendingConflict?.recoveryKey) acknowledgedRows.add(pendingConflict.recoveryKey);
            pendingConflict = null; dismissedReadFailure = readFailure;
            renderNotice();
        };
        dismiss.onclick = () => { dismissNotice(); button.focus(); };
        review.onclick = () => button.click();
        const refresh = async () => {
            const id = ++refreshId;
            try {
                const [recovered, enabled] = await Promise.all([storage.listRecoveries(), storage.getRecoveryEnabled()]);
                if (id !== refreshId) return;
                rows = recovered; readFailure = null; dismissedReadFailure = null;
                if (pendingConflict?.recoveryId && !rows.some(row => row.id === pendingConflict.recoveryId)) pendingConflict = null;
                uiBind(button, uiMsg("回復・設定{0}", () => [rows.length ? ' (' + rows.length + ')' : '']));
                uiAttr(button, "title", uiMsg("自動作成: {0}", () => [enabled ? 'ON' : 'OFF']));
                if (settingsUi && !changing) settingsUi.update(enabled);
                renderNotice();
            } catch (error) {
                if (id !== refreshId) return;
                uiAttr(button, "title", uiMsg("下書き設定を読み込めません: {0}", () => [String(error.message || error)]));
                readFailure = button.title;
                if (settingsUi) uiBind(settingsUi.status, uiMsg("{0}", () => [button.title]));
                renderNotice();
            }
        };
        button.onclick = async () => {
            if (document.getElementById('local-recovery-dialog')) return;
            const conflictMessage = pendingConflict?.message;
            dismissNotice();
            const dialog = document.createElement('dialog'); dialog.id = 'local-recovery-dialog';
            uiAttr(dialog, 'aria-label', uiMsg("回復用下書きと設定"));
            dialog.style.cssText = 'box-sizing:border-box;width:min(640px,calc(100vw - 32px));max-height:85vh;overflow:auto;padding:24px;border:1px solid #94a3b8;border-radius:8px;background:white;color:#0f172a;line-height:1.7';
            const title = document.createElement('h2'); uiBind(title, uiMsg("回復用下書きと設定")); dialog.appendChild(title);
            if (conflictMessage) {
                const warning = document.createElement('p'); uiBind(warning, uiMsg("{0}", () => [conflictMessage])); warning.style.color = '#9a3412'; dialog.appendChild(warning);
            }
            const fieldset = document.createElement('fieldset');
            fieldset.style.cssText = 'padding:12px 16px;border:1px solid #cbd5e1;border-radius:6px';
            const legend = document.createElement('legend'); uiBind(legend, uiMsg("回復用下書きの自動作成")); fieldset.appendChild(legend);
            const radios = [];
            for (const [value, caption] of [[true, uiT("自動作成する")], [false, uiT("自動作成しない")]]) {
                const label = document.createElement('label'), radio = document.createElement('input');
                label.style.cssText = 'display:inline-flex;align-items:center;gap:6px;margin-right:20px;cursor:pointer';
                radio.type = 'radio'; radio.name = 'recovery-enabled'; radio.value = String(value); radio.disabled = true;
                label.append(radio, document.createTextNode(caption)); fieldset.appendChild(label); radios.push(radio);
                radio.onchange = async () => {
                    if (!radio.checked || changing) return;
                    changing = true; radios.forEach(input => { input.disabled = true; });
                    uiBind(status, uiMsg("設定を保存しています…"));
                    try {
                        await storage.setRecoveryEnabled(value);
                        uiBind(status, uiMsg("設定を保存しました。"));
                    } catch (error) {
                        uiBind(status, uiMsg("設定を保存できませんでした: {0}", () => [String(error.message || error)]));
                    } finally {
                        changing = false;
                        // Display only the persisted preference, including after a failed write.
                        await refresh();
                    }
                };
            }
            const scope = document.createElement('p');
            uiBind(scope, uiMsg("このブラウザー内のすべてのローカルプロジェクトに適用します。初期設定は「自動作成する」です。"));
            scope.style.cssText = 'font-size:13px;color:#475569;margin:8px 0'; fieldset.appendChild(scope);
            const effect = document.createElement('p');
            uiBind(effect, uiMsg("「自動作成しない」場合、保存が競合した編集は回復用下書きに退避されません。通常の保存・共有更新は引き続き行えます。"));
            effect.style.cssText = 'font-size:13px;margin:8px 0'; fieldset.appendChild(effect);
            const existing = document.createElement('p');
            uiBind(existing, uiMsg("作成済みの下書きは、この設定を変更しても削除されません。"));
            existing.style.cssText = 'font-size:13px;margin:8px 0'; fieldset.appendChild(existing);
            const status = document.createElement('p'); status.setAttribute('role','status'); status.style.cssText = 'font-size:13px;margin:4px 0';
            fieldset.appendChild(status); dialog.appendChild(fieldset);
            settingsUi = {status, update: enabled => { for (const radio of radios) { radio.checked = radio.value === String(enabled); radio.disabled = false; } }};
            const text = document.createElement('p'); uiBind(text, uiMsg("下書きは、共有先のない別プロジェクトとして復元できます。")); dialog.appendChild(text);
            const rowsBox = document.createElement('div'); dialog.appendChild(rowsBox);
            const close = document.createElement('button'); close.type = 'button'; uiBind(close, uiMsg("閉じる")); close.onclick = () => dialog.close();
            dialog.appendChild(close); dialog.addEventListener('close', () => { settingsUi = null; dialog.remove(); button.focus(); });
            document.body.appendChild(dialog); dialog.showModal(); close.focus();
            let dialogRows;
            try {
                const [recovered, enabled] = await Promise.all([storage.listRecoveries(), storage.getRecoveryEnabled()]);
                dialogRows = recovered;
                if (!dialog.isConnected) return;
                settingsUi.update(enabled);
            } catch (error) {
                uiBind(status, uiMsg("下書き設定を読み込めません: {0}", () => [String(error.message || error)]));
                return;
            }
            if (!dialogRows.length) uiBind(rowsBox, uiMsg("回復用下書きはありません。"));
            for (const row of dialogRows) {
                acknowledgedRows.add(rowKey(row));
                const item = document.createElement('p'), label = document.createElement('span'), restore = document.createElement('button');
                item.style.cssText = 'padding:12px 0;border-top:1px solid #e2e8f0';
                label.style.cssText = 'display:block;overflow-wrap:anywhere';
                uiBind(label, uiMsg("{0} — {1}{2}", () => [row.displayName, row.updatedAt, row.kind === 'editing-session' ? uiT(" (終了したタブの保持データ) ") : ' ']));
                restore.type = 'button'; uiBind(restore, uiMsg("別コピーとして復元"));
                restore.onclick = async () => {
                    restore.disabled = true;
                    try { const project = await storage.restoreRecovery(row.id); if (project) {
                        restore.remove(); discard.remove();
                        uiBind(label, uiMsg("{0} — 復元しました。 ", () => [project.displayName]));
                        if (options.projectUrl) {
                            const link=document.createElement('a');uiBind(link, uiMsg("別タブで開く"));link.href=options.projectUrl(project.id);link.target='_blank';link.rel='noopener';item.appendChild(link);
                        }
                        await refresh(); if (options.onRestored) await options.onRestored(project);
                    } } catch (error) { restore.disabled = false; uiBind(label, uiMsg("{0}", () => [String(error.message || error)])); }
                };
                const discard = document.createElement('button'); discard.type='button'; uiBind(discard, uiMsg("下書き・保持を破棄"));
                discard.onclick = async () => {
                    if (!confirm(uiT("この下書き・保持データを破棄しますか? 他のプロジェクトや処理が参照しない原本だけが削除されます。"))) return;
                    try { await storage.discardRecovery(row.id); item.remove(); await refresh(); }
                    catch (error) { uiBind(label, uiMsg("{0}", () => [String(error.message || error)])); }
                };
                restore.style.marginRight = '8px';
                item.append(label, restore, discard); rowsBox.appendChild(item);
            }
            await refresh();
        };
        if (typeof window !== 'undefined') window.addEventListener('focus', refresh);
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
        refresh();
        return {refresh, notify: error => {
            if (error) {
                let message = String(error.message || uiT("別のタブで更新されています。保存内容を確認してください。"));
                if (error.recovered === false) message += uiT(" タブを閉じる前に、未保存の編集内容を確認してください。");
                const recoveryId = error.recovered === true ? error.recoveryId : null;
                pendingConflict = {message, recoveryId,
                    recoveryKey: recoveryId && error.recoveryUpdatedAt ? rowKey({id:recoveryId,updatedAt:error.recoveryUpdatedAt}) : null};
                renderNotice();
            }
            return refresh();
        }};
    }
    return {VERSION, WRITER_PROTOCOL, createDatabaseConnection, upgrade, create, collectBlobIds, mountRecoveryUi};
});
