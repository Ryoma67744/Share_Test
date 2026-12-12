'use strict';
// Real viewer, RAW decoder, IndexedDB and registration wizard. All specimens,
// archives and share RPCs are synthetic and stay on the localhost fixture origin.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const JSZip = require('../vendor/jszip.min.js');
const {fixture, startServer} = require('./msi_ratio_browser_regression.cjs');
const {syntheticRawArchive} = require('./method_display_names_regression.cjs');

const expectedNames = {MSI_Foo:'Foo',MSI_Foo_POS:'Foo (POS)',MSI_Foo_2:'Foo (POS, 2)'};
async function dataFixture() {
  const data=fixture();data.sources={};data.rois=[];
  const negative=await syntheticRawArchive({names:['Foo','Control'],polarity:'-',scale:1});
  const positive=await syntheticRawArchive({names:['Foo','Foo'],polarity:'+',scale:2});
  for(const [index,section] of data.doc.sections.entries()) {
    const negPath='synthetic/names-'+index+'-negative.raw.zip',posPath='synthetic/names-'+index+'-positive.raw.zip';
    data.sources[negPath]=negative;data.sources[posPath]=positive;
    section.meta={client_id:'names-section-'+index,displayTransform:{version:2,baseOrientation:'native-raster'},
      world_coords:{msi_um_per_px:{x:100,y:200}}};
    section.storage_paths={images:{},msiSeries:{}};
    for(const [key,sourcePath,channel,polarity] of [['MSI_Foo',negPath,0,'-'],['MSI_Foo_POS',posPath,0,'+'],['MSI_Foo_2',posPath,1,'+']]) {
      const sourceFileId='names-file-'+index+(polarity==='+'?'-positive':'-negative');
      section.storage_paths.msiSeries[key]={kind:'raw',path:sourcePath,mime:'application/zip',
        filename:sourcePath.split('/').pop(),func:1,channel,sourceFileId,sourceReference:sourceFileId,bakeMode:'full',
        compoundMeta:{name:'Foo',base:'Foo',fromRaw:true,polarity,precursor:channel?146.1:104,
          product:channel?87.1:87,ce:channel?35:22,cv:channel?15:10}};
    }
  }
  return data;
}
async function projectArchive(data) {
  const zip=new JSZip();
  const sections=data.doc.sections.map(section=>{
    const originalSeries={},msiFilesMeta={};
    for(const [key,entry] of Object.entries(section.storage_paths.msiSeries)) {
      const {path:sourcePath,...rest}=entry;
      originalSeries[key]={...rest,sourcePath};zip.file(sourcePath,data.sources[sourcePath]);
      msiFilesMeta[entry.sourceFileId]={kind:'raw',filename:entry.filename,sourcePath};
    }
    return {id:section.meta.client_id,ordinal:section.ordinal,displayName:section.display_name,
      meta:section.meta,images:{},data:[],originalSeries,msiFilesMeta};
  });
  zip.file('MethodNames.json',JSON.stringify({format:'desi_data_share_v2',id:'method-names-local',
    displayName:'Synthetic method names',sourceContract:'msi-source-rows-v1',sections,
    sectionOrder:sections.map(section=>section.id),meta:{},memo:{purpose:'Synthetic RAW display regression'},rois:[],roiHidden:{}}));
  return zip.generateAsync({type:'nodebuffer'});
}
async function ready(page,shared=false) {
  await page.waitForFunction(()=>typeof App!=='undefined'&&App.project&&App.panels.size===2);
  if(shared)await page.waitForFunction(()=>SharePreview.isOpen());
  await page.evaluate(async()=>{
    if(App.shareMode)App._stopShareRoiPoll();
    for(const panel of App.panels.values())for(const key of ['MSI_Foo','MSI_Foo_POS','MSI_Foo_2']) {
      if(!await panel.ensureMsiLayerLoaded(key))throw new Error('Synthetic RAW source failed: '+key);
    }
    App.setActiveSection(App.project.sections[0].id);App.setViewMode('compound');renderMethodTable();
  });
  await page.waitForFunction(()=>document.querySelectorAll('#method-rows tr[data-layer-key]').length===3);
}
async function methodNames(page,preview=false) {
  return page.evaluate(preview=>Object.fromEntries(Array.from(document.querySelectorAll(preview
    ? '[data-method-body] tr[data-key]' : '#method-rows tr[data-layer-key]'),row=>[
      preview?row.getAttribute('data-key'):row.dataset.layerKey,
      row.querySelector(preview?'.compound-cell':'[data-compound-cell]').textContent.trim()
    ])),preview);
}
async function measuredSnapshot(page,hashSources=false) {
  return page.evaluate(async hashSources=>{
    const sections=[];
    for(const section of App.project.sections) {
      const entries=[];
      for(const [key,entry] of Object.entries(section.msiSeries)) {
        let hash=null;
        if(hashSources) {
          const record=await ProjectStorage.getBlob(entry.blobId);
          if(!record||!record.blob)throw new Error('Missing original: '+key);
          hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await record.blob.arrayBuffer()))).join(',');
        }
        entries.push({key,kind:entry.kind,func:entry.func,channel:entry.channel,sourceFileId:entry.sourceFileId,
          compoundMeta:entry.compoundMeta,hash});
      }
      sections.push({id:section.id,entries});
    }
    return sections;
  },hashSources);
}
async function verifyPreview(page,expected=expectedNames) {
  if(!await page.evaluate(()=>SharePreview.isOpen()))await page.locator('#btn-share-preview').click();
  await page.waitForFunction(()=>SharePreview.isOpen()&&document.querySelectorAll('[data-method-body] tr[data-key]').length>0);
  assert.deepEqual(await methodNames(page,true),expected);
  await page.locator('[data-method-body] tr[data-key="MSI_Foo_2"]').click();
  await page.waitForFunction(()=>App.focusCompoundKey==='MSI_Foo_2');
  await page.locator('[data-preview-close]').click();
}
async function main() {
  const data=await dataFixture(),server=await startServer(data),errors=[],external=[];
  let browser;
  try {
    browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
    const restrict=async context=>context.route('**/*',route=>{
      const url=route.request().url();
      if(url.startsWith(server.origin+'/')||/^(blob|data):/.test(url))return route.continue();
      external.push(url);return route.abort();
    });
    const context=await browser.newContext({viewport:{width:1600,height:1000}});await restrict(context);
    const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
    await page.goto(server.origin+'/viewer/?project=method-names-empty');
    await page.waitForFunction(()=>typeof App!=='undefined'&&App.offline);
    await page.locator('#hidden-import-input').setInputFiles({name:'method-names.zip',mimeType:'application/zip',buffer:await projectArchive(data)});
    await page.getByRole('button',{name:'復元 / Restore',exact:true}).click();await ready(page);
    const before=await measuredSnapshot(page,true);
    assert.deepEqual(await methodNames(page),expectedNames,'Old saved entries gain display labels without migration');
    await page.locator('#method-rows tr[data-layer-key="MSI_Foo_POS"]').click();
    await page.waitForFunction(()=>App.focusCompoundKey==='MSI_Foo_POS');
    assert.equal(await page.evaluate(()=>App.panels.get(App.activeSectionId).section.msiSeries[App.focusCompoundKey].channel),0);
    await page.locator('#method-rows tr[data-layer-key="MSI_Foo_2"]').click();
    await page.waitForFunction(()=>App.focusCompoundKey==='MSI_Foo_2');
    assert.equal(await page.evaluate(()=>App.panels.get(App.activeSectionId).section.msiSeries[App.focusCompoundKey].channel),1);
    await page.locator('#method-filter').fill('Foo (POS, 2)');
    await page.waitForFunction(()=>document.querySelectorAll('#method-rows tr[data-layer-key]').length===1);
    assert.deepEqual(await methodNames(page),{MSI_Foo_2:'Foo (POS, 2)'});
    await page.locator('#method-filter').fill('');
    await page.waitForFunction(()=>document.querySelectorAll('#method-rows tr[data-layer-key]').length===3);
    await page.locator('#method-table [data-sort-key="compound"]').click();
    assert.deepEqual(await methodNames(page),expectedNames,'Sorting cannot alter collision identifiers');
    const promptPromise=page.waitForEvent('dialog');
    const doubleClick=page.locator('#method-rows [data-compound-cell="MSI_Foo_2"]').dblclick();
    const prompt=await promptPromise;assert.equal(prompt.type(),'prompt');assert.equal(prompt.defaultValue(),'Foo');
    await prompt.dismiss();await doubleClick;
    await verifyPreview(page);
    await page.evaluate(()=>AppI18n.setLocale('en',{persist:false}));
    assert.deepEqual(await methodNames(page),expectedNames);
    await page.evaluate(()=>AppI18n.setLocale('ja',{persist:false}));
    assert.deepEqual(await measuredSnapshot(page,true),before,'Presentation and selection preserve metadata and original RAW bytes');
    await page.evaluate(()=>App._flushSave());await page.reload();await ready(page);
    assert.deepEqual(await methodNames(page),expectedNames);
    assert.deepEqual(await measuredSnapshot(page,true),before,'Reload needs no saved naming migration');

    // Exercise the ordinary and virtual Method paths against the same stored
    // collision identifiers. Extra entries are temporary views of real RAW
    // channels and are removed before any persistence operation.
    await page.evaluate(()=>{
      const section=App.panels.get(App.activeSectionId).section;
      window.__methodExtraKeys=[];
      for(let n=100;n<305;n++) {
        const key='MSI_Foo_'+n;__methodExtraKeys.push(key);
        section.msiSeries[key]={...section.msiSeries.MSI_Foo_2};
      }
      section.msiSeries.MSI_Foo_304.diag={quantUnavailable:'Synthetic warning'};
      section.msiSeries.MSI_Foo_304.archiveProvenance={basis:'legacy-derived-csv'};
      _bumpMethodSeries();renderMethodTable();
    });
    // Let the new column layout and ResizeObserver row-height measurement
    // settle before scrolling. A synchronous keyboard-navigation helper call
    // immediately after inserting 205 rows can race that first layout pass.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const virtualState=()=>page.evaluate(()=>{
      const box=document.getElementById('method-body');
      return {active:_mv.active,total:_mv.keys.length,targetIndex:_mv.keys.indexOf('MSI_Foo_304'),
        rows:document.querySelectorAll('#method-rows tr[data-layer-key]').length,
        rowH:_mv.rowH,first:_mv.first,last:_mv.last,scrollTop:box.scrollTop,
        scrollHeight:box.scrollHeight,clientHeight:box.clientHeight,
        sectionId:_mv.sectionId,activeSectionId:App.activeSectionId,
        open:document.getElementById('method-panel').open,
        rowHeights:Array.from(document.querySelectorAll('#method-rows tr[data-layer-key]'),row=>row.getBoundingClientRect().height),
        visibleKeys:Array.from(document.querySelectorAll('#method-rows tr[data-layer-key]'),row=>row.dataset.layerKey)};
    });
    const virtualBefore=await virtualState();
    assert.ok(virtualBefore.active&&virtualBefore.total===208&&virtualBefore.targetIndex>=0,
      'The full 208-row collection must enter virtualization: '+JSON.stringify(virtualBefore));
    assert.ok(virtualBefore.rows<virtualBefore.total&&virtualBefore.open&&virtualBefore.clientHeight>0
      &&virtualBefore.scrollHeight>virtualBefore.clientHeight,
      'Virtual rows must be in a visible, scrollable Method panel: '+JSON.stringify(virtualBefore));
    assert.ok(Math.max(...virtualBefore.rowHeights)-Math.min(...virtualBefore.rowHeights)<=1,
      'The first virtual window must have a uniform row height: '+JSON.stringify(virtualBefore));
    // Use the scroll container's normal event path, as dragging its scrollbar
    // does, instead of forcing a private virtual render or shrinking the list.
    await page.locator('#method-body').evaluate(box=>{
      box.scrollTop=box.scrollHeight;box.dispatchEvent(new Event('scroll'));
    });
    try {
      await page.waitForFunction(()=>document.querySelector('#method-rows tr[data-layer-key="MSI_Foo_304"]'));
    } catch(error) {
      throw new Error('The final virtualized RAW row did not appear: '+JSON.stringify(await virtualState()),{cause:error});
    }
    assert.equal((await page.locator('#method-rows [data-compound-cell="MSI_Foo_304"] .method-compound-label').textContent()).trim(),'Foo (POS, 304)');
    const virtualAfter=await virtualState();
    assert.ok(Math.max(...virtualAfter.rowHeights)-Math.min(...virtualAfter.rowHeights)<=1
      &&Math.abs(virtualAfter.rowH-virtualBefore.rowH)<=1,
      'Long duplicate labels must keep the same virtual row height after scrolling: '+JSON.stringify({virtualBefore,virtualAfter}));
    assert.equal(await page.locator('#method-rows [data-compound-cell="MSI_Foo_304"] .method-compound-label').getAttribute('title'),
      'Foo (POS, 304)','An ellipsized label must retain its complete display name in the tooltip');
    const warnings=await page.locator('#method-rows [data-compound-cell="MSI_Foo_304"]').evaluate(cell=>{
      const rect=node=>{const box=node.getBoundingClientRect();return {left:box.left,right:box.right,
        top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
      const group=cell.querySelector('.method-compound-badges');
      const label=cell.querySelector('.method-compound-label'),qualifier=cell.querySelector('.method-compound-qualifier');
      return {cell:rect(cell),group:group?rect(group):null,label:label?rect(label):null,qualifier:qualifier?rect(qualifier):null,
        badges:['.diag-badge','.method-archive-badge'].map(selector=>{
          const badge=cell.querySelector(selector);
          return badge?{selector,...rect(badge),title:badge.getAttribute('title')}:null;
        })};
    });
    assert.ok(warnings.group&&warnings.group.width>0,'Measurement warnings must keep a visible badge group: '+JSON.stringify(warnings));
    assert.ok(warnings.qualifier&&warnings.qualifier.width>0&&warnings.label
      &&warnings.qualifier.left>=warnings.label.left-1&&warnings.qualifier.right<=warnings.label.right+1
      &&warnings.qualifier.left>=warnings.cell.left-1&&warnings.qualifier.right<=warnings.cell.right+1,
      'The collision qualifier must remain visible beside warning badges: '+JSON.stringify(warnings));
    for(const badge of warnings.badges) {
      assert.ok(badge&&badge.width>0&&badge.height>0,'Every warning badge must retain visible dimensions: '+JSON.stringify(warnings));
      for(const boundary of [warnings.cell,warnings.group]) {
        assert.ok(badge.left>=boundary.left-1&&badge.right<=boundary.right+1
          &&badge.top>=boundary.top-1&&badge.bottom<=boundary.bottom+1,
          'Duplicate labels cannot push a warning badge outside its visible cell/group: '+JSON.stringify(warnings));
      }
    }
    assert.match(warnings.badges[0].title,/^(?:定量未算出: |Quantification unavailable: )Synthetic warning$/,
      'The diagnostic tooltip must preserve the full reason even when its badge is compact');
    assert.ok(warnings.badges[1].title,'The legacy-source warning must retain its explanatory tooltip');
    await page.locator('#method-rows tr[data-layer-key="MSI_Foo_304"]').click();
    await page.waitForFunction(()=>App.focusCompoundKey==='MSI_Foo_304');
    assert.equal(await page.evaluate(async()=>{
      const panel=App.panels.get(App.activeSectionId);
      if(!await panel.ensureMsiLayerLoaded(App.focusCompoundKey))throw new Error('The virtualized RAW source did not load');
      return panel.section.msiSeries[App.focusCompoundKey].channel;
    }),1,
      'The last virtualized row must select its own source channel');
    await page.evaluate(async()=>{
      // Return to a real existing layer before deleting the temporary rows.
      focusCompoundEverywhere('MSI_Foo_2');
      for(const panel of App.panels.values())await panel.ensureMsiLayerLoaded('MSI_Foo_2');
      const section=App.panels.get(App.activeSectionId).section;
      for(const key of __methodExtraKeys)delete section.msiSeries[key];delete window.__methodExtraKeys;
      _bumpMethodSeries();renderMethodTable();
    });
    assert.deepEqual(await measuredSnapshot(page,true),before);

    // The real wizard must reserve duplicate names within one selected batch,
    // then recompute those reservations when a checkbox is changed.
    await page.evaluate(()=>{void Wizards.openRawWizard(App.panels.get(App.activeSectionId));});
    await page.locator('input[name="zip"]').setInputFiles({name:'extra.raw.zip',mimeType:'application/zip',
      buffer:await syntheticRawArchive({names:['Foo','Foo'],polarity:'+',scale:3})});
    await page.waitForFunction(()=>document.querySelectorAll('[data-raw-channel-label]').length===2
      &&!document.querySelector('[data-modal-ok]').disabled);
    const labels=page.locator('[data-raw-channel-label]');
    assert.deepEqual(await labels.allTextContents(),['Foo (POS, 3)','Foo (POS, 4)']);
    const renameWarnings=page.locator('[data-warn] span[data-i18n="同名データは「{0}」と表示します。"]');
    await page.evaluate(()=>AppI18n.setLocale('en',{persist:false}));
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-warn] span[data-i18n="同名データは「{0}」と表示します。"]'))
      .some(node=>node.textContent.startsWith('This same-name dataset')));
    assert.deepEqual(await renameWarnings.allTextContents(),[
      'This same-name dataset will be displayed as “Foo (POS, 3)”.',
      'This same-name dataset will be displayed as “Foo (POS, 4)”.',
    ],'An open wizard must translate its existing warnings while preserving planned identifiers');
    assert.deepEqual(await labels.allTextContents(),['Foo (POS, 3)','Foo (POS, 4)']);
    await page.evaluate(()=>AppI18n.setLocale('ja',{persist:false}));
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-warn] span[data-i18n="同名データは「{0}」と表示します。"]'))
      .some(node=>node.textContent.startsWith('同名データは「')));
    assert.deepEqual(await renameWarnings.allTextContents(),[
      '同名データは「Foo (POS, 3)」と表示します。','同名データは「Foo (POS, 4)」と表示します。',
    ]);
    await page.locator('[data-ch]').first().uncheck();
    assert.deepEqual(await labels.allTextContents(),['Foo','Foo (POS, 3)']);
    await page.locator('[data-ch]').first().check();
    assert.deepEqual(await labels.allTextContents(),['Foo (POS, 3)','Foo (POS, 4)']);
    await page.locator('[data-modal-ok]').click();
    await labels.first().waitFor({state:'detached'});
    await page.waitForFunction(()=>!!App.panels.get(App.activeSectionId).section.msiSeries.MSI_Foo_4);
    const added=await page.evaluate(()=>{
      const series=App.panels.get(App.activeSectionId).section.msiSeries;
      return ['MSI_Foo_3','MSI_Foo_4'].map(key=>({key,name:series[key].compoundMeta.name,
        base:series[key].compoundMeta.base,polarity:series[key].compoundMeta.polarity,channel:series[key].channel}));
    });
    assert.deepEqual(added,[{key:'MSI_Foo_3',name:'Foo',base:'Foo',polarity:'+',channel:0},
      {key:'MSI_Foo_4',name:'Foo',base:'Foo',polarity:'+',channel:1}]);
    assert.equal((await methodNames(page)).MSI_Foo_3,'Foo (POS, 3)');
    assert.equal((await methodNames(page)).MSI_Foo_4,'Foo (POS, 4)');
    const after=await measuredSnapshot(page,true);
    for(let index=0;index<before.length;index++) {
      assert.deepEqual(after[index].entries.filter(entry=>Object.hasOwn(expectedNames,entry.key)),before[index].entries,
        'Registering extra same-name RAW data leaves every previous original intact');
    }
    await context.close();

    // Published old definitions use the same labels for viewer/admin; none of
    // these display actions is allowed to write through the fixture share RPC.
    server.online=true;
    for(const role of ['viewer','admin']) {
      const shared=await browser.newContext({viewport:{width:1600,height:1000}});await restrict(shared);
      await shared.addInitScript(({slug,role})=>sessionStorage.setItem('desi:share:'+slug,
        JSON.stringify({slug,role,token:'synthetic-'+role,expiresAt:new Date(Date.now()+3600000).toISOString()})),
        {slug:data.doc.slug,role});
      const view=await shared.newPage();view.on('pageerror',error=>errors.push(error.message));
      await view.goto(server.origin+'/viewer/#share='+data.doc.slug);await ready(view,true);
      const savedBefore=await measuredSnapshot(view);await verifyPreview(view);
      assert.deepEqual(await methodNames(view),expectedNames);
      await view.reload();await ready(view,true);assert.deepEqual(await methodNames(view,true),expectedNames);
      assert.deepEqual(await measuredSnapshot(view),savedBefore);
      await shared.close();
    }
    assert.deepEqual(server.writes,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
    console.log('Method display names browser regression: PASS (real RAW, Method/Preview, selection, copy search, rename, language, reload, virtualization, wizard reservations/toggles, viewer/admin and unchanged originals)');
  } finally {await browser?.close();await server.close();}
}
main().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
