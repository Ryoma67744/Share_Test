'use strict';
// Run the production ZIP transport in each source/target runtime combination.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const RoiMediaModel = require('../viewer/roi-media-model.js');
const MsiSpatialGroups = require('../viewer/msi-spatial-groups.js');
const html = fs.readFileSync(path.join(__dirname, '../viewer/index.html'), 'utf8').replace(/\r\n/g, '\n');
const clone = value => JSON.parse(JSON.stringify(value));
const noNetwork = () => { throw new Error('ZIP transport must not contact or publish to the cloud'); };
function productionFunction(name) {
  let start = html.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name);
  if (html.slice(start - 6, start) === 'async ') start -= 6;
  const indent = html.slice(html.lastIndexOf('\n', start) + 1, start);
  const end = html.indexOf('\n' + indent + '}', start);
  assert.ok(end > start, name + ' closing brace');
  return html.slice(start, end + indent.length + 2);
}
// A small request/transaction adapter with IndexedDB's relevant contract:
// readwrite transactions serialize, writes remain private until commit, add
// rejects duplicate keys, and abort rolls back BOTH stores. Production
// putProject/pr/txDone/indexRowFor below perform all recovery-ID decisions.
function transactionalStore(projects) {
  const storage = require('./helpers/memory-idb.cjs')({projects});
  storage.tx = storage.transaction; storage.summaries = storage.stores.project_index;
  return storage;
}

