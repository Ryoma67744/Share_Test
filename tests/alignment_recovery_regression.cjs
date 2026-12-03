'use strict';
// Pure fixtures and production-code checks. No user data, network or storage.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Recovery = require('../viewer/alignment-recovery.js');
const Groups = require('../viewer/msi-spatial-groups.js');
const Transform = require('../viewer/alignment-transform.js');
const Safety = require('../viewer/publish-safety.js');
const copy = value => structuredClone(value);
const html = fs.readFileSync(path.join(__dirname, '../viewer/index.html'), 'utf8');
const start = html.indexOf('function alignmentFrameDescriptor(');
const end = html.indexOf('\nfunction alignmentLegacySourceIsUnambiguous(', start);
const context = vm.createContext({MsiSpatialGroups: Groups, isRatioDisplayKey: () => false,
    App: {panels: new Map()}, JSON, Number, Object, Array, Map});
vm.runInContext(html.slice(start, end), context);

function section(id, name, shift = 0) {
    const sourceId = 'original-' + id;
    const entry = {sourceFileId: sourceId, sourceRevision: 'source-v1', kind: 'xlsx', sheet: 'Sheet1',
        col_x: 'A', col_y: 'B', col_v: 'C', annotation: 'Compound', blobId: 'msi-' + id,
        sourceReference: JSON.stringify([sourceId, 'xlsx', 'Sheet1', 1, 'Compound', 'source-v1'])};
    entry.sourceGeometry = {sourceRef: entry.sourceReference,
        legacy: {confirmed: true, W: 3, H: 2, x: [[0, 0], [40, 1], [80, 2]], y: [[0, 0], [40, 1]]},
        displayGeometry: {version: 'msi-proportional-v1', W: 3, H: 2,
            x: {origin: 0, step: 40}, y: {origin: 0, step: 40}}};
    const value = {id, displayName: name, ordinal: 1, msiSeries: {MSI_A: entry},
        msiFiles: {[sourceId]: {blobId: entry.blobId, filename: 'source.xlsx'}},
        images: {HE_Stain: {blobId: 'he-' + id, filename: 'HE.tif', mime: 'image/tiff',
            storagePath: 'fixture/publish-v2/HE-' + id,
            alignmentImageReference: JSON.stringify(['alignment-image-v1', 'he-original-' + id, 'image-v1'])}},
        meta: {note: 'keep section note', world_coords: {he_um_per_px: {x: 1, y: 1}, msi_um_per_px: {x: 40, y: 40}}}};
    const membership = Groups.ensureGroup(value, entry, entry.sourceGeometry);
    const frame = JSON.parse(JSON.stringify(context.alignmentFrameDescriptor(value, 'MSI_A')));
    const record = Transform.upgrade({scale_pct: 120, rotate_deg: 0, offx: 3 + shift, offy: 4}, 'manual');
    Object.assign(record, {scope: 'group', groupId: membership.groupId, groupFrameKey: membership.frameKey,
        groupFrameVersion: 1, coordinateProvenance: 'source-coordinate-map-v1', editOrder: 2,
        imageIdentity: value.images.HE_Stain.alignmentImageReference,
        alignment_raster_basis: 'legacy-msi-pixel-edges-v1', frame: {...frame, version: 'msi-alignment-frame-v2'}});
    value.meta.alignment = {HE_Stain: {...copy(record), byFrame: {}, byGroup: {[membership.groupId]: copy(record)}, editCounter: 2}};
    Object.assign(value.meta, {alignmentMsiKey: 'MSI_A', alignmentSourceMode: '__group__|' + membership.groupId,
        alignmentHeKey: 'HE_Stain', alignmentFrameVersion: 'msi-alignment-frame-v2', perSourceAlign: true});
    Object.assign(value.meta.world_coords, {T_he_to_msi: copy(record.T_he_to_msi), alignment_raster_basis: 'legacy-msi-pixel-edges-v1'});
    return value;
}
function publicSection(value, index) {
    const out = {id: 'db-' + value.id, ordinal: index + 1, display_name: value.displayName,
        meta: {...copy(value.meta), client_id: value.id}, storage_paths: {images: {}, msiSeries: {}, msiFiles: {}}};
    for (const [key, entry] of Object.entries(value.images)) out.storage_paths.images[key] = {
        path: entry.storagePath, mime: entry.mime, filename: entry.filename, alignmentImageReference: entry.alignmentImageReference};
    for (const [key, entry] of Object.entries(value.msiSeries)) out.storage_paths.msiSeries[key] = {...copy(entry), path: 'fixture/publish-v2/' + entry.blobId};
    return out;
}
function fixture(options = {}) {
    const originals = [section('synthetic-section-a', 'Synthetic A'), section('synthetic-section-b', 'Synthetic B', 1)];
    originals[1].ordinal = 2;
    const project = {id: 'local-fixture', displayName: 'Local four sections', storageRevision: 12,
        publishEditEpoch: 6, __publishPending: true,
        sections: originals.concat([section('retake-negative', 'Se(-)_Retake'), section('retake-positive', 'Se(+)_Retake')]),
        rois: [{id: 'roi-local', polysBySection: {'retake-positive': [[0, 0], [1, 0], [0, 1]]}}],
        memo: {text: 'new local memo'}, meta: {colormap: 'HotMetal', untouched: undefined},
        shareInfo: {slug: 'fixture', serverRevision: 9, blobPaths: {}, pendingPublish: null}};
    const doc = {meta: {project_slug: 'fixture'}, publish_revision: 9, sections: originals.map(publicSection)};
    if (options.erase !== false) for (const value of project.sections.slice(0, 2)) {
        value.meta.alignment = {};
        for (const key of Recovery.WC_KEYS) delete value.meta.world_coords[key];
        for (const key of Recovery.META_KEYS) delete value.meta[key];
    }
    return {project, doc};
}
function assertBlocked(change, code, options) {
    const f = fixture(); change(f);
    const before = copy(f), plan = Recovery.plan(f.project, f.doc, options);
    assert.equal(plan.canApply, false);
    assert.ok(plan.blocked.some(item => item.code === code), code + ': ' + JSON.stringify(plan.blocked));
    assert.throws(() => Recovery.apply(f.project, plan), {code: 'ALIGNMENT_RECOVERY_BLOCKED'});
    assert.deepEqual(f, before, 'planning and a rejected apply never modify inputs');
}

