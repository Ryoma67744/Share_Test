'use strict';
// Naming is presentation-only: exercise production allocation, registration,
// Method rendering, filtering and library payloads against unchanged sources.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {html} = require('./viewer-runtime.cjs');
const clone = value => JSON.parse(JSON.stringify(value));

function productionFunction(name) {
  const match = new RegExp('(?:^|\\n)((?:async )?function ' + name + '\\()').exec(html);
  assert.ok(match, 'Missing production function: ' + name);
  const start = match.index + (match[0][0] === '\n' ? 1 : 0);
  const end = html.indexOf('\n}', start);
  assert.ok(end > start, 'Missing closing brace: ' + name);
  return html.slice(start, end + 2);
}

// Reuse the existing executable Waters fixture layout without running its
// regression suite. These are real, decodable .raw members, not TXT layers
// marked as RAW. Each call gets a fresh fixture so tests cannot affect others.
function syntheticRawMembers({names = ['Foo', 'Control'], polarity = '+', scale = 1} = {}) {
  const source = fs.readFileSync(path.join(__dirname, 'viewer_preview_regression.js'), 'utf8');
  const start = source.indexOf('const RAW_FX = {');
  const end = source.indexOf('const CRC_TABLE =', start);
  assert.ok(start >= 0 && end > start, 'Missing existing synthetic Waters fixture');
  const context = vm.createContext({TextEncoder});
  vm.runInContext(source.slice(start, end) + '\nthis.fixture = RAW_FX; this.makeMembers = buildSyntheticRawMembers;', context);
  context.fixture.names = names.slice();
  context.fixture.chan = context.fixture.chan.map(values => values.map(value => value * scale));
  return Array.from(context.makeMembers(), ([name, bytes]) => {
    if (name.endsWith('_extern.inf')) {
      const before = Buffer.from(bytes);
      const needle = Buffer.from('Polarity\tES+');
      const at = before.indexOf(needle);
      assert.ok(at >= 0);
      if (polarity === '-') before[at + needle.length - 1] = '-'.charCodeAt(0);
      return [name, before];
    }
    return [name, Buffer.from(bytes)];
  });
}
async function syntheticRawArchive(options) {
  const JSZip = require('../vendor/jszip.min.js');
  const zip = new JSZip();
  for (const [name, bytes] of syntheticRawMembers(options)) zip.file(name, bytes);
  return zip.generateAsync({type:'nodebuffer', compression:'DEFLATE'});
}

