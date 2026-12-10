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
window.rawChange=async(id,change)=>{
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('cloud-base-dev-browser',2);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 try{await new Promise((resolve,reject)=>{const t=db.transaction('snapshots','readwrite'),s=t.objectStore('snapshots'),r=s.get(id);t.oncomplete=resolve;t.onabort=()=>reject(t.error);r.onsuccess=()=>{const row=r.result;if(change==='blob')row.originals[0].blob=new Blob(['x'.repeat(row.originals[0].blob.size)]);else row.unexpected='synthetic';s.put(row);};});}finally{db.close();}
};
window.selectionRows=async()=>{
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('cloud-base-dev-browser',2);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 try{return await new Promise((resolve,reject)=>{const t=db.transaction(['selectionHeads','selectionHistory'],'readonly'),h=t.objectStore('selectionHeads').getAll(),r=t.objectStore('selectionHistory').getAll();t.oncomplete=()=>resolve({heads:h.result,history:r.result});t.onabort=()=>reject(t.error);});}finally{db.close();}
};
window.historicalReplay=async input=>{
 let calls=0;const forbidden=()=>{calls++;throw Error('historical replay used network');};
 const result=await bases.select({...input,client:{getProject:forbidden,readSession:forbidden,download:forbidden},masterPassword:'synthetic-master-secret'});
 return {result,calls};
};
window.versionUpgradeFixture=async(snapshotId,blocked)=>{
 const open=(name,version,onUpgrade)=>new Promise((resolve,reject)=>{const r=indexedDB.open(name,version);r.onupgradeneeded=()=>onUpgrade?.(r.result);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const source=await open('cloud-base-dev-browser',2);let row;
 try{row=await new Promise((resolve,reject)=>{const t=source.transaction('snapshots','readonly'),r=t.objectStore('snapshots').get(snapshotId);t.oncomplete=()=>resolve(r.result);t.onabort=()=>reject(t.error);});}finally{source.close();}
 const name=blocked?'cloud-base-dev-blocked-selection':'cloud-base-dev-upgraded-selection';
 const old=await open(name,1,db=>db.createObjectStore('snapshots',{keyPath:'id'}));
 await new Promise((resolve,reject)=>{const t=old.transaction('snapshots','readwrite');t.objectStore('snapshots').add(row);t.oncomplete=resolve;t.onabort=()=>reject(t.error);});
 let changes=0;old.onversionchange=()=>{changes++;if(!blocked)old.close();};
 const upgraded=CloudBaseStore.create({dbName:name,enableDevelopment:true});let blockedError=null;
 if(blocked){try{await upgraded.read(snapshotId);blockedError='unexpected';}catch(e){blockedError=e.code||e.message;}finally{old.close();}}
 const observed=await upgraded.read(snapshotId);
 const db=await open(name,2);const version=db.version,stores=[...db.objectStoreNames].sort();db.close();
 let oldError;try{const stale=await open(name,1);stale.close();oldError='unexpected';}catch(e){oldError=e.name;}
 return {blockedError,changes,version,stores,oldError,snapshotId:observed.snapshotId,project:observed.project,originals:await Promise.all(observed.originals.map(async o=>await o.blob.text()))};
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
  for(const blocked of [false,true]){
   const upgrade=await a.evaluate(({id,blocked})=>versionUpgradeFixture(id,blocked),{id,blocked});
   assert.equal(upgrade.version,2);assert.deepEqual(upgrade.stores,['selectionHeads','selectionHistory','snapshots']);assert.ok(upgrade.changes>=1);assert.equal(upgrade.oldError,'VersionError');assert.equal(upgrade.blockedError,blocked?'CLOUD_BASE_BLOCKED':null);
   assert.equal(upgrade.snapshotId,id);assert.deepEqual(upgrade.project,before.project);assert.deepEqual(upgrade.originals.sort(),['he','msi','photo']);
  }
  await a.evaluate(id=>rawChange(id,'blob'),second);
  const damaged=await a.evaluate(async id=>{try{await bases.read(id);return 'unexpected';}catch(e){return e.code||e.message;}},second);assert.match(damaged,/CLOUD_(ORIGINAL|BASE|RESTORE)_/);
  const corruptSelection=await a.evaluate(async projectId=>{try{await bases.readSelection(projectId);return 'unexpected';}catch(e){return e.code||e.message;}},projectId);assert.match(corruptSelection,/CLOUD_(ORIGINAL|BASE|RESTORE)_/);
  assert.deepEqual(await b.evaluate(id=>describe(id),id),before,'damage to another snapshot does not erase valid snapshot');
  await b.evaluate(id=>rawChange(id,'field'),id);
  const unreviewed=await b.evaluate(async id=>{try{await bases.read(id);return 'unexpected';}catch(e){return e.code||e.message;}},id);assert.equal(unreviewed,'CLOUD_BASE_CORRUPT');
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Cloud base store browser: PASS (atomic two-tab capture, local reload verification, immutable separate snapshots, lost response, original SHA and science preservation, corruption refusal, historical selection CAS and replay, additive version upgrade and blocked refusal, isolated DB and no network writes)');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