function main() {
    const f = fixture(), before = copy(f);
    const plan = Recovery.plan(f.project, f.doc);
    assert.deepEqual(plan.blocked, [], JSON.stringify(plan.blocked));
    assert.equal(plan.canApply, true); assert.equal(plan.repairs.length, 2);
    assert.equal(plan.requiredImages.length, 0); assert.equal(plan.rows.length, 2);
    const repaired = Recovery.apply(f.project, plan);
    assert.notEqual(repaired, f.project); assert.equal(repaired.sections.length, 4);
    assert.deepEqual(repaired.sections.slice(2), f.project.sections.slice(2), 'both Retake sections are identical');
    for (let i = 0; i < 2; i++) {
        assert.deepEqual(repaired.sections[i].meta.alignment, f.doc.sections[i].meta.alignment);
        assert.deepEqual(repaired.sections[i].meta.world_coords, f.doc.sections[i].meta.world_coords);
        assert.equal(repaired.sections[i].meta.note, 'keep section note');
    }
    for (const key of Object.keys(f.project).filter(key => key !== 'sections')) assert.deepEqual(repaired[key], f.project[key], key);
    assert.deepEqual(f, before, 'valid planning and apply also leave both inputs untouched');
    assert.deepEqual(Safety.missingPublishedAlignmentSections(f.doc, repaired.sections), []);
    assert.equal(Recovery.plan(repaired, f.doc).canApply, false, 'already-restored data is not a recovery request');

    // The pending request is a separate immutable history, not a source to copy.
    const pending = copy(f.project.sections);
    const currentGood = copy(repaired);
    const pendingPlan = Recovery.plan(currentGood, f.doc, {pendingSections: pending});
    assert.equal(pendingPlan.currentMissing.length, 0); assert.equal(pendingPlan.pendingMissing.length, 2);
    assert.ok(pendingPlan.rows.every(row => row.currentMissing === false && row.pendingMissing === true));
    assert.equal(pendingPlan.canApply, false, 'a stale pending snapshot must be retired separately');
    const omittedPending = Recovery.plan(currentGood, f.doc, {pendingSections: []});
    assert.deepEqual(omittedPending.pendingMissing, [], 'omitted whole sections are not the missing-group update guard');

    const partial = fixture({erase: false});
    const missingId = Object.keys(partial.project.sections[0].meta.alignment.HE_Stain.byGroup)[0];
    delete partial.project.sections[0].meta.alignment.HE_Stain.byGroup[missingId];
    partial.project.sections[0].meta.alignment.HE_Stain.editCounter = 8;
    const partialPlan = Recovery.plan(partial.project, partial.doc);
    assert.equal(partialPlan.canApply, true, JSON.stringify(partialPlan.blocked));
    const partialRestored = Recovery.apply(partial.project, partialPlan);
    assert.equal(partialRestored.sections[0].meta.alignment.HE_Stain.editCounter, 8);
    assert.deepEqual(partialRestored.sections[1], partial.project.sections[1]);
    assert.deepEqual(partialRestored.sections[0].meta.alignment.HE_Stain.byGroup[missingId], partial.doc.sections[0].meta.alignment.HE_Stain.byGroup[missingId]);

    const otherLayer = fixture();
    otherLayer.project.sections[0].meta.alignment.IF = {custom: 'newer local edit', byFrame: {existing: {keep: true}}};
    otherLayer.project.sections[0].meta.alignmentHeKey = 'IF';
    otherLayer.project.sections[0].meta.world_coords.T_he_to_msi = [[2, 0, 1], [0, 2, 1], [0, 0, 1]];
    const otherPlan = Recovery.plan(otherLayer.project, otherLayer.doc);
    assert.equal(otherPlan.canApply, true, JSON.stringify(otherPlan.blocked));
    const withOther = Recovery.apply(otherLayer.project, otherPlan);
    assert.deepEqual(withOther.sections[0].meta.alignment.IF, otherLayer.project.sections[0].meta.alignment.IF);
    assert.equal(withOther.sections[0].meta.alignmentHeKey, 'IF');
    assert.deepEqual(withOther.sections[0].meta.world_coords, otherLayer.project.sections[0].meta.world_coords);

    const missingImage = fixture();
    delete missingImage.project.sections[0].images.HE_Stain;
    const imagePlan = Recovery.plan(missingImage.project, missingImage.doc);
    assert.equal(imagePlan.canApply, true, JSON.stringify(imagePlan.blocked));
    assert.equal(imagePlan.requiredImages.length, 1);
    assert.throws(() => Recovery.apply(missingImage.project, imagePlan), {code: 'ALIGNMENT_RECOVERY_IMAGE_REQUIRED'});
    const wanted = imagePlan.requiredImages[0];
    const entry = {blobId: 'downloaded-original', filename: wanted.ref.filename, mime: wanted.ref.mime,
        storagePath: wanted.ref.path, alignmentImageReference: wanted.identity};
    const withImage = Recovery.apply(missingImage.project, imagePlan, {resolvedImages: new Map([[wanted.key, entry]])});
    assert.deepEqual(withImage.sections[0].images.HE_Stain, entry);
    assert.equal(missingImage.project.sections[0].images.HE_Stain, undefined);
    assert.throws(() => Recovery.apply(missingImage.project, imagePlan, {resolvedImages: {[wanted.key]: {...entry, alignmentImageReference: 'wrong'}}}),
        {code: 'ALIGNMENT_RECOVERY_IMAGE_REQUIRED'});

    // Unloaded, unchanged members can be checked against the existing registry;
    // present geometry is never ignored when it disagrees with that registry.
    const unloaded = fixture();
    delete unloaded.project.sections[0].msiSeries.MSI_A.sourceGeometry;
    assert.equal(Recovery.plan(unloaded.project, unloaded.doc).canApply, true);
    assertBlocked(({project}) => {project.sections[0].msiSeries.MSI_A.sourceGeometry.legacy.x[1][0] = 41;}, 'coordinate-mismatch');
    assertBlocked(({project}) => {project.sections[0].msiSeries.MSI_A.sourceRevision = 'replacement-v2';}, 'source-changed');
    assertBlocked(({project}) => {project.sections[0].msiSeries.MSI_A.col_x = 'D';}, 'source-changed');
    assertBlocked(({project}) => {project.sections[0].images.HE_Stain.alignmentImageReference = 'replacement-image';}, 'image-changed');
    assertBlocked(({project}) => {delete project.sections[0].meta.spatialGroups;}, 'coordinate-mismatch');
    assertBlocked(({project}) => {project.sections[0].meta.alignment = {HE_Stain: {T_he_to_msi: [[3, 0, 0], [0, 3, 0], [0, 0, 1]]}};}, 'local-alignment-conflict');
    assertBlocked(({project}) => {project.sections[0].meta.alignment.IF_STAIN = {scale_pct: 150};}, 'legacy-display-conflict');
    assertBlocked(({project}) => {
        project.sections[0].images.IF_STAIN = {blobId: 'local-extra-image'};
        project.sections[0].meta.world_coords.T_he_to_msi = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    }, 'legacy-display-conflict');
    assertBlocked(({project}) => {project.sections[0].meta.perSourceAlign = false;}, 'companion-conflict');
    assertBlocked(({project}) => {project.sections[0].meta.world_coords.msi_um_per_px = {x: 20, y: 20};}, 'companion-conflict');
    assertBlocked(({doc}) => {const layer = doc.sections[0].meta.alignment.HE_Stain; Object.values(layer.byGroup)[0].T_he_to_msi[0][0] = NaN;}, 'invalid-transform');
    assertBlocked(({doc}) => {const layer = doc.sections[0].meta.alignment.HE_Stain; Object.values(layer.byGroup)[0].alignmentContractVersion = 3;}, 'unsupported-render-contract');
    assertBlocked(({doc}) => {doc.sections[0].meta.alignment.HE_Stain.renderContract = 'future-rendering';}, 'companion-conflict');
    assertBlocked(({doc}) => {doc.sections[0].meta.world_coords.T_he_to_msi = [[9, 0, 0], [0, 9, 0], [0, 0, 1]];}, 'companion-conflict');
    assertBlocked(({doc}) => {doc.sections[0].meta.world_coords.T_he_to_msi_by_source = {'unrelated-original': [[1, 0, 0], [0, 1, 0], [0, 0, 1]]};}, 'companion-conflict');
    assertBlocked(({doc}) => {doc.sections[0].meta.alignment.HE_Stain.byFrame.extra = {keep: true};}, 'unsupported-record-map');
    assertBlocked(({doc}) => {doc.meta.project_slug = 'another';}, 'project-mismatch');
    assertBlocked(({doc}) => {doc.publish_revision = 8;}, 'invalid-revision');
    assertBlocked(({project}) => {project.sections.push(copy(project.sections[0]));}, 'duplicate-section');
    assertBlocked(({doc}) => {doc.sections.push(copy(doc.sections[0]));}, 'duplicate-section');
    assertBlocked(({doc}) => {delete doc.sections[0].meta.client_id;}, 'duplicate-section');
    assertBlocked(({project}) => {project.sections[0].meta.client_id = 'another';}, 'project-mismatch');
    assertBlocked(() => {}, 'injected-record-rejection', {validateRecord: () => 'injected-record-rejection'});
    assertBlocked(() => {}, 'injected-result-rejection', {validateResult: () => 'injected-result-rejection'});

    const changed = fixture(), frozenPlan = Recovery.plan(changed.project, changed.doc);
    changed.project.memo.text = 'edited after compare';
    assert.throws(() => Recovery.apply(changed.project, frozenPlan), {code: 'ALIGNMENT_RECOVERY_STALE'});
    const tampered = fixture(), tamperedPlan = Recovery.plan(tampered.project, tampered.doc);
    tamperedPlan.repairs[0].alignment.HE_Stain.T_he_to_msi[0][0] = 999;
    assert.throws(() => Recovery.apply(tampered.project, tamperedPlan), {code: 'ALIGNMENT_RECOVERY_BLOCKED'});
    assert.throws(() => Recovery.apply(f.project, plan, {validateResult: () => false}), {code: 'ALIGNMENT_RECOVERY_INVALID'});
    console.log('Alignment recovery: PASS (2/4 sections, immutable planning, exact image/source/group checks, pending separation, conservative merge, stale-plan rejection)');
}
if (require.main === module) main();
module.exports = {fixture, section, publicSection, main};