class MemoryZip {
  constructor() { this.files = {}; }
  file(name, value) {
    if (arguments.length === 1) return this.files[name] || null;
    this.files[name] = { async: async kind => kind === 'string' ? String(value) : value };
    return this;
  }
  async generateAsync() { return this; }
  static async loadAsync(value) { return value; }
}
const vertices = [[10, 11], [12, 11], [12, 13], [10, 13]];
const geometry = { version: 'msi-source-v1', sourceRef: 'source-one', displayGeometry: { W: 40, H: 50 } };
const originals = {
  he: new Blob([Uint8Array.from([0, 255, 128, 42])], { type: 'image/png' }),
  txt: new Blob(['x\ty\tvalue\n01\t2\tNA\n3\t4\t0\n'], { type: 'text/plain' }),
  photo: new Blob([Uint8Array.from([137, 80, 78, 71, 255, 1, 0])], { type: 'image/png' }),
};
function fixture() {
  return {
    id: 'portable-project', displayName: 'Portable project', memo: { freeNote: 'Preserved note' },
    sections: [{ id: 'source-section', ordinal: 1, displayName: 'Sample',
      meta: { transform: { rot: 90, scale: 1.25 } },
      images: { HE: { blobId: 'he', filename: 'whole-slide.png', mime: 'image/png' } },
      msiFiles: { source: { id: 'source', kind: 'txt', blobId: 'txt', filename: 'instrument.txt' } },
      msiSeries: { MSI_A: { kind: 'txt', blobId: 'txt', filename: 'instrument.txt', sourceFileId: 'source',
        sourceReference: 'source-one', x: 'x', y: 'y', v: 'value', bakeMode: 'full',
        sourceUrl: 'https://old-cloud.invalid/instrument.txt' } },
    }],
    rois: [{ id: 'old-roi', colorKey: 'ROI_1', name: 'Cyst',
      polysBySection: { 'source-section': clone(vertices) }, geometryBySection: { 'source-section': clone(geometry) } }],
    roiHidden: { 'old-roi': true },
    meta: { colormap: 'viridis', msiSmoothing: 'linear', custom: { retained: 17, adminPassword: 'never-copy' },
      shareInfo: { slug: 'old-cloud', viewerPassword: 'never-copy' }, __share: true, __publishPending: true,
      masterPw: 'never-copy', viewerPassword: 'never-copy',
      roiMedia: RoiMediaModel.normalizeRegistry({ version: 1, items: [{
        id: 'photo-1', roiKey: 'ROI_1', sectionId: 'source-section', sourceRef: 'source-one',
        roiSnapshot: { vertices: clone(vertices), geometry: clone(geometry) }, blobId: 'photo',
        mime: 'image/png', filename: 'HE40x.png', width: 3200, height: 2400, title: 'HE 40x', revision: 1,
      }] }),
    },
    overlays: [
      { id: 'saved-overlay', name: 'Master overlay', layers: [
        { key: 'MSI_A', color: '#ff00ff' }, { key: 'MSI_B', color: '#00ff00' }], bg: 'he', matchBrightness: true },
      { id: 'shared-overlay', name: 'Collaborator overlay', layers: [
        { key: 'MSI_A', color: '#ff0000' }, { key: 'MSI_B', color: '#00ffff' }], bg: 'black',
        matchBrightness: false, _server: true, _serverVersion: 8 },
      { id: 'local-overlay', name: 'Recipient browser overlay', layers: [
        { key: 'MSI_A', color: '#ffffff' }, { key: 'MSI_B', color: '#0000ff' }], bg: 'he', _local: true },
    ],
    shareInfo: { slug: 'old-cloud', viewerPassword: 'never-copy' }, __share: true, __publishPending: true,
  };
}
function context(offline, includeOriginals = false) {
  let sequence = 0;
  const blobs = new Map(includeOriginals ? Object.entries(originals).map(([id, blob]) => [id, { blob, mime: blob.type }]) : []);
  const projects = new Map();
  const storage = transactionalStore(projects);
  const ctx = vm.createContext({ console, Blob, Map, Set, Promise, RoiMediaModel, structuredClone,
    window: { DESI_OFFLINE: offline }, fetch: noNetwork, SupabaseClient: { publicUrl: noNetwork, rpc: noNetwork },
    loadScript: async () => {}, LAZY_LIBS: { jszip: 'local-jszip' }, JSZip: MemoryZip,
    uid: prefix => prefix + '-' + (++sequence), nowIso: () => '2026-10-09T00:00:00Z',
    ensureMemoShape: value => value || {}, safeName: value => value, DEFAULT_ANATOMY_PALETTE: {},
    freezeMsiSourceReferences() {}, alignmentImageIdentity: image => image.blobId,
    blobContentSig: async () => null, bakeAlignedHeToMsiPng: async () => null,
    buildSampleCsvGroups: async () => [], _yieldUi: async () => {},
    openPublishProgressModal: () => ({ update() {}, close() {} }), showToast() {},
    alert: value => ctx.alerts.push(String(value)), alerts: [],
    downloadAsFile: value => { ctx.exported = value; },
    ProjectStorage: { getBlob: async id => blobs.get(id), putBlob: async record => blobs.set(record.id, record),
      getProject: async id => projects.get(id) || null,
      putProject: async (project, options) => { const saved = await ctx.putProject(project, options); ctx.saved = clone(saved); return saved; } },
    App: { project: fixture(), panels: new Map(), openProject: async id => { ctx.openedId = id; },
      otsuBgRemove: true, otsuStrength: 0.35, otsuManualThreshold: 1.25 },
    blobs, projects, storage, tx: storage.tx,
  });
  require('./archive_test_support.cjs').install(ctx);
  vm.runInContext('let _exportInProgress = false;\n' + [
    'detachOfflineProject', 'sanitizeStorageKeySegment', 'guessMimeFromPath', 'remapRoiGeometry',
    'roiMediaForTransport', 'roiMediaReadOriginal', 'roiMediaPublicItem', 'exportProjectAsZip', 'importZipFile',
    'isViewerOverlay', 'indexRowFor', 'pr', 'txDone', 'putProject',
  ].map(productionFunction).join('\n'), ctx);
  const safety = require('../project-store-safety.js').create({transaction:storage.tx,
    indexRowFor:ctx.indexRowFor, uid:ctx.uid, prepare:record=>{if(offline)ctx.detachOfflineProject(record);}});
  ctx.storeSafety = () => safety;
  return ctx;
}
async function equalOriginal(ctx, blobId, original) {
  assert.deepEqual(Buffer.from(await ctx.blobs.get(blobId).blob.arrayBuffer()), Buffer.from(await original.arrayBuffer()));
}
async function addRawCollisionFixture(ctx) {
  const {syntheticRawArchive} = require('./method_display_names_regression.cjs');
  const section = ctx.App.project.sections[0], originals = {};
  for (const [id, polarity, scale] of [['raw-neg','-',1],['raw-pos','+',2]]) {
    const blob = new Blob([await syntheticRawArchive({names:['Foo','Foo'],polarity,scale})], {type:'application/zip'});
    originals[id] = blob;
    ctx.blobs.set(id,{blob,mime:blob.type});
    section.msiFiles[id] = {id,kind:'raw',blobId:id,filename:id+'.raw.zip'};
  }
  for (const [key,id,channel,polarity] of [['MSI_Foo','raw-neg',0,'-'],['MSI_Foo_POS','raw-pos',0,'+'],['MSI_Foo_2','raw-pos',1,'+']]) {
    section.msiSeries[key] = {kind:'raw',func:1,channel,blobId:id,sourceFileId:id,filename:id+'.raw.zip',
      sourceReference:id+'-source',bakeMode:'full',compoundMeta:{name:'Foo',base:'Foo',fromRaw:true,
        polarity,precursor:channel?146.1:104,product:channel?87.1:87,ce:channel?35:22,cv:channel?15:10}};
  }
  return originals;
}
async function main() {
  for (const sourceOffline of [false, true]) {
    const source = context(sourceOffline, true);
    source.bakeAlignedHeToMsiPng = async () => ({
      blob: new Blob(['analytical']), alignedFrame: {basis: 'legacy-msi-pixel-edges-v1'},
      display: {blob: new Blob(['display']), displayFrame: {basis: 'msi-view-pixel-edges-v1'}}
    });
    const rawOriginals = await addRawCollisionFixture(source);
    const before = clone(source.App.project);
    await source.exportProjectAsZip();
    assert.deepEqual(source.alerts, []);
    const zip = source.exported;
    assert.ok(zip);
    const manifest = JSON.parse(await zip.file('Portable project.json').async('string'));
    const image = manifest.sections[0].images.HE;
    assert.equal(image.displayPath, 'HE_IF/Sample__HE__display.png');
    assert.equal(image.alignedPath, 'HE_IF/Sample__HE__aligned.png');
    assert.equal(await (await zip.file(image.displayPath).async('blob')).text(), 'display');
    assert.equal(await (await zip.file(image.alignedPath).async('blob')).text(), 'analytical');
    const index = JSON.parse(await zip.file('Documentation/FILE_INDEX.json').async('string'));
    assert.equal(index.sections[0].images[0].displayFramePointer, '/sections/0/images/HE/displayFrame');
    assert.equal(index.sections[0].derivatives.displayPng.status, 'included');
    assert.equal(index.counts.displayImages, 1);
    assert.equal(index.counts.alignedImages, 1);
    assert.deepEqual(index.files.find(f => f.path===image.displayPath).roles, ['image-display']);
    assert.match(await zip.file('README_FOR_AI.md').async('string'), /__display\.png/);
    assert.equal(manifest.offlineSettings.version, 1, 'portable settings are exported in both modes');
    assert.equal(manifest.offlineSettings.meta.roiMedia, undefined, 'ROI photos use the dedicated source transport');
    assert.ok(!JSON.stringify(manifest).includes('never-copy'), 'publication credentials never enter the archive');
    assert.deepEqual(clone(source.App.project), before, 'export never mutates the source project');

    for (const targetOffline of [false, true]) {
      const target = context(targetOffline);
      await target.importZipFile(zip);
      const restored = target.saved, section = restored.sections[0], roi = restored.rois[0];
      assert.equal(target.openedId, restored.id);
      if (targetOffline) assert.equal(restored.id, before.id, 'unused local ID survives offline recovery');
      else assert.notEqual(restored.id, before.id, 'online ZIP imports remain independent projects');
      assert.equal(restored.shareInfo, undefined);
      assert.equal(restored.__share, undefined);
      assert.equal(restored.__publishPending, undefined);
      assert.equal(restored.meta.shareInfo, undefined);
      assert.equal(restored.meta.__publishPending, undefined);
      assert.deepEqual(restored.meta.custom, { retained: 17 });
      assert.equal(restored.meta.colormap, 'viridis');
      assert.equal(restored.meta.msiSmoothing, 'linear');
      assert.equal(restored.meta.otsuBgRemove, true);
      assert.equal(restored.meta.otsuStrength, 0.35);
      assert.equal(restored.meta.otsuManualThreshold, 1.25);
      const expectedOverlays = clone(before.overlays).map(overlay => {
        delete overlay._server; delete overlay._local; delete overlay._serverVersion;
        return overlay;
      });
      assert.deepEqual(restored.overlays, expectedOverlays, 'overlay display definitions survive without source ownership');
      assert.equal(restored.overlays.filter(o => !target.isViewerOverlay(o)).length, before.overlays.length,
        'every recovered overlay is eligible for publication from the independent master project');
      assert.deepEqual(restored.memo, before.memo);
      assert.deepEqual(section.meta, before.sections[0].meta);
      assert.notEqual(roi.id, 'old-roi');
      assert.equal(restored.roiHidden[roi.id], true);
      assert.equal(restored.roiHidden['old-roi'], undefined);
      assert.deepEqual(roi.polysBySection[section.id], vertices);
      assert.deepEqual(roi.geometryBySection[section.id], geometry);
      assert.equal(section.msiSeries.MSI_A.sourceReference, 'source-one');
      assert.equal(section.msiSeries.MSI_A.sourceUrl, undefined);
      assert.equal(section.msiFiles.source.blobId, section.msiSeries.MSI_A.blobId);
      await equalOriginal(target, section.images.HE.blobId, originals.he);
      assert.equal(section.images.HE.displayPath, undefined, 'a display PNG is never a restore source');
      await equalOriginal(target, section.msiSeries.MSI_A.blobId, originals.txt);
      assert.deepEqual(Object.keys(section.msiSeries).sort(),Object.keys(before.sections[0].msiSeries).sort(),
        'Display qualifiers cannot rename or merge saved layer keys');
      for (const key of ['MSI_Foo','MSI_Foo_POS','MSI_Foo_2']) {
        const expected=before.sections[0].msiSeries[key],actual=section.msiSeries[key];
        assert.deepEqual(actual.compoundMeta,expected.compoundMeta,'Canonical RAW metadata survives every runtime pair');
        assert.equal(actual.func,expected.func);assert.equal(actual.channel,expected.channel);
        assert.equal(actual.sourceReference,expected.sourceReference);
        await equalOriginal(target,actual.blobId,rawOriginals[expected.blobId]);
      }
      assert.notEqual(section.msiSeries.MSI_Foo.blobId,section.msiSeries.MSI_Foo_POS.blobId,
        'The original and additional acquisitions remain separate');
      assert.equal(section.msiSeries.MSI_Foo_POS.blobId,section.msiSeries.MSI_Foo_2.blobId,
        'Channels from one acquisition retain their common original archive');
      const photo = restored.meta.roiMedia.items[0];
      assert.equal(photo.sectionId, section.id);
      assert.deepEqual(photo.roiSnapshot, { vertices, geometry });
      assert.equal(photo.sourcePath, undefined);
      assert.equal(photo.storagePath, undefined);
      await equalOriginal(target, photo.blobId, originals.photo);

      const firstId = restored.id;
      await target.importZipFile(zip);
      assert.notEqual(target.saved.id, firstId, 'a second import never overwrites a project in either mode');
      assert.deepEqual(clone(target.projects.get(firstId)), restored);
    }
  }

  // A common ROI and its microscope-photo snapshot carry a section-bound
  // coordinate contract. Independent imports must remap both consistently.
  const commonRows=[{x:0,y:0,v:10},{x:1,y:0,v:20},{x:0,y:1,v:30},{x:1,y:1,v:40}];
  const commonOriginal=new Blob(['x\ty\tvalue\n0\t0\t10\n1\t0\t20\n0\t1\t30\n1\t1\t40\n'],{type:'text/plain'});
  const commonVertices=[[-0.5,-0.5],[1.5,-0.5],[1.5,0.5],[-0.5,0.5]];
  const {createMsiSourceGeometry}=await import('../connector/src/msi.js');
  for(const sourceOffline of [false,true]) {
    const source=context(sourceOffline,true),project=source.App.project,section=project.sections[0],roi=project.rois[0];
    source.blobs.set('txt',{blob:commonOriginal,mime:commonOriginal.type});
    const a=section.msiSeries.MSI_A;
    section.msiSeries.MSI_B={...a,sourceFileId:'source-two',sourceReference:'source-two'};
    const commonGeometry=createMsiSourceGeometry(commonRows,a);
    const shared=MsiSpatialGroups.roiMeta(section,a,commonGeometry);
    MsiSpatialGroups.ensureGroup(section,section.msiSeries.MSI_B,
      createMsiSourceGeometry(commonRows,section.msiSeries.MSI_B));
    roi.polysBySection[section.id]=clone(commonVertices);
    roi.geometryBySection[section.id]=clone(shared);
    project.meta.roiMedia.items[0].roiSnapshot={vertices:clone(commonVertices),geometry:clone(shared)};
    const before=clone(project);
    await source.exportProjectAsZip();
    assert.deepEqual(source.alerts,[]);
    assert.deepEqual(clone(project),before,'common export retains original frame and photo snapshot');
    for(const targetOffline of [false,true]) {
      const target=context(targetOffline);
      await target.importZipFile(source.exported);
      const restored=target.saved,s=restored.sections[0],r=restored.rois[0],photo=restored.meta.roiMedia.items[0];
      const restoredGeometry=r.geometryBySection[s.id];
      assert.equal(restoredGeometry.sectionId,s.id);
      assert.equal(photo.roiSnapshot.geometry.sectionId,s.id,'nested snapshot uses the imported section identity');
      assert.equal(photo.roiSnapshot.geometry.groupId,shared.groupId,'group identity is preserved within its new section');
      assert.deepEqual(photo.roiSnapshot.vertices,commonVertices);
      assert.ok(RoiMediaModel.snapshotMatches(photo,r,s),'restored photo still matches its unchanged common ROI');
      for(const entry of Object.values(s.msiSeries)) {
        const current=createMsiSourceGeometry(commonRows,entry);
        assert.ok(MsiSpatialGroups.roiCompatible(restoredGeometry,current,s,entry),'main ROI matches either restored MSI source');
        assert.ok(MsiSpatialGroups.roiCompatible(photo.roiSnapshot.geometry,current,s,entry),'photo remains usable on either common MSI source');
        await equalOriginal(target,entry.blobId,commonOriginal);
      }
      await equalOriginal(target,photo.blobId,originals.photo);
    }
  }

  // Simulate simultaneous recoveries against the same transactional store.
  // Both archives ask for the same old ID; distinct names and independently
  // restored image blobs expose replacement instead of a successful import.
  const source = context(true, true);
  await source.exportProjectAsZip();
  const firstZip = source.exported;
  source.App.project.displayName = 'Other recovery';
  await source.exportProjectAsZip();
  const secondZip = source.exported;
  const concurrent = context(true);
  await Promise.all([concurrent.importZipFile(firstZip), concurrent.importZipFile(secondZip)]);
  assert.equal(concurrent.projects.size, 2, 'concurrent recoveries both survive');
  assert.ok(concurrent.projects.has('portable-project'), 'one recovery retains the MRM-linked ID');
  assert.deepEqual(Array.from(concurrent.projects.values(), p => p.displayName).sort(), ['Other recovery', 'Portable project']);
  assert.equal(concurrent.storage.summaries.size, 2, 'both manager summaries commit alongside the projects');
  for (const project of concurrent.projects.values()) {
    assert.equal(concurrent.storage.summaries.get(project.id).displayName, project.displayName);
    await equalOriginal(concurrent, project.sections[0].images.HE.blobId, originals.he);
  }
  assert.equal(concurrent.storage.operations.filter(o => o.store === 'projects' && o.op === 'add').length, 2);
  assert.equal(concurrent.storage.operations.filter(o => o.store === 'projects' && o.op === 'put').length, 0,
    'ZIP recovery never upserts an existing project');

  // Test commit failure after a collision selected a fresh ID. Neither the
  // old project, its summary nor the caller's ID may change on a failed save.
  const beforeProjects = clone(Array.from(concurrent.projects));
  const beforeSummaries = clone(Array.from(concurrent.storage.summaries));
  const failed = { id: 'portable-project', displayName: 'Failed recovery', sections: [], rois: [] };
  concurrent.storage.failNextCommit = true;
  await assert.rejects(concurrent.ProjectStorage.putProject(failed, { createOnly: true }), /quota exhausted/);
  assert.equal(failed.id, 'portable-project', 'the caller only receives the fallback ID after commit');
  assert.deepEqual(clone(Array.from(concurrent.projects)), beforeProjects);
  assert.deepEqual(clone(Array.from(concurrent.storage.summaries)), beforeSummaries);

  // Ordinary project saves still update the chosen project rather than
  // silently duplicating it; only archive creation uses createOnly.
  const edit = clone(concurrent.projects.get('portable-project'));
  edit.displayName = 'Edited project';
  await concurrent.ProjectStorage.putProject(edit);
  assert.equal(concurrent.projects.size, 2);
  assert.equal(concurrent.projects.get(edit.id).displayName, 'Edited project');
  assert.equal(concurrent.storage.summaries.get(edit.id).displayName, 'Edited project');

  // Earlier online archives have no offlineSettings field. Their display and
  // hidden-ROI metadata remains usable; unknown display keys are never copied.
  for (const offline of [false, true]) {
    const oldDoc = { format: 'desi_data_share_v2', displayName: 'Earlier online ZIP', id: 'legacy-project',
      sections: [{ id: 's', images: {}, data: [] }],
      rois: [{ id: 'r', polysBySection: { s: vertices }, geometryBySection: { s: geometry } }], roiHidden: { r: true },
      displaySettings: { otsuBgRemove: false, otsuStrength: 0.5, otsuManualThreshold: null,
        shareInfo: { slug: 'must-not-restore' }, __publishPending: true, arbitrary: 'must-not-copy' } };
    const target = context(offline);
    await target.importZipFile(new MemoryZip().file('Legacy.json', JSON.stringify(oldDoc)));
    assert.deepEqual(target.saved.meta, { otsuBgRemove: false, otsuStrength: 0.5, otsuManualThreshold: null });
    assert.equal(target.saved.roiHidden[target.saved.rois[0].id], true);
    assert.equal(target.saved.shareInfo, undefined);
    assert.equal(target.saved.__publishPending, undefined);
  }
  console.log('ZIP compatibility regression: PASS (4 mode pairs, RAW duplicate-name keys/metadata/bytes, common ROI/photo frame remapping, original bytes, overlay ownership, atomic concurrent recovery, rollback, legacy archives)');
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = {context, MemoryZip, fixture};
