const ProjectStorage = (() => {
    const DB_NAME = 'desi-projects';
    // v3: added the `project_index` store (see listProjects).
    // v4: added the `pq_index` store — parquet のフッタ索引 (平坦な数値表)。
    //     これが無いと、開くたびに 280 MB のフッタを 0.7〜1.4 GB のオブジェクトへ
    //     展開し直すことになる。いずれも追加のみで、既存ストアには触れないので
    //     古いバージョンのデータベースもそのまま昇格できる。
    // v5: fenced CAS writes, recovery drafts and original-file job pins.
    // v6: browser-local recovery preferences, shared across management tabs.
    const DB_VERSION = 6;

    let safeStore = null;
    function storeSafety() {
        if (!safeStore) safeStore = ProjectStoreSafety.create({
            transaction: tx,
            indexRowFor, uid, nowIso: () => new Date().toISOString(),
            prepare: record => { if (typeof window !== 'undefined' && window.DESI_OFFLINE === true) detachOfflineProject(record); },
            onConflict: error => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('project-storage-conflict', {detail: error})); }
        });
        return safeStore;
    }
    let dbPromise = null;

    function open() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = () => { ProjectStoreSafety.upgrade(req.result); };
            // Another tab holding the old version blocks the upgrade. Without
            // this the page just hangs on a promise that never settles.
            req.onblocked = () => {
                try { alert((globalThis.AppI18n ? AppI18n.t("別のタブでこのアプリが開いています。\nそのタブを閉じるか再読み込みしてください (データベースの更新待ちです)。") : '別のタブでこのアプリが開いています。\nそのタブを閉じるか再読み込みしてください (データベースの更新待ちです)。')); } catch (e) {}
            };
            req.onsuccess = () => {
                // Another tab requesting a newer version must not be blocked
                // by this connection: close it and let that tab upgrade. The
                // next call here re-opens at the new version.
                try { req.result.onversionchange = () => { try { req.result.close(); } catch (e) {} dbPromise = null; }; } catch (e) {}
                resolve(req.result);
            };
            req.onerror = () => reject(req.error);
        });
        return dbPromise;
    }

    // The one place that decides what a summary row looks like. Keep in sync
    // with the copy in the root index.html (both pages read the same store).
    //
    // The shape deliberately MIRRORS the real record for the handful of fields
    // list screens read (including a real `shareInfo` object), so a summary can
    // stand in for a project wherever only those fields are used. That also
    // fixes a latent bug: callers looked up a published project by
    // `p.shareInfo.slug` on the list result, which could never match because
    // the old projection dropped shareInfo entirely (see
    // _importProjectFromServer and the manager's local/server reconcile).
    //
    // __summary marks it as NOT a real project; putProject refuses to write
    // one back, so a caller that mutates a list row and saves it cannot
    // silently replace a whole project with a stub.
    function indexRowFor(project) {
        const si = project.shareInfo || {};
        return {
            __summary: true,
            id: project.id,
            storageRevision: project.storageRevision == null ? 0 : project.storageRevision,
            displayName: project.displayName || '(untitled)',
            updatedAt: project.updatedAt || '',
            createdAt: project.createdAt || '',
            memo: project.memo || null,
            shareInfo: (si.slug || si.url) ? { slug: si.slug || '', url: si.url || '' } : null,
            // 切片が 0 のローカル記録を一覧で見分けるため (管理画面の「空」バッジ)。
            publishPending: !!(project.__publishPending || si.pendingPublish),
            sectionCount: (project.sections || []).length,
        };
    }

    async function tx(stores, mode) {
        const db = await open();
        return db.transaction(stores, mode);
    }

    function pr(req) {
        return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
    }

    // ★ 書き込みは必ずトランザクションの決着まで待つ。
    //
    // IndexedDB は `request.onsuccess` を **コミットの前** に発火する。
    // 大きな値を書くと、その後のコミットで QuotaExceededError が出て
    // トランザクションごと abort (ロールバック) されることがあるが、
    // pr() だけを見ていると **「書けたつもりで消えている」** 状態になる。
    //
    // 実際にこれで壊れていた: 共有側が 836 MB の parquet を putBlob し、
    // 成功したものとして blobId を msiSeries に書き込んだが、blob は
    // ロールバックされて存在しなかった。getBlob が null を返し、
    // loadMsiLayer が無言で return するので、**エラーが 1 行も出ないまま
    // MSI 画像だけが表示されない**という状態になっていた
    // (DESI は blob が小さく quota に収まるので露見しなかった)。
    function txDone(t) {
        return new Promise((resolve, reject) => {
            t.oncomplete = () => resolve();
            t.onabort = () => reject(t.error || new Error('IndexedDB transaction aborted'));
            t.onerror = () => reject(t.error || new Error('IndexedDB transaction failed'));
        });
    }
    // 容量不足かどうか。呼び出し側が案内を出し分けるために使う。
    function isQuotaError(e) {
        return !!e && (e.name === 'QuotaExceededError' || /quota/i.test(String(e.message || e)));
    }

    // Summary rows only. Reads the tiny `project_index` store instead of
    // getAll()-ing every project — one non-target project is several MB of
    // msiSeries, and this used to deserialize ALL of them to build a couple
    // of <option> strings.
    //
    // Falls back to the full scan (and backfills the index) whenever the
    // index looks incomplete: first run after the v3 upgrade, or a record
    // written by an older build.
    async function listProjects() {
        const sortRows = (rows) => rows.slice().sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        try {
            const t = await tx(['projects', 'project_index'], 'readonly');
            const keys = await pr(t.objectStore('projects').getAllKeys());
            const idx = await pr(t.objectStore('project_index').getAll());
            // 件数だけでなく「今の indexRowFor が持つ列が揃っているか」も見る。
            // 列を足しても件数は合ったままなので、これが無いと古いインデックスが
            // 永久に使われ続ける。
            if ((idx || []).length === (keys || []).length
                && (idx || []).every(r => r && typeof r.sectionCount === 'number' && Number.isSafeInteger(r.storageRevision) && typeof r.publishPending === 'boolean')) return sortRows(idx || []);
        } catch (e) {
            console.warn('project_index read failed; falling back to a full scan', e);
        }
        // ---- backfill ----
        // ★ Scan and rebuild in ONE readwrite transaction. Doing the scan in
        //   one transaction and the clear()+put()s in another leaves a window
        //   where a concurrent putProject writes a correct summary row that
        //   the backfill then wipes and replaces with the stale one it read.
        //   The counts would still match afterwards, so the staleness check
        //   below could never notice — and a stale slug feeds the import
        //   dedupe, which deletes a project.
        const t2 = await tx(['projects', 'project_index'], 'readwrite');
        const all = await pr(t2.objectStore('projects').getAll());
        const rows = (all || []).map(indexRowFor);
        try {
            const st = t2.objectStore('project_index');
            await pr(st.clear());
            for (const r of rows) await pr(st.put(r));
            await txDone(t2);   // コミットまで見る (途中で abort されたら気付く)
        } catch (e) { console.warn('project_index backfill failed', e); }
        return sortRows(rows);
    }

    async function getProject(id, options) {
        return storeSafety().getProject(id, options);
    }

    async function putProject(project, options) {
        return storeSafety().putProject(project, options);
    }

    async function deleteProject(id, options) {
        return storeSafety().deleteProject(id, options);
    }

    function collectBlobIds(project) {
        const out = new Set();
        if (!project) return [];
        for (const sec of (project.sections || [])) {
            for (const lk of Object.keys(sec.images || {})) {
                const b = sec.images[lk];
                if (b && b.blobId) out.add(b.blobId);
            }
            for (const lk of Object.keys(sec.msiSeries || {})) {
                const b = sec.msiSeries[lk];
                if (b && b.blobId) out.add(b.blobId);
            }
            for (const b of Object.values(sec.msiFiles || {})) {
                if (b && b.blobId) out.add(b.blobId);
            }
        }
        for (const item of ((project.meta && project.meta.roiMedia && project.meta.roiMedia.items) || [])) {
            if (item && item.blobId) out.add(item.blobId);
        }
        return Array.from(out);
    }

    async function putBlob(rec, options) {
        return storeSafety().putBlob(rec, options);
    }
    const renameBlob = (...args) => storeSafety().renameBlob(...args);

    async function getBlob(id) {
        if (!id) return null;
        const t = await tx(['blobs'], 'readonly');
        return await pr(t.objectStore('blobs').get(id)) || null;
    }

    async function deleteBlob(id, options) {
        return storeSafety().deleteBlob(id, options);
    }

    // ---- parquet フッタ索引 (pq_index) --------------------------------------
    // 中身は viewer 側の _pqSaveIndex / _pqLoadSavedIndex しか知らない。
    // ここは「blobId をキーに 1 レコードを出し入れする」だけの薄い層。
    async function getPqIndex(id) {
        if (!id) return null;
        const t = await tx(['pq_index'], 'readonly');
        return await pr(t.objectStore('pq_index').get(id)) || null;
    }
    async function putPqIndex(rec) {
        const t = await tx(['pq_index'], 'readwrite');
        const done = txDone(t);
        await pr(t.objectStore('pq_index').put(rec));
        await done;
        return rec.id;
    }
    async function deletePqIndex(id) {
        if (!id) return;
        const t = await tx(['pq_index'], 'readwrite');
        const done = txDone(t);
        await pr(t.objectStore('pq_index').delete(id));
        await done;
    }

    // NOTE: a `pruneOrphanBlobs(project)` helper used to live here. It had no
    // callers anywhere in the repo, and it was dangerous as written — it kept
    // only the blobs of the ONE project passed in and deleted every other
    // project's blobs. Removed rather than left as a loaded gun.

    // Reclaim only load-owned caches whose Web Lock proves their owner ended.
    // An unreferenced legacy blob may still belong to another live tab.
    async function pruneShareOrphans() {
        return storeSafety().pruneShareOrphans();
    }

    const patchProject = (...args) => storeSafety().patchProject(...args);
    const recordPublishReceipt = (...args) => storeSafety().recordPublishReceipt(...args);
    const recordPublishRejection = (...args) => storeSafety().recordPublishRejection(...args);
    const repairProjectAlignment = (...args) => storeSafety().repairProjectAlignment(...args);
    const replaceProjectFromServer = (...args) => storeSafety().replaceProjectFromServer(...args);
    const listRecoveries = (...args) => storeSafety().listRecoveries(...args);
    const getRecoveryEnabled = (...args) => storeSafety().getRecoveryEnabled(...args);
    const setRecoveryEnabled = (...args) => storeSafety().setRecoveryEnabled(...args);
    const restoreRecovery = (...args) => storeSafety().restoreRecovery(...args);
    const discardRecovery = (...args) => storeSafety().discardRecovery(...args);
    const releaseProject = (...args) => storeSafety().releaseProject(...args);
    const pinBlobs = (...args) => storeSafety().pinBlobs(...args);
    const releaseBlobPins = (...args) => storeSafety().releaseBlobPins(...args);
    const putArchiveJob = (...args) => storeSafety().putArchiveJob(...args);
    const getArchiveJobs = (...args) => storeSafety().getArchiveJobs(...args);
    const deleteArchiveJob = (...args) => storeSafety().deleteArchiveJob(...args);
    const beginBlobLease = (...args) => storeSafety().beginBlobLease(...args);
    const pinBlobLease = (...args) => storeSafety().pinBlobLease(...args);
    const getBlobWithLease = (...args) => storeSafety().getBlobWithLease(...args);
    const finishBlobLease = (...args) => storeSafety().finishBlobLease(...args);
    const reclaimInactiveBlobLeases = (...args) => storeSafety().reclaimInactiveBlobLeases(...args);
    return { open, listProjects, getProject, putProject, deleteProject, putBlob, getBlob, renameBlob, deleteBlob, pruneShareOrphans,
             patchProject, recordPublishReceipt, recordPublishRejection, repairProjectAlignment, replaceProjectFromServer, listRecoveries, getRecoveryEnabled, setRecoveryEnabled, restoreRecovery, discardRecovery, releaseProject, pinBlobs, releaseBlobPins, putArchiveJob, getArchiveJobs, deleteArchiveJob,
             beginBlobLease, pinBlobLease, getBlobWithLease, finishBlobLease, reclaimInactiveBlobLeases, getPqIndex, putPqIndex, deletePqIndex };
})();