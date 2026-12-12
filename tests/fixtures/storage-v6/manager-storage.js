const ProjectStorage = (() => {
    const DB_NAME = 'desi-projects';
    // v3: added the `project_index` store.
    // v4: added the `pq_index` store (parquet footer index; viewer only writes it).
    // MUST match viewer/index.html.
    // v5: fenced CAS writes, recovery drafts and original-file job pins.
    // v6: browser-local recovery preferences, shared across management tabs.
    const DB_VERSION = 6;

    let safeStore = null;
    function storeSafety() {
        if (!safeStore) safeStore = ProjectStoreSafety.create({
            transaction: async (names, mode) => (await open()).transaction(names, mode),
            indexRowFor, uid, nowIso: () => new Date().toISOString(),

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
            req.onblocked = () => {
                try { alert(uiT("別のタブでこのアプリが開いています。\nそのタブを閉じるか再読み込みしてください (データベースの更新待ちです)。")); } catch (e) {}
            };
            req.onsuccess = () => {
                // Do not block another tab's upgrade; re-open on next use.
                try { req.result.onversionchange = () => { try { req.result.close(); } catch (e) {} dbPromise = null; }; } catch (e) {}
                resolve(req.result);
            };
            req.onerror = () => reject(req.error);
        });
        return dbPromise;
    }
    // Keep in sync with viewer/index.html's indexRowFor.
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
            // 切片が 0 のローカル記録 (管理画面で作っただけ、まだ何も登録して
            // いない) を一覧で見分けるため。開いても「レイヤーがありません」に
            // しかならないので、"画像が空" の問い合わせの原因になっていた。
            publishPending: !!(project.__publishPending || si.pendingPublish),
            sectionCount: (project.sections || []).length,
        };
    }
    function _req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
    // Summary rows for the project list. The full listProjects() below
    // deserializes EVERY project (a non-target project is several MB of
    // msiSeries) and the list only shows a handful of fields — and it ran on
    // every debounced search keystroke.
    async function listSummaries() {
        const db = await open();
        try {
            const tx = db.transaction(['projects', 'project_index'], 'readonly');
            const keys = await _req(tx.objectStore('projects').getAllKeys());
            const idx  = await _req(tx.objectStore('project_index').getAll());
            // 件数だけでなく「今の indexRowFor が持つ列が揃っているか」も見る。
            // 列を足したときに古いインデックスが使われ続けるのを防ぐ (件数は
            // 合ったままなので、これが無いと永久に埋め直されない)。
            if ((idx || []).length === (keys || []).length
                && (idx || []).every(r => r && typeof r.sectionCount === 'number' && Number.isSafeInteger(r.storageRevision) && typeof r.publishPending === 'boolean')) return idx || [];
        } catch (e) {
            console.warn('project_index read failed; falling back to a full scan', e);
        }
        // Backfill (first run after the v3 upgrade, or records written by an
        // older build that did not maintain the index).
        // ★ Scan and rebuild in ONE readwrite transaction. Split across two,
        //   a concurrent putProject can land a correct row between them that
        //   the clear() then wipes and replaces with the stale one — and the
        //   counts still match, so nothing ever notices.
        const rows = await new Promise((resolve, reject) => {
            const tx2 = db.transaction(['projects', 'project_index'], 'readwrite');
            const out = [];
            tx2.objectStore('projects').openCursor().onsuccess = (e) => {
                const c = e.target.result;
                if (c) { out.push(indexRowFor(c.value)); c.continue(); return; }
                const st = tx2.objectStore('project_index');
                st.clear();
                for (const r of out) st.put(r);
            };
            tx2.oncomplete = () => resolve(out);
            // abort は onerror とは別に飛ぶ。容量超過でロールバックされたときに
            // 成功として扱わないよう、両方を見る (viewer 側の txDone と同じ理由)。
            tx2.onabort = () => reject(tx2.error || new Error('IndexedDB transaction aborted'));
            tx2.onerror = () => reject(tx2.error);
        }).catch((e) => { console.warn('project_index backfill failed', e); return null; });
        if (rows) return rows;
        // 書けなかった場合でも一覧そのものは返す (次回また埋め直す)。
        return (await listProjects()).map(indexRowFor);
    }
    async function listProjects() {
        const db = await open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('projects', 'readonly');
            const st = tx.objectStore('projects');
            const out = [];
            st.openCursor().onsuccess = (e) => {
                const c = e.target.result;
                if (c) { out.push(c.value); c.continue(); }
                else resolve(out);
            };
            tx.onerror = () => reject(tx.error);
        });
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
    const patchProject = (...args) => storeSafety().patchProject(...args);
    const recordPublishReceipt = (...args) => storeSafety().recordPublishReceipt(...args);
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
    return { open, listProjects, listSummaries, getProject, putProject, deleteProject, patchProject, recordPublishReceipt, listRecoveries, getRecoveryEnabled, setRecoveryEnabled, restoreRecovery, discardRecovery, releaseProject, pinBlobs, releaseBlobPins, putArchiveJob, getArchiveJobs, deleteArchiveJob };
})();