const namingFunctions = [
  'formatDisplayName', 'sanitizeCompoundName', 'findCompoundMeta',
  'rawChannelLabel', 'rawLayerKeyFor',
  // Additional private helpers are listed explicitly to run the production
  // dependency graph; no test-side implementation of naming is substituted.
  'rawCompoundCollisionInfo', 'compoundDisplayInfo', 'projectCompoundDisplayInfo', 'buildRawImportPlan',
];
function contextFor(globals = {}) {
  const context = vm.createContext({console, Set, Map, isRatioDisplayKey:()=>false, ...globals});
  for (const name of namingFunctions) vm.runInContext(productionFunction(name), context);
  return context;
}
function rawEntry(name, polarity, overrides = {}) {
  return {kind:'raw', func:1, channel:0, blobId:'source-' + name + '-' + polarity,
    sourceFileId:'file-' + name + '-' + polarity,
    compoundMeta:{name, base:name, polarity, fromRaw:true, precursor:104, product:87, ce:22, cv:10},
    ...overrides};
}
function testDisplayContract() {
  const context = contextFor();
  const cases = [
    ['MSI_Foo', rawEntry('Foo', '+'), 'Foo', ''],
    ['MSI_Foo_POS', rawEntry('Foo', '+'), 'Foo (POS)', 'POS'],
    ['MSI_Foo_NEG', rawEntry('Foo', '-'), 'Foo (NEG)', 'NEG'],
    ['MSI_Foo_POS', rawEntry('Foo', '-'), 'Foo (ID: POS)', 'ID: POS'],
    ['MSI_Foo_2', rawEntry('Foo', '+'), 'Foo (POS, 2)', 'POS, 2'],
    ['MSI_Foo_2', rawEntry('Foo', '-'), 'Foo (NEG, 2)', 'NEG, 2'],
    ['MSI_Foo_2', rawEntry('Foo', null), 'Foo (2)', '2'],
    ['MSI_Foo_999', rawEntry('Foo', '+'), 'Foo (POS, 999)', 'POS, 999'],
    ['MSI_Foo_POS', rawEntry('Foo_POS', '+'), 'Foo_POS', ''],
    ['MSI_Foo_2', rawEntry('Foo_2', '+'), 'Foo_2', ''],
    ['MSI_Oxylipin_13-HODE_NEG_45_14', rawEntry('Oxylipin_13-HODE_NEG_45_14', '-'), 'Oxylipin_13-HODE_NEG_45_14', ''],
    ['MSI_Foo_1', rawEntry('Foo', '+'), 'Foo', ''],
    ['MSI_Foo_02', rawEntry('Foo', '+'), 'Foo', ''],
    ['MSI_Foo_1000', rawEntry('Foo', '+'), 'Foo', ''],
    ['MSI_FooPOS', rawEntry('Foo', '+'), 'Foo', ''],
    ['MSI_Foo_2_extra', rawEntry('Foo', '+'), 'Foo', ''],
  ];
  for (const [key, entry, expected, qualifier] of cases) {
    const before = clone(entry), actual = context.compoundDisplayInfo(key, entry);
    assert.equal(actual.text, expected, key + ' / ' + entry.compoundMeta.name);
    assert.equal(actual.qualifier, qualifier);
    assert.equal(actual.name, entry.compoundMeta.base);
    assert.deepEqual(entry, before, 'Rendering must never rewrite canonical metadata or source identity');
  }
  const missingName = rawEntry('Foo', '+'); delete missingName.compoundMeta.name;
  assert.equal(context.compoundDisplayInfo('MSI_Foo_POS', missingName).text, 'Foo');
  const missingBase = rawEntry('Foo', '+'); delete missingBase.compoundMeta.base;
  assert.equal(context.compoundDisplayInfo('MSI_Foo_POS', missingBase).text, 'Foo (POS)',
    'Legacy name-only metadata keeps its full canonical name');
  const nativeNameOnly = rawEntry('Foo_POS', '+'); delete nativeNameOnly.compoundMeta.base;
  assert.equal(context.compoundDisplayInfo('MSI_Foo_POS', nativeNameOnly).text, 'Foo_POS');
  const notRaw = rawEntry('Foo', '+', {kind:'txt'}); delete notRaw.compoundMeta.fromRaw;
  assert.equal(context.compoundDisplayInfo('MSI_Foo_POS', notRaw).text, 'Foo');
  const noMeta = {kind:'raw'};
  assert.equal(context.compoundDisplayInfo('MSI_Foo_POS', noMeta, rawEntry('Foo','+').compoundMeta).text, 'Foo',
    'Metadata borrowed from another section cannot prove that this layer was auto-renamed');
  assert.equal(context.compoundDisplayInfo('MSI_Foo_POS', noMeta).text, 'Foo_POS');
}
function testProjectConsensus() {
  const context = contextFor();
  const project = {sections:[{msiSeries:{MSI_Foo_2:rawEntry('Foo','+')}}, {msiSeries:{MSI_Foo_2:rawEntry('Foo','+')}}]};
  assert.equal(context.projectCompoundDisplayInfo(project, 'MSI_Foo_2').text, 'Foo (POS, 2)');
  project.sections[1].msiSeries.MSI_Foo_2.compoundMeta.polarity = '-';
  assert.equal(context.projectCompoundDisplayInfo(project, 'MSI_Foo_2').text, 'Foo (2)');
  project.sections.reverse();
  assert.equal(context.projectCompoundDisplayInfo(project, 'MSI_Foo_2').text, 'Foo (2)', 'Section order cannot invent a common polarity');
  project.sections[0].msiSeries.MSI_Foo_2.compoundMeta.polarity = null;
  assert.equal(context.projectCompoundDisplayInfo(project, 'MSI_Foo_2').text, 'Foo (2)');
}
function testImportReservation() {
  const context = contextFor();
  const section = {msiSeries:{MSI_Foo:rawEntry('Foo','-')}};
  const fn = {number:1, polarity:'+', channels:[{index:0,name:'Foo'}, {index:1,name:'Foo'}]};
  const picks = [{fn,channel:0}, {fn,channel:1}];
  const before = clone(section);
  const plan = context.buildRawImportPlan(section, picks);
  assert.deepEqual(Array.from(plan, row=>row.key), ['MSI_Foo_POS','MSI_Foo_2']);
  assert.deepEqual(Array.from(plan, row=>row.displayInfo.text), ['Foo (POS)','Foo (POS, 2)']);
  assert.deepEqual(section, before, 'Planning must reserve names without writing to the real section');
  assert.deepEqual(Array.from(context.buildRawImportPlan(section, picks.slice(1)), row=>row.key), ['MSI_Foo_POS'],
    'Unchecking the first channel must release its provisional name');
  assert.deepEqual(Array.from(context.buildRawImportPlan(section, picks), row=>row.key), ['MSI_Foo_POS','MSI_Foo_2']);
  const original = section.msiSeries.MSI_Foo;
  for (const row of plan) section.msiSeries[row.key] = rawEntry(row.label, row.fn.polarity);
  assert.equal(section.msiSeries.MSI_Foo, original, 'Ordinary registration cannot overwrite the original entry');
  assert.equal(Object.keys(section.msiSeries).length,3);
}

