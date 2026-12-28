'use strict';
// The guide must describe the exported bytes without rewriting scientific data.
// These are independent synthetic archive fixtures, not patient/research files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createHash} = require('node:crypto');
const JSZip = require('../vendor/jszip.min.js');
const Guide = require('../viewer/project-archive-guide.js');
const Archive = require('../viewer/project-archive.js');
const {context} = require('./zip_compatibility_regression.js');
const clone = value => JSON.parse(JSON.stringify(value));
const hash = value => createHash('sha256').update(value).digest('hex');
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
};
const guideOptions = {
  exportedAt: '2026-12-04T05:30:00.000Z', appVersion: 'test-guide-v1', exportMode: 'project-export',
};

function fixture(manifestPath = 'Guide fixture.json') {
  const rawPath = 'Source/shared__sample.raw.zip';
  const imagePath = 'HE_IF/full__whole-slide.png';
  const csvPath = 'Data/Same section.csv';
  const cellPath = 'Data/Same section.source-cells.json';
  const parquetPath = 'Source/spectrum.parquet';
  const photoPath = 'ROI_Media/photo__microscope.png';
  const raw = channel => ({kind: 'raw', sourceFileId: 'raw/1~', sourcePath: rawPath,
    filename: 'sample.raw.zip', func: 1, channel,
    compoundMeta: {base: 'Same molecule', precursor: 308.09, product: 179.03, ce: 0, cv: 0},
    archiveProvenance: {version: 1, basis: 'registered-source'},
  });
  const manifest = {
    format: 'desi_data_share_v2', id: 'synthetic-guide-project', displayName: 'Guide fixture',
    sourceContract: 'msi-source-rows-v1', bgRemoved: null,
    archiveContract: {version: 1, completeness: 'registered-snapshot', provenanceVersion: 1},
    sectionOrder: ['s/1~', 's2'], displaySettings: {normalization: null, backgroundRemoval: false},
    memo: {freeNote: 'Synthetic fixture only'},
    offlineSettings: {version: 1, meta: {futureValue: {opaque: 'do-not-copy-large-metadata'}}},
    rois: [{id: 'roi-one', colorKey: 'ROI_1', name: 'ROI with no biological-n assertion',
      polysBySection: {'s/1~': [[0, 0], [1, 0], [0, 1]], s2: [[0, 0], [1, 0], [0, 1]]},
      geometryBySection: {},
    }],
    roiHidden: {'roi-one': false},
    roiMedia: {version: 1, items: [{id: 'photo-one', sectionId: 's/1~', roiKey: 'ROI_1',
      sourcePath: photoPath, filename: 'microscope.png', mime: 'image/png', sourceRef: 'raw-frame',
      roiSnapshot: {vertices: [[0, 0], [1, 0], [0, 1]], geometry: null}, width: 2, height: 2}]},
    sections: [{
      id: 's/1~', ordinal: 1, displayName: 'Same section', meta: {},
      images: {HE: {fullPath: imagePath, filename: 'whole-slide.png', mime: 'image/png'}},
      msiFilesMeta: {'raw/1~': {kind: 'raw', filename: 'sample.raw.zip', sourcePath: rawPath}},
      originalSeries: {'MSI/A~': raw(0), MSI_B: raw(1)},
      rawSeries: {'MSI/A~': {...raw(0)}, MSI_B: {...raw(1)}},
      data: [{path: csvPath, sourceMetadataPath: cellPath, sep: ',',
        xHeader: 'x', yHeader: 'y', roiHeader: 'ROI', rowCount: 2, bgRemoved: null,
        compounds: [{layerKey: 'MSI/A~', vHeader: 'Same molecule', sourceFileId: 'raw/1~'},
          {layerKey: 'MSI_B', vHeader: 'Same molecule__2', sourceFileId: 'raw/1~'}]}],
    }, {
      id: 's2', ordinal: 2, displayName: 'Same section', meta: {},
      images: {HE: {fullPath: imagePath, filename: 'whole-slide.png', mime: 'image/png'}},
      msiFilesMeta: {parquet: {kind: 'parquet', filename: 'spectrum.parquet', sourcePath: parquetPath}},
      originalSeries: {MSI_P: {kind: 'parquet', sourceFileId: 'parquet', sourcePath: parquetPath,
        filename: 'spectrum.parquet', colIdx: 0, annotation: 'GSH', compoundMeta: null}},
      parquetSeries: {MSI_P: {sourceFileId: 'parquet', colIdx: 0, annotation: 'GSH'}}, data: [],
    }],
  };
  const entries = new Map([
    [rawPath, Buffer.from('registered raw archive bytes\0\xff', 'latin1')],
    [imagePath, Buffer.from([137, 80, 78, 71, 255, 0, 17])],
    [csvPath, Buffer.from('x,y,Same molecule,Same molecule__2,ROI\n0,0,0,,ROI_1\n1,0,2,3,\n')],
    [cellPath, Buffer.from(JSON.stringify({version: 1, fixture: 'literal missing value is distinct from zero'}))],
    [parquetPath, Buffer.from('PAR1\0\xffsynthetic data\0PAR1', 'latin1')],
    [photoPath, Buffer.from([137, 80, 78, 71, 0, 20])],
    ['Extra/unknown.bin', Buffer.from([10, 0, 255, 30])],
  ]);
  entries.set(manifestPath, Buffer.from(JSON.stringify(manifest)));
  return {manifest, manifestPath, entries, rawPath, imagePath, csvPath, cellPath, parquetPath, photoPath};
}

