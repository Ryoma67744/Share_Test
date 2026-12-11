'use strict';
// Synthetic read-only cloud responses over an isolated local fixture origin.
// Only the cloud-base-dev-* IndexedDB namespace may be opened; no Supabase or research data.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),{createHash}=require('node:crypto');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const scripts=['project-archive.js','msi-ratio-model.js','cloud-migration-preview.js','cloud-integrity.js','cloud-document.js','cloud-scientific-restore.js','cloud-latest-candidate.js','cloud-base-store.js'].map(n=>'viewer/'+n);
const sources=new Map(scripts.map(n=>['/'+n,fs.readFileSync(path.join(root,n),'utf8')]));
const harness=`<!doctype html><meta charset="utf-8"><title>Latest cloud candidate fixture</title>${scripts.map(n=>'<script src="/'+n+'"></script>').join('')}<script>
const nativeOpen=IDBFactory.prototype.open;
IDBFactory.prototype.open=function(name,...rest){if(!/^cloud-base-dev-/.test(name))throw Error('unexpected database '+name);return nativeOpen.call(this,name,...rest);};
IDBFactory.prototype.deleteDatabase=()=>{throw Error('unexpected database deletion');};
window.bases=CloudBaseStore.create({dbName:'cloud-base-dev-browser',enableDevelopment:true});
window.setup=async()=>{
 const projectId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';
 const numerator={blobId:'msi',sourceFileId:'stable-source',kind:'parquet',colIdx:1,name:'A'},denominator={...numerator,colIdx:2,name:'B'};
 const binding={numerator:MsiRatioModel.makeInputRef(numerator,'MSI_A'),denominator:MsiRatioModel.makeInputRef(denominator,'MSI_B'),coordinateConfirmed:true};
 const source={id:'source-local',storageRevision:7,displayName:'Synthetic latest',meta:{msiRatios:{schemaVersion:1,definitions:[{id:'ratio',name:'A/B',revision:1,operation:'divide',calculationVersion:'msi-ratio-v1',numeratorPolicy:'nonnegative',invalidPolicy:'exclude',denominatorMin:0,bindings:{s:binding}}]},roiMedia:{items:[{id:'p',blobId:'photo'}]}},sections:[{id:'s',ordinal:1,meta:{alignment:{HE:{bySource:{x:{T_he_to_msi:[1,0,0,1,2,3]}}}}},images:{HE:{blobId:'he'}},msiSeries:{MSI_A:numerator,MSI_B:denominator},msiFiles:{f:{blobId:'msi'}}}],rois:[{sectionId:'s',colorKey:'roi',polyMsi:[[0,0],[1,0],[1,1]]}],memo:{freeNote:'Retain all scientific fields'}};
 const referenceBindings=[{label:'s/images/HE',blobId:'he'},{label:'s/msiSeries/MSI_A',blobId:'msi'},{label:'s/msiSeries/MSI_B',blobId:'msi'},{label:'s/msiFiles/f',blobId:'msi'},{label:'roiMedia/p',blobId:'photo'}];
 const originals={he:new Blob(['he']),msi:new Blob(['msi']),photo:new Blob(['photo'])};
 const manifest=await CloudIntegrity.buildManifest({projectId,requestId,references:referenceBindings,readBlob:async id=>({id,blob:originals[id]})});
 const saved=CloudDocument.serialize({project:source,projectId,manifest,referenceBindings,expectedStorageRevision:7});
 const byPath=new Map();for(const ref of referenceBindings)byPath.set(manifest.entries.find(e=>e.label===ref.label).path,originals[ref.blobId]);
 const remote={protocol:1,id:projectId,revision:2,display_name:saved.displayName,document:saved.document,asset_paths:saved.assetPaths,updated_at:'2026-12-10T00:00:00Z',masterPassword:'synthetic-remote-secret',privateDebug:'synthetic-response-metadata'};
 const session={protocol:1,bucket:'cloud-originals-v1',token:'a'.repeat(64),expires_at:new Date(Date.now()+600000).toISOString(),project_id:projectId,revision:2,privateDebug:'synthetic-session-metadata'};
 window.control={remote,session,source,manifest,byPath,reads:0,sessions:0,downloads:[],writes:0,mode:null};
 const forbidden=()=>{control.writes++;throw Error('unexpected write or real network');};
 window.fetch=forbidden;

 for(const method of ['setItem','removeItem','clear'])Storage.prototype[method]=forbidden;
 window.args={enableDevelopment:true,masterPassword:'synthetic-master-secret',projectId,candidateId:'detached-candidate',client:{
  getProject:async(pw,id)=>{
   if(pw!=='synthetic-master-secret'||id!==projectId)throw Error('wrong read scope');
   control.reads++;const observed=structuredClone(control.remote);
   if(control.mode==='same-revision-race'&&control.reads===2)observed.document.project.memo.freeNote='concurrent scientific change';
   if(control.mode==='revision-race'&&control.reads===2)observed.revision=3;
   return observed;
  },
  readSession:async(pw,id,revision)=>{
   if(pw!=='synthetic-master-secret'||id!==projectId||revision!==2)throw Error('wrong session scope');
   control.sessions++;return structuredClone(control.session);
  },
  download:async(id,lease,assetPath,options)=>{
   if(id!==projectId||lease.token!==control.session.token||lease.revision!==2)throw Error('wrong download scope');
   const blob=control.byPath.get(assetPath);if(!blob||options.expectedBytes!==blob.size)throw Error('wrong download manifest size');
   control.downloads.push(assetPath);
   if(control.mode==='corrupt')return new Blob(['x'.repeat(blob.size)]);
   return blob;
  },
  saveProject:forbidden,upload:forbidden,createProject:forbidden
 }};
 return {source:structuredClone(source),totalBytes:manifest.assets.reduce((n,a)=>n+a.bytes,0),assetCount:manifest.assets.length,entries:manifest.entries.length};
};
window.describe=async id=>{
 const r=await bases.read(id);if(!r)return null;
 return {...r,originals:await Promise.all(r.originals.map(async o=>({...o,blob:undefined,text:await o.blob.text(),bytes:o.blob.size,hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await o.blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('')})))};
};
window.expectedCapture=async snapshotId=>{
 const expectedSnapshot=Object.fromEntries(['protocol','id','revision','display_name','document','asset_paths','updated_at'].map(k=>[k,structuredClone(control.remote[k])]));
 return bases.captureExpected({...args,snapshotId,expectedSnapshot});
};
window.rawChange=async(id,change)=>{
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('cloud-base-dev-browser',9);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 try{await new Promise((resolve,reject)=>{const t=db.transaction('snapshots','readwrite'),s=t.objectStore('snapshots'),r=s.get(id);t.oncomplete=resolve;t.onabort=()=>reject(t.error);r.onsuccess=()=>{const row=r.result;if(change==='blob')row.originals[0].blob=new Blob(['x'.repeat(row.originals[0].blob.size)]);else row.unexpected='synthetic';s.put(row);};});}finally{db.close();}
};
window.selectionRows=async()=>{
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('cloud-base-dev-browser',9);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 try{return await new Promise((resolve,reject)=>{const t=db.transaction(['selectionHeads','selectionHistory'],'readonly'),h=t.objectStore('selectionHeads').getAll(),r=t.objectStore('selectionHistory').getAll();t.oncomplete=()=>resolve({heads:h.result,history:r.result});t.onabort=()=>reject(t.error);});}finally{db.close();}
};
window.historicalReplay=async input=>{
 let calls=0;const forbidden=()=>{calls++;throw Error('historical replay used network');};
 const result=await bases.select({...input,client:{getProject:forbidden,readSession:forbidden,download:forbidden},masterPassword:'synthetic-master-secret'});
 return {result,calls};
};
window.draftRows=async()=>{
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('cloud-base-dev-browser',9);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 try{return await new Promise((resolve,reject)=>{const t=db.transaction(['draftHeads','draftHistory'],'readonly'),h=t.objectStore('draftHeads').getAll(),r=t.objectStore('draftHistory').getAll();t.oncomplete=()=>resolve({heads:h.result,history:r.result});t.onabort=()=>reject(t.error);});}finally{db.close();}
};
window.draftBeginReplay=async input=>{
 let calls=0;const forbidden=()=>{calls++;throw Error('historical draft replay used network');};
 const result=await bases.beginDraft({...input,client:{getProject:forbidden,readSession:forbidden,download:forbidden},masterPassword:'synthetic-master-secret'});
 return {result,calls};
};
window.versionUpgradeFixture=async(snapshotId,blocked,oldVersion)=>{
 const open=(name,version,onUpgrade)=>new Promise((resolve,reject)=>{const r=indexedDB.open(name,version);r.onupgradeneeded=()=>onUpgrade?.(r.result);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const source=await open('cloud-base-dev-browser',9);let saved;
 try{saved=await new Promise((resolve,reject)=>{const t=source.transaction(['snapshots','selectionHeads','selectionHistory','draftHeads','draftHistory','saveReservations'],'readonly'),snapshots=t.objectStore('snapshots').getAll(),heads=t.objectStore('selectionHeads').getAll(),history=t.objectStore('selectionHistory').getAll(),draftHeads=t.objectStore('draftHeads').getAll(),draftHistory=t.objectStore('draftHistory').getAll(),reservations=t.objectStore('saveReservations').getAll();t.oncomplete=()=>resolve({snapshots:snapshots.result,heads:heads.result,history:history.result,draftHeads:draftHeads.result,draftHistory:draftHistory.result,reservations:reservations.result});t.onabort=()=>reject(t.error);});}finally{source.close();}
 const name='cloud-base-dev-upgrade-v'+oldVersion+(blocked?'-blocked':'-closed')+(saved.reservations.length?'-reserved':'');
 const old=await open(name,oldVersion,db=>{
  db.createObjectStore('snapshots',{keyPath:'id'});
  if(oldVersion>=8)db.createObjectStore('requestHeads',{keyPath:'projectId'});
  if(oldVersion>=2){db.createObjectStore('selectionHeads',{keyPath:'projectId'});const h=db.createObjectStore('selectionHistory',{keyPath:'id'});h.createIndex('byProject','projectId');h.createIndex('byProjectGeneration',['projectId','generation'],{unique:true});}
  if(oldVersion>=7){const t=db.createObjectStore('reservationTerminations',{keyPath:'id'});t.createIndex('byProject','projectId',{unique:oldVersion<8});}
  if(oldVersion>=6){const c=db.createObjectStore('resultClosures',{keyPath:'id'});c.createIndex('byProject','projectId',{unique:oldVersion<8});}
  if(oldVersion>=5){const a=db.createObjectStore('resultAdoptions',{keyPath:'id'});a.createIndex('byProject','projectId',{unique:oldVersion<8});}
  if(oldVersion>=4){const r=db.createObjectStore('saveReservations',{keyPath:'id'});r.createIndex('byProject','projectId',{unique:oldVersion<8});r.createIndex('byDraft','draftId',{unique:true});}
  if(oldVersion>=3){const d=db.createObjectStore('draftHeads',{keyPath:'projectId'});d.createIndex('byDraft','draftId',{unique:true});const h=db.createObjectStore('draftHistory',{keyPath:'id'});h.createIndex('byProject','projectId');h.createIndex('byDraftGeneration',['draftId','generation'],{unique:true});h.createIndex('byProjectGeneration',['projectId','generation'],{unique:true});}
 });
 await new Promise((resolve,reject)=>{const names=oldVersion>=4?['snapshots','selectionHeads','selectionHistory','draftHeads','draftHistory','saveReservations']:oldVersion>=3?['snapshots','selectionHeads','selectionHistory','draftHeads','draftHistory']:oldVersion>=2?['snapshots','selectionHeads','selectionHistory']:['snapshots'],t=old.transaction(oldVersion>=8?[...names,'requestHeads']:names,'readwrite');if(oldVersion>=8)for(const r of saved.reservations)t.objectStore('requestHeads').add({projectId:r.projectId,requestId:r.id,selectionGeneration:r.draft.baseSelection.generation});for(const row of saved.snapshots)t.objectStore('snapshots').add(row);if(oldVersion>=2){for(const row of saved.heads)t.objectStore('selectionHeads').add(row);for(const row of saved.history)t.objectStore('selectionHistory').add(row);}if(oldVersion>=3){for(const row of saved.draftHeads)t.objectStore('draftHeads').add(row);for(const row of saved.draftHistory)t.objectStore('draftHistory').add(row);}if(oldVersion>=4){for(const row of saved.reservations)t.objectStore('saveReservations').add(row);}t.oncomplete=resolve;t.onabort=()=>reject(t.error);});
 let changes=0;old.onversionchange=()=>{changes++;if(!blocked)old.close();};
 const upgraded=CloudBaseStore.create({dbName:name,enableDevelopment:true});let blockedError=null;
 if(blocked){try{await upgraded.read(snapshotId);blockedError='unexpected';}catch(e){blockedError=e.code||e.message;}finally{old.close();}}
 const observed=await upgraded.read(snapshotId),projectId=saved.heads[0].projectId;
 const selection=oldVersion>=2?await upgraded.readSelection(projectId):null,draft=await upgraded.readDraft(projectId),reservation=await upgraded.readSaveReservation(projectId);
 const db=await open(name,9);const version=db.version,stores=[...db.objectStoreNames].sort();db.close();
 let oldError;try{const stale=await open(name,oldVersion);stale.close();oldError='unexpected';}catch(e){oldError=e.name;}
 return {blockedError,changes,version,stores,oldError,selection,draft,reservation,snapshotId:observed.snapshotId,project:observed.project,originals:await Promise.all(observed.originals.map(async o=>await o.blob.text()))};
};
window.reservationReplay=async input=>{
 let calls=0;const forbidden=()=>{calls++;throw Error('reservation replay used network');};
 const result=await bases.reserveDraftSave({...input,client:{getProject:forbidden,readSession:forbidden,download:forbidden},masterPassword:'synthetic-master-secret'});
 return {result,calls};
};
window.reservationRows=async()=>{
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('cloud-base-dev-browser',9);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 try{return await new Promise((resolve,reject)=>{const t=db.transaction('saveReservations','readonly'),r=t.objectStore('saveReservations').getAll();t.oncomplete=()=>resolve(r.result);t.onabort=()=>reject(t.error);});}finally{db.close();}
};
window.ready=true;
</script>`;
async function main(){
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://fixture');
  if(sources.has(url.pathname)){res.setHeader('Content-Type','text/javascript');res.end(sources.get(url.pathname));}
  else if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(harness);}
  else{res.statusCode=404;res.end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({headless:true,channel:'chromium',executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  const context=await browser.newContext(),a=await context.newPage(),b=await context.newPage(),errors=[],external=[];
  for(const page of [a,b]){page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(!request.url().startsWith(origin+'/'))external.push(request.url());});await page.goto(origin);await page.waitForFunction(()=>window.ready);}
  const source=await a.evaluate(()=>setup());await b.evaluate(()=>setup());
  const id='44444444-4444-4444-8444-444444444444',second='55555555-5555-4555-8555-555555555555';
  const captures=await Promise.all([a,b].map(page=>page.evaluate(async snapshotId=>{try{const r=await bases.capture({...args,snapshotId});return {snapshotId:r.snapshotId};}catch(e){return {error:e.code||e.message};}},id)));
  assert.equal(captures.filter(r=>r.snapshotId===id).length,1);assert.equal(captures.find(r=>r.error).error,'CLOUD_BASE_EXISTS');
  const before=await a.evaluate(id=>describe(id),id);
  assert.equal(before.state,'stored-cloud-base');assert.equal(before.cacheState,'revalidation-required');assert.equal(before.observedRevision,2);assert.equal(before.assetCount,3);assert.equal(before.totalBytes,10);
  assert.deepEqual(before.project.rois,source.source.rois);assert.deepEqual(before.project.meta.msiRatios,source.source.meta.msiRatios);assert.deepEqual(before.project.sections[0].meta.alignment,source.source.sections[0].meta.alignment);
  assert.deepEqual(before.originals.map(o=>o.text).sort(),['he','msi','photo']);
  for(const o of before.originals){assert.equal(o.bytes,Buffer.byteLength(o.text));assert.equal(o.hash,createHash('sha256').update(o.text).digest('hex'));}
  const msi=before.originals.find(o=>o.text==='msi');assert.equal(before.project.sections[0].msiSeries.MSI_A.blobId,msi.id);assert.equal(before.project.sections[0].msiSeries.MSI_B.blobId,msi.id);
  for(const secret of ['synthetic-master-secret','synthetic-remote-secret','synthetic-response-metadata','synthetic-session-metadata','a'.repeat(64)])assert.ok(!JSON.stringify(before).includes(secret));
  assert.equal(await a.evaluate(()=>control.writes),0);assert.equal(await b.evaluate(()=>control.writes),0);
  // Two tabs may recover the same exact snapshot; neither rewrites its originals.
  const exactId='abababab-abab-4bab-8bab-abababababab';
  const exact=await Promise.all([a,b].map(page=>page.evaluate(snapshotId=>expectedCapture(snapshotId),exactId)));
  assert.deepEqual(exact[0],exact[1]);assert.equal(exact[0].state,'stored-expected-cloud-base');assert.equal(exact[0].cacheState,'revalidation-required');
  const exactBefore=await a.evaluate(snapshotId=>describe(snapshotId),exactId);
  await a.reload();await a.waitForFunction(()=>window.ready);await a.evaluate(()=>setup());
  assert.deepEqual(await a.evaluate(snapshotId=>expectedCapture(snapshotId),exactId),exact[0],'reload recovers original snapshot with fresh verification');
  await a.evaluate(()=>{control.remote.revision=3;});
  assert.equal(await a.evaluate(async snapshotId=>{try{await expectedCapture(snapshotId);return 'unexpected';}catch(e){return e.code;}},exactId),'CLOUD_BASE_EXPECTED_MISMATCH');
  assert.deepEqual(await a.evaluate(snapshotId=>describe(snapshotId),exactId),exactBefore);
  await a.evaluate(()=>setup());await a.evaluate(()=>{control.mode='corrupt';});
  assert.equal(await a.evaluate(async snapshotId=>{try{await expectedCapture(snapshotId);return 'unexpected';}catch(e){return e.code;}},exactId),'CLOUD_ORIGINAL_MISMATCH');
  assert.deepEqual(await a.evaluate(snapshotId=>describe(snapshotId),exactId),exactBefore);
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await a.evaluate(id=>describe(id),id),before,'no transport or credentials available after reload');
  await a.evaluate(()=>setup());
  const proof=await a.evaluate(snapshotId=>bases.revalidate({...args,snapshotId}),id);
  assert.equal(proof.state,'cloud-base-revalidated');assert.equal(proof.cacheState,'revalidation-required');assert.equal(proof.observedRevision,2);
  assert.deepEqual(await a.evaluate(id=>describe(id),id),before);
  // A second tab observes a newer revision; the stored base is retained.
  await b.evaluate(()=>{control.remote.revision=3;});
  const advanced=await b.evaluate(async snapshotId=>{try{await bases.revalidate({...args,snapshotId});return 'unexpected';}catch(e){return e.code;}},id);
  assert.equal(advanced,'CLOUD_BASE_REMOTE_CHANGED');assert.deepEqual(await b.evaluate(id=>describe(id),id),before);
  await a.evaluate(()=>{control.mode='corrupt';});
  const badRemote=await a.evaluate(async snapshotId=>{try{await bases.revalidate({...args,snapshotId});return 'unexpected';}catch(e){return e.code;}},id);
  assert.equal(badRemote,'CLOUD_ORIGINAL_MISMATCH');assert.deepEqual(await a.evaluate(id=>describe(id),id),before);
  await a.evaluate(()=>setup());
  // Caller changes a detached copy; immutable stored scientific data survives.
  await a.evaluate(async id=>{const r=await bases.read(id);r.project.memo.freeNote='caller edit';r.originals[0].blob=new Blob(['caller edit']);},id);
  assert.deepEqual(await a.evaluate(id=>describe(id),id),before);
  await a.evaluate(()=>setup());
  const lost=await a.evaluate(async snapshotId=>{try{await bases.capture({...args,snapshotId});throw Error('synthetic response lost');}catch(e){return e.message;}},second);
  assert.equal(lost,'synthetic response lost');
  await a.reload();await a.waitForFunction(()=>window.ready);
  const recovered=await a.evaluate(id=>describe(id),second);assert.equal(recovered.snapshotId,second);assert.equal(recovered.cacheState,'revalidation-required');
  assert.deepEqual(await a.evaluate(id=>describe(id),id),before,'older immutable snapshot is not replaced');
  await a.evaluate(()=>setup());
  const replay=await a.evaluate(async snapshotId=>{try{await bases.capture({...args,snapshotId});return 'unexpected';}catch(e){return e.code;}},second);assert.equal(replay,'CLOUD_BASE_EXISTS');
  // Selection is historical: two tabs can advance a known generation only once.
  const projectId='11111111-1111-4111-8111-111111111111';
  const selectA='66666666-6666-4666-8666-666666666666',selectB='77777777-7777-4777-8777-777777777777',selectNext='88888888-8888-4888-8888-888888888888',selectStale='99999999-9999-4999-8999-999999999999';
  assert.equal(await a.evaluate(projectId=>bases.readSelection(projectId),projectId),null);
  await b.evaluate(()=>setup());
  const competing=await Promise.all([[a,selectA],[b,selectB]].map(([page,selectionId])=>page.evaluate(async input=>{try{return {result:await bases.select({...args,...input})};}catch(e){return {error:e.code||e.message};}},{projectId,snapshotId:id,selectionId,expectedSelection:null})));
  assert.equal(competing.filter(r=>r.result).length,1);assert.equal(competing.find(r=>r.error).error,'CLOUD_BASE_SELECTION_STALE');
  const first=competing.find(r=>r.result).result;
  assert.equal(first.state,'recorded-cloud-base-selection');assert.equal(first.cacheState,'revalidation-required');assert.equal(first.selection.generation,1);assert.equal(first.selection.snapshotId,id);
  assert.equal(first.selection.previousSelectionId,null);assert.equal(first.selection.previousSelectionSha256,null);
  assert.deepEqual(await b.evaluate(projectId=>bases.readSelection(projectId),projectId),first);
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await a.evaluate(projectId=>bases.readSelection(projectId),projectId),first,'reload reads historical selection without transport');
  const firstInput={projectId,snapshotId:id,selectionId:first.selection.id,expectedSelection:null};
  const firstReplay=await a.evaluate(input=>historicalReplay(input),firstInput);assert.equal(firstReplay.calls,0);assert.deepEqual(firstReplay.result,first);
  await a.evaluate(()=>setup());
  const nextInput={projectId,snapshotId:second,selectionId:selectNext,expectedSelection:first.selection};
  const lostSelection=await a.evaluate(async input=>{try{await bases.select({...args,...input});throw Error('synthetic selection response lost');}catch(e){return e.message;}},nextInput);
  assert.equal(lostSelection,'synthetic selection response lost');
  await a.reload();await a.waitForFunction(()=>window.ready);
  const next=await a.evaluate(projectId=>bases.readSelection(projectId),projectId);
  assert.equal(next.selection.generation,2);assert.equal(next.selection.id,selectNext);assert.equal(next.selection.snapshotId,second);assert.equal(next.selection.previousSelectionId,first.selection.id);assert.match(next.selection.previousSelectionSha256,/^[a-f0-9]{64}$/);
  const nextReplay=await a.evaluate(input=>historicalReplay(input),nextInput);assert.equal(nextReplay.calls,0);assert.deepEqual(nextReplay.result,next,'response-loss retry retains first selectedAt');
  const oldReplay=await a.evaluate(input=>historicalReplay(input),firstInput);assert.equal(oldReplay.calls,0);assert.deepEqual(oldReplay.result,first);
  assert.deepEqual(await a.evaluate(projectId=>bases.readSelection(projectId),projectId),next,'historical replay never rolls current head back');
  const reuse=await a.evaluate(async input=>{try{await historicalReplay(input);return 'unexpected';}catch(e){return e.code||e.message;}},{...firstInput,snapshotId:second});assert.equal(reuse,'CLOUD_BASE_SELECTION_REPLAY');
  await a.evaluate(()=>setup());
  const stale=await a.evaluate(async input=>{try{await bases.select({...args,...input});return 'unexpected';}catch(e){return e.code||e.message;}},{projectId,snapshotId:id,selectionId:selectStale,expectedSelection:first.selection});assert.equal(stale,'CLOUD_BASE_SELECTION_STALE');
  await a.evaluate(()=>{control.remote.revision=3;});
  const remoteChanged=await a.evaluate(async input=>{try{await bases.select({...args,...input});return 'unexpected';}catch(e){return e.code||e.message;}},{projectId,snapshotId:id,selectionId:selectStale,expectedSelection:next.selection});assert.equal(remoteChanged,'CLOUD_BASE_REMOTE_CHANGED');
  assert.deepEqual(await a.evaluate(projectId=>bases.readSelection(projectId),projectId),next);
  const retained=await a.evaluate(()=>selectionRows());assert.equal(retained.heads.length,1);assert.equal(retained.history.length,2);assert.deepEqual(retained.heads[0],next.selection);
  for(const secret of ['synthetic-master-secret','synthetic-remote-secret','synthetic-session-metadata','a'.repeat(64)])assert.ok(!JSON.stringify(retained).includes(secret));
  assert.deepEqual(await a.evaluate(id=>describe(id),id),before,'selection history preserves earlier originals and science');
  assert.deepEqual(await a.evaluate(id=>describe(id),second),recovered);
  for(const oldVersion of [1,2,4,5,6,7,8])for(const blocked of [false,true]){
   const upgrade=await a.evaluate(({id,blocked,oldVersion})=>versionUpgradeFixture(id,blocked,oldVersion),{id,blocked,oldVersion});
   assert.equal(upgrade.version,9);assert.deepEqual(upgrade.stores,['draftHeads','draftHistory','requestHeads','reservationTerminations','resultAdoptions','resultClosures','saveReservations','selectionHeads','selectionHistory','snapshots']);assert.ok(upgrade.changes>=1);assert.equal(upgrade.oldError,'VersionError');assert.equal(upgrade.blockedError,blocked?'CLOUD_BASE_BLOCKED':null);
   assert.equal(upgrade.snapshotId,id);assert.deepEqual(upgrade.project,before.project);assert.deepEqual(upgrade.originals.sort(),['he','msi','photo']);assert.equal(upgrade.draft,null);assert.equal(upgrade.reservation,null);
   assert.deepEqual(upgrade.selection,oldVersion>=2?next:null,'selection history survives v8 upgrade');
  }
  // A fresh base is required to begin a draft; historical selection alone is insufficient.
  const draftA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',draftB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const ownerA='cccccccc-cccc-4ccc-8ccc-cccccccccccc',ownerB='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const commands=Array.from({length:12},(_,i)=>(60+i).toString().repeat(4)+'-eeee-4eee-8eee-eeeeeeeeeeee');
  assert.equal(await a.evaluate(projectId=>bases.readDraft(projectId),projectId),null);
  await a.evaluate(()=>setup());await b.evaluate(()=>setup());
  await a.evaluate(()=>{control.remote.revision=3;});
  const staleBase=await a.evaluate(async input=>{try{await bases.beginDraft({...args,...input});return 'unexpected';}catch(e){return e.code||e.message;}},{projectId,draftId:draftA,ownerId:ownerA,commandId:commands[0],expectedSelection:next.selection});
  assert.equal(staleBase,'CLOUD_BASE_REMOTE_CHANGED');assert.equal(await a.evaluate(projectId=>bases.readDraft(projectId),projectId),null);
  await a.evaluate(()=>setup());
  const begins=[[a,draftA,ownerA,commands[0]],[b,draftB,ownerB,commands[1]]];
  const begun=await Promise.all(begins.map(([page,draftId,ownerId,commandId])=>page.evaluate(async input=>{try{return {result:await bases.beginDraft({...args,...input})};}catch(e){return {error:e.code||e.message};}},{projectId,draftId,ownerId,commandId,expectedSelection:next.selection})));
  assert.equal(begun.filter(r=>r.result).length,1);assert.equal(begun.find(r=>r.error).error,'CLOUD_DRAFT_BUSY');
  const initialDraft=begun.find(r=>r.result).result,ownerId=initialDraft.draft.ownerId;
  assert.equal(initialDraft.state,'stored-working-draft');assert.equal(initialDraft.cacheState,'revalidation-required');assert.equal(initialDraft.draft.generation,1);assert.equal(initialDraft.draft.previousCommandId,null);assert.equal(initialDraft.draft.previousDraftSha256,null);
  assert.deepEqual(initialDraft.draft.baseSelection,next.selection);assert.equal(initialDraft.project.id,initialDraft.draft.draftId);assert.equal(Object.hasOwn(initialDraft.project,'storageRevision'),false);
  assert.deepEqual(initialDraft.project.rois,recovered.project.rois);assert.deepEqual(initialDraft.project.meta.msiRatios,recovered.project.meta.msiRatios);assert.deepEqual(initialDraft.project.sections[0].meta.alignment,recovered.project.sections[0].meta.alignment);
  const beginInput={projectId,draftId:initialDraft.draft.draftId,ownerId,commandId:initialDraft.draft.id,expectedSelection:next.selection};
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await a.evaluate(projectId=>bases.readDraft(projectId),projectId),initialDraft);
  const beginRetry=await a.evaluate(input=>draftBeginReplay(input),beginInput);assert.equal(beginRetry.calls,0);assert.deepEqual(beginRetry.result,initialDraft);
  // Two cooperative clients sharing an owner still need exact generation CAS.
  const docA=structuredClone(initialDraft.draft.document),docB=structuredClone(initialDraft.draft.document);
  docA.project.memo.freeNote='draft A edit';docB.project.memo.freeNote='draft B edit';
  const editInputs=[{projectId,ownerId,commandId:commands[2],expectedDraft:initialDraft.draft,document:docA},{projectId,ownerId,commandId:commands[3],expectedDraft:initialDraft.draft,document:docB}];
  const edits=await Promise.all([a,b].map((page,i)=>page.evaluate(async input=>{try{return {result:await bases.updateDraft(input)};}catch(e){return {error:e.code||e.message};}},editInputs[i])));
  assert.equal(edits.filter(r=>r.result).length,1);assert.equal(edits.find(r=>r.error).error,'CLOUD_DRAFT_STALE');
  const editIndex=edits.findIndex(r=>r.result),edited=edits[editIndex].result,editInput=editInputs[editIndex];
  assert.equal(edited.draft.generation,2);assert.equal(edited.draft.previousCommandId,initialDraft.draft.id);assert.equal(edited.draft.createdAt,initialDraft.draft.createdAt);assert.match(edited.draft.previousDraftSha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(await b.evaluate(projectId=>bases.readDraft(projectId),projectId),edited);
  const thirdDocument=structuredClone(edited.draft.document);thirdDocument.project.memo.freeNote='retained after lost response';thirdDocument.project.rois[0].polyMsi[1]=[2,0];thirdDocument.project.meta.msiRatios.definitions[0].denominatorMin=0.01;thirdDocument.project.sections[0].meta.alignment.HE.bySource.x.T_he_to_msi[4]=5;
  const thirdInput={projectId,ownerId,commandId:commands[4],expectedDraft:edited.draft,document:thirdDocument};
  const lostDraft=await a.evaluate(async input=>{try{await bases.updateDraft(input);throw Error('synthetic draft response lost');}catch(e){return e.message;}},thirdInput);assert.equal(lostDraft,'synthetic draft response lost');
  await a.reload();await a.waitForFunction(()=>window.ready);
  const third=await a.evaluate(projectId=>bases.readDraft(projectId),projectId);
  assert.equal(third.draft.generation,3);assert.deepEqual(third.draft.document,thirdDocument);assert.deepEqual(third.project.rois,thirdDocument.project.rois);assert.deepEqual(third.project.meta.msiRatios,thirdDocument.project.meta.msiRatios);assert.deepEqual(third.project.sections[0].meta.alignment,thirdDocument.project.sections[0].meta.alignment);
  assert.deepEqual(await a.evaluate(input=>bases.updateDraft(input),thirdInput),third,'exact response-loss retry keeps original update timestamp');
  assert.deepEqual(await a.evaluate(input=>bases.updateDraft(input),editInput),edited,'historical edit retry returns its original generation');
  const oldBegin=await a.evaluate(input=>draftBeginReplay(input),beginInput);assert.equal(oldBegin.calls,0);assert.deepEqual(oldBegin.result,initialDraft);
  assert.deepEqual(await a.evaluate(projectId=>bases.readDraft(projectId),projectId),third,'historical draft commands never rewind current draft');
  const staleEdit=await a.evaluate(async input=>{try{await bases.updateDraft(input);return 'unexpected';}catch(e){return e.code||e.message;}},{...editInput,commandId:commands[5]});assert.equal(staleEdit,'CLOUD_DRAFT_STALE');
  const otherOwner=ownerId===ownerA?ownerB:ownerA;
  const ownership=await a.evaluate(async input=>{try{await bases.updateDraft(input);return 'unexpected';}catch(e){return e.code||e.message;}},{...thirdInput,commandId:commands[5],ownerId:otherOwner,expectedDraft:third.draft});assert.equal(ownership,'CLOUD_DRAFT_BUSY');
  const reused=await a.evaluate(async input=>{try{await bases.updateDraft(input);return 'unexpected';}catch(e){return e.code||e.message;}},{...editInput,document:thirdDocument});assert.equal(reused,'CLOUD_DRAFT_REPLAY');
  // Scientific edits may not rebind originals or remove their layer contracts.
  const changedManifest=structuredClone(thirdDocument);changedManifest.originalManifest.requestId='ffffffff-ffff-4fff-8fff-ffffffffffff';
  const badAlignment=structuredClone(thirdDocument);badAlignment.project.sections[0].meta.alignment={bySource:{x:{T_he_to_msi:[1,0,0,1,0,0]}}};
  for(const [document,code] of [[changedManifest,'CLOUD_DRAFT_BASE'],[badAlignment,'CLOUD_SCIENCE_ALIGNMENT_INVALID']]){
   const refused=await a.evaluate(async input=>{try{await bases.updateDraft(input);return 'unexpected';}catch(e){return e.code||e.message;}},{projectId,ownerId,commandId:commands[5],expectedDraft:third.draft,document});assert.equal(refused,code);assert.deepEqual(await a.evaluate(projectId=>bases.readDraft(projectId),projectId),third);
  }
  await a.evaluate(()=>setup());
  const selectWhileDraft=await a.evaluate(async input=>{try{await bases.select({...args,...input});return 'unexpected';}catch(e){return e.code||e.message;}},{projectId,snapshotId:id,selectionId:selectStale,expectedSelection:next.selection});assert.equal(selectWhileDraft,'CLOUD_DRAFT_BUSY');
  assert.deepEqual(await a.evaluate(input=>historicalReplay(input),nextInput),{result:next,calls:0},'historical selection replay does not replace active draft base');
  assert.deepEqual(await a.evaluate(projectId=>bases.readSelection(projectId),projectId),next);assert.deepEqual(await a.evaluate(id=>describe(id),id),before);assert.deepEqual(await a.evaluate(id=>describe(id),second),recovered);
  const draftStored=await a.evaluate(()=>draftRows());assert.equal(draftStored.heads.length,1);assert.equal(draftStored.history.length,3);assert.deepEqual(draftStored.heads[0],third.draft);
  for(const secret of ['synthetic-master-secret','synthetic-remote-secret','synthetic-session-metadata','a'.repeat(64)])assert.ok(!JSON.stringify(draftStored).includes(secret));
  assert.equal(await a.evaluate(()=>control.writes),0);assert.equal(await b.evaluate(()=>control.writes),0);

  // Additive v3 upgrade preserves existing working drafts as well as original snapshots.
  for(const blocked of [false,true]){
   const upgrade=await a.evaluate(({id,blocked})=>versionUpgradeFixture(id,blocked,3),{id,blocked});
   assert.equal(upgrade.version,9);assert.deepEqual(upgrade.stores,['draftHeads','draftHistory','requestHeads','reservationTerminations','resultAdoptions','resultClosures','saveReservations','selectionHeads','selectionHistory','snapshots']);assert.ok(upgrade.changes>=1);assert.equal(upgrade.oldError,'VersionError');assert.equal(upgrade.blockedError,blocked?'CLOUD_BASE_BLOCKED':null);
   assert.deepEqual(upgrade.selection,next);assert.deepEqual(upgrade.draft,third);assert.equal(upgrade.reservation,null);assert.deepEqual(upgrade.project,before.project);assert.deepEqual(upgrade.originals.sort(),['he','msi','photo']);
  }
  const saveIds=['abababab-abab-4aba-8aba-abababababab','bcbcbcbc-bcbc-4bcb-8bcb-bcbcbcbcbcbc','cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd'];
  assert.equal(await a.evaluate(projectId=>bases.readSaveReservation(projectId),projectId),null);
  // Pause the fresh remote read; another tab advances the draft before reservation CAS.
  await a.evaluate(input=>{
   const getProject=args.client.getProject;let first=true;
   window.reserveGateReached=false;window.reserveGate=new Promise(resolve=>{window.releaseReserveGate=resolve;});
   const client={...args.client,getProject:async(...params)=>{if(first){first=false;window.reserveGateReached=true;await window.reserveGate;}return getProject(...params);}};
   window.racingReservation=bases.reserveDraftSave({...args,...input,client}).then(result=>({result}),e=>({error:e.code||e.message}));
  },{projectId,ownerId,requestId:saveIds[0],expectedDraft:third.draft});
  await a.waitForFunction(()=>window.reserveGateReached);
  const fourthDocument=structuredClone(thirdDocument);fourthDocument.project.memo.freeNote='edit wins before save reservation';
  const fourthInput={projectId,ownerId,commandId:commands[5],expectedDraft:third.draft,document:fourthDocument};
  const fourth=await b.evaluate(input=>bases.updateDraft(input),fourthInput);
  await a.evaluate(()=>releaseReserveGate());
  const draftWon=await a.evaluate(()=>racingReservation);assert.equal(draftWon.error,'CLOUD_DRAFT_STALE');assert.equal(await a.evaluate(projectId=>bases.readSaveReservation(projectId),projectId),null);
  assert.equal(fourth.draft.generation,4);assert.deepEqual(await a.evaluate(projectId=>bases.readDraft(projectId),projectId),fourth);
  // Cancellation and a synthetic quota error cannot leave a claim or alter the draft.
  const cancelled=await a.evaluate(async input=>{const controller=new AbortController();controller.abort();try{await bases.reserveDraftSave({...args,...input,signal:controller.signal});return 'unexpected';}catch(e){return e.code||e.message;}},{projectId,ownerId,requestId:saveIds[0],expectedDraft:fourth.draft});assert.equal(cancelled,'CLOUD_BASE_CANCELLED');
  const quota=await a.evaluate(async input=>{
   const original=IDBObjectStore.prototype.add;let attempts=0;
   IDBObjectStore.prototype.add=function(...params){if(this.name==='saveReservations'){attempts++;throw new DOMException('synthetic quota','QuotaExceededError');}return original.apply(this,params);};
   try{await bases.reserveDraftSave({...args,...input});return {error:'unexpected',attempts};}catch(e){return {error:e.name,attempts};}finally{IDBObjectStore.prototype.add=original;}
  },{projectId,ownerId,requestId:saveIds[0],expectedDraft:fourth.draft});
  assert.equal(quota.error,'QuotaExceededError');assert.equal(quota.attempts,1);assert.deepEqual(await a.evaluate(()=>reservationRows()),[]);assert.deepEqual(await a.evaluate(projectId=>bases.readDraft(projectId),projectId),fourth);
  // Failure while writing the new request reference rolls back the already
  // queued reservation add in the same transaction.
  const headQuota=await a.evaluate(async input=>{
   const add=IDBObjectStore.prototype.add;let reservations=0,heads=0;
   IDBObjectStore.prototype.add=function(...params){if(this.name==='saveReservations')reservations++;if(this.name==='requestHeads'){heads++;throw new DOMException('synthetic pointer quota','QuotaExceededError');}return add.apply(this,params);};
   try{await bases.reserveDraftSave({...args,...input});return {error:'unexpected'};}catch(e){return {error:e.name,reservations,heads};}finally{IDBObjectStore.prototype.add=add;}
  },{projectId,ownerId,requestId:saveIds[0],expectedDraft:fourth.draft});
  assert.deepEqual(headQuota,{error:'QuotaExceededError',reservations:1,heads:1});assert.deepEqual(await a.evaluate(()=>reservationRows()),[]);assert.deepEqual(await a.evaluate(projectId=>bases.readDraft(projectId),projectId),fourth);
  // Two tabs race distinct request IDs. The winner's response is discarded after commit.
  await b.evaluate(()=>setup());
  const reserveInputs=saveIds.slice(0,2).map(requestId=>({projectId,ownerId,requestId,expectedDraft:fourth.draft}));
  const reserved=await Promise.all([a,b].map((page,i)=>page.evaluate(async input=>{
   try{await bases.reserveDraftSave({...args,...input});throw Error('synthetic reservation response lost');}catch(e){return {requestId:input.requestId,error:e.code||e.message};}
  },reserveInputs[i])));
  assert.equal(reserved.filter(r=>r.error==='synthetic reservation response lost').length,1);assert.equal(reserved.find(r=>r.error!=='synthetic reservation response lost').error,'CLOUD_DRAFT_RESERVED');
  const reservationInput=reserveInputs.find(input=>input.requestId===reserved.find(r=>r.error==='synthetic reservation response lost').requestId);
  await a.reload();await a.waitForFunction(()=>window.ready);
  const savedReservation=await a.evaluate(projectId=>bases.readSaveReservation(projectId),projectId);
  assert.equal(savedReservation.state,'reserved-draft-save');assert.equal(savedReservation.cacheState,'revalidation-required');
  const reservation=savedReservation.reservation;assert.equal(reservation.id,reservationInput.requestId);assert.equal(reservation.state,'reserved');assert.deepEqual(reservation.draft,fourth.draft);assert.equal(reservation.draftId,fourth.draft.draftId);assert.equal(reservation.projectId,projectId);assert.match(reservation.draftSha256,/^[a-f0-9]{64}$/);assert.match(reservation.payloadSha256,/^[a-f0-9]{64}$/);
  const payload=reservation.payload,expectedDocument=structuredClone(fourth.draft.document);expectedDocument.originalManifest.requestId=reservation.id;
  assert.deepEqual(Object.keys(payload).sort(),['assetPaths','displayName','document','expectedRevision','projectId','requestId']);assert.equal(payload.projectId,projectId);assert.equal(payload.requestId,reservation.id);assert.equal(payload.expectedRevision,next.selection.observedRevision);assert.equal(payload.displayName,fourth.draft.document.project.displayName.trim());assert.deepEqual(payload.document,expectedDocument);assert.deepEqual(payload.assetPaths,fourth.draft.document.originalManifest.assets.map(asset=>asset.path));
  assert.deepEqual(payload.document.originalManifest.assets,fourth.draft.document.originalManifest.assets);assert.deepEqual(payload.document.originalManifest.entries,fourth.draft.document.originalManifest.entries);assert.deepEqual(payload.document.project,fourth.draft.document.project);
  const reservationRetry=await a.evaluate(input=>reservationReplay(input),reservationInput);assert.equal(reservationRetry.calls,0);assert.deepEqual(reservationRetry.result,savedReservation,'offline response-loss retry keeps exact frozen payload and first creation time');
  assert.deepEqual(await b.evaluate(projectId=>bases.readSaveReservation(projectId),projectId),savedReservation);
  const changedExpected=structuredClone(fourth.draft);changedExpected.document.project.memo.freeNote='different retry content';
  const invalidReplay=await a.evaluate(async input=>{try{await reservationReplay(input);return 'unexpected';}catch(e){return e.code||e.message;}},{...reservationInput,expectedDraft:changedExpected});assert.equal(invalidReplay,'CLOUD_SAVE_RESERVATION_REPLAY');
  const replacement=await a.evaluate(async input=>{try{await reservationReplay(input);return 'unexpected';}catch(e){return e.code||e.message;}},{...reservationInput,requestId:saveIds[2]});assert.equal(replacement,'CLOUD_DRAFT_RESERVED');
  const blockedEdit=await b.evaluate(async input=>{try{await bases.updateDraft(input);return 'unexpected';}catch(e){return e.code||e.message;}},{...fourthInput,commandId:commands[6],expectedDraft:fourth.draft});assert.equal(blockedEdit,'CLOUD_DRAFT_RESERVED');
  assert.deepEqual(await a.evaluate(input=>bases.updateDraft(input),fourthInput),fourth,'the reserved edit can be retried without creating another generation');
  assert.deepEqual(await a.evaluate(input=>bases.updateDraft(input),editInput),edited,'older command retry remains historical while reserved');
  assert.deepEqual(await a.evaluate(input=>draftBeginReplay(input),beginInput),{result:initialDraft,calls:0});
  assert.deepEqual(await a.evaluate(projectId=>bases.readDraft(projectId),projectId),fourth);assert.deepEqual(await a.evaluate(projectId=>bases.readSelection(projectId),projectId),next);
  const frozenDraftRows=await a.evaluate(()=>draftRows());assert.equal(frozenDraftRows.history.length,4);assert.deepEqual(frozenDraftRows.heads,[fourth.draft]);assert.deepEqual(await a.evaluate(()=>reservationRows()),[reservation]);
  assert.deepEqual(await a.evaluate(id=>describe(id),id),before);assert.deepEqual(await a.evaluate(id=>describe(id),second),recovered);
  for(const secret of ['synthetic-master-secret','synthetic-remote-secret','synthetic-session-metadata','a'.repeat(64)])assert.ok(!JSON.stringify(reservation).includes(secret));
  assert.equal(await b.evaluate(()=>control.writes),0);

  for(const oldVersion of [4,7,8])for(const blocked of [false,true]){
   const upgrade=await a.evaluate(({id,blocked,oldVersion})=>versionUpgradeFixture(id,blocked,oldVersion),{id,blocked,oldVersion});
   assert.equal(upgrade.version,9);assert.equal(upgrade.oldError,'VersionError');assert.equal(upgrade.blockedError,blocked?'CLOUD_BASE_BLOCKED':null);assert.deepEqual(upgrade.reservation,savedReservation);assert.equal(upgrade.reservation.reservation.draftId,upgrade.draft.draft.draftId);
  }
  const catalog=await a.evaluate(async projectId=>{
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('cloud-base-dev-browser',9);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   try{
    const names=['saveReservations','resultAdoptions','resultClosures','reservationTerminations'];
    const read=()=>new Promise((resolve,reject)=>{const t=db.transaction(['requestHeads',...names]),r=t.objectStore('requestHeads').get(projectId),unique=Object.fromEntries(names.map(n=>[n,t.objectStore(n).index('byProject').unique]));const byDraft=t.objectStore('saveReservations').index('byDraft').unique;t.oncomplete=()=>resolve({head:r.result,unique,byDraft});t.onabort=()=>reject(t.error);});
    const observed=await read();
    await new Promise((resolve,reject)=>{const t=db.transaction('requestHeads','readwrite');t.objectStore('requestHeads').delete(projectId);t.oncomplete=resolve;t.onabort=()=>reject(t.error);});
    let error;try{await bases.readActiveSaveReservation(projectId);error='unexpected';}catch(e){error=e.code;}
    const history=await bases.readRequestHistory(projectId,observed.head.requestId);
    await new Promise((resolve,reject)=>{const t=db.transaction('requestHeads','readwrite');t.objectStore('requestHeads').add(observed.head);t.oncomplete=resolve;t.onabort=()=>reject(t.error);});
    return {...observed,error,reservation:history.reservation};
   }finally{db.close();}
  },projectId);
  assert.deepEqual(catalog.head,{projectId,requestId:reservation.id,selectionGeneration:reservation.draft.baseSelection.generation});assert.deepEqual(catalog.unique,{saveReservations:false,resultAdoptions:false,resultClosures:false,reservationTerminations:false});assert.equal(catalog.byDraft,true);assert.equal(catalog.error,'CLOUD_REQUEST_HEAD_CORRUPT');assert.deepEqual(catalog.reservation,reservation);
  await a.evaluate(id=>rawChange(id,'blob'),second);
  const damaged=await a.evaluate(async id=>{try{await bases.read(id);return 'unexpected';}catch(e){return e.code||e.message;}},second);assert.match(damaged,/CLOUD_(ORIGINAL|BASE|RESTORE)_/);
  const corruptSelection=await a.evaluate(async projectId=>{try{await bases.readSelection(projectId);return 'unexpected';}catch(e){return e.code||e.message;}},projectId);assert.match(corruptSelection,/CLOUD_(ORIGINAL|BASE|RESTORE)_/);
  const corruptDraft=await a.evaluate(async projectId=>{try{await bases.readDraft(projectId);return 'unexpected';}catch(e){return e.code||e.message;}},projectId);assert.match(corruptDraft,/CLOUD_(ORIGINAL|BASE|RESTORE)_/);
  const corruptReservation=await a.evaluate(async projectId=>{try{await bases.readSaveReservation(projectId);return 'unexpected';}catch(e){return e.code||e.message;}},projectId);assert.match(corruptReservation,/CLOUD_(ORIGINAL|BASE|RESTORE)_/);assert.deepEqual(await a.evaluate(()=>reservationRows()),[reservation],'failed verification retains ambiguous reservation');
  assert.deepEqual(await b.evaluate(id=>describe(id),id),before,'damage to another snapshot does not erase valid snapshot');
  await b.evaluate(id=>rawChange(id,'field'),id);
  const unreviewed=await b.evaluate(async id=>{try{await bases.read(id);return 'unexpected';}catch(e){return e.code||e.message;}},id);assert.equal(unreviewed,'CLOUD_BASE_CORRUPT');
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Cloud base store browser: PASS (atomic two-tab capture, local reload verification, immutable separate snapshots, lost response, original SHA and science preservation, corruption refusal, historical selection CAS and replay, additive version upgrade and blocked refusal, draft ownership and generation CAS, scientific draft retention and exact retries, durable reservation race and response-loss recovery, reservation-edit CAS and quota rollback, isolated DB and no network writes)');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
module.exports={harness,sources};
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
