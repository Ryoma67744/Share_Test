/* Read-only recovery planning. The caller owns downloads, backup, CAS and publish. */
(function (root, factory) {
    const api = factory(typeof module === 'object' && module.exports
        ? require('./msi-spatial-groups.js') : root.MsiSpatialGroups);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.AlignmentRecovery = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Groups) {
    'use strict';
    const VERSION = 1;
    const WC_KEYS = ['T_he_to_msi', 'T_he_to_msi_by_source', 'msi_um_per_px', 'alignment_raster_basis'];
    const META_KEYS = ['alignmentMsiKey', 'alignmentSourceMode', 'perSourceAlign', 'alignmentFrameVersion', 'alignmentHeKey'];
    const own = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
    const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
    const empty = value => value == null || (object(value) && Object.keys(value).length === 0);
    const text = value => typeof value === 'string' && value.length > 0;
    const safeKey = value => text(value) && !['__proto__', 'prototype', 'constructor'].includes(value);
    const clone = value => typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
    const set = (target, key, value) => Object.defineProperty(target, key,
        {value: clone(value), writable: true, configurable: true, enumerable: true});
    const plans = new WeakMap();
    const _uiT = source => globalThis.AppI18n ? globalThis.AppI18n.t(source) : source;

    function stable(value) {
        if (value === undefined) return 'undefined';
        if (value === null || typeof value !== 'object') return JSON.stringify(value);
        if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
        return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
    }
    const same = (a, b) => stable(a) === stable(b);
    const error = (code, message) => Object.assign(new Error(_uiT(message)), {code});
    const imageKey = (sectionId, layer) => sectionId + '\u0000' + layer;
    const sectionName = section => section?.displayName || section?.display_name || section?.id || '';
    const publicKey = section => section?.meta?.client_id || section?.client_id;
    const sources = section => section?.msiSeries || section?.storage_paths?.msiSeries || section?.storagePaths?.msiSeries || {};
    const images = section => section?.images || section?.storage_paths?.images || section?.storagePaths?.images || {};
    function imageIdentity(entry) {
        const value = entry || {};
        if (value.alignmentImageReference) return value.alignmentImageReference;
        return JSON.stringify(['alignment-image-v1', value.sourceHash || value.sourceReference || value.__shareImage
            || value.storagePath || value.path || value.blobId || '', value.sourceRevision || '']);
    }
    function affine(value) {
        if (!Array.isArray(value) || value.length !== 3 || !value.every(row => Array.isArray(row)
            && row.length === 3 && row.every(Number.isFinite))
            || value[2][0] !== 0 || value[2][1] !== 0 || value[2][2] !== 1) return false;
        const det = value[0][0] * value[1][1] - value[0][1] * value[1][0];
        return Number.isFinite(det) && Math.abs(det) >= 1e-12;
    }
    function geometryFromGroup(key, sourceRef, record) {
        try {
            const parts = JSON.parse(key);
            if (!Array.isArray(parts) || parts.length !== 12 || parts[0] !== Groups.FRAME) return null;
            const currentOnly = record?.frame?.legacyConfirmed === false;
            const geometry = {sourceRef, currentConfirmed: currentOnly,
                legacy: {confirmed: !currentOnly, W: parts[1], H: parts[2], x: parts[3], y: parts[4]},
                displayGeometry: {version: parts[5], W: parts[6], H: parts[7],
                    x: {origin: parts[8], step: parts[9]}, y: {origin: parts[10], step: parts[11]}}};
            return Groups.geometryKey(geometry) === key ? geometry : null;
        } catch (_) { return null; }
    }
    // Match the viewer's frame identity, including current reader settings.
    // A missing raster may use an existing, verified coordinate-group registry;
    // a present but incompatible raster is never replaced by that fallback.
    function frameFor(section, entry, record) {
        const sourceRef = Groups.sourceReference(entry);
        let geometry = entry.sourceGeometry;
        if (geometry == null) geometry = geometryFromGroup(record.groupFrameKey, sourceRef, record);
        if (!geometry || geometry.sourceRef !== sourceRef || Groups.geometryKey(geometry) !== record.groupFrameKey) return null;
        const spatialGroup = Groups.resolveMembership(section, entry, geometry, record.groupId, record.groupFrameKey);
        if (!spatialGroup) return null;
        let frozen = null;
        try { const parsed = JSON.parse(entry.sourceReference || 'null'); if (Array.isArray(parsed) && parsed.length >= 6) frozen = parsed; } catch (_) {}
        const sourceId = (frozen && frozen[0]) || entry.sourceFileId || entry.sourceReference
            || entry.blobId || entry.storagePath || entry.sourceUrl || '';
        if (!sourceId) return null;
        const revision = entry.sourceHash || entry.sourceRevision || (frozen && frozen[5]) || '';
        const measurementKey = JSON.stringify([sourceId, revision]), kind = entry.kind || 'xlsx';
        const readerKey = JSON.stringify([kind, entry.sheet || '', entry.func || 1,
            entry.col_x || entry.x || '', entry.col_y || entry.y || '', entry.data_start_row || 1,
            entry.dataStartLine == null ? null : entry.dataStartLine,
            kind === 'parquet' ? (entry.annotation == null ? '' : entry.annotation) : null,
            kind === 'raw' ? entry.snap !== false : null,
            kind === 'txt' || kind === 'txt-analyte'
                ? (kind === 'txt-analyte' || Number.isFinite(entry.compound_index) || Number.isFinite(entry.v_index)) : null]);
        const legacy = geometry.legacy, legacyConfirmed = legacy.confirmed !== false;
        const coordinateKey = JSON.stringify(['legacy-msi-pixel-edges-v1', legacy.W, legacy.H, legacy.x, legacy.y]);
        const parts = ['msi-alignment-frame-v1', measurementKey, readerKey, coordinateKey];
        if (!legacyConfirmed) parts.push('source-coordinate-map-v1');
        return {version: 'msi-alignment-frame-v1', key: JSON.stringify(parts), measurementKey, readerKey,
            sourceFileId: entry.sourceFileId || null, coordinateKey, confirmed: true, legacyConfirmed,
            currentCoordinatesConfirmed: geometry.currentConfirmed === true, spatialGroup, geometry: clone(geometry)};
    }
    function basicRecordProblem(record, identity) {
        if (!object(record) || !affine(record.T_he_to_msi)) return 'invalid-transform';
        if (!text(identity) || record.imageIdentity !== identity) return 'image-changed';
        if (record.alignment_raster_basis !== 'legacy-msi-pixel-edges-v1'
            || !object(record.frame) || record.frame.confirmed !== true) return 'invalid-coordinate-contract';
        const declared = own(record, 'alignmentContractVersion') || own(record, 'renderContract')
            || record.frame.version !== 'msi-alignment-frame-v1';
        if (declared && (record.alignmentContractVersion !== 2 || record.renderContract !== 'msi-shared-display-v1'
            || record.frame.version !== 'msi-alignment-frame-v2')) return 'unsupported-render-contract';
        if (record.editOrder != null && (!Number.isSafeInteger(record.editOrder) || record.editOrder < 1)) return 'invalid-edit-order';
        return null;
    }
    function hookProblem(hook, ...args) {
        if (typeof hook !== 'function') return null;
        try {
            const answer = hook(...args);
            if (answer && typeof answer.then === 'function') return 'asynchronous-validator';
            return answer === false ? 'validation-failed' : typeof answer === 'string' && answer ? answer : null;
        } catch (e) { return e?.code || e?.message || 'validation-failed'; }
    }
    function validateGroup(record, context, options) {
        const {section, publicSection, layer, groupId, imageIdentity: identity} = context;
        let problem = basicRecordProblem(record, identity);
        if (problem) return problem;
        if (record.scope !== 'group' || record.groupId !== groupId || record.groupFrameVersion !== 1
            || !text(record.groupFrameKey)) return 'invalid-group-contract';
        const remoteEntries = sources(publicSection), localEntries = sources(section);
        const anchors = [];
        for (const [key, entry] of Object.entries(remoteEntries)) {
            if (!object(entry)) continue;
            const remoteFrame = frameFor(publicSection, entry, record);
            if (!remoteFrame) continue;
            if (!own(localEntries, key)) continue;
            const local = localEntries[key];
            if (!object(local) || Groups.memberKey(local) !== Groups.memberKey(entry)) return 'source-changed';
            const frame = frameFor(section, local, record);
            if (!frame || frame.coordinateKey !== record.frame.coordinateKey) return 'coordinate-mismatch';
            if (!frame.legacyConfirmed && record.coordinateProvenance !== 'source-coordinate-map-v1') return 'coordinate-unconfirmed';
            anchors.push({key, entry, local, frame});
        }
        if (!anchors.length) return 'source-or-group-unverified';
        // Every currently registered member that could inherit the restored
        // group must still agree with its current geometry and reader identity.
        const registry = section.meta?.spatialGroups;
        const group = registry?.groups?.find(value => value.id === groupId && value.frameKey === record.groupFrameKey);
        if (!group) return 'group-unverified';
        for (const [key, entry] of Object.entries(localEntries)) {
            if (!object(entry) || !group.members?.some(member => member.key === Groups.memberKey(entry))) continue;
            const frame = frameFor(section, entry, record);
            if (!frame || frame.coordinateKey !== record.frame.coordinateKey) return 'coordinate-mismatch';
            problem = hookProblem(options.validateRecord, {...context, record, frame,
                sourceKey: key, sourceEntry: entry, publicEntry: remoteEntries[key] || null});
            if (problem) return problem;
        }
        return null;
    }
    function missingGroups(published, attempted) {
        const result = [];
        for (const [layer, record] of Object.entries(published?.meta?.alignment || {})) {
            if (!object(record?.byGroup)) continue;
            for (const groupId of Object.keys(record.byGroup)) {
                const next = attempted?.meta?.alignment?.[layer]?.byGroup;
                if (!object(next) || !own(next, groupId) || next[groupId] === undefined) result.push({layer, groupId});
            }
        }
        return result;
    }
    function reasonMessage(code) {
        const messages = {
            'project-mismatch': '共有先またはプロジェクトの対応を確認できません。',
            'invalid-revision': '復旧元の公開版番号を確認できません。',
            'duplicate-section': '切片の識別子が重複または欠落しているため対応を確定できません。',
            'source-changed': 'MSI原本または読込条件が公開版から変わっています。',
            'source-or-group-unverified': '同じ原本と座標グループであることを確認できません。',
            'coordinate-mismatch': '現在のMSI座標と保存済み位置合わせの座標が一致しません。',
            'group-unverified': '現在の切片で座標グループを確認できません。',
            'image-changed': '現在のHE/IF画像は公開版の位置合わせが参照する画像と異なります。',
            'image-reference-missing': '公開版のHE/IF原本参照を確認できません。',
            'local-alignment-conflict': 'この画像には異なるローカル位置合わせがあります。自動で置き換えません。',
            'legacy-display-conflict': '他のHE/IF画像が従来形式の位置合わせを使用するため、表示を変えずに補完できることを確認できません。',
            'companion-conflict': '位置合わせに関連する現在の設定が公開版と異なります。',
            'unsupported-record-map': '個別位置合わせを含むため、欠落部分だけの安全な補完を確認できません。',
            'invalid-transform': '復旧元の変換行列が無効です。',
            'invalid-coordinate-contract': '復旧元の位置合わせ座標情報を確認できません。',
            'invalid-group-contract': '復旧元の座標グループ情報を確認できません。',
            'unsupported-render-contract': '復旧元の位置合わせ形式に対応していません。',
            'invalid-edit-order': '復旧元の位置合わせの編集順序が無効です。',
            'coordinate-unconfirmed': '復旧元の座標の互換性を確認できません。'
        };
        return _uiT(messages[code] || '安全に補完できることを確認できません。現在の内容を保持しています。');
    }
    function indexSections(list, key, blocked) {
        const map = new Map();
        if (!Array.isArray(list)) { blocked.push({code: 'duplicate-section', message: reasonMessage('duplicate-section')}); return map; }
        for (const section of list) {
            const id = key(section);
            if (!safeKey(id) || map.has(id)) { blocked.push({sectionId: id || '', code: 'duplicate-section', message: reasonMessage('duplicate-section')}); continue; }
            map.set(id, section);
        }
        return map;
    }
    function validCompanion(key, value, section, publicSection, layerNames) {
        const records = layerNames.flatMap(layer => Object.values(section.meta.alignment[layer]?.byGroup || {}));
        if (key === 'T_he_to_msi') return affine(value) && records.some(record => same(record.T_he_to_msi, value));
        if (key === 'T_he_to_msi_by_source') return object(value) && Object.entries(value).every(([fid, matrix]) => {
            if (!affine(matrix)) return false;
            const entries = Object.entries(sources(section)).filter(([, entry]) => entry.sourceFileId === fid);
            return entries.length > 0 && entries.every(([sourceKey, entry]) => {
                const previous = sources(publicSection)[sourceKey];
                return previous && Groups.memberKey(previous) === Groups.memberKey(entry)
                    && records.some(record => same(record.T_he_to_msi, matrix) && frameFor(section, entry, record));
            });
        });
        if (key === 'msi_um_per_px') return object(value) && Number.isFinite(value.x) && value.x > 0 && Number.isFinite(value.y) && value.y > 0;
        if (key === 'alignment_raster_basis') return value === 'legacy-msi-pixel-edges-v1';
        if (key === 'alignmentMsiKey') return text(value) && own(sources(section), value);
        if (key === 'alignmentHeKey') return text(value) && own(section.meta.alignment, value);
        if (key === 'alignmentFrameVersion') return ['msi-alignment-frame-v1', 'msi-alignment-frame-v2'].includes(value);
        if (key === 'perSourceAlign') return typeof value === 'boolean';
        if (key === 'alignmentSourceMode') return text(value) && (value === '__all__'
            || (value.startsWith('__group__|') && section.meta?.spatialGroups?.groups?.some(group => group.id === value.slice(10)))
            || Object.values(sources(section)).some(entry => entry.sourceFileId === value));
        return false;
    }
    function plan(project, doc, options = {}) {
        const blocked = [], repairs = [], rows = [], requiredImages = [];
        const slug = doc?.slug || doc?.meta?.project_slug || '';
        const result = {version: VERSION, slug, sourceRevision: doc?.publish_revision,
            localId: project?.id, localRevision: project?.storageRevision, localEpoch: project?.publishEditEpoch || 0,
            repairs, blocked, rows, requiredImages, currentMissing: [], pendingMissing: [], canApply: false};
        const block = (code, context = {}) => blocked.push({...context, code, message: reasonMessage(code)});
        if (!project || !doc || !text(project.id) || !text(slug) || project.shareInfo?.slug !== slug || project.__share
            || (doc.meta?.project_slug != null && doc.meta.project_slug !== slug)) block('project-mismatch');
        if (!Number.isSafeInteger(doc?.publish_revision) || doc.publish_revision < 0
            || (Number.isSafeInteger(project?.shareInfo?.serverRevision) && project.shareInfo.serverRevision > doc.publish_revision)) block('invalid-revision');
        const local = indexSections(project?.sections, section => section?.id, blocked);
        const remote = indexSections(doc?.sections, publicKey, blocked);
        const pending = options.pendingSections == null ? null : indexSections(options.pendingSections, section => section?.id, blocked);
        for (const [sectionId, section] of local) if (section.meta?.client_id != null && section.meta.client_id !== sectionId)
            block('project-mismatch', {sectionId, sectionName: sectionName(section)});
        if (!Groups || blocked.length) return result;
        const proposed = clone(project);
        for (const [sectionId, section] of local) {
            const saved = remote.get(sectionId);
            if (!saved) continue; // New local sections are not recovery targets.
            const missing = missingGroups(saved, section), pendingMissing = pending?.has(sectionId) ? missingGroups(saved, pending.get(sectionId)) : [];
            if (missing.length) result.currentMissing.push({sectionId, sectionName: sectionName(section), missing: clone(missing)});
            if (pendingMissing.length) result.pendingMissing.push({sectionId, sectionName: sectionName(section), missing: clone(pendingMissing)});
            for (const item of [...missing, ...pendingMissing.filter(item => !missing.some(other => same(item, other)))]) {
                rows.push({sectionId, sectionName: sectionName(section), ...item,
                    currentMissing: missing.some(other => same(item, other)), pendingMissing: pendingMissing.some(other => same(item, other))});
            }
            if (!missing.length) continue;
            const startBlocks = blocked.length, target = proposed.sections.find(value => value.id === sectionId);
            target.meta = target.meta || {}; target.meta.alignment = target.meta.alignment || {};
            const layerNames = [...new Set(missing.map(item => item.layer))];
            const existingAlignment = section.meta?.alignment || {}, world = section.meta?.world_coords || {};
            const wasManaged = Object.values(existingAlignment).some(record => record &&
                [record.byFrame, record.sharedByCoordinate, record.byGroup].some(map => object(map) && Object.keys(map).length));
            const otherLegacyRecord = Object.entries(existingAlignment).some(([key, record]) => !layerNames.includes(key) && !empty(record));
            const globalLegacyTransform = affine(world.T_he_to_msi) || Object.values(world.T_he_to_msi_by_source || {}).some(affine);
            const otherLegacyImage = globalLegacyTransform && Object.keys(images(section)).some(key =>
                !layerNames.includes(key) && /HE_STAIN|IF_STAIN/i.test(key) && !/_TIC$/.test(key));
            // `managed` is currently section-wide in the viewer resolver. Adding
            // its first group can change an untouched legacy layer's fallback,
            // including an image that has no layer-specific record at all.
            if (!wasManaged && (otherLegacyRecord || otherLegacyImage)) {
                block('legacy-display-conflict', {sectionId, sectionName: sectionName(section)});
                continue;
            }
            const repair = {sectionId, sectionName: sectionName(section), layers: layerNames, missing: clone(missing),
                alignment: null, worldCoordsSet: {}, metaSet: {}};
            const newImages = [];
            for (const layer of layerNames) {
                const context = {sectionId, sectionName: sectionName(section), layer};
                const publishedLayer = saved.meta?.alignment?.[layer], existingLayer = section.meta?.alignment?.[layer];
                if (!safeKey(layer) || !object(publishedLayer) || !object(publishedLayer.byGroup)) { block('invalid-group-contract', context); continue; }
                const publicImage = images(saved)[layer], localImage = images(section)[layer];
                const identity = imageIdentity(publicImage);
                if (!object(publicImage) || !text(publicImage.path || publicImage.storagePath)) { block('image-reference-missing', context); continue; }
                if (localImage != null && imageIdentity(localImage) !== identity) { block('image-changed', context); continue; }
                if (own(images(section), layer) && localImage == null) { block('image-changed', context); continue; }
                // A partial layer may contain newer individual edits. Do not
                // transplant an old fallback across that branch of history.
                if (!empty(existingLayer)) {
                    if (!object(existingLayer)) { block('local-alignment-conflict', context); continue; }
                    let conflict = false;
                    for (const [key, value] of Object.entries(existingLayer)) {
                        if (key === 'editCounter') continue;
                        if (key === 'byGroup' && object(value)) {
                            if (Object.entries(value).some(([id, entry]) => entry !== undefined
                                && (!own(publishedLayer.byGroup, id) || !same(entry, publishedLayer.byGroup[id])))) conflict = true;
                        } else if (!same(value, publishedLayer[key])) conflict = true;
                    }
                    if (conflict) { block('local-alignment-conflict', context); continue; }
                }
                // Limit automatic reconstruction to group registrations. A
                // mixed per-source/common history needs a separate review.
                if (['byFrame', 'bySource', 'sharedByCoordinate'].some(key => !empty(publishedLayer[key]))) {
                    block('unsupported-record-map', context); continue;
                }
                const groupEntries = Object.entries(publishedLayer.byGroup);
                const groupContext = {section, publicSection: saved, layer, imageIdentity: identity};
                let invalid = false;
                for (const [groupId, record] of groupEntries) {
                    const reason = !safeKey(groupId) ? 'invalid-group-contract'
                        : validateGroup(record, {...groupContext, groupId}, options);
                    if (reason) { block(reason, {...context, groupId}); invalid = true; }
                }
                if (invalid) continue;
                // The layer's legacy fallback is authored together with one of
                // its group records; unrelated fallback values are ambiguous.
                if (own(publishedLayer, 'T_he_to_msi') && (basicRecordProblem(publishedLayer, identity)
                    || !groupEntries.some(([, record]) => record.groupId === publishedLayer.groupId
                        && Object.entries(record).every(([key, value]) => same(value, publishedLayer[key]))))) {
                    block('companion-conflict', context); continue;
                }
                const merged = clone(publishedLayer);
                if (!empty(existingLayer)) {
                    for (const [key, value] of Object.entries(existingLayer)) if (key !== 'byGroup' && key !== 'editCounter') set(merged, key, value);
                    for (const [key, value] of Object.entries(existingLayer.byGroup || {})) if (value !== undefined) set(merged.byGroup, key, value);
                }
                const counters = [publishedLayer.editCounter || 0, existingLayer?.editCounter || 0,
                    ...groupEntries.map(([, record]) => record.editOrder || 0)];
                if (counters.some(value => !Number.isSafeInteger(value) || value < 0)) { block('invalid-edit-order', context); continue; }
                if (counters.some(value => value > 0)) merged.editCounter = Math.max(...counters);
                set(target.meta.alignment, layer, merged);
                if (localImage == null) {
                    const required = {...context, key: imageKey(sectionId, layer), identity, ref: clone(publicImage)};
                    newImages.push(required);
                    target.images = target.images || {};
                    set(target.images, layer, {...clone(publicImage), storagePath: publicImage.storagePath || publicImage.path,
                        alignmentImageReference: identity});
                }
            }
            const otherAlignment = Object.entries(section.meta?.alignment || {}).some(([key, value]) => !layerNames.includes(key) && !empty(value));
            // Existing transforms in another layer keep their active settings
            // and legacy fallback. Group records resolve independently of them.
            if (!otherAlignment) {
                for (const [keys, publishedValues, currentValues, patch] of [
                    [WC_KEYS, saved.meta?.world_coords || {}, section.meta?.world_coords || {}, repair.worldCoordsSet],
                    [META_KEYS, saved.meta || {}, section.meta || {}, repair.metaSet]]) {
                    for (const key of keys) {
                        const value = publishedValues[key];
                        if (value == null) continue;
                        if (own(currentValues, key) && currentValues[key] != null && !empty(currentValues[key])) {
                            if (!same(currentValues[key], value)) block('companion-conflict', {sectionId, sectionName: sectionName(section), field: key});
                            continue;
                        }
                        if (!validCompanion(key, value, target, saved, layerNames)) { block('companion-conflict', {sectionId, sectionName: sectionName(section), field: key}); continue; }
                        set(patch, key, value);
                        const owner = keys === WC_KEYS ? (target.meta.world_coords = target.meta.world_coords || {}) : target.meta;
                        set(owner, key, value);
                    }
                }
            }
            if (blocked.length === startBlocks) {
                repair.alignment = clone(target.meta.alignment);
                repairs.push(repair); requiredImages.push(...newImages);
            }
        }
        if (!blocked.length && repairs.length) {
            const validation = hookProblem(options.validateResult, proposed, {original: project, repairs, stage: 'plan'});
            if (validation) block(validation);
        }
        result.canApply = repairs.length > 0 && blocked.length === 0;
        if (result.canApply) plans.set(result, {fingerprint: stable(project), plan: clone(result),
            planFingerprint: stable(result), validateResult: options.validateResult});
        return result;
    }
    function apply(project, planned, options = {}) {
        const saved = plans.get(planned);
        if (!saved || !planned.canApply || planned.blocked.length || stable(planned) !== saved.planFingerprint)
            throw error('ALIGNMENT_RECOVERY_BLOCKED', '補完計画を確認できません。比較をやり直してください。');
        if (stable(project) !== saved.fingerprint)
            throw error('ALIGNMENT_RECOVERY_STALE', '比較後にローカル版が変わりました。現在の編集を保持し、比較をやり直してください。');
        const candidate = clone(project), resolved = options.resolvedImages || {};
        for (const repair of saved.plan.repairs) {
            const section = candidate.sections.find(value => value.id === repair.sectionId);
            section.meta = section.meta || {};
            set(section.meta, 'alignment', repair.alignment);
            for (const [key, value] of Object.entries(repair.metaSet)) set(section.meta, key, value);
            if (Object.keys(repair.worldCoordsSet).length) {
                section.meta.world_coords = section.meta.world_coords || {};
                for (const [key, value] of Object.entries(repair.worldCoordsSet)) set(section.meta.world_coords, key, value);
            }
        }
        for (const required of saved.plan.requiredImages) {
            const entry = typeof resolved.get === 'function' ? resolved.get(required.key) : resolved[required.key];
            const section = candidate.sections.find(value => value.id === required.sectionId);
            if (!object(entry) || !text(entry.blobId) || imageIdentity(entry) !== required.identity
                || (entry.storagePath || entry.path) !== (required.ref.storagePath || required.ref.path))
                throw error('ALIGNMENT_RECOVERY_IMAGE_REQUIRED', '復旧対象のHE/IF原本を完全に取得してから補完してください。');
            section.images = section.images || {};
            if (own(section.images, required.layer)) throw error('ALIGNMENT_RECOVERY_STALE', '復旧対象の画像が変わりました。比較をやり直してください。');
            set(section.images, required.layer, entry);
        }
        const validation = hookProblem(options.validateResult || saved.validateResult, candidate,
            {original: project, repairs: saved.plan.repairs, stage: 'apply'});
        if (validation) throw error('ALIGNMENT_RECOVERY_INVALID', '補完後の位置合わせを検証できません。現在の内容は変更していません。');
        return candidate;
    }
    return Object.freeze({VERSION, WC_KEYS: Object.freeze(WC_KEYS), META_KEYS: Object.freeze(META_KEYS),
        plan, apply, imageKey, imageIdentity});
});