function create(f, overrides = {}) {
  return Guide.createDocuments({...guideOptions, manifest: f.manifest,
    manifestPath: f.manifestPath, entryPaths: [...f.entries.keys()], ...overrides});
}
const file = (index, name) => index.files.find(item => item.path === name);
const section = (index, id) => index.sections.find(item => item.id === id);
const layer = (index, id, key) => section(index, id).layers.find(item => item.layerKey === key);
const plainMarkdown = text => text.replace(/\\([`*_{}\[\]()#+.!|~])/g, '$1');
function documents(result) {
  const readme = result.files.find(item => item.path === 'README_FOR_AI.md');
  const index = result.files.find(item => item.path === 'Documentation/FILE_INDEX.json');
  assert.ok(readme && index, 'both human/AI entry point and machine index must be bundled');
  assert.equal(readme.mime, 'text/markdown');
  assert.equal(index.mime, 'application/json');
  assert.deepEqual(JSON.parse(index.text), result.index, 'the returned index and bundled JSON agree');
  return {readme: readme.text, index: index.text};
}

async function main() {
  const f = fixture(), before = JSON.stringify(f.manifest), entryPaths = [...f.entries.keys()];
  freeze(f.manifest);
  const result = create(f), {readme, index: indexText} = documents(result), index = result.index;
  assert.equal(JSON.stringify(f.manifest), before, 'documentation never alters the authoritative manifest');
  assert.deepEqual([...f.entries.keys()], entryPaths, 'documentation does not replace or move entries');
  assert.equal(index.schema, 'share-test-archive-index-v1');
  assert.equal(index.manifestPath, f.manifestPath);
  assert.equal(index.project.id, f.manifest.id);
  assert.equal(index.project.format, f.manifest.format);
  assert.deepEqual(index.project.sectionOrder, f.manifest.sectionOrder);
  assert.equal(index.export.exportedAt, guideOptions.exportedAt);
  assert.equal(index.export.appVersion, guideOptions.appVersion);
  assert.deepEqual(index.files.map(item => item.path).sort(),
    [...entryPaths, ...result.files.map(item => item.path)].sort(),
    'inventory must cover every existing file and the two added documentation files exactly once');
  for (const item of index.files) {
    assert.equal(typeof item.format, 'string', 'every file must explicitly state its format: ' + item.path);
    assert.ok(Object.hasOwn(item, 'mime'), 'every file states known/unknown MIME: ' + item.path);
    assert.ok(Object.hasOwn(item, 'encoding'), 'every file states known/unknown encoding: ' + item.path);
    assert.ok(Object.hasOwn(item, 'binary'), 'every file states binary/text/unknown: ' + item.path);
    assert.equal(typeof item.formatBasis, 'string', 'format claims identify their evidence: ' + item.path);
    const inventoryRows = plainMarkdown(readme).split('\n').filter(line => line.startsWith('| ') && line.includes(item.path));
    assert.ok(inventoryRows.length, 'README itself lists the full actual path: ' + item.path);
    assert.ok(inventoryRows.some(line => line.includes(item.format)), 'README inventory associates path and format: ' + item.path);
  }
  assert.equal(file(index, f.csvPath).format, 'CSV');
  assert.equal(file(index, f.csvPath).mime, 'text/csv');
  assert.equal(file(index, f.csvPath).encoding, 'UTF-8', 'generated numeric CSV encoding is known');
  assert.equal(file(index, f.csvPath).binary, false);
  assert.equal(file(index, f.csvPath).formatBasis, 'generated-role');
  assert.equal(file(index, f.cellPath).format, 'JSON');
  assert.equal(file(index, f.cellPath).encoding, 'UTF-8');
  assert.equal(file(index, f.rawPath).format, 'ZIP');
  assert.equal(file(index, f.rawPath).mime, 'application/zip');
  assert.equal(file(index, f.rawPath).encoding, null, 'binary RAW ZIP has no text encoding');
  assert.equal(file(index, f.rawPath).binary, true);
  assert.equal(file(index, f.rawPath).nestedArchive, true);
  assert.ok(plainMarkdown(readme).split('\n').some(line => line.startsWith('| ') && line.includes(f.rawPath) && /原本|original/i.test(line)),
    'README actual-file inventory states the original-source role, not only a path/extension');
  assert.ok(plainMarkdown(readme).split('\n').some(line => line.startsWith('| ') && line.includes(f.csvPath) && /座標.*強度|numeric|intensit/i.test(line)),
    'README actual-file inventory states the numeric-coordinate/intensity role');
  assert.match(readme, /入れ子|内側|nested|ZIP.*内部|ZIP.*展開|展開.*ZIP/i,
    'README explains that an inner RAW ZIP is a second archive to open');
  assert.equal(file(index, f.parquetPath).format, 'Parquet');
  assert.equal(file(index, f.parquetPath).binary, true);
  assert.equal(file(index, 'Extra/unknown.bin').format, 'unknown', 'unknown bytes are not assigned a fabricated format');
  assert.equal(file(index, 'Extra/unknown.bin').encoding, null);
  assert.equal(index.files.filter(item => item.path === f.imagePath).length, 1,
    'a deduplicated image is one physical file even when several sections reference it');
  assert.deepEqual([...new Set(file(index, f.imagePath).references.map(ref => ref.sectionId))].sort(), ['s/1~', 's2']);
  assert.equal(index.sections.length, 2, 'repeated section names do not merge section identities');
  assert.equal(section(index, 's/1~').data[0].path, f.csvPath);
  assert.equal(section(index, 's/1~').data[0].sourceMetadataPath, f.cellPath);
  assert.equal(section(index, 's/1~').data[0].rowCount, 2);
  assert.equal(section(index, 's/1~').data[0].xHeader, 'x');
  assert.equal(section(index, 's/1~').data[0].yHeader, 'y');
  assert.equal(section(index, 's/1~').data[0].roiHeader, 'ROI');
  assert.deepEqual(section(index, 's/1~').data[0].columns.map(column => [column.layerKey, column.header]),
    [['MSI/A~', 'Same molecule'], ['MSI_B', 'Same molecule__2']],
    'ambiguous compound names retain their exact layer key and CSV column association');
  assert.equal(layer(index, 's/1~', 'MSI/A~').sourcePath, f.rawPath);
  assert.equal(layer(index, 's/1~', 'MSI/A~').selector.channel, 0, 'channel zero must not become missing');
  assert.equal(layer(index, 's/1~', 'MSI/A~').compoundMeta.ce, 0, 'CE zero must not become missing');
  assert.equal(layer(index, 's2', 'MSI_P').selector.colIdx, 0, 'Parquet column zero must not become missing');
  assert.equal(layer(index, 's2', 'MSI_P').sourcePath, f.parquetPath);
  assert.equal(layer(index, 's2', 'MSI_P').csvColumns.length, 0,
    'a Parquet layer must not be assigned a nonexistent numeric CSV');
  assert.ok(file(index, f.rawPath).references.some(ref => ref.manifestPointer.includes('raw~11~0')),
    'JSON Pointer escapes slash and tilde in source IDs');
  assert.ok(file(index, f.rawPath).references.some(ref => ref.manifestPointer.includes('MSI~1A~0')),
    'JSON Pointer escapes slash and tilde in layer keys');
  assert.ok(index.rois.some(item => item.id === 'roi-one'));
  assert.ok(file(index, f.photoPath).references.some(ref => ref.sectionId === 's/1~'));
  assert.ok(file(index, 'Extra/unknown.bin'), 'unclassified files are listed instead of silently omitted');
  assert.ok(plainMarkdown(readme).includes(f.manifestPath),
    'README names the exact authoritative manifest (with Markdown escaping allowed)');
  assert.match(readme, /source-cells/);
  assert.match(readme, /Parquet/i);
  assert.match(readme, /ROI/);
  assert.match(readme, /未記録|不明|unknown|not recorded/i,
    'missing physical units and metadata must be described explicitly');
  assert.ok(!indexText.includes('do-not-copy-large-metadata'),
    'opaque project metadata must be linked by pointer, not duplicated into a growing index');

  // Registered originals preserve their declared format while source text
  // encoding stays unknown. Generic TXT selectors are needed to locate values.
  const formats = fixture(), fs2 = formats.manifest.sections[1];
  for (const [key, format, extension, mime] of [
    ['photo', 'JPEG', 'jpg', 'image/jpeg'], ['scan', 'TIFF', 'tiff', 'image/tiff'],
  ]) {
    const imagePath = 'HE_IF/full__' + key + '.' + extension;
    fs2.images[key] = {filename: key + '.' + extension, fullPath: imagePath, mime};
    formats.entries.set(imagePath, Buffer.from('synthetic image payload'));
  }
  const sourceCsv = 'Source/instrument.csv';
  fs2.msiFilesMeta.table = {kind: 'txt', filename: 'instrument.csv', sourcePath: sourceCsv};
  fs2.originalSeries.MSI_T = {kind: 'txt', sourceFileId: 'table', sourcePath: sourceCsv,
    filename: 'instrument.csv', x: 'Image_X', y: 'Image_Y', v: 'Signal', v_index: 0};
  formats.entries.set(sourceCsv, Buffer.from('Image_X,Image_Y,Signal\r\n0,0,1\r\n', 'latin1'));
  const formatResult = create(formats), formatIndex = formatResult.index, formatReadme = plainMarkdown(documents(formatResult).readme);
  for (const [name, format, mime] of [
    [formats.imagePath, 'PNG', 'image/png'],
    ['HE_IF/full__photo.jpg', 'JPEG', 'image/jpeg'],
    ['HE_IF/full__scan.tiff', 'TIFF', 'image/tiff'],
  ]) {
    assert.equal(file(formatIndex, name).format, format);
    assert.equal(file(formatIndex, name).mime, mime);
    assert.equal(file(formatIndex, name).binary, true);
    assert.equal(file(formatIndex, name).encoding, null);
    assert.ok(formatReadme.split('\n').some(row => row.startsWith('| ') && row.includes(name) && row.includes(format)),
      'README provides the real image path and exact image format');
  }
  assert.equal(file(formatIndex, sourceCsv).format, 'CSV', 'the original .csv is not mislabeled generic TXT');
  assert.equal(file(formatIndex, sourceCsv).mime, 'text/csv');
  assert.equal(file(formatIndex, sourceCsv).encoding, null, 'registration does not establish source encoding');
  assert.equal(file(formatIndex, sourceCsv).binary, false);
  assert.notEqual(file(formatIndex, sourceCsv).formatBasis, 'generated-role', 'original source bytes are not presented as generated UTF-8');
  assert.equal(layer(formatIndex, 's2', 'MSI_T').selector.x, 'Image_X');
  assert.equal(layer(formatIndex, 's2', 'MSI_T').selector.y, 'Image_Y');
  assert.equal(layer(formatIndex, 's2', 'MSI_T').selector.v, 'Signal');
  assert.equal(layer(formatIndex, 's2', 'MSI_T').selector.v_index, 0);

  // Source-only shared export: no CSV/aligned file may be invented by the guide.
  const shared = fixture();
  shared.manifest.exportMode = 'shared-saved-originals';
  shared.manifest.derivatives = {numericCsv: 'not-generated', alignedPng: 'rebuild-from-original-and-alignment'};
  shared.manifest.sections[0].data = [];
  shared.entries.delete(shared.csvPath); shared.entries.delete(shared.cellPath);
  const sharedResult = create(shared, {exportMode: 'shared-saved-originals'});
  assert.ok(sharedResult.index.sections.every(item => item.derivatives.displayPng.status === 'not-generated'));
  assert.equal(sharedResult.index.counts.displayImages, 0);
  assert.ok(sharedResult.index.sections.every(item => item.data.length === 0));
  assert.ok(!sharedResult.index.files.some(item => item.path.startsWith('Data/')));
  assert.deepEqual(sharedResult.index.sections.map(item => [item.id,
    item.derivatives.numericCsv.status, item.derivatives.alignedPng.status]),
  [['s/1~', 'not-generated', 'not-generated'], ['s2', 'not-generated', 'not-generated']],
  'both shared-export sections explicitly report CSV and aligned PNG as not generated');

  // Names containing table markup remain exact in the machine index and safe
  // in the readable guide. A project legitimately named FILE_INDEX is supported.
  const unusual = fixture('FILE_INDEX.json');
  unusual.manifest.displayName = 'Case | A\n<em>literal name</em>';
  const originalImage = unusual.imagePath, markedImage = 'HE_IF/full__A|B`C <literal>.png';
  for (const sec of unusual.manifest.sections) sec.images.HE.fullPath = markedImage;
  unusual.entries.set(markedImage, unusual.entries.get(originalImage)); unusual.entries.delete(originalImage);
  const unusualResult = create(unusual), unusualDocs = documents(unusualResult);
  assert.equal(unusualResult.index.manifestPath, 'FILE_INDEX.json');
  assert.ok(file(unusualResult.index, markedImage), 'machine paths preserve literal names');
  assert.ok(!unusualDocs.readme.includes('<em>literal name</em>'), 'untrusted names cannot inject raw HTML');
  assert.ok(!unusualDocs.readme.includes('Case | A\n<em>'), 'a name cannot insert a new Markdown table row');

  // Do not fabricate metadata when a valid archival field is absent.
  const sparse = {manifest: {format: 'desi_data_share_v2', sections: [{id: 's', images: {}, data: []}]},
    manifestPath: 'Sparse.json', entries: new Map([['Sparse.json', Buffer.from('{}')]])};
  const sparseResult = create(sparse, {appVersion: null});
  assert.equal(sparseResult.index.sections.length, 1);
  assert.equal(sparseResult.index.sections[0].layers.length, 0);
  assert.match(documents(sparseResult).readme, /未記録|不明|unknown|not recorded/i);

  // Fail before emitting a misleading index if files are missing or an output
  // filename would overwrite registered data; leave the caller's manifest alone.
  const missing = fixture(); missing.entries.delete(missing.rawPath);
  assert.throws(() => create(missing), /missing|not bundled|not found|存在|不足|未同梱/i);
  assert.throws(() => create(fixture(), {entryPaths: ['Guide fixture.json', 'Guide fixture.json']}), /duplicate|重複/i);
  for (const collision of ['README_FOR_AI.md', 'Documentation/FILE_INDEX.json']) {
    const collisionFixture = fixture(); collisionFixture.entries.set(collision, Buffer.from('existing bytes'));
    assert.throws(() => create(collisionFixture), /collision|already|reserved|存在|衝突/i);
  }
  assert.throws(() => create(fixture(), {manifestPath: '../outside.json'}), /path|manifest|不正|相対/i);

  // Browser-global loading is supported without CommonJS or Node facilities.
  const globals = vm.createContext({console});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../viewer/project-archive-guide.js'), 'utf8'), globals);
  assert.equal(typeof globals.ProjectArchiveGuide.createDocuments, 'function');
  const globalResult = globals.ProjectArchiveGuide.createDocuments({...guideOptions,
    manifest: clone(f.manifest), manifestPath: f.manifestPath, entryPaths});
  assert.equal(globalResult.index.manifestPath, f.manifestPath);

  // Real ZIP roundtrip, with the documentation JSON deliberately inserted
  // first. Neither an AI index nor an unknown extra file may become the manifest.
  for (const manifestPath of ['Guide fixture.json', 'FILE_INDEX.json']) {
    const packedFixture = fixture(manifestPath), docs = create(packedFixture), zip = new JSZip();
    for (const doc of [...docs.files].reverse()) zip.file(doc.path, doc.text);
    for (const [name, bytes] of packedFixture.entries) zip.file(name, bytes);
    const bytes = await zip.generateAsync({type: 'uint8array', compression: 'DEFLATE'});
    const reopened = await JSZip.loadAsync(bytes, {checkCRC32: true});
    for (const [name, original] of packedFixture.entries) {
      assert.equal(hash(Buffer.from(await reopened.file(name).async('uint8array'))), hash(original),
        'guide addition preserves bytes: ' + name);
    }
    const prepared = await Archive.prepareImport(reopened,
      JSON.parse(await reopened.file(manifestPath).async('string')));
    assert.equal(prepared.doc.id, packedFixture.manifest.id);
    assert.equal(prepared.doc.sections.length, 2);
    assert.equal(prepared.doc.sections[0].data[0].path, packedFixture.csvPath);
    assert.equal(prepared.doc.sections[1].originalSeries.MSI_P.sourcePath, packedFixture.parquetPath);
    assert.ok(!prepared.requiredPaths.includes('Documentation/FILE_INDEX.json'),
      'documentation is auxiliary and never replaces scientific source references');
    const imported = context(false);
    imported.JSZip = JSZip;
    await imported.importZipFile(bytes, {review: () => true});
    assert.equal(imported.saved.displayName, packedFixture.manifest.displayName,
      'production importer selects the true manifest with documentation inserted first');
    assert.equal(imported.saved.sections.length, 2);
    const importedRaw = imported.saved.sections[0].msiSeries['MSI/A~'];
    assert.equal(hash(Buffer.from(await imported.blobs.get(importedRaw.blobId).blob.arrayBuffer())),
      hash(packedFixture.entries.get(packedFixture.rawPath)), 'production restore keeps original source bytes');
  }
  console.log('Archive guide regression: PASS (actual path/role/format/MIME/encoding inventory, source/CSV/MRM/ROI/TXT relationships, metadata unknowns, escaping, source-only exports, real ZIP preservation/import)');
}
main().catch(error => {console.error(error.stack || error); process.exitCode = 1;});
