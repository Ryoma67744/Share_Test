'use strict';
// Real IndexedDB + Web Locks, running the production cloud import/load methods.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'viewer/index.html'),'utf8').replace(/\r\n/g,'\n');
const moduleCode=fs.readFileSync(path.join(root,'project-store-safety.js'),'utf8');
const refreshCode=fs.readFileSync(path.join(root,'viewer/share-refresh.js'),'utf8');
const sourceCode=fs.readFileSync(path.join(root,'viewer/source-loader.js'),'utf8');
const start=html.indexOf('const ProjectStorage = (() => {'),wrapper=html.slice(start,html.indexOf('\n})();',start)+6);
function method(name){const at=html.indexOf('    async '+name+'(');assert.ok(at>=0,name);return html.slice(at,html.indexOf('\n    },',at)+6);}
function helper(name){let at=html.indexOf('function '+name+'(');assert.ok(at>=0,name);if(html.slice(at-6,at)==='async ')at-=6;return html.slice(at,html.indexOf('\n}',at)+2);}
const preflightScripts=['project-archive.js','msi-ratio-model.js','cloud-migration-preview.js','cloud-integrity.js','cloud-document.js','cloud-scientific-restore.js','cloud-save-preflight.js','cloud-pending-journal.js','cloud-pending-recovery.js'];
const preflightCode=new Map(preflightScripts.map(name=>['/preflight/'+name,fs.readFileSync(path.join(root,'viewer',name),'utf8')]));
const harness=`<!doctype html><meta charset="utf-8"><title>Cloud load lease fixture</title><script src="/safety.js"></script><script src="/share-refresh.js"></script><script src="/source-loader.js"></script>${preflightScripts.map(name=>'<script src="/preflight/'+name+'"></script>').join('')}<script>
const uid=p=>p+'_'+crypto.randomUUID(),nowIso=()=>new Date().toISOString();
${wrapper}
window.storage=ProjectStorage;
// Explicit development-only store sharing a separate synthetic database
// between test tabs; the production wrapper above is intentionally unchanged.
let adoptionDb;
window.devStore=ProjectStoreSafety.create({
 enableCloudAdoptionDevelopment:true,enableCloudWriteFenceDevelopment:true,uid,
 indexRowFor:p=>({id:p.id,storageRevision:p.storageRevision,displayName:p.displayName}),
 transaction:async(names,mode)=>{
  if(!adoptionDb)adoptionDb=new Promise((resolve,reject)=>{
   const r=indexedDB.open('fixture-cloud-adoption',ProjectStoreSafety.VERSION);
   r.onupgradeneeded=()=>ProjectStoreSafety.upgrade(r.result);
   r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });
  return (await adoptionDb).transaction(names,mode);
 }
});
window.normalAdoptionStore=ProjectStoreSafety.create({
 uid,indexRowFor:p=>({id:p.id,storageRevision:p.storageRevision,displayName:p.displayName}),
 transaction:async(names,mode)=>(await adoptionDb).transaction(names,mode)
});
window.devJournal=CloudPendingJournal.create({dbName:'fixture-cloud-adoption-journal',enableCloudResolutionDevelopment:true});
window.adoptionArgs=input=>{
 const at='2026-12-08T00:00:00Z';
 const receipt={protocol:1,id:input.projectId,request_id:input.requestId,revision:input.expectedRevision+1,updated_at:at};
 const remote={protocol:1,id:input.projectId,revision:receipt.revision,display_name:input.displayName,document:input.document,asset_paths:input.assetPaths,updated_at:at};
 return {journal:devJournal,storage:devStore,masterPassword:'synthetic-fixture-only',projectId:input.projectId,
  client:{
   recoverReceipt:async()=>structuredClone(receipt),
   getProject:async()=>structuredClone(remote),
   readSession:async()=>({revision:receipt.revision}),
   download:async()=>{
    if(window.holdAdoptionDownload){window.holdAdoptionDownload=false;await new Promise(resolve=>{window.resumeAdoptionDownload=resolve;});}
    return new Blob(['immutable adoption fixture']);
   },
   saveProject:()=>{throw Error('unexpected remote save');},
   upload:()=>{throw Error('unexpected remote upload');}
  }};
};
window.makeAdoptionFixture=async(suffix)=>{
 const projectId='55555555-5555-4555-8555-55555555555'+suffix,requestId='66666666-6666-4666-8666-66666666666'+suffix,localId='adoption-local-'+suffix,blobId='adoption-raw-'+suffix;
 await devStore.putBlob({id:blobId,blob:new Blob(['immutable adoption fixture'])});
 const p=await devStore.putProject({id:localId,displayName:'Adoption fixture '+suffix,sections:[{id:'s',images:{HE:{blobId}}}],rois:[]},{createOnly:true});
 return CloudSavePreflight.withPrepared({storage:devStore,localId,expectedStorageRevision:p.storageRevision,projectId,requestId},async ctx=>{
  const input={projectId,requestId,localId,expectedStorageRevision:p.storageRevision,expectedRevision:0,...ctx.snapshot};
  await devJournal.record(input);return input;
 });
};
const _shareAlignBySection=new Map(),captureSectionAlignment=()=>({}),loadShareOverlays=()=>[],_overlaysFromSections=()=>[];
const ensureMemoShape=x=>x||{},roiMediaRegistryFromDoc=()=>({version:1,items:[]}),groupRoiRowsByColor=()=>[],remapRoiGeometry=x=>x;
let _shareTokenExpired=false;const _isExpiredTokenError=e=>e.code==='28000',_noteShareTokenExpired=()=>{_shareTokenExpired=true;};
${helper('fetchAllShareRois')}
${fs.readFileSync(path.join(root,'viewer/msi-ratio-model.js'),'utf8')}
${helper('ratioRegistryFromDoc')}
window.alerts=[];const roiMediaForTransport=()=>({items:[]}),showToast=()=>{},alert=message=>alerts.push(message);
const doc={publish_revision:7,meta:{display_name:'Synthetic cloud',project_meta:{}},sections:[{id:'server-s',meta:{client_id:'local-s'},storage_paths:{
images:{HE:{path:'fixture/he',filename:'HE.tif'}},msiSeries:{MSI_A:{path:'fixture/raw',filename:'raw.txt',kind:'txt',sourceFileId:'raw',archiveProvenance:{version:1,basis:'registered-source'}}},
msiFiles:{raw:{path:'fixture/raw',filename:'raw.txt',kind:'txt',registeredAt:'2026-11-04T00:00:00Z'}}}}]};
const SupabaseClient={configured:()=>true,fetchProjectDoc:async()=>structuredClone(doc),publicUrl:(_bucket,p)=>'/'+p,
listRois:async()=>{if(window.roiReadFailure)throw new Error('synthetic ROI read failure');return [];}};
const App={_openImportSession:async slug=>({slug,token:'synthetic-read-token'}),
${method('_importProjectFromServer')},
${method('_buildLocalProjectFromDoc')},
${method('_loadSharedProject')},
};
window.app=App;window.ready=true;window.pageShows=[];addEventListener('pageshow',e=>pageShows.push(e.persisted));
const originalPut=storage.putBlob;storage.putBlob=async(...args)=>{const result=await originalPut(...args);if(window.pauseNextWrite){window.pauseNextWrite=false;window.pausedBlob=result;await new Promise(r=>window.resumeWrite=r);}return result;};
window.loadShared=async()=>{
 window.shared=await app._loadSharedProject({slug:'fixture',token:'synthetic-read-token'});
 const entries=[...Object.values(shared.sections[0].images),...Object.values(shared.sections[0].msiSeries)];
 // These are explicit consumers. Metadata-only hydration itself stores no bytes.
 for(const entry of entries)await shared.__sourceLoader.ensure(entry);
 return entries.map(x=>x.blobId);
};
</script>`;
async function main(){
 const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://fixture');if(preflightCode.has(url.pathname)){res.setHeader('Content-Type','text/javascript');res.end(preflightCode.get(url.pathname));}else if(['/safety.js','/share-refresh.js','/source-loader.js'].includes(url.pathname)){res.setHeader('Content-Type','text/javascript');res.end(url.pathname==='/safety.js'?moduleCode:url.pathname==='/share-refresh.js'?refreshCode:sourceCode);}else if(url.pathname.startsWith('/fixture/')){res.setHeader('Content-Type','text/plain');res.end('original '+url.pathname);}else if(url.pathname==='/away'){res.end('<!doctype html><title>Away</title>');}else{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(harness);}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;let browser;
 try{
  // Full Chromium's headless mode reports renderer crashes reliably on Windows;
  // the separate chromium-headless-shell executable may not emit that event.
  browser=await chromium.launch({headless:true,channel:'chromium',executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  const context=await browser.newContext(),a=await context.newPage(),b=await context.newPage(),errors=[];
  for(const p of [a,b]){p.on('pageerror',e=>{errors.push(e.message);console.error('fixture page error:',e.message);});await p.goto(origin+'/viewer');await p.waitForFunction(()=>window.ready);}
  // Separate durable journal DB; no actual remote mutation or project data.
  const pending=await a.evaluate(async()=>{
   const projectId='33333333-3333-4333-8333-333333333333',requestId='44444444-4444-4444-8444-444444444444';
   const manifest=await CloudIntegrity.buildManifest({projectId,requestId,references:[],readBlob:async()=>null});
   const payload=CloudDocument.serialize({project:{id:'journal-local',storageRevision:0,displayName:'Journal fixture',sections:[],rois:[]},projectId,manifest,expectedStorageRevision:0,referenceBindings:[]});
   return {projectId,requestId,localId:'journal-local',expectedStorageRevision:0,expectedRevision:0,...payload};
  });
  const journalResult=await Promise.all([a,b].map(p=>p.evaluate(x=>CloudPendingJournal.create().record(x),pending)));
  assert.deepEqual(journalResult[0],journalResult[1],'same request commits once across tabs');
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual((await a.evaluate(id=>CloudPendingJournal.create().read(id),pending.projectId)).input,pending);
  const recovery=await b.evaluate(async input=>{
   const j=CloudPendingJournal.create(),missing=await j.recover(input.projectId,async()=>null);
   const receipt=await j.recover(input.projectId,async x=>({protocol:1,id:x.projectId,request_id:x.requestId,revision:x.expectedRevision+1,updated_at:new Date().toISOString()}));
   let wrong,conflict,secret;
   try{await j.recover(input.projectId,async()=>({protocol:1,id:input.projectId,request_id:'wrong',revision:1,updated_at:new Date().toISOString()}));}catch(e){wrong=e.code;}
   try{await j.record({...input,expectedRevision:1});}catch(e){conflict=e.code;}
   try{await j.record({...input,session:{token:'never store'}});}catch(e){secret=e.code;}
   return {missing,receipt,wrong,conflict,secret,row:await j.read(input.projectId)};
  },pending);
  assert.equal(recovery.missing.state,'unresolved');assert.equal(recovery.receipt.state,'receipt-observed');assert.equal(recovery.wrong,'CLOUD_JOURNAL_RECEIPT');assert.equal(recovery.conflict,'CLOUD_JOURNAL_UNRESOLVED_REQUEST');assert.equal(recovery.secret,'CLOUD_JOURNAL_INPUT');assert.deepEqual(recovery.row.input,pending);assert.equal(recovery.row.state,'pending');
  console.log('Cloud pending journal: PASS (real IndexedDB, cross-tab idempotency, reload, unresolved request guard, no credentials, read-only receipt recovery)');
  // Real production storage wrapper, two tabs and synthetic originals only.
  const prepared=await a.evaluate(async()=>{
   const id='preflight-original',localId='preflight-local';
   await storage.putBlob({id,blob:new Blob(['immutable preflight bytes']),filename:'raw.txt'});
   const project=await storage.putProject({id:localId,displayName:'Preflight fixture',sections:[{id:'s',images:{HE:{blobId:id}}}],rois:[]},{createOnly:true});
   window.preflightArgs={storage,localId,expectedStorageRevision:project.storageRevision,projectId:'11111111-1111-4111-8111-111111111111',requestId:'22222222-2222-4222-8222-222222222222'};
   return {id,localId,revision:project.storageRevision};
  });
  await a.evaluate(()=>{
   window.preflightJob=CloudSavePreflight.withPrepared(preflightArgs,async ctx=>{
    window.preflightReady=true;
    await new Promise(resolve=>window.resumePreflight=resolve);
    await ctx.assertCurrent();
   }).then(()=>({ok:true}),error=>({code:error.code,message:error.message}));
  });
  await a.waitForFunction(()=>window.preflightReady);
  const pins=await b.evaluate(async()=>{const db=await storage.open();return new Promise((resolve,reject)=>{const r=db.transaction('blob_pins','readonly').objectStore('blob_pins').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});});
  const borrowed=pins.find(row=>row.kind==='blob-lease'&&row.projectId===prepared.localId);
  assert.ok(borrowed);assert.deepEqual(borrowed.blobIds,[prepared.id]);assert.deepEqual(borrowed.ownedBlobIds,[]);
  assert.equal(await b.evaluate(id=>storage.deleteBlob(id),prepared.id),false);
  await b.evaluate(async id=>{const p=await storage.getProject(id);p.displayName='Other tab edit';await storage.putProject(p);},prepared.localId);
  await a.evaluate(()=>resumePreflight());
  assert.equal((await a.evaluate(()=>preflightJob)).code,'CLOUD_PREFLIGHT_LOCAL_CHANGED');
  assert.equal(await b.evaluate(async id=>(await storage.getBlob(id)).blob.text(),prepared.id),'immutable preflight bytes');
  assert.equal(await b.evaluate(async id=>(await storage.getProject(id)).displayName,prepared.localId),'Other tab edit');
  const clean=await b.evaluate(async id=>{const db=await storage.open();return new Promise((resolve,reject)=>{const r=db.transaction('blob_pins','readonly').objectStore('blob_pins').get(id);r.onsuccess=()=>resolve(!r.result);r.onerror=()=>reject(r.error);});},borrowed.id);
  assert.equal(clean,true,'failed preflight releases only its borrowed lease');
  await b.evaluate(id=>storage.deleteProject(id),prepared.localId);
  console.log('Cloud save preflight real IndexedDB: PASS (borrowed pin, concurrent edit, unchanged bytes, cleanup)');
  // Exercise the actual integrated marker and durable journal on real IDB.
  const adoption=await a.evaluate(()=>makeAdoptionFixture('1'));
  const adopted=await a.evaluate(input=>CloudPendingRecovery.recordPendingBaseline(adoptionArgs(input)),adoption);
  assert.equal(adopted.state,'baseline-marker-recorded');assert.equal(adopted.assetCount,1);
  assert.equal(adopted.marker.adoptedStorageRevision,adoption.expectedStorageRevision+1);
  assert.equal(await b.evaluate(input=>CloudSavePreflight.pendingDigest(input),adoption),adopted.marker.payloadSha256);
  const observed=await b.evaluate(async input=>({marker:await devStore.readCloudAdoptionMarker(input.projectId),row:await devJournal.read(input.projectId),project:await devStore.getProject(input.localId)}),adoption);
  assert.deepEqual(observed.marker,{marker:adopted.marker,state:'baseline-present'});
  assert.deepEqual(observed.row.input,adoption);assert.equal(observed.row.state,'pending');
  assert.equal(observed.project.storageRevision,adopted.marker.adoptedStorageRevision);
  assert.equal(observed.project.sections[0].images.HE.blobId,'adoption-raw-1');
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await a.evaluate(id=>devStore.readCloudAdoptionMarker(id),adoption.projectId),observed.marker);
  assert.deepEqual((await a.evaluate(id=>devJournal.read(id),adoption.projectId)).input,adoption);
  assert.equal(await a.evaluate(async input=>{try{await CloudPendingRecovery.recordPendingBaseline(adoptionArgs(input));return 'unexpected-success';}catch(e){return e.code;}},adoption),'CLOUD_PREFLIGHT_BASELINE');
  // A later edit is never mistaken for a fully reconciled adoption.
  await b.evaluate(async id=>{const p=await devStore.getProject(id);p.displayName='Later edit';await devStore.putProject(p);},adoption.localId);
  assert.equal((await a.evaluate(id=>devStore.readCloudAdoptionMarker(id),adoption.projectId)).state,'reconciliation-required');
  // Interleave an actual separate-tab edit while remote original verification
  // is suspended; the atomic marker must not be recorded.
  const race=await a.evaluate(()=>makeAdoptionFixture('2'));
  await a.evaluate(input=>{
   window.holdAdoptionDownload=true;
   window.adoptionJob=CloudPendingRecovery.recordPendingBaseline(adoptionArgs(input)).then(value=>({value}),error=>({code:error.code,message:error.message}));
  },race);
  await a.waitForFunction(()=>typeof window.resumeAdoptionDownload==='function');
  assert.equal(await b.evaluate(()=>devStore.deleteBlob('adoption-raw-2')),false);
  await b.evaluate(async id=>{const p=await devStore.getProject(id);p.displayName='Concurrent edit';await devStore.putProject(p);},race.localId);
  await a.evaluate(()=>resumeAdoptionDownload());
  assert.equal((await a.evaluate(()=>adoptionJob)).code,'CLOUD_PREFLIGHT_LOCAL_CHANGED');
  assert.equal(await b.evaluate(id=>devStore.readCloudAdoptionMarker(id),race.projectId),null);
  assert.deepEqual((await b.evaluate(id=>devJournal.read(id),race.projectId)).input,race);
  assert.equal((await b.evaluate(id=>devStore.getProject(id),race.localId)).displayName,'Concurrent edit');
  // Simulate an interrupted response after the durable marker commits.
  const lost=await a.evaluate(()=>makeAdoptionFixture('3'));
  const interrupted=await a.evaluate(async input=>{
   const commit=devStore.commitCloudAdoptionMarker;
   devStore.commitCloudAdoptionMarker=async args=>{await commit(args);throw Error('synthetic lost marker response');};
   try{await CloudPendingRecovery.recordPendingBaseline(adoptionArgs(input));return 'unexpected-success';}catch(e){return e.message;}finally{devStore.commitCloudAdoptionMarker=commit;}
  },lost);
  assert.equal(interrupted,'synthetic lost marker response');
  await a.reload();await a.waitForFunction(()=>window.ready);
  const recovered=await a.evaluate(async input=>({record:await devStore.readCloudAdoptionMarker(input.projectId),row:await devJournal.read(input.projectId),digest:await CloudSavePreflight.pendingDigest(input)}),lost);
  assert.equal(recovered.record.state,'baseline-present');assert.equal(recovered.record.marker.payloadSha256,recovered.digest);
  assert.equal(recovered.record.marker.requestId,lost.requestId);assert.deepEqual(recovered.row.input,lost);
  assert.equal(recovered.row.state,'pending');
  // A fresh restart verification can be retained, but never unlocks a
  // different request; exact stale-row CAS must fail even in another tab.
  const retainedVerification=await a.evaluate(input=>CloudPendingRecovery.retainRecordedVerification(adoptionArgs(input)),lost);
  assert.equal(retainedVerification.state,'verification-retained-pending');
  const savedVerification=await b.evaluate(id=>devJournal.read(id),lost.projectId);
  assert.equal(savedVerification.state,'pending');
  assert.deepEqual(savedVerification.input,lost);
  assert.equal(savedVerification.verification.kind,'verified-awaiting-authority');
  assert.equal(savedVerification.verification.payloadSha256,recovered.digest);
  assert.equal(await b.evaluate(async data=>{try{await devJournal.retainVerification({expectedRow:data.row,marker:data.record.marker});return 'unexpected-success';}catch(e){return e.code;}},recovered),'CLOUD_JOURNAL_CHANGED');
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await a.evaluate(id=>devJournal.read(id),lost.projectId),savedVerification);
  assert.equal((await a.evaluate(input=>CloudPendingRecovery.retainRecordedVerification(adoptionArgs(input)),lost)).state,'verification-retained-pending');
  assert.deepEqual(await a.evaluate(id=>devJournal.read(id),lost.projectId),savedVerification);
  assert.equal(await b.evaluate(async input=>{try{await devJournal.record({...input,expectedRevision:1});return 'unexpected-success';}catch(e){return e.code;}},lost),'CLOUD_JOURNAL_UNRESOLVED_REQUEST');
  assert.equal(await b.evaluate(()=>typeof CloudPendingJournal.create().retainVerification),'undefined');
  // Fresh isolated journal: exactly one of two tabs can claim an initial
  // request, even if both propose the identical payload.
  const claim=input=>CloudPendingJournal.create({dbName:'fixture-initial-claim',enableCloudInitialSaveDevelopment:true}).claimInitial(input).then(()=> 'claimed',e=>e.code);
  const claims=await Promise.all([a.evaluate(claim,lost),b.evaluate(claim,lost)]);
  assert.deepEqual(claims.sort(),['CLOUD_JOURNAL_UNRESOLVED_REQUEST','claimed']);
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.equal(await a.evaluate(claim,lost),'CLOUD_JOURNAL_UNRESOLVED_REQUEST');
  assert.deepEqual((await b.evaluate(id=>CloudPendingJournal.create({dbName:'fixture-initial-claim'}).read(id),lost.projectId)).input,lost);
  assert.equal(await b.evaluate(()=>typeof CloudPendingJournal.create().claimInitial),'undefined');
  // Real two-tab fence CAS: an active edit prevents fencing; a lost
  // response leaves the fence and pending intact across a reload.
  const fenceInput=await a.evaluate(()=>makeAdoptionFixture('4'));
  await a.evaluate(input=>CloudPendingRecovery.recordPendingBaseline(adoptionArgs(input)),fenceInput);
  await b.evaluate(id=>normalAdoptionStore.getProject(id,{activate:true}),fenceInput.localId);
  assert.equal(await a.evaluate(async input=>{try{await CloudPendingRecovery.recordVerifiedWriteFence(adoptionArgs(input));return 'unexpected-success';}catch(e){return e.code;}},fenceInput),'CLOUD_FENCE_LOCAL_EDIT');
  await b.evaluate(()=>normalAdoptionStore.releaseProject());
  const baseline=await b.evaluate(id=>normalAdoptionStore.getProject(id),fenceInput.localId);
  const lostFence=await a.evaluate(async input=>{
   const commit=devStore.commitCloudWriteFence;
   devStore.commitCloudWriteFence=async args=>{await commit(args);throw Error('synthetic lost fence response');};
   try{await CloudPendingRecovery.recordVerifiedWriteFence(adoptionArgs(input));return 'unexpected-success';}catch(e){return e.message;}finally{devStore.commitCloudWriteFence=commit;}
  },fenceInput);
  assert.equal(lostFence,'synthetic lost fence response');
  await a.reload();await a.waitForFunction(()=>window.ready);
  const fence=await a.evaluate(id=>devStore.readCloudWriteFence(id),fenceInput.localId);
  assert.equal(fence.kind,'cloud-write-fence-development');
  assert.deepEqual((await a.evaluate(input=>CloudPendingRecovery.recordVerifiedWriteFence(adoptionArgs(input)),fenceInput)).fence,fence);
  const blocked=await b.evaluate(async p=>{
   const results=[];
   for(const fn of [()=>normalAdoptionStore.getProject(p.id,{activate:true}),()=>normalAdoptionStore.putProject({...p,displayName:'blocked'}),()=>normalAdoptionStore.patchProject(p.id,q=>{q.displayName='blocked';}),()=>normalAdoptionStore.deleteProject(p.id)]){
    try{await fn();results.push('unexpected-success');}catch(e){results.push(e.code);}
   }return results;
  },baseline);
  assert.deepEqual(blocked,Array(4).fill('CLOUD_LOCAL_WRITE_FENCED'));
  assert.deepEqual(await b.evaluate(id=>normalAdoptionStore.getProject(id),fenceInput.localId),baseline);
  assert.deepEqual((await b.evaluate(id=>devJournal.read(id),fenceInput.projectId)).input,fenceInput);
  assert.equal((await b.evaluate(id=>devJournal.read(id),fenceInput.projectId)).state,'pending');
  assert.equal(await b.evaluate(()=>normalAdoptionStore.deleteBlob('adoption-raw-4')),false);
  console.log('Cloud verified fence real IndexedDB: PASS (active edit refusal, lost response, reload, normal store write refusal)');
  // No synthetic originals or borrowed leases are reclaimed by marker recording.
  const retained=await b.evaluate(async()=>{
   const db=await adoptionDb;
   return new Promise((resolve,reject)=>{
    const tx=db.transaction(['blobs','blob_pins'],'readonly'),blobs=tx.objectStore('blobs').getAll(),pins=tx.objectStore('blob_pins').getAll();
    tx.oncomplete=()=>resolve({ids:blobs.result.map(r=>r.id).sort(),pins:pins.result});tx.onabort=()=>reject(tx.error);
   });
  });
  assert.deepEqual(retained.ids,['adoption-raw-1','adoption-raw-2','adoption-raw-3','adoption-raw-4']);
  assert.equal(retained.pins.filter(r=>r.kind==='blob-lease').length,0);
  console.log('Cloud pending adoption real IndexedDB: PASS (atomic marker, two-tab conflict, reload, lost response, pending and original retention)');
  await a.evaluate(()=>{window.pauseNextWrite=true;window.importJob=app._importProjectFromServer('fixture');});
  await a.waitForFunction(()=>window.pausedBlob);const first=await a.evaluate(()=>pausedBlob);
  await b.evaluate(()=>loadShared());
  assert.equal(await b.evaluate(async id=>(await storage.getBlob(id)).blob.text(),first),'original /fixture/he','other shared tab prune retains suspended import');
  await a.evaluate(()=>resumeWrite());const imported=await a.evaluate(()=>importJob);
  assert.equal(await b.evaluate(async id=>(await storage.getProject(id)).shareInfo.serverRevision,imported),7);
  assert.equal(await b.evaluate(async id=>(await storage.getProject(id)).__importFailures,imported),undefined);
  assert.equal(await b.evaluate(async id=>(await storage.getProject(id)).sections[0].msiSeries.MSI_A.archiveProvenance.basis,imported),'registered-source');
  await b.evaluate(()=>storage.pruneShareOrphans());assert.ok(await b.evaluate(id=>storage.getBlob(id),first),'project owns committed bytes after lease removal');
  // A failed ROI read can produce a separate inspectable copy, but never an
  // apparently complete publish baseline. The marker must survive the actual
  // createOnly IDB commit, another tab's read, and reloading the importing tab.
  const partialId=await a.evaluate(async()=>{window.roiReadFailure=true;try{return await app._importProjectFromServer('fixture');}finally{window.roiReadFailure=false;}});
  assert.ok(partialId);assert.notEqual(partialId,imported);
  const partial=await b.evaluate(id=>storage.getProject(id),partialId);
  assert.equal(partial.__importFailures,1);assert.equal(partial.shareInfo.serverRevision,null);
  assert.deepEqual(partial.rois,[]);assert.ok(partial.sections[0].msiSeries.MSI_A.blobId);
  assert.match(await a.evaluate(()=>alerts.at(-1)),/別コピー.*1 件/);
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.equal(await a.evaluate(async id=>(await storage.getProject(id)).__importFailures,partialId),1,'Reload retains incomplete-import protection');
  assert.equal(await a.evaluate(async id=>(await storage.getProject(id)).shareInfo.serverRevision,partialId),null);
  assert.equal(await b.evaluate(async id=>(await storage.getProject(id)).shareInfo.serverRevision,imported),7,'Original complete local copy remains unchanged');
  await b.evaluate(id=>storage.deleteProject(id),partialId);
  const aIds=await a.evaluate(()=>loadShared()),bIds=await b.evaluate(()=>loadShared());
  for(const id of aIds)assert.ok(await b.evaluate(id=>storage.getBlob(id),id),'second shared tab must not delete first shared cache');
  const aLeaseId=await a.evaluate(()=>shared.__blobLease.id);
  assert.equal(await b.evaluate(async id=>{try{await storage.finishBlobLease({id});}catch(e){return e.code;}},aLeaseId),'BLOB_LEASE_OWNER');
  assert.equal(await b.evaluate(async id=>{try{await storage.releaseBlobPins(id);}catch(e){return e.code;}},aLeaseId),'BLOB_LEASE_OWNER');
  await a.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
  await b.evaluate(()=>storage.pruneShareOrphans());for(const id of aIds)assert.ok(await b.evaluate(id=>storage.getBlob(id),id),'BFCache pagehide retains its lifetime lease');
  // Abort before createOnly commit: only this import's own bytes are reclaimed.
  const aborted=await a.evaluate(async()=>{const build=app._buildLocalProjectFromDoc;let ids=[];app._buildLocalProjectFromDoc=async(...args)=>{const p=await build.apply(app,args);ids=Object.values(p.sections[0].images).map(x=>x.blobId);throw new Error('synthetic abort before commit');};try{await app._importProjectFromServer('fixture');}catch(e){if(!/synthetic abort/.test(e.message))throw e;}finally{app._buildLocalProjectFromDoc=build;}return ids;});
  for(const id of aborted)assert.equal(await b.evaluate(id=>storage.getBlob(id),id),null);
  for(const id of aIds)assert.ok(await b.evaluate(id=>storage.getBlob(id),id));
  assert.equal((await b.evaluate(()=>storage.listProjects())).length,1);
  // Abort actual IndexedDB transactions, after add() was queued: neither the
  // blob nor its pin may commit, and a failed project commit keeps no new copy.
  const writeFailure=await a.evaluate(async()=>{
   const lease=await storage.beginBlobLease({kind:'cloud-import'}),original=IDBObjectStore.prototype.add;
   let message='';
   IDBObjectStore.prototype.add=function(...args){const result=original.apply(this,args);if(this.name==='blobs')this.transaction.abort();return result;};
   try{await storage.putBlob({id:'synthetic-aborted-idb-write',blob:new Blob(['must roll back'])},{lease});}catch(e){message=e.name;}
   finally{IDBObjectStore.prototype.add=original;}
   const db=await storage.open(),row=await new Promise((resolve,reject)=>{const req=db.transaction('blob_pins','readonly').objectStore('blob_pins').get(lease.id);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
   await storage.finishBlobLease(lease);return {message,pinned:row.blobIds};
  });
  assert.ok(writeFailure.message);assert.deepEqual(writeFailure.pinned,[]);assert.equal(await b.evaluate(()=>storage.getBlob('synthetic-aborted-idb-write')),null);
  const commitFailure=await a.evaluate(async()=>{
   const originalAdd=IDBObjectStore.prototype.add,originalPut=storage.putBlob,ids=[];let message='',result;
   storage.putBlob=async(...args)=>{const id=await originalPut(...args);ids.push(id);return id;};
   IDBObjectStore.prototype.add=function(...args){const result=originalAdd.apply(this,args);if(this.name==='projects')this.transaction.abort();return result;};
   try{result=await app._importProjectFromServer('fixture');}catch(e){message=e.name;}
   finally{IDBObjectStore.prototype.add=originalAdd;storage.putBlob=originalPut;}
   return {message,ids,result,alert:alerts.at(-1)};
  });
  assert.equal(commitFailure.result,null);assert.match(commitFailure.alert,/IDB 保存失敗/);assert.ok(commitFailure.ids.length>0);
  for(const id of commitFailure.ids)assert.equal(await b.evaluate(id=>storage.getBlob(id),id),null,'failed createOnly commit releases only this load originals');
  assert.equal((await b.evaluate(()=>storage.listProjects())).length,1);assert.ok(await b.evaluate(id=>storage.getBlob(id),first));
  // Closing a tab halfway through an import releases its Web Lock, with no
  // partial project ever committed and no effect on another live shared view.
  const closing=await context.newPage();await closing.goto(origin+'/viewer');await closing.waitForFunction(()=>window.ready);
  await closing.evaluate(()=>{window.pauseNextWrite=true;window.importJob=app._importProjectFromServer('fixture');});await closing.waitForFunction(()=>window.pausedBlob);
  const closingBlob=await closing.evaluate(()=>pausedBlob);await b.evaluate(()=>storage.pruneShareOrphans());assert.ok(await b.evaluate(id=>storage.getBlob(id),closingBlob));
  await closing.close();await b.waitForFunction(async id=>{await storage.pruneShareOrphans();return !(await storage.getBlob(id));},closingBlob);
  assert.equal((await b.evaluate(()=>storage.listProjects())).length,1);
  // Browser-driven back/forward: if retained, bytes must remain; if ineligible,
  // the page reloads and obtains a new lease. Never release on pagehide.
  await a.goto(origin+'/away');await b.evaluate(()=>storage.pruneShareOrphans());await a.goBack();await a.waitForFunction(()=>window.ready);
  const restored=await a.evaluate(()=>!!window.shared);
  if(restored){for(const id of aIds)assert.ok(await b.evaluate(id=>storage.getBlob(id),id),'restored BFCache page retains its originals');}
  else await a.evaluate(()=>loadShared());
  // Reload destroys the previous realm/lock; stale caches can then be reclaimed.
  const reloadIds=await a.evaluate(()=>Object.values(shared.sections[0].images).map(x=>x.blobId));await a.reload();await a.waitForFunction(()=>window.ready);
  await b.evaluate(()=>storage.pruneShareOrphans());for(const id of reloadIds)assert.equal(await b.evaluate(id=>storage.getBlob(id),id),null);
  const crashIds=await a.evaluate(()=>loadShared());await a.bringToFront();const cdp=await context.newCDPSession(a),crash=a.waitForEvent('crash');cdp.send('Page.crash').catch(()=>{});await crash;
  await b.waitForFunction(async()=>await storage.reclaimInactiveBlobLeases()>0);
  for(const id of crashIds)assert.equal(await b.evaluate(id=>storage.getBlob(id),id),null,'only crashed owner cache is reclaimed');
  for(const id of bIds)assert.ok(await b.evaluate(id=>storage.getBlob(id),id),'surviving tab retains its cache');
  assert.ok(await b.evaluate(id=>storage.getBlob(id),first),'persisted import survives all cleanup');
  assert.deepEqual(errors,[]);
  console.log('Blob load lease browser regression: PASS (suspended import vs share, incomplete ROI import survives IDB/reload, two shared tabs, real IDB write/commit abort, owner checks, BFCache '+(restored?'restored':'reload fallback')+', reload and renderer crash)');
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