function element(tag) {
  return {tagName:tag, dataset:{}, innerHTML:'', children:[], listeners:{},
    addEventListener(name, fn) {this.listeners[name]=fn;},
    querySelector(){return null;}, querySelectorAll(){return [];},
    appendChild(child){this.children.push(child);}, replaceChildren(fragment){this.children=fragment.children.slice();}};
}
function methodContext() {
  const section = {id:'section-A', msiSeries:{MSI_Foo:rawEntry('Foo','-'), MSI_Foo_POS:rawEntry('Foo','+'), MSI_Foo_2:rawEntry('Foo','+')}};
  const panel = {section, activeMsiKey:'MSI_Foo',visibleLayers:new Set(['MSI_Foo'])};
  const tbody = element('tbody'), noop = ()=>{};
  const App = {project:{id:'project-A',displayName:'Synthetic',sections:[section]},activeSectionId:section.id,
    panels:new Map([[section.id,panel]]),viewMode:'compound',methodFilter:''};
  const globals = {App,document:{body:{classList:{contains:()=>false}},
    getElementById:id=>id==='method-rows'?tbody:null,createElement:element,createDocumentFragment:()=>element('fragment')},
    renderOverlayBar:noop,methodTableIsNonTarget:()=>false,_renderMethodHead:noop,methodColumnCount:()=>9,
    _methodSyncSelectionSection:noop,_updateMethodHeaderArrows:noop,_methodApplyFixedLayout:noop,
    _methodSelected:new Set(),_mv:{},_methodRenderedSig:null,METHOD_VIRTUAL_MIN_ROWS:200,
    msiQuantMean:()=>null,msiMaxIntensity:()=>({value:null}),formatRawValue:()=> '—',
    diagBadgeHtml:()=>'',_setMarkerSwatchLabel:noop,focusCompoundEverywhere:key=>{App.focusCompoundKey=key;},
    methodVisibleKeys:()=>({keys:Object.keys(section.msiSeries),total:Object.keys(section.msiSeries).length,sig:'synthetic'}),
    showToast:noop,ensureMemoShape:value=>value||{},_readCachedMasterPw:()=> 'fixture-only',_saveCachedMasterPw:noop,
    _methodClearSelection:noop,openMrmRegisterOptionsModal:async()=>({tags:[],role:null}),
    openPublishProgressModal:()=>({update:noop,close:noop,setCancelHandler:noop}),window:{DESI_OFFLINE:true},
  };
  const context=contextFor(globals);
  for(const name of ['filterMethodKeys','_bindMethodRowDelegation','renderMethodTable','registerSelectedToMrmLibrary']) {
    vm.runInContext(productionFunction(name),context);
  }
  return {context,App,panel,tbody};
}
async function testMethodAndLibrary() {
  const {context,App,panel,tbody}=methodContext(), before=clone(panel.section);
  context.renderMethodTable();
  assert.deepEqual(tbody.children.map(row=>({key:row.dataset.layerKey,
    text:row.innerHTML.match(/data-compound-cell="[^"]*"[^>]*>(.*?)<\/td>/s)[1].replace(/<[^>]*>/g,'')})),
    [{key:'MSI_Foo',text:'Foo'},{key:'MSI_Foo_POS',text:'Foo (POS)'},{key:'MSI_Foo_2',text:'Foo (POS, 2)'}]);
  const row=tbody.children[2], cell={closest:selector=>selector==='tr.method-row'?row:{},classList:{contains:()=>false}};
  tbody.listeners.click({target:cell});
  assert.equal(App.focusCompoundKey,'MSI_Foo_2','Selection must still use the internal key');
  let prompted;
  context.prompt=(_message,value)=>{prompted=value;return null;};
  tbody.listeners.dblclick({target:cell,preventDefault(){},stopPropagation(){}});
  assert.equal(prompted,'Foo','Rename must start from the source name, never from the decorated display text');
  const keys=Object.keys(panel.section.msiSeries),getEntry=k=>panel.section.msiSeries[k],getMeta=(_k,ent)=>ent.compoundMeta;
  App.methodFilter='Foo (POS, 2)';
  assert.deepEqual(Array.from(context.filterMethodKeys(keys,getEntry,getMeta)),['MSI_Foo_2'],'Copying the rendered label into search must find its row');
  App.methodFilter='';
  const calls=[];
  context.SupabaseClient={registerFromResultBatch:async(_pw,rows)=>{calls.push(...clone(rows));return {ok_count:rows.length,failed:0};}};
  context._methodSelected=new Set(keys);
  await context.registerSelectedToMrmLibrary();
  assert.deepEqual(calls.map(row=>({name:row.name,polarity:row.polarity,ce:row.ce,cv:row.cv})),
    [{name:'Foo',polarity:'-',ce:22,cv:10},{name:'Foo',polarity:'+',ce:22,cv:10},{name:'Foo',polarity:'+',ce:22,cv:10}]);
  assert.ok(calls.every(row=>!Object.hasOwn(row,'layerKey')));
  assert.deepEqual(panel.section,before,'Rendering, search, selection and outbound registration preserve measured state');
}
function testTooltipEscaping() {
  const {context,panel,tbody}=methodContext();
  const name='Original "quoted" & <compound>';
  panel.section.msiSeries={MSI_Quoted:rawEntry(name,'+')};
  context.renderMethodTable();
  const markup=tbody.children[0].innerHTML;
  const label=markup.match(/<span\b[^>]*class="method-compound-label"[^>]*>/);
  assert.ok(label,'Compound labels must expose the complete name independently of ellipsis');
  assert.ok(label[0].includes('title="Original &quot;quoted&quot; &amp; &lt;compound&gt;"'),
    'Full-name tooltips must escape quotes and markup in native compound names');
  assert.equal(panel.section.msiSeries.MSI_Quoted.compoundMeta.name,name);
}

async function main() {
  testDisplayContract();testProjectConsensus();testImportReservation();await testMethodAndLibrary();testTooltipEscaping();
  console.log('Method display names regression: PASS (allocation, native names, provenance guards, consensus, Method rows, search, selection, rename and canonical MRM payloads)');
}
if(require.main===module)main().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
module.exports={syntheticRawMembers,syntheticRawArchive,rawEntry};
