'use strict';
// Isolated real IndexedDB databases and synthetic originals only. No Supabase.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const scripts=['project-store-safety.js',...['project-archive.js','msi-ratio-model.js','cloud-migration-preview.js','cloud-integrity.js','cloud-document.js','cloud-scientific-restore.js','cloud-save-preflight.js','cloud-pending-journal.js','cloud-pending-recovery.js','cloud-authority.js','cloud-pending-resolution.js','cloud-latest-candidate.js','cloud-base-store.js','cloud-update-provenance.js','cloud-update-journal.js','cloud-update-binding.js','cloud-update-workflow.js'].map(n=>'viewer/'+n)];
const sources=new Map(scripts.map(n=>['/'+n,fs.readFileSync(path.join(root,n),'utf8')]));
const syntheticOriginal='synthetic resolution original';
const harness=`<!doctype html><meta charset="utf-8"><title>Cloud resolution fixture</title>${scripts.map(n=>'<script src="/'+n+'"></script>').join('')}<script>
const connection=ProjectStoreSafety.createDatabaseConnection({name:'fixture-resolution-projects',version:ProjectStoreSafety.VERSION,writerProtocol:ProjectStoreSafety.WRITER_PROTOCOL});
const tx=async(names,mode)=>(await connection.open()).transaction(names,mode);
const options={transaction:tx,uid:p=>p+'_'+crypto.randomUUID(),indexRowFor:p=>({id:p.id,displayName:p.displayName,storageRevision:p.storageRevision})};
window.dev=ProjectStoreSafety.create({...options,enableCloudAdoptionDevelopment:true,enableCloudWriteFenceDevelopment:true,enableCloudAuthorityDevelopment:true});
window.normal=ProjectStoreSafety.create(options);
window.journal=CloudPendingJournal.create({dbName:'fixture-resolution-journal',enableCloudResolutionDevelopment:true,enableCloudInitialSaveDevelopment:true});
const originalResolve=journal.resolveVerifiedAuthority;
journal.resolveVerifiedAuthority=async input=>{
 window.resolutionAttempt=structuredClone(input);
 if(window.holdResolution){window.holdResolution=false;await new Promise(resolve=>{window.releaseResolution=resolve;window.resolutionReady=true;});}
 const record=await originalResolve(input),mode=window.afterResolution;window.afterResolution=null;
 if(mode==='lost')throw Error('synthetic resolution response lost');
 if(mode==='advance')window.control.remote.revision=2;
 return record;
};
window.configure=input=>{
 const receipt={protocol:1,id:input.projectId,request_id:input.requestId,revision:1,updated_at:'2026-12-09T00:00:00Z'};
 window.control={receipt,remote:{protocol:1,id:input.projectId,revision:1,display_name:input.displayName,document:input.document,asset_paths:input.assetPaths,updated_at:receipt.updated_at},downloads:0,networkReads:0,offline:false};
 window.args={enableDevelopment:true,journal,storage:dev,projectId:input.projectId,masterPassword:'synthetic-fixture-only',client:{
  recoverReceipt:async()=>{control.networkReads++;if(control.offline)throw Error('synthetic offline');return structuredClone(control.receipt);},
  getProject:async()=>{control.networkReads++;if(control.offline)throw Error('synthetic offline');return structuredClone(control.remote);},
  readSession:async()=>({revision:1}),
  download:async()=>{control.downloads++;return new Blob(['${syntheticOriginal}']);},
  saveProject:()=>{throw Error('unexpected remote save');},upload:()=>{throw Error('unexpected remote upload');}
 }};
};
window.seed=async suffix=>{
 const projectId='11111111-1111-4111-8111-11111111111'+suffix,requestId='22222222-2222-4222-8222-22222222222'+suffix,localId='resolution-local-'+suffix;
 const blobId=localId+'-raw';
 await dev.putBlob({id:blobId,filename:'original.bin',blob:new Blob(['${syntheticOriginal}'])});
 const p=await dev.putProject({id:localId,displayName:'Synthetic resolution '+suffix,memo:{freeNote:'Retain scientific interpretation'},sections:[{id:'s',images:{HE:{blobId}},meta:{pixelSizeUm:25}}],rois:[]},{createOnly:true});
 const input=await CloudSavePreflight.withPrepared({storage:dev,localId,expectedStorageRevision:p.storageRevision,projectId,requestId},async ctx=>{
  const value={projectId,requestId,localId,expectedStorageRevision:p.storageRevision,expectedRevision:0,...ctx.snapshot};
  await journal.record(value);return value;
 });
 configure(input);
 await CloudPendingRecovery.recordPendingBaseline(args);
 await CloudPendingRecovery.recordVerifiedWriteFence(args);
 await CloudAuthority.adoptVerifiedAuthority(args);
 control.downloads=0;control.networkReads=0;
 return input;
};
window.snapshot=async input=>{
 const db=await connection.open(),t=db.transaction(['projects','project_index','blobs','blob_pins','preferences'],'readonly');
 const done=new Promise((resolve,reject)=>{t.oncomplete=resolve;t.onabort=()=>reject(t.error);});
 const read=(store,key)=>new Promise((resolve,reject)=>{const r=key===undefined?t.objectStore(store).getAll():t.objectStore(store).get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const [project,index,raw,pins,prefs]=await Promise.all([read('projects',input.localId),read('project_index',input.localId),read('blobs',input.localId+'-raw'),read('blob_pins'),read('preferences')]);
 await done;
 const bytes=await raw.blob.arrayBuffer(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 return {project,index,raw:{id:raw.id,filename:raw.filename,bytes:bytes.byteLength,hash},pins:pins.filter(p=>p.projectId===input.localId),
  authorities:prefs.filter(p=>p.kind==='cloud-authority-development'&&p.localId===input.localId),journal:await journal.read(input.projectId),
  marker:await dev.readCloudAdoptionMarker(input.projectId),fence:await dev.readCloudWriteFence(input.localId)};
};
window.prepareReserved=async({input,initialHistory,requestId})=>{
 const projectId=input.projectId,masterPassword='synthetic-reserved-secret';
 const remote={protocol:1,id:projectId,revision:1,display_name:input.displayName,document:structuredClone(input.document),asset_paths:structuredClone(input.assetPaths),updated_at:initialHistory.resolution.authority.receipt.updated_at};
 const session={protocol:1,bucket:'cloud-originals-v1',token:'a'.repeat(64),expires_at:new Date(Date.now()+600000).toISOString(),project_id:projectId,revision:1};
 const check=(pw,id)=>{if(pw!==masterPassword||id!==projectId)throw Error('wrong reserved fixture scope');};
 const client={getProject:async(pw,id)=>{check(pw,id);return structuredClone(remote);},
  readSession:async(pw,id,revision)=>{check(pw,id);if(revision!==1)throw Error('wrong reserved revision');return structuredClone(session);},
  download:async(id,ticket,assetPath,options)=>{if(id!==projectId||ticket.revision!==1||!input.assetPaths.includes(assetPath)||options.expectedBytes!==new Blob(['${syntheticOriginal}']).size)throw Error('wrong reserved original');return new Blob(['${syntheticOriginal}']);},
  saveProject:()=>{throw Error('unexpected reserved remote save');},upload:()=>{throw Error('unexpected reserved upload');}};
 window.lastReservedClient=client;window.lastReservedPassword=masterPassword;
 const dbName='cloud-base-dev-reserved-'+crypto.randomUUID();window.lastReservedBaseName=dbName;
 const bases=CloudBaseStore.create({dbName,enableDevelopment:true});
 const common={projectId,client,masterPassword},snapshotId=crypto.randomUUID(),selectionId=crypto.randomUUID();
 await bases.capture({...common,snapshotId});
 const selected=await bases.select({...common,snapshotId,selectionId,expectedSelection:null});
 const ownerId=crypto.randomUUID(),draftId=crypto.randomUUID(),commandId=crypto.randomUUID();
 const begun=await bases.beginDraft({...common,ownerId,draftId,commandId,expectedSelection:selected.selection});
 await bases.reserveDraftSave({...common,ownerId,requestId,expectedDraft:begun.draft});
 return CloudUpdateProvenance.prepare({enableDevelopment:true,baseStore:bases,projectId,initialHistory});
};
window.journalUpgradeFixture=async({rows,provenance,blocked,oldVersion})=>{
 const open=(name,version,onUpgrade)=>new Promise((resolve,reject)=>{const r=indexedDB.open(name,version);r.onupgradeneeded=()=>onUpgrade?.(r.result);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const name='cloud-update-dev-upgrade-'+oldVersion+'-'+(blocked?'blocked':'closed');
 const old=await open(name,oldVersion,db=>db.createObjectStore('requests',{keyPath:'id'}));
 await new Promise((resolve,reject)=>{const t=old.transaction('requests','readwrite');for(const row of rows)t.objectStore('requests').add(row);t.oncomplete=resolve;t.onabort=()=>reject(t.error);});
 let changes=0;old.onversionchange=()=>{changes++;if(!blocked)old.close();};
 const upgraded=CloudUpdateJournal.create({dbName:name,enableDevelopment:true});let blockedError=null;
 if(blocked){try{await upgraded.read(rows[0].id);blockedError='unexpected';}catch(e){blockedError=e.code||e.message;}finally{old.close();}}
 const retained=await Promise.all(rows.map(row=>upgraded.read(row.id)));
 const reserved=await upgraded.claimReserved({provenance});
 const db=await open(name,8),version=db.version,stores=[...db.objectStoreNames];db.close();
 let oldError;try{const stale=await open(name,oldVersion);stale.close();oldError='unexpected';}catch(e){oldError=e.name;}
 return {blockedError,changes,version,stores,oldError,retained,reserved};
};
window.updates=CloudUpdateJournal.create({dbName:'cloud-update-dev-browser',enableDevelopment:true});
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
 const unchanged=(before,after)=>{
  for(const key of ['project','index','raw','marker','fence','authorities'])assert.deepEqual(after[key],before[key],key+' retained by resolution');
  assert.deepEqual(after.pins,[],'All borrowed leases released');
  assert.deepEqual(after.journal.input,before.journal.input,'Original request retained exactly');
  assert.equal(after.journal.createdAt,before.journal.createdAt);
  assert.deepEqual(after.journal.verification,before.journal.verification);
 };
 try{
  browser=await chromium.launch({headless:true,channel:'chromium',executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  const context=await browser.newContext(),a=await context.newPage(),b=await context.newPage(),errors=[];
  for(const page of [a,b]){page.on('pageerror',error=>errors.push(error.message));await page.goto(origin);await page.waitForFunction(()=>window.ready);}
  const original=await a.evaluate(()=>seed('1'));
  const history=await a.evaluate(async()=>{await CloudPendingResolution.resolveVerifiedPending(args);return journal.read(args.projectId);});
  const before=await a.evaluate(x=>snapshot(x),original);
  const makeInput=id=>{const value=structuredClone(original);value.expectedRevision=1;value.requestId=id;value.document.originalManifest.requestId=id;return value;};
  const inputs=['44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555'].map(makeInput);
  const results=await Promise.all([a,b].map((page,i)=>page.evaluate(async value=>{try{return {row:await updates.claim(value)};}catch(e){return {error:e.code};}},{input:inputs[i],initialHistory:history})));
  assert.equal(results.filter(x=>x.row).length,1);assert.equal(results.find(x=>x.error).error,'CLOUD_UPDATE_BUSY');
  const winner=results.find(x=>x.row).row;
  assert.deepEqual(await a.evaluate(x=>snapshot(x),original),before);
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await a.evaluate(id=>updates.read(id),winner.id),winner);
  const replay=await a.evaluate(async row=>{try{await updates.claim({input:row.input,initialHistory:row.initialHistory});return 'unexpected';}catch(e){return e.code;}},winner);
  assert.equal(replay,'CLOUD_UPDATE_BUSY');
  const receipt={protocol:1,id:winner.input.projectId,request_id:winner.id,revision:2,updated_at:'2026-12-10T00:00:00Z'};
  const retained=await Promise.all([a,b].map(page=>page.evaluate(value=>updates.retainReceipt(value),{expectedRow:winner,receipt})));
  assert.deepEqual(retained[0],retained[1],'two tabs retain the same first receipt');
  const originalRow=structuredClone(retained[0]);delete originalRow.receiptEvidence;assert.deepEqual(originalRow,winner);
  const stale=await b.evaluate(async value=>{try{await updates.retainReceipt(value);return 'unexpected';}catch(e){return e.code;}},{expectedRow:{...winner,createdAt:'2026-12-08T00:00:00Z'},receipt});
  assert.equal(stale,'CLOUD_UPDATE_STALE');
  const conflict=await b.evaluate(async value=>{try{await updates.retainReceipt(value);return 'unexpected';}catch(e){return e.code;}},{expectedRow:winner,receipt:{...receipt,updated_at:'2026-12-11T00:00:00Z'}});
  assert.equal(conflict,'CLOUD_UPDATE_STALE');
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await a.evaluate(id=>updates.read(id),winner.id),retained[0]);
  assert.deepEqual(await a.evaluate(x=>snapshot(x),original),before);
  const busyAfterReceipt=await a.evaluate(async value=>{try{await updates.claim(value);return 'unexpected';}catch(e){return e.code;}},{input:inputs.find(x=>x.requestId!==winner.id),initialHistory:history});
  assert.equal(busyAfterReceipt,'CLOUD_UPDATE_BUSY');
  const second=await a.evaluate(()=>seed('2'));
  const secondHistory=await a.evaluate(async()=>{await CloudPendingResolution.resolveVerifiedPending(args);return journal.read(args.projectId);});
  const secondBefore=await a.evaluate(x=>snapshot(x),second);
  const next=structuredClone(second);next.expectedRevision=1;next.requestId='77777777-7777-4777-8777-777777777777';next.document.originalManifest.requestId=next.requestId;
  const lost=await a.evaluate(async value=>{try{await updates.claim(value);throw Error('synthetic lost response');}catch(e){return e.message;}},{input:next,initialHistory:secondHistory});
  assert.equal(lost,'synthetic lost response');
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual((await a.evaluate(id=>updates.read(id),next.requestId)).input,next);
  assert.deepEqual(await a.evaluate(x=>snapshot(x),second),secondBefore);
  const pending=await a.evaluate(id=>updates.read(id),next.requestId);
  const receipt2={protocol:1,id:next.projectId,request_id:next.requestId,revision:2,updated_at:receipt.updated_at};
  const receiptLost=await a.evaluate(async value=>{try{await updates.retainReceipt(value);throw Error('synthetic receipt response lost');}catch(e){return e.message;}},{expectedRow:pending,receipt:receipt2});
  assert.equal(receiptLost,'synthetic receipt response lost');
  await a.reload();await a.waitForFunction(()=>window.ready);
  const afterLoss=await a.evaluate(id=>updates.read(id),next.requestId);
  assert.deepEqual(afterLoss.receiptEvidence.receipt,receipt2);
  assert.deepEqual(await a.evaluate(value=>updates.retainReceipt(value),{expectedRow:pending,receipt:receipt2}),afterLoss);
  assert.equal(afterLoss.state,'pending');assert.equal(afterLoss.activeProjectId,next.projectId);
  assert.deepEqual(await a.evaluate(x=>snapshot(x),second),secondBefore);
  // Reserved requests use strict provenance from actual isolated base/draft APIs.
  const third=await a.evaluate(()=>seed('3'));
  const thirdHistory=await a.evaluate(async()=>{await CloudPendingResolution.resolveVerifiedPending(args);return journal.read(args.projectId);});
  const thirdBefore=await a.evaluate(x=>snapshot(x),third);
  const reservedIds=['88888888-8888-4888-8888-888888888888','99999999-9999-4999-8999-999999999999'];
  const proofs=await Promise.all([a,b].map((page,i)=>page.evaluate(value=>prepareReserved(value),{input:third,initialHistory:thirdHistory,requestId:reservedIds[i]})));
  const cancelled=await a.evaluate(async provenance=>{const controller=new AbortController();controller.abort();try{await updates.claimReserved({provenance,signal:controller.signal});return 'unexpected';}catch(e){return e.code;}},proofs[0]);
  assert.equal(cancelled,'CLOUD_UPDATE_CANCELLED');
  assert.equal(await a.evaluate(id=>updates.read(id),reservedIds[0]),null);
  const quota=await a.evaluate(async provenance=>{
   const add=IDBObjectStore.prototype.add;let attempts=0;
   IDBObjectStore.prototype.add=function(...args){if(this.name==='requests'){attempts++;throw new DOMException('synthetic quota','QuotaExceededError');}return add.apply(this,args);};
   try{await updates.claimReserved({provenance});return {error:'unexpected',attempts};}catch(e){return {error:e.name,attempts};}finally{IDBObjectStore.prototype.add=add;}
  },proofs[0]);
  assert.deepEqual(quota,{error:'QuotaExceededError',attempts:1});
  assert.equal(await a.evaluate(id=>updates.read(id),reservedIds[0]),null,'aborted reservation does not leave an active claim');
  const reservedRace=await Promise.all([a,b].map((page,i)=>page.evaluate(async provenance=>{try{return {row:await updates.claimReserved({provenance})};}catch(e){return {error:e.code};}},proofs[i])));
  assert.equal(reservedRace.filter(x=>x.row).length,1);assert.equal(reservedRace.find(x=>x.error).error,'CLOUD_UPDATE_BUSY');
  const reserved=reservedRace.find(x=>x.row).row,proof=proofs.find(p=>p.binding.requestId===reserved.id),otherProof=proofs.find(p=>p.binding.requestId!==reserved.id);
  assert.equal(reserved.kind,'cloud-reserved-update-development');assert.equal(reserved.state,'pending');
  assert.equal(reserved.activeLocalId,third.localId);assert.equal(reserved.activeProjectId,third.projectId);
  assert.equal(reserved.provenance.cacheState,'revalidation-required');
  assert.equal(Object.hasOwn(reserved,'input'),false,'draft generation is never synthesized as local storage revision');
  const exactRetries=await Promise.all([a,b].map(page=>page.evaluate(provenance=>updates.claimReserved({provenance}),proof)));
  for(const retry of exactRetries)assert.deepEqual(retry,reserved,'two-tab exact retries preserve the original timestamp');
  const changedProof=await a.evaluate(value=>prepareReserved(value),{input:third,initialHistory:thirdHistory,requestId:reserved.id});
  assert.notDeepEqual(changedProof,proof);
  assert.equal(await a.evaluate(async provenance=>{try{await updates.claimReserved({provenance});return 'unexpected';}catch(e){return e.code;}},changedProof),'CLOUD_UPDATE_STALE');
  const reservedReceipt={protocol:1,id:third.projectId,request_id:reserved.id,revision:2,updated_at:receipt.updated_at};
  const reservedRetained=await Promise.all([a,b].map(page=>page.evaluate(value=>updates.retainReceipt(value),{expectedRow:reserved,receipt:reservedReceipt})));
  assert.deepEqual(reservedRetained[0],reservedRetained[1]);
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await a.evaluate(id=>updates.read(id),reserved.id),reservedRetained[0]);
  assert.deepEqual(await a.evaluate(provenance=>updates.claimReserved({provenance}),proof),reservedRetained[0],'offline exact retry preserves retained receipt');
  assert.equal(await a.evaluate(async provenance=>{try{await updates.claimReserved({provenance});return 'unexpected';}catch(e){return e.code;}},otherProof),'CLOUD_UPDATE_BUSY','receipt does not release reserved claim');
  const legacyThird=structuredClone(third);legacyThird.expectedRevision=1;legacyThird.requestId=otherProof.binding.requestId;legacyThird.document.originalManifest.requestId=legacyThird.requestId;
  assert.equal(await a.evaluate(async value=>{try{await updates.claim(value);return 'unexpected';}catch(e){return e.code;}},{input:legacyThird,initialHistory:thirdHistory}),'CLOUD_UPDATE_BUSY','reserved request blocks legacy claim');
  const firstProof=await a.evaluate(value=>prepareReserved(value),{input:original,initialHistory:history,requestId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'});
  assert.equal(await a.evaluate(async provenance=>{try{await updates.claimReserved({provenance});return 'unexpected';}catch(e){return e.code;}},firstProof),'CLOUD_UPDATE_BUSY','legacy request blocks reserved claim');
  assert.deepEqual(await a.evaluate(x=>snapshot(x),third),thirdBefore,'new claim and receipt preserve original bytes, science, fence and initial resolved history');
  assert.deepEqual(await a.evaluate(x=>snapshot(x),original),before);
  assert.deepEqual(await a.evaluate(x=>snapshot(x),second),secondBefore);

  // A successful transaction followed by response loss remains discoverable.
  const fourth=await a.evaluate(()=>seed('4'));
  const fourthHistory=await a.evaluate(async()=>{await CloudPendingResolution.resolveVerifiedPending(args);return journal.read(args.projectId);});
  const fourthBefore=await a.evaluate(x=>snapshot(x),fourth);
  const lostProof=await a.evaluate(value=>prepareReserved(value),{input:fourth,initialHistory:fourthHistory,requestId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'});
  const lostBaseDb=await a.evaluate(()=>lastReservedBaseName);
  const reservedLost=await a.evaluate(async provenance=>{try{await updates.claimReserved({provenance});throw Error('synthetic reserved response lost');}catch(e){return e.message;}},lostProof);
  assert.equal(reservedLost,'synthetic reserved response lost');
  await a.reload();await a.waitForFunction(()=>window.ready);
  const recovered=await a.evaluate(id=>updates.read(id),lostProof.binding.requestId);
  assert.deepEqual(recovered.provenance,lostProof);
  assert.deepEqual(await b.evaluate(provenance=>updates.claimReserved({provenance}),lostProof),recovered);
  assert.equal(recovered.activeLocalId,fourth.localId);assert.equal(recovered.state,'pending');
  assert.deepEqual(await a.evaluate(x=>snapshot(x),fourth),fourthBefore);

  for(const oldVersion of [1,2,3,4,5,6,7])for(const blocked of [false,true]){
   const previousRows=structuredClone(oldVersion>=2?[retained[0],afterLoss,reservedRetained[0]]:[retained[0],afterLoss]);
   if(oldVersion===3)previousRows[2].sendAttempt={protocol:1,attemptId:'12121212-1212-4212-8212-121212121212',requestId:proof.binding.requestId,bindingSha256:proof.bindingSha256,startedAt:receipt.updated_at};
   const upgraded=await a.evaluate(value=>journalUpgradeFixture(value),{rows:previousRows,provenance:proof,blocked,oldVersion});
   assert.equal(upgraded.version,8);assert.deepEqual(upgraded.stores,['requests']);
   assert.equal(upgraded.changes,1);assert.equal(upgraded.oldError,'VersionError');
   assert.equal(upgraded.blockedError,blocked?'CLOUD_UPDATE_BLOCKED':null);
   assert.deepEqual(upgraded.retained,previousRows,'v1/v2/v3 upgrade retains legacy/reserved rows and receipts');
   if(oldVersion>=2)assert.deepEqual(upgraded.reserved,previousRows[2]);
   assert.deepEqual(upgraded.reserved.provenance,proof);assert.equal(upgraded.reserved.state,'pending');
  }
  const fifth=await a.evaluate(()=>seed('5'));
  const fifthHistory=await a.evaluate(async()=>{await CloudPendingResolution.resolveVerifiedPending(args);return journal.read(args.projectId);});
  const fifthBefore=await a.evaluate(x=>snapshot(x),fifth);
  const bindingProof=await a.evaluate(value=>prepareReserved(value),{input:fifth,initialHistory:fifthHistory,requestId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc'});
  const bindingDb=await a.evaluate(()=>lastReservedBaseName);
  const bind=async(page,mode)=>page.evaluate(async({proof,dbName,mode})=>{
   const baseStore=CloudBaseStore.create({dbName,enableDevelopment:true});
   const updateJournal={read:(...x)=>updates.read(...x),claimReserved:async input=>{const row=await updates.claimReserved(input);if(mode==='lost')throw Error('binding response lost');return row;}};
   try{return {result:await CloudUpdateBinding.bindReserved({enableDevelopment:true,expectedProvenance:proof,initialJournal:journal,storage:dev,baseStore,updateJournal})};}catch(e){return {error:e.code||e.message};}
  },{proof:bindingProof,dbName:bindingDb,mode});
  const bindings=await Promise.all([bind(a),bind(b)]);assert.ok(bindings[0].result);assert.deepEqual(bindings[0],bindings[1]);
  assert.equal(bindings[0].result.cacheState,'revalidation-required');
  const gate=await a.evaluate(async({proof,dbName})=>{
   const baseStore=CloudBaseStore.create({dbName,enableDevelopment:true});
   const input={enableDevelopment:true,expectedProvenance:proof,initialJournal:journal,storage:dev,baseStore,updateJournal:updates,client:lastReservedClient,masterPassword:lastReservedPassword};
   const success=await CloudUpdateBinding.verifyReservedBase(input);
   const get=lastReservedClient.getProject;let failure;
   lastReservedClient.getProject=async(...args)=>({...await get(...args),revision:2});
   try{await CloudUpdateBinding.verifyReservedBase(input);failure='unexpected';}catch(e){failure=e.code;}finally{lastReservedClient.getProject=get;}
   return {success,failure,retained:await updates.read(proof.binding.requestId)};
  },{proof:bindingProof,dbName:bindingDb});
  assert.equal(gate.success.state,'verified-reserved-update-base');assert.equal(gate.success.cacheState,'revalidation-required');
  assert.equal(gate.failure,'CLOUD_BASE_REMOTE_CHANGED');assert.deepEqual(gate.retained,bindings[0].result.row);

  assert.deepEqual(await bind(a,'lost'),{error:'binding response lost'});
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await bind(a),bindings[0]);
  assert.deepEqual(await a.evaluate(x=>snapshot(x),fifth),fifthBefore);
  const attemptExpected=bindings[0].result.row;
  const attemptId='12121212-1212-4212-8212-121212121212',otherAttempt='13131313-1313-4313-8313-131313131313';
  const attemptQuota=await a.evaluate(async expectedRow=>{
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(...args){if(this.name==='requests')throw new DOMException('synthetic quota','QuotaExceededError');return put.apply(this,args);};
   try{await updates.recordSendAttempt({expectedRow,attemptId:'12121212-1212-4212-8212-121212121212'});return 'unexpected';}catch(e){return e.name;}finally{IDBObjectStore.prototype.put=put;}
  },attemptExpected);
  assert.equal(attemptQuota,'QuotaExceededError');assert.deepEqual(await a.evaluate(id=>updates.read(id),attemptExpected.id),attemptExpected);
  const attemptRace=await Promise.all([a,b].map((page,i)=>page.evaluate(async value=>{try{return {result:await updates.recordSendAttempt(value)};}catch(e){return {error:e.code};}},{expectedRow:attemptExpected,attemptId:i?otherAttempt:attemptId})));
  assert.equal(attemptRace.filter(x=>x.result).length,1);assert.equal(attemptRace.find(x=>x.error).error,'CLOUD_UPDATE_RECOVERY_REQUIRED');
  const attempted=attemptRace.find(x=>x.result).result;assert.equal(attempted.state,'recorded-update-send-attempt');assert.equal(attempted.cacheState,'revalidation-required');
  for(const id of [attemptId,otherAttempt])assert.equal(await a.evaluate(async value=>{try{await updates.recordSendAttempt(value);return 'unexpected';}catch(e){return e.code;}},{expectedRow:attemptExpected,attemptId:id}),'CLOUD_UPDATE_RECOVERY_REQUIRED');
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await a.evaluate(id=>updates.read(id),attemptExpected.id),attempted.row);
  assert.deepEqual((await bind(a)).result.row,attempted.row,'historical binding retry preserves one-way attempt');
  const guard=await a.evaluate(async({proof,dbName})=>{
   let network=0;const baseStore=CloudBaseStore.create({dbName,enableDevelopment:true});
   const client={getProject:async()=>{network++;throw Error('unexpected network');},readSession:async()=>{network++;},download:async()=>{network++;}};
   try{await CloudUpdateBinding.verifyReservedBase({enableDevelopment:true,expectedProvenance:proof,initialJournal:journal,storage:dev,baseStore,updateJournal:updates,client,masterPassword:'synthetic'});return {error:'unexpected',network};}catch(e){return {error:e.code,network};}
  },{proof:bindingProof,dbName:bindingDb});
  assert.deepEqual(guard,{error:'CLOUD_BINDING_ATTEMPT_REQUIRES_RECOVERY',network:0});
  const attemptReceipt={protocol:1,id:fifth.projectId,request_id:attemptExpected.id,revision:2,updated_at:receipt.updated_at};
  const completedAttempt=await a.evaluate(value=>updates.retainReceipt(value),{expectedRow:attempted.row,receipt:attemptReceipt});assert.deepEqual(completedAttempt.sendAttempt,attempted.row.sendAttempt);assert.equal(completedAttempt.state,'pending');
  assert.deepEqual(await a.evaluate(x=>snapshot(x),fifth),fifthBefore);
  // Another isolated request loses its response immediately after committing.
  const loss=await a.evaluate(async({expectedRow,attemptId})=>{try{await updates.recordSendAttempt({expectedRow,attemptId});throw Error('attempt response lost');}catch(e){return e.message;}},{expectedRow:recovered,attemptId});
  assert.equal(loss,'attempt response lost');
  await a.reload();await a.waitForFunction(()=>window.ready);
  const lossRow=await a.evaluate(id=>updates.read(id),recovered.id);assert.equal(lossRow.sendAttempt.attemptId,attemptId);
  assert.equal(await a.evaluate(async value=>{try{await updates.recordSendAttempt(value);return 'unexpected';}catch(e){return e.code;}},{expectedRow:recovered,attemptId}),'CLOUD_UPDATE_RECOVERY_REQUIRED');
  assert.deepEqual(await a.evaluate(x=>snapshot(x),fourth),fourthBefore);
  const recoverReceipt=async(page,proof,dbName,receipt)=>page.evaluate(async({proof,dbName,receipt})=>{
   const baseStore=CloudBaseStore.create({dbName,enableDevelopment:true});
   const client={recoverReceipt:async(pw,payload)=>{
    if(pw!=='synthetic-recovery'||JSON.stringify(payload)!==JSON.stringify(proof.binding.reservation.payload))throw Error('wrong recovery payload');
    return receipt;
   },saveProject:()=>{throw Error('unexpected send');}};
   return CloudUpdateBinding.recoverReservedReceipt({enableDevelopment:true,expectedProvenance:proof,initialJournal:journal,storage:dev,baseStore,updateJournal:updates,client,masterPassword:'synthetic-recovery'});
  },{proof,dbName,receipt});
  const receiptRetries=await Promise.all([a,b].map(page=>recoverReceipt(page,bindingProof,bindingDb,attemptReceipt)));
  assert.deepEqual(receiptRetries[0],receiptRetries[1]);assert.equal(receiptRetries[0].state,'retained-reserved-update-receipt');assert.deepEqual(receiptRetries[0].row,completedAttempt);
  const absentReceipt=await recoverReceipt(a,lostProof,lostBaseDb,null);assert.equal(absentReceipt.state,'reserved-update-receipt-absent');assert.deepEqual(absentReceipt.row,lossRow);
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await recoverReceipt(a,bindingProof,bindingDb,attemptReceipt),receiptRetries[0]);
  assert.deepEqual(await a.evaluate(x=>snapshot(x),fifth),fifthBefore);assert.deepEqual(await a.evaluate(x=>snapshot(x),fourth),fourthBefore);
  const sixth=await a.evaluate(()=>seed('6'));
  const sixthHistory=await a.evaluate(async()=>{await CloudPendingResolution.resolveVerifiedPending(args);return journal.read(args.projectId);});
  const sixthBefore=await a.evaluate(x=>snapshot(x),sixth);
  const sendProof=await a.evaluate(value=>prepareReserved(value),{input:sixth,initialHistory:sixthHistory,requestId:'dededede-dede-4ede-8ede-dededededede'});
  const sendBaseDb=await a.evaluate(()=>lastReservedBaseName);
  const sentResult=await a.evaluate(async proof=>{
   const baseStore=CloudBaseStore.create({dbName:lastReservedBaseName,enableDevelopment:true});let saves=0;
   const client={...lastReservedClient,uploadSession:async(pw,pid,rid,rev)=>{if(rev!==1)throw Error('wrong base');return {protocol:1,bucket:'cloud-originals-v1',object_prefix:pid+'/'+rid+'/',token:'a'.repeat(64),expires_at:new Date(Date.now()+60000).toISOString()};},saveProject:async(pw,input)=>{saves++;const {session,...payload}=input;if(JSON.stringify(payload)!==JSON.stringify(proof.binding.reservation.payload))throw Error('wrong save payload');return {protocol:1,id:payload.projectId,request_id:payload.requestId,revision:2,updated_at:new Date().toISOString()};}};
   const input={enableDevelopment:true,expectedProvenance:proof,initialJournal:journal,storage:dev,baseStore,updateJournal:updates,client,masterPassword:lastReservedPassword,attemptId:crypto.randomUUID()};
   const result=await CloudUpdateBinding.sendReserved(input);let retry;
   try{await CloudUpdateBinding.sendReserved(input);retry='unexpected';}catch(e){retry=e.code;}
   return {result,retry,saves};
  },sendProof);
  assert.equal(sentResult.result.state,'sent-reserved-update-receipt-retained');assert.equal(sentResult.result.cacheState,'revalidation-required');assert.equal(sentResult.saves,1);assert.equal(sentResult.retry,'CLOUD_BINDING_ATTEMPT_REQUIRES_RECOVERY');
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await a.evaluate(id=>updates.read(id),sendProof.binding.requestId),sentResult.result.row);
  assert.deepEqual(await a.evaluate(x=>snapshot(x),sixth),sixthBefore);
  const verifyResult=async(page,revision=2,originalBytes=syntheticOriginal)=>page.evaluate(async({proof,dbName,receipt,original,revision})=>{
   const payload=proof.binding.reservation.payload,baseStore=CloudBaseStore.create({dbName,enableDevelopment:true});
   let downloads=0;
   const client={recoverReceipt:async()=>receipt,getProject:async()=>({protocol:1,id:payload.projectId,revision,display_name:payload.displayName,document:structuredClone(payload.document),asset_paths:structuredClone(payload.assetPaths),updated_at:receipt.updated_at}),
    readSession:async(pw,id,rev)=>({protocol:1,bucket:'cloud-originals-v1',project_id:id,revision:rev,token:'a'.repeat(64),expires_at:new Date(Date.now()+60000).toISOString()}),
    download:async()=>{downloads++;return new Blob([original]);},saveProject:()=>{throw Error('unexpected resend');}};
   try{return {result:await CloudUpdateBinding.verifyReservedResult({enableDevelopment:true,expectedProvenance:proof,initialJournal:journal,storage:dev,baseStore,updateJournal:updates,client,masterPassword:'synthetic-result'}),downloads};}catch(e){return {error:e.code,downloads};}
  },{proof:sendProof,dbName:sendBaseDb,receipt:sentResult.result.row.receiptEvidence.receipt,original:originalBytes,revision});
  const verifiedResults=await Promise.all([a,b].map(page=>verifyResult(page)));
  for(const value of verifiedResults)assert.equal(value.error,undefined,JSON.stringify(value));
  assert.deepEqual(verifiedResults[0],verifiedResults[1]);assert.equal(verifiedResults[0].result.state,'verified-reserved-update-result');assert.equal(verifiedResults[0].result.cacheState,'revalidation-required');assert.equal(verifiedResults[0].downloads,1);assert.deepEqual(verifiedResults[0].result.row,sentResult.result.row);
  assert.deepEqual(await verifyResult(a,2,syntheticOriginal.toUpperCase()),{error:'CLOUD_ORIGINAL_MISMATCH',downloads:1});
  assert.deepEqual(await verifyResult(a,3),{error:'CLOUD_BINDING_RESULT_CHANGED',downloads:0});
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await verifyResult(a),verifiedResults[0]);
  assert.deepEqual(await a.evaluate(id=>updates.read(id),sendProof.binding.requestId),sentResult.result.row);
  assert.deepEqual(await a.evaluate(x=>snapshot(x),sixth),sixthBefore);
  const captureResult=async(page,mode='normal',targetDb=sendBaseDb)=>page.evaluate(async({proof,dbName,receipt,original,mode})=>{
   const payload=proof.binding.reservation.payload,baseStore=CloudBaseStore.create({dbName,enableDevelopment:true}),controller=new AbortController();let revision=mode.endsWith('-later')?3:2,saves=0,network=0;
   const client={recoverReceipt:async()=>receipt,getProject:async()=>({protocol:1,id:payload.projectId,revision,display_name:payload.displayName,document:structuredClone(payload.document),asset_paths:structuredClone(payload.assetPaths),updated_at:receipt.updated_at}),
    readSession:async(pw,id,rev)=>({protocol:1,bucket:'cloud-originals-v1',project_id:id,revision:rev,token:'a'.repeat(64),expires_at:new Date(Date.now()+60000).toISOString()}),
    download:async()=>{if(mode==='offline')throw Error('offline');return new Blob([(mode==='corrupt'||mode==='closure-corrupt'||mode==='intent-corrupt'||mode==='base-closure-corrupt'||mode==='record-base-closure-corrupt'||mode==='verify-base-closure-corrupt'||mode==='reservation-end-corrupt')?original.toUpperCase():original]);},saveProject:()=>{saves++;throw Error('unexpected resend');}};
   for(const key of ['recoverReceipt','getProject','readSession','download']){const original=client[key];client[key]=async(...args)=>{network++;if(mode==='resolve-history'||mode==='intent-history'||mode==='terminate-history'||mode==='reservation-end-history')throw Error('recovery network forbidden');return original(...args);};}
   const record=updates.recordResultSnapshot,put=IDBObjectStore.prototype.put,add=IDBObjectStore.prototype.add;
   if(mode==='reservation-end-quota')IDBObjectStore.prototype.add=function(value,...rest){if(this.name==='reservationTerminations')throw new DOMException('synthetic quota','QuotaExceededError');return add.call(this,value,...rest);};
   if(mode==='reservation-end-lost'){const write=baseStore.terminateSaveReservation;baseStore.terminateSaveReservation=async input=>{await write(input);throw Error('reservation termination response lost');};}
   if(mode==='record-base-closure-quota')IDBObjectStore.prototype.add=function(value,...rest){if(this.name==='resultClosures')throw new DOMException('synthetic quota','QuotaExceededError');return add.call(this,value,...rest);};
   if(mode==='record-base-closure-lost'){const record=baseStore.recordResultClosure;baseStore.recordResultClosure=async input=>{await record(input);throw Error('base closure response lost');};}
   if(mode==='adopt-quota')IDBObjectStore.prototype.add=function(value,...rest){if(this.name==='resultAdoptions')throw new DOMException('synthetic quota','QuotaExceededError');return add.call(this,value,...rest);};
   if(mode==='adopt-lost'){const adopt=baseStore.adoptReservedResult;baseStore.adoptReservedResult=async input=>{await adopt(input);throw Error('adoption response lost');};}
   if(mode==='terminate-quota')IDBObjectStore.prototype.put=function(value,...rest){if(this.name==='requests'&&value.claimTermination)throw new DOMException('synthetic quota','QuotaExceededError');return put.call(this,value,...rest);};
   if(mode==='intent-quota')IDBObjectStore.prototype.put=function(value,...rest){if(this.name==='requests'&&value.closureIntent)throw new DOMException('synthetic quota','QuotaExceededError');return put.call(this,value,...rest);};
   if(mode==='resolve-quota')IDBObjectStore.prototype.put=function(value,...rest){if(this.name==='requests'&&value.state==='resolved')throw new DOMException('synthetic quota','QuotaExceededError');return put.call(this,value,...rest);};
   if(mode==='quota')IDBObjectStore.prototype.put=function(value,...rest){if(this.name==='requests'&&value.resultSnapshot)throw new DOMException('synthetic quota','QuotaExceededError');return put.call(this,value,...rest);};
   const wrapped={...updates,recordResultSnapshot:async input=>{
    const row=await record(input);
    if(mode==='lost')throw Error('association response lost');
    if(mode==='advance')revision=3;
    if(mode==='cancel')controller.abort();
    return row;
   }};
   if(mode==='resolve-lost')wrapped.resolveResultAdoption=async input=>{await updates.resolveResultAdoption(input);throw Error('resolution response lost');};
   if(mode==='terminate-lost')wrapped.terminateClaim=async input=>{await updates.terminateClaim(input);throw Error('termination response lost');};
   if(mode==='intent-lost')wrapped.recordClosureIntent=async input=>{await updates.recordClosureIntent(input);throw Error('intent response lost');};
   try{return {result:await CloudUpdateBinding[mode.startsWith('reservation-end')?'terminateReservedReservation':mode.startsWith('terminate-prepare')?'prepareClaimTermination':mode.startsWith('terminate')?'terminateReservedClaim':mode.startsWith('verify-base-closure')?'verifyBaseClosure':mode.startsWith('record-base-closure')?'recordBaseClosure':mode.startsWith('base-closure')?'prepareBaseClosure':mode.startsWith('intent')?'recordResolvedClosure':mode.startsWith('closure')?'verifyResolvedResultForClosure':mode.startsWith('resolve')?'resolveReservedResult':mode.startsWith('verify-adoption')?'verifyResultAdoption':mode.startsWith('adopt')?'adoptReservedResult':mode==='prepare'?'prepareResultAdoption':'captureReservedResult']({enableDevelopment:true,expectedProvenance:proof,initialJournal:journal,storage:dev,baseStore,updateJournal:wrapped,client,masterPassword:'synthetic-result',signal:controller.signal}),saves,...((mode.startsWith('resolve')||mode.startsWith('intent')||mode.startsWith('terminate')||mode.startsWith('reservation-end'))?{network}:{})};}
   catch(e){return {error:typeof e.code==='string'?e.code:e.name,message:e.message,saves};}
   finally{IDBObjectStore.prototype.put=put;IDBObjectStore.prototype.add=add;}
  },{proof:sendProof,dbName:targetDb,receipt:sentResult.result.row.receiptEvidence.receipt,original:syntheticOriginal,mode});
  const storedResult=async()=>a.evaluate(async({dbName,id})=>{
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(dbName);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   const row=await new Promise((resolve,reject)=>{const r=db.transaction('snapshots').objectStore('snapshots').get(id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});db.close();
   return row?{...row,originals:await Promise.all(row.originals.map(async o=>({...o,blob:await o.blob.text()})))}:null;
  },{dbName:sendBaseDb,id:sendProof.binding.requestId});
  const quotaResult=await captureResult(a,'quota');assert.equal(quotaResult.error,'QuotaExceededError');assert.equal(quotaResult.saves,0);
  const baseOnly=await storedResult();assert.ok(baseOnly);assert.equal(baseOnly.snapshot.revision,2);assert.equal(baseOnly.originals[0].blob,syntheticOriginal);
  assert.deepEqual(await a.evaluate(id=>updates.read(id),sendProof.binding.requestId),sentResult.result.row,'journal quota retains Base-only result and receipt/claim');
  const captures=await Promise.all([a,b].map(page=>captureResult(page)));
  assert.ok(captures.some(value=>value.result),JSON.stringify(captures));
  for(const value of captures){assert.equal(value.saves,0);if(value.error)assert.equal(value.error,'CLOUD_BINDING_JOURNAL_CHANGED');}
  const linkedResult=await captureResult(a);assert.equal(linkedResult.error,undefined,JSON.stringify(linkedResult));
  assert.equal(linkedResult.result.state,'recorded-reserved-update-result-snapshot');assert.equal(linkedResult.result.cacheState,'revalidation-required');
  const linkedRow=linkedResult.result.row;assert.equal(linkedRow.state,'pending');assert.equal(linkedRow.activeLocalId,sendProof.binding.origin.localId);assert.equal(linkedRow.resultSnapshot.snapshot.snapshotId,sendProof.binding.requestId);assert.equal(linkedRow.resultSnapshot.snapshot.snapshotSha256,baseOnly.snapshotSha256);
  assert.deepEqual(await storedResult(),baseOnly,'first snapshot row, original bytes and creation time preserved');
  for(const mode of ['lost','advance','cancel','offline','corrupt']){
   const failed=await captureResult(a,mode);assert.equal(failed.result,undefined,JSON.stringify(failed));assert.equal(failed.saves,0);
   if(mode==='lost')assert.equal(failed.message,'association response lost');
   if(mode==='advance')assert.equal(failed.error,'CLOUD_BASE_EXPECTED_MISMATCH');
   if(mode==='cancel')assert.equal(failed.error,'CLOUD_BINDING_CANCELLED');
   if(mode==='offline')assert.equal(failed.message,'offline');
   if(mode==='corrupt')assert.equal(failed.error,'CLOUD_ORIGINAL_MISMATCH');
   assert.deepEqual(await a.evaluate(id=>updates.read(id),sendProof.binding.requestId),linkedRow);
   assert.deepEqual(await storedResult(),baseOnly);
  }
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await captureResult(a),linkedResult,'reload retries revalidate without replacing the association');
  assert.deepEqual(await storedResult(),baseOnly);
  assert.deepEqual(await a.evaluate(x=>snapshot(x),sixth),sixthBefore);
  const prepared=await Promise.all([a,b].map(page=>captureResult(page,'prepare')));
  for(const value of prepared)assert.equal(value.error,undefined,JSON.stringify(value));
  assert.deepEqual(prepared[0],prepared[1]);assert.equal(prepared[0].result.state,'prepared-reserved-update-adoption');
  assert.equal(prepared[0].result.cacheState,'revalidation-required');assert.deepEqual(prepared[0].result.proposal.expectedJournal,linkedRow);
  assert.deepEqual(prepared[0].result.proposal.origin,sendProof.binding.origin);
  assert.deepEqual(prepared[0].result.proposal.target,linkedRow.resultSnapshot.snapshot);
  await a.reload();await a.waitForFunction(()=>window.ready);
  assert.deepEqual(await captureResult(a,'prepare'),prepared[0]);assert.deepEqual(await storedResult(),baseOnly);
  assert.deepEqual(await a.evaluate(x=>snapshot(x),sixth),sixthBefore);
  const adoptionQuota=await captureResult(a,'adopt-quota');assert.equal(adoptionQuota.error,'QuotaExceededError');
  const adoptionState=page=>page.evaluate(async({dbName,projectId})=>{const base=CloudBaseStore.create({dbName,enableDevelopment:true});return {adoption:await base.readResultAdoption(projectId),selection:await base.readSelection(projectId),draft:await base.readDraft(projectId),reservation:await base.readSaveReservation(projectId)};},{dbName:sendBaseDb,projectId:sendProof.binding.projectId});
  assert.equal((await adoptionState(a)).adoption,null);
  const lostAdoption=await captureResult(a,'adopt-lost');assert.equal(lostAdoption.message,'adoption response lost');
  const closed=await adoptionState(a);assert.equal(closed.draft,null);assert.equal(closed.selection.selection.snapshotId,sendProof.binding.requestId);assert.deepEqual(closed.reservation.reservation,sendProof.binding.reservation);
  const adopted=await Promise.all([a,b].map(page=>captureResult(page,'adopt')));
  for(const value of adopted)assert.equal(value.error,undefined,JSON.stringify(value));
  assert.deepEqual(adopted[0],adopted[1]);assert.equal(adopted[0].result.state,'adopted-reserved-update-result');assert.deepEqual(adopted[0].result.row,linkedRow);assert.deepEqual(adopted[0].result.adoption,closed.adoption.adoption);
  await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await captureResult(a,'adopt'),adopted[0]);assert.deepEqual(await adoptionState(a),closed);
  assert.deepEqual(await storedResult(),baseOnly);assert.deepEqual(await a.evaluate(x=>snapshot(x),sixth),sixthBefore);
  assert.deepEqual(await a.evaluate(id=>updates.read(id),sendProof.binding.requestId),linkedRow);
  const verifiedAdoptions=await Promise.all([a,b].map(page=>captureResult(page,'verify-adoption')));
  for(const value of verifiedAdoptions)assert.equal(value.error,undefined,JSON.stringify(value));
  assert.deepEqual(verifiedAdoptions[0],verifiedAdoptions[1]);assert.equal(verifiedAdoptions[0].result.state,'verified-reserved-update-adoption');assert.deepEqual(verifiedAdoptions[0].result.adoption,closed.adoption.adoption);
  assert.equal((await captureResult(a,'verify-adoption-later')).error,'CLOUD_BINDING_RESULT_CHANGED');
  await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await captureResult(a,'verify-adoption'),verifiedAdoptions[0]);
  assert.deepEqual(await adoptionState(a),closed);assert.deepEqual(await storedResult(),baseOnly);assert.deepEqual(await a.evaluate(id=>updates.read(id),sendProof.binding.requestId),linkedRow);
  assert.equal((await captureResult(a,'resolve-later')).error,'CLOUD_BINDING_RESULT_CHANGED');
  assert.equal((await captureResult(a,'resolve-quota')).error,'QuotaExceededError');
  assert.deepEqual(await a.evaluate(id=>updates.read(id),sendProof.binding.requestId),linkedRow);
  const resolutionLost=await captureResult(a,'resolve-lost');assert.equal(resolutionLost.message,'resolution response lost');
  const resolvedRow=await a.evaluate(id=>updates.read(id),sendProof.binding.requestId);assert.equal(resolvedRow.state,'resolved');
  const originalPending=structuredClone(resolvedRow);delete originalPending.resolution;originalPending.state='pending';assert.deepEqual(originalPending,linkedRow);
  const recoveries=await Promise.all([a,b].map(page=>captureResult(page,'resolve-history')));
  for(const value of recoveries){assert.equal(value.error,undefined,JSON.stringify(value));assert.equal(value.network,0);assert.equal(value.saves,0);assert.equal(value.result.state,'resolved-reserved-update-history');assert.deepEqual(value.result.row,resolvedRow);}
  await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await captureResult(a,'resolve-history'),recoveries[0]);
  assert.equal((await captureResult(a,'verify-adoption')).error,'CLOUD_BINDING_RESOLVED');
  assert.deepEqual(await adoptionState(a),closed);assert.deepEqual(await storedResult(),baseOnly);assert.deepEqual(await a.evaluate(x=>snapshot(x),sixth),sixthBefore);
  const replaceResultOriginal=async text=>a.evaluate(async({dbName,id,text})=>{const r=indexedDB.open(dbName);const db=await new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});await new Promise((resolve,reject)=>{const tx=db.transaction('snapshots','readwrite'),store=tx.objectStore('snapshots'),r=store.get(id);r.onsuccess=()=>{const row=r.result;row.originals[0].blob=new Blob([text]);store.put(row);};tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();},{dbName:sendBaseDb,id:sendProof.binding.requestId,text});
  await replaceResultOriginal(syntheticOriginal.toUpperCase());
  const corruptRecovery=await captureResult(a,'resolve-history');assert.equal(corruptRecovery.error,'CLOUD_ORIGINAL_MISMATCH');
  assert.deepEqual(await a.evaluate(id=>updates.read(id),sendProof.binding.requestId),resolvedRow);
  await replaceResultOriginal(syntheticOriginal);assert.deepEqual(await captureResult(a,'resolve-history'),recoveries[0]);assert.deepEqual(await storedResult(),baseOnly);
  const closures=await Promise.all([a,b].map(page=>captureResult(page,'closure')));
  for(const value of closures){assert.equal(value.error,undefined,JSON.stringify(value));assert.equal(value.result.state,'verified-resolved-update-for-closure');assert.deepEqual(value.result.row,resolvedRow);assert.equal(value.saves,0);}
  assert.deepEqual(closures[0],closures[1]);assert.equal((await captureResult(a,'closure-later')).error,'CLOUD_BASE_REMOTE_CHANGED');
  assert.equal((await captureResult(a,'closure-corrupt')).error,'CLOUD_ORIGINAL_MISMATCH');
  await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await captureResult(a,'closure'),closures[0]);
  assert.deepEqual(await adoptionState(a),closed);assert.deepEqual(await storedResult(),baseOnly);assert.deepEqual(await a.evaluate(x=>snapshot(x),sixth),sixthBefore);
  assert.deepEqual(await a.evaluate(id=>updates.read(id),sendProof.binding.requestId),resolvedRow);
  assert.equal((await captureResult(a,'intent-later')).error,'CLOUD_BASE_REMOTE_CHANGED');
  assert.equal((await captureResult(a,'intent-corrupt')).error,'CLOUD_ORIGINAL_MISMATCH');
  assert.equal((await captureResult(a,'intent-quota')).error,'QuotaExceededError');
  assert.deepEqual(await a.evaluate(id=>updates.read(id),sendProof.binding.requestId),resolvedRow);
  const intentLost=await captureResult(a,'intent-lost');assert.equal(intentLost.message,'intent response lost');
  const intentRow=await a.evaluate(id=>updates.read(id),sendProof.binding.requestId);assert.ok(intentRow.closureIntent);
  const beforeIntent=structuredClone(intentRow);delete beforeIntent.closureIntent;assert.deepEqual(beforeIntent,resolvedRow);
  const intents=await Promise.all([a,b].map(page=>captureResult(page,'intent-history')));
  for(const value of intents){assert.equal(value.error,undefined,JSON.stringify(value));assert.equal(value.network,0);assert.equal(value.saves,0);assert.equal(value.result.state,'recovered-resolved-update-closure-intent');assert.deepEqual(value.result.row,intentRow);}
  await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await captureResult(a,'intent-history'),intents[0]);
  await replaceResultOriginal(syntheticOriginal.toUpperCase());assert.equal((await captureResult(a,'intent-history')).error,'CLOUD_ORIGINAL_MISMATCH');
  assert.deepEqual(await a.evaluate(id=>updates.read(id),sendProof.binding.requestId),intentRow);await replaceResultOriginal(syntheticOriginal);
  assert.deepEqual(await adoptionState(a),closed);assert.deepEqual(await storedResult(),baseOnly);assert.deepEqual(await a.evaluate(x=>snapshot(x),sixth),sixthBefore);
  const baseClosures=await Promise.all([a,b].map(page=>captureResult(page,'base-closure')));
  for(const value of baseClosures){assert.equal(value.error,undefined,JSON.stringify(value));assert.equal(value.result.state,'prepared-cloud-base-closure');assert.deepEqual(value.result.proposal.expectedJournal,intentRow);assert.deepEqual(value.result.proposal.expectedAdoption,closed.adoption.adoption);assert.equal(value.saves,0);}
  assert.deepEqual(baseClosures[0],baseClosures[1]);
  assert.equal((await captureResult(a,'base-closure-later')).error,'CLOUD_BASE_REMOTE_CHANGED');
  assert.equal((await captureResult(a,'base-closure-corrupt')).error,'CLOUD_ORIGINAL_MISMATCH');
  await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await captureResult(a,'base-closure'),baseClosures[0]);
  assert.deepEqual(await a.evaluate(id=>updates.read(id),sendProof.binding.requestId),intentRow);
  assert.deepEqual(await adoptionState(a),closed);assert.deepEqual(await storedResult(),baseOnly);assert.deepEqual(await a.evaluate(x=>snapshot(x),sixth),sixthBefore);
  // A real v5 database with adopted work upgrades without losing its old originals/history.
  const upgradedAdoption=await a.evaluate(async({dbName,projectId})=>{
   const open=(name,version,upgrade)=>new Promise((resolve,reject)=>{const r=indexedDB.open(name,version);r.onupgradeneeded=()=>upgrade?.(r.result);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   const source=await open(dbName),names=[...source.objectStoreNames].filter(n=>!['resultClosures','reservationTerminations','requestHeads'].includes(n));
   const stored=await new Promise((resolve,reject)=>{const t=source.transaction(names),requests=Object.fromEntries(names.map(n=>[n,t.objectStore(n).getAll()]));t.oncomplete=()=>resolve(Object.fromEntries(names.map(n=>[n,requests[n].result])));t.onabort=()=>reject(t.error);});source.close();
   const targetName=dbName+'-v5-adopted',old=await open(targetName,5,db=>{
    for(const name of names){const store=db.createObjectStore(name,{keyPath:['selectionHeads','draftHeads'].includes(name)?'projectId':'id'});
     if(['selectionHistory','draftHistory','saveReservations','resultAdoptions'].includes(name))store.createIndex('byProject','projectId',{unique:['saveReservations','resultAdoptions'].includes(name)});
     if(['selectionHistory','draftHistory'].includes(name))store.createIndex('byProjectGeneration',['projectId','generation'],{unique:true});
     if(name==='draftHistory')store.createIndex('byDraftGeneration',['draftId','generation'],{unique:true});
     if(['draftHeads','saveReservations'].includes(name))store.createIndex('byDraft','draftId',{unique:true});
    }
   });
   await new Promise((resolve,reject)=>{const t=old.transaction(names,'readwrite');for(const name of names)for(const row of stored[name])t.objectStore(name).add(row);t.oncomplete=resolve;t.onabort=()=>reject(t.error);});old.close();
   const base=CloudBaseStore.create({dbName:targetName,enableDevelopment:true});return {adoption:await base.readResultAdoption(projectId),closure:await base.readResultClosure(projectId),reservation:await base.readSaveReservation(projectId),draft:await base.readDraft(projectId)};
  },{dbName:sendBaseDb,projectId:sendProof.binding.projectId});
  assert.deepEqual(upgradedAdoption,{adoption:closed.adoption,closure:null,reservation:closed.reservation,draft:null});
  const readBaseClosure=page=>page.evaluate(({dbName,projectId})=>CloudBaseStore.create({dbName,enableDevelopment:true}).readResultClosure(projectId),{dbName:sendBaseDb,projectId:sendProof.binding.projectId});
  assert.equal(await readBaseClosure(a),null);
  assert.equal((await captureResult(a,'record-base-closure-later')).error,'CLOUD_BASE_REMOTE_CHANGED');
  assert.equal((await captureResult(a,'record-base-closure-corrupt')).error,'CLOUD_ORIGINAL_MISMATCH');
  assert.equal((await captureResult(a,'record-base-closure-quota')).error,'QuotaExceededError');assert.equal(await readBaseClosure(a),null);
  assert.equal((await captureResult(a,'verify-base-closure')).error,'CLOUD_BINDING_CLOSURE_REQUIRED');assert.equal(await readBaseClosure(a),null);
  const lostBaseClosures=await Promise.all([a,b].map(page=>captureResult(page,'record-base-closure-lost')));for(const value of lostBaseClosures)assert.equal(value.message,'base closure response lost');
  const persistedBaseClosure=await readBaseClosure(a);assert.ok(persistedBaseClosure.closure.closureSha256);
  const recordedClosures=await Promise.all([a,b].map(page=>captureResult(page,'record-base-closure')));
  for(const value of recordedClosures){assert.equal(value.error,undefined,JSON.stringify(value));assert.equal(value.result.state,'recorded-reserved-base-closure');assert.equal(value.result.cacheState,'revalidation-required');assert.deepEqual(value.result.row,intentRow);assert.deepEqual(value.result.closure,persistedBaseClosure.closure);assert.equal(value.saves,0);}
  const verifiedBaseClosures=await Promise.all([a,b].map(page=>captureResult(page,'verify-base-closure')));
  for(const value of verifiedBaseClosures){assert.equal(value.error,undefined,JSON.stringify(value));assert.equal(value.result.state,'verified-reserved-base-closure');assert.deepEqual(value.result.closure,persistedBaseClosure.closure);assert.deepEqual(value.result.row,intentRow);assert.equal(value.saves,0);}
  const terminationInput={expectedRow:intentRow,closure:persistedBaseClosure.closure};
  const terminations=await Promise.all([a,b].map(page=>page.evaluate(input=>updates.prepareClaimTermination(input),terminationInput)));
  const integratedTermination=await captureResult(a,'terminate-prepare');assert.equal(integratedTermination.error,undefined,JSON.stringify(integratedTermination));assert.deepEqual(integratedTermination.result,terminations[0]);assert.equal((await captureResult(a,'terminate-prepare-later')).error,'CLOUD_BASE_REMOTE_CHANGED');
  assert.deepEqual(terminations[0],terminations[1]);assert.equal(terminations[0].state,'prepared-update-claim-termination');assert.deepEqual(terminations[0].termination.originalClaims,{activeProjectId:intentRow.activeProjectId,activeLocalId:intentRow.activeLocalId});
  await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await a.evaluate(input=>updates.prepareClaimTermination(input),terminationInput),terminations[0]);assert.deepEqual(await a.evaluate(id=>updates.read(id),intentRow.id),intentRow);
  assert.deepEqual(verifiedBaseClosures[0],verifiedBaseClosures[1]);
  assert.equal((await captureResult(a,'verify-base-closure-later')).error,'CLOUD_BASE_REMOTE_CHANGED');assert.equal((await captureResult(a,'verify-base-closure-corrupt')).error,'CLOUD_ORIGINAL_MISMATCH');
  await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await captureResult(a,'verify-base-closure'),verifiedBaseClosures[0]);assert.deepEqual(await readBaseClosure(a),persistedBaseClosure);
  assert.deepEqual(recordedClosures[0],recordedClosures[1]);
  await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await captureResult(a,'record-base-closure'),recordedClosures[0]);
  assert.equal((await captureResult(a,'record-base-closure-later')).error,'CLOUD_BASE_REMOTE_CHANGED');assert.deepEqual(await readBaseClosure(a),persistedBaseClosure);
  await replaceResultOriginal(syntheticOriginal.toUpperCase());assert.equal((await captureResult(a,'record-base-closure')).error,'CLOUD_ORIGINAL_MISMATCH');await replaceResultOriginal(syntheticOriginal);assert.deepEqual(await readBaseClosure(a),persistedBaseClosure);
  assert.deepEqual(await a.evaluate(id=>updates.read(id),sendProof.binding.requestId),intentRow);assert.deepEqual(await adoptionState(a),closed);assert.deepEqual(await storedResult(),baseOnly);assert.deepEqual(await a.evaluate(x=>snapshot(x),sixth),sixthBefore);


  // Termination is the first release of journal active fields, not new-cycle permission.
  assert.equal((await captureResult(a,'terminate-later')).error,'CLOUD_BASE_REMOTE_CHANGED');
  await replaceResultOriginal(syntheticOriginal.toUpperCase());assert.equal((await captureResult(a,'terminate')).error,'CLOUD_ORIGINAL_MISMATCH');await replaceResultOriginal(syntheticOriginal);
  assert.equal((await captureResult(a,'terminate-quota')).error,'QuotaExceededError');assert.deepEqual(await a.evaluate(id=>updates.read(id),intentRow.id),intentRow);
  assert.match((await captureResult(a,'terminate-lost')).message,/termination response lost/);
  const terminalRow=await a.evaluate(id=>updates.read(id),intentRow.id);
  assert.equal(Object.hasOwn(terminalRow,'activeProjectId'),false);assert.equal(Object.hasOwn(terminalRow,'activeLocalId'),false);
  const occupied=structuredClone(terminalRow);Object.assign(occupied,occupied.claimTermination.termination.originalClaims);delete occupied.claimTermination;assert.deepEqual(occupied,intentRow);
  const recoveredTerminations=await Promise.all([a,b].map(page=>captureResult(page,'terminate-history')));
  for(const value of recoveredTerminations){assert.equal(value.error,undefined,JSON.stringify(value));assert.equal(value.result.state,'terminated-reserved-update-history');assert.equal(value.result.alreadyTerminated,true);assert.deepEqual(value.result.row,terminalRow);assert.equal(value.network,0);assert.equal(value.saves,0);}
  assert.deepEqual(recoveredTerminations[0],recoveredTerminations[1]);
  await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await captureResult(a,'terminate-history'),recoveredTerminations[0]);
  await replaceResultOriginal(syntheticOriginal.toUpperCase());assert.equal((await captureResult(a,'terminate-history')).error,'CLOUD_ORIGINAL_MISMATCH');await replaceResultOriginal(syntheticOriginal);
  assert.deepEqual(await a.evaluate(p=>updates.claimReserved({provenance:p}),sendProof),terminalRow);
  const nextClaim=await a.evaluate(async p=>{const next=structuredClone(p),id=crypto.randomUUID();next.binding.requestId=id;next.binding.reservation.id=id;next.binding.reservation.payload.requestId=id;next.binding.reservation.payload.document.originalManifest.requestId=id;
   const canonical=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
   const hash=async(v,d)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(d+'\n'+canonical(v)))),x=>x.toString(16).padStart(2,'0')).join('');
   next.binding.reservation.payloadSha256=await hash(next.binding.reservation.payload,'cloud-save-reservation-payload-v1');next.bindingSha256=await hash(next.binding,'cloud-update-provenance-v1');
   try{await updates.claimReserved({provenance:next});return 'unexpected';}catch(e){return e.code;}
  },sendProof);assert.equal(nextClaim,'CLOUD_UPDATE_NEXT_CYCLE_REQUIRED');
  assert.deepEqual(await readBaseClosure(a),persistedBaseClosure);assert.deepEqual(await adoptionState(a),closed);assert.deepEqual(await storedResult(),baseOnly);assert.deepEqual(await a.evaluate(x=>snapshot(x),sixth),sixthBefore);
  // Use the result project's identity after reload, not the page's seed args.
  const reservationView=page=>page.evaluate(async({name,id})=>{const b=CloudBaseStore.create({dbName:name,enableDevelopment:true});return {termination:await b.readReservationTermination(id),active:await b.readActiveSaveReservation(id),history:await b.readSaveReservation(id)};},{name:sendBaseDb,id:sendProof.binding.projectId});
  // Actual v6 closure/adoption/reservation rows upgrade additively before two-tab completion.
  const v6Base=await a.evaluate(async name=>{
   const open=(name,version,upgrade)=>new Promise((resolve,reject)=>{const r=indexedDB.open(name,version);r.onupgradeneeded=()=>upgrade?.(r.result);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   const source=await open(name),names=[...source.objectStoreNames].filter(n=>!['reservationTerminations','requestHeads'].includes(n));
   const saved=await new Promise((resolve,reject)=>{const tx=source.transaction(names),requests=Object.fromEntries(names.map(n=>[n,tx.objectStore(n).getAll()]));tx.oncomplete=()=>resolve(Object.fromEntries(names.map(n=>[n,requests[n].result])));tx.onabort=()=>reject(tx.error);});source.close();
   const target=name+'-v6-closed',db=await open(target,6,db=>{for(const name of names){const store=db.createObjectStore(name,{keyPath:['selectionHeads','draftHeads'].includes(name)?'projectId':'id'});if(['selectionHistory','draftHistory','saveReservations','resultAdoptions','resultClosures'].includes(name))store.createIndex('byProject','projectId',{unique:['saveReservations','resultAdoptions','resultClosures'].includes(name)});if(['selectionHistory','draftHistory'].includes(name))store.createIndex('byProjectGeneration',['projectId','generation'],{unique:true});if(name==='draftHistory')store.createIndex('byDraftGeneration',['draftId','generation'],{unique:true});if(['draftHeads','saveReservations'].includes(name))store.createIndex('byDraft','draftId',{unique:true});}});
   await new Promise((resolve,reject)=>{const tx=db.transaction(names,'readwrite');for(const name of names)for(const row of saved[name])tx.objectStore(name).add(row);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();return target;
  },sendBaseDb);
  const completionRace=await Promise.all([a,b].map(page=>captureResult(page,'reservation-end',v6Base)));
  for(const value of completionRace){assert.equal(value.error,undefined,JSON.stringify(value));assert.deepEqual(value.result.row,terminalRow);assert.equal(value.result.cacheState,'revalidation-required');}
  assert.deepEqual(completionRace[0].result.termination,completionRace[1].result.termination);
  const v6After=await a.evaluate(async({name,id})=>{const b=CloudBaseStore.create({dbName:name,enableDevelopment:true});return {active:await b.readActiveSaveReservation(id),history:await b.readSaveReservation(id),closure:await b.readResultClosure(id),adoption:await b.readResultAdoption(id)};},{name:v6Base,id:sendProof.binding.projectId});
  assert.deepEqual(v6After,{active:null,history:closed.reservation,closure:persistedBaseClosure,adoption:closed.adoption});
  assert.equal(await a.evaluate(async name=>new Promise(resolve=>{const r=indexedDB.open(name,6);r.onerror=()=>resolve(r.error.name);r.onsuccess=()=>{r.result.close();resolve('unexpected');};}),v6Base),'VersionError');
  const beforeReservationEnd=await reservationView(a);assert.equal(beforeReservationEnd.termination,null);assert.deepEqual(beforeReservationEnd.active,beforeReservationEnd.history);
  assert.equal((await captureResult(a,'reservation-end-later')).error,'CLOUD_BASE_REMOTE_CHANGED');assert.equal((await reservationView(a)).termination,null);
  assert.equal((await captureResult(a,'reservation-end-corrupt')).error,'CLOUD_ORIGINAL_MISMATCH');
  assert.equal((await captureResult(a,'reservation-end-quota')).error,'QuotaExceededError');assert.deepEqual(await reservationView(a),beforeReservationEnd);assert.deepEqual(await a.evaluate(id=>updates.read(id),intentRow.id),terminalRow);
  assert.match((await captureResult(a,'reservation-end-lost')).message,/reservation termination response lost/);
  const afterReservationEnd=await reservationView(a);assert.ok(afterReservationEnd.termination);assert.equal(afterReservationEnd.active,null);assert.deepEqual(afterReservationEnd.history,beforeReservationEnd.history);
  const reservationRecoveries=await Promise.all([a,b].map(page=>captureResult(page,'reservation-end-history')));for(const value of reservationRecoveries){assert.equal(value.error,undefined,JSON.stringify(value));assert.equal(value.result.state,'terminated-reserved-reservation-history');assert.equal(value.result.alreadyTerminated,true);assert.equal(value.network,0);assert.equal(value.saves,0);assert.deepEqual(value.result.row,terminalRow);}assert.deepEqual(reservationRecoveries[0],reservationRecoveries[1]);
  await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await captureResult(a,'reservation-end-history'),reservationRecoveries[0]);
  await replaceResultOriginal(syntheticOriginal.toUpperCase());assert.equal((await captureResult(a,'reservation-end-history')).error,'CLOUD_ORIGINAL_MISMATCH');await replaceResultOriginal(syntheticOriginal);
  assert.deepEqual(await readBaseClosure(a),persistedBaseClosure);assert.deepEqual(await adoptionState(a),closed);assert.deepEqual(await storedResult(),baseOnly);assert.deepEqual(await a.evaluate(x=>snapshot(x),sixth),sixthBefore);assert.deepEqual(await reservationView(a),afterReservationEnd);
  // Request history is independent of current-head navigation. Real IDB,
  // two tabs and reload must return the same immutable request and originals.
  const requestHistory=page=>page.evaluate(({name,projectId,requestId})=>CloudBaseStore.create({dbName:name,enableDevelopment:true}).readRequestHistory(projectId,requestId),{name:sendBaseDb,projectId:sendProof.binding.projectId,requestId:sendProof.binding.requestId});
  const histories=await Promise.all([requestHistory(a),requestHistory(b)]);
  assert.deepEqual(histories[0],histories[1]);
  assert.deepEqual(histories[0],{state:'verified-cloud-request-history',cacheState:'revalidation-required',projectId:sendProof.binding.projectId,requestId:sendProof.binding.requestId,reservation:closed.reservation.reservation,adoption:closed.adoption.adoption,closure:persistedBaseClosure.closure,termination:afterReservationEnd.termination.termination});
  await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await requestHistory(a),histories[0]);
  // Real v7 terminal history migrates atomically to request-addressed indexes.
  // Rejected/blocked upgrades must retain the old schema and every byte.
  for(const mode of ['normal','blocked','corrupt','orphan','duplicate','quota']){
   const migration=await a.evaluate(async({sourceName,projectId,requestId,mode})=>{
    const open=(name,version,upgrade)=>new Promise((resolve,reject)=>{const r=indexedDB.open(name,version);r.onupgradeneeded=()=>upgrade?.(r.result);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    const source=await open(sourceName),names=[...source.objectStoreNames].filter(n=>n!=='requestHeads');
    const read=db=>new Promise((resolve,reject)=>{const tx=db.transaction(names),requests=Object.fromEntries(names.map(n=>[n,tx.objectStore(n).getAll()]));tx.oncomplete=()=>resolve(Object.fromEntries(names.map(n=>[n,requests[n].result])));tx.onabort=()=>reject(tx.error);});
    const saved=await read(source);source.close();
    if(mode==='corrupt')saved.reservationTerminations[0].unexpected=true;
    if(mode==='orphan')saved.saveReservations=[];
    if(mode==='duplicate'){const row=structuredClone(saved.saveReservations[0]);row.id='fefefefe-fefe-4efe-8efe-fefefefefefe';row.draftId=row.id;saved.saveReservations.push(row);}
    const target=sourceName+'-v7-catalog-'+mode;
    let old=await open(target,7,db=>{for(const name of names){
     const store=db.createObjectStore(name,{keyPath:['selectionHeads','draftHeads'].includes(name)?'projectId':'id'});
     if(['selectionHistory','draftHistory','saveReservations','resultAdoptions','resultClosures','reservationTerminations'].includes(name))store.createIndex('byProject','projectId',{unique:['saveReservations','resultAdoptions','resultClosures','reservationTerminations'].includes(name)&&mode!=='duplicate'});
     if(['selectionHistory','draftHistory'].includes(name))store.createIndex('byProjectGeneration',['projectId','generation'],{unique:true});
     if(name==='draftHistory')store.createIndex('byDraftGeneration',['draftId','generation'],{unique:true});
     if(['draftHeads','saveReservations'].includes(name))store.createIndex('byDraft','draftId',{unique:true});
    }});
    await new Promise((resolve,reject)=>{const tx=old.transaction(names,'readwrite');for(const name of names)for(const row of saved[name])tx.objectStore(name).add(row);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
    if(mode!=='blocked'){old.close();old=null;}
    const base=CloudBaseStore.create({dbName:target,enableDevelopment:true}),add=IDBObjectStore.prototype.add;
    if(mode==='quota')IDBObjectStore.prototype.add=function(row,...rest){if(this.name==='requestHeads')throw new DOMException('synthetic migration quota','QuotaExceededError');return add.call(this,row,...rest);};
    let error=null,history,active;
    try{history=await base.readRequestHistory(projectId,requestId);}catch(e){error=typeof e.code==='string'?e.code:e.name;}finally{IDBObjectStore.prototype.add=add;old?.close();}
    if(mode==='blocked')history=await base.readRequestHistory(projectId,requestId);
    if(mode==='normal'||mode==='blocked')active=await base.readActiveSaveReservation(projectId);
    const db=await open(target),version=db.version,hasHead=db.objectStoreNames.contains('requestHeads'),after=await read(db);
    let head=null;
    if(hasHead)head=await new Promise((resolve,reject)=>{const tx=db.transaction('requestHeads'),r=tx.objectStore('requestHeads').get(projectId);tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error);});
    db.close();
    const originalBytes=async rows=>Promise.all(rows.snapshots.flatMap(row=>row.originals.map(async o=>await o.blob.text())));
    const sameRows=JSON.stringify(saved)===JSON.stringify(after),sameOriginals=JSON.stringify(await originalBytes(saved))===JSON.stringify(await originalBytes(after));
    let oldVersionError=null;if(version===9)try{const stale=await open(target,7);stale.close();}catch(e){oldVersionError=e.name;}
    return {error,history,active,version,hasHead,head,sameRows,sameOriginals,oldVersionError};
   },{sourceName:sendBaseDb,projectId:sendProof.binding.projectId,requestId:sendProof.binding.requestId,mode});
   assert.equal(migration.sameRows,true,mode);assert.equal(migration.sameOriginals,true,mode);
   if(mode==='normal'||mode==='blocked'){
    assert.equal(migration.version,9);assert.equal(migration.hasHead,true);assert.equal(migration.oldVersionError,'VersionError');assert.equal(migration.error,mode==='blocked'?'CLOUD_BASE_BLOCKED':null);assert.equal(migration.active,null);assert.deepEqual(migration.history,histories[0]);
    assert.deepEqual(migration.head,{projectId:sendProof.binding.projectId,requestId:sendProof.binding.requestId,selectionGeneration:histories[0].reservation.draft.baseSelection.generation});
   }else{
    assert.equal(migration.version,7);assert.equal(migration.hasHead,false);assert.equal(migration.error,{corrupt:'CLOUD_RESERVATION_TERMINATION_CORRUPT',orphan:'CLOUD_ADOPTION_CORRUPT',duplicate:'CLOUD_REQUEST_CATALOG_CORRUPT',quota:'QuotaExceededError'}[mode]);
   }
  }

  const completedRecovery=(page,compat=false)=>page.evaluate(async({name,proof,compat})=>{
   const actual=CloudBaseStore.create({dbName:name,enableDevelopment:true});
   let writes=0,network=0;
   const methods=['add','put','delete','clear'],originals=Object.fromEntries(methods.map(k=>[k,IDBObjectStore.prototype[k]]));
   for(const k of methods)IDBObjectStore.prototype[k]=function(){writes++;throw Error('unexpected recovery mutation');};
   const client=new Proxy({},{get(){return ()=>{network++;throw Error('unexpected recovery network');};}});
   // Only readonly dependencies: no current-head, claim or completion methods.
   const input={enableDevelopment:true,expectedProvenance:proof,initialJournal:{read:(...x)=>journal.read(...x)},storage:{readCloudAuthority:(...x)=>dev.readCloudAuthority(...x)},baseStore:{readRequestHistory:(...x)=>actual.readRequestHistory(...x)},updateJournal:{read:(...x)=>updates.read(...x)},client};
   try{return {result:await CloudUpdateBinding[compat?'terminateReservedReservation':'recoverCompletedRequest'](input),writes,network};}
   finally{for(const k of methods)IDBObjectStore.prototype[k]=originals[k];}
  },{name:sendBaseDb,proof:sendProof,compat});
  const completedResults=await Promise.all([a,b].map(page=>completedRecovery(page)));
  assert.deepEqual(completedResults[0],completedResults[1]);
  assert.deepEqual(completedResults[0],{result:{state:'recovered-completed-update-history',cacheState:'revalidation-required',row:terminalRow,history:histories[0]},writes:0,network:0});
  const completedCompat=await completedRecovery(a,true);assert.deepEqual(completedCompat,{result:reservationRecoveries[0].result,writes:0,network:0});
  await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await completedRecovery(a),completedResults[0]);
  const pointers=await a.evaluate(async({name,id})=>{
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   try{return await new Promise((resolve,reject)=>{const tx=db.transaction(['selectionHeads','draftHeads','requestHeads'],'readwrite'),h=tx.objectStore('selectionHeads').get(id),d=tx.objectStore('draftHeads').get(id),r=tx.objectStore('requestHeads').get(id);let saved;
    r.onsuccess=()=>{saved={head:h.result,draft:d.result,request:r.result};tx.objectStore('selectionHeads').delete(id);tx.objectStore('draftHeads').delete(id);tx.objectStore('requestHeads').delete(id);};tx.oncomplete=()=>resolve(saved);tx.onabort=()=>reject(tx.error);});}finally{db.close();}
  },{name:sendBaseDb,id:sendProof.binding.projectId});
  assert.deepEqual(await requestHistory(b),histories[0],'historical evidence does not depend on active pointers');
  assert.deepEqual(await completedRecovery(a),completedResults[0]);assert.deepEqual(await completedRecovery(b,true),completedCompat);
  assert.deepEqual(await captureResult(a,'reservation-end-history'),reservationRecoveries[0]);
  await a.evaluate(async({name,pointers})=>{
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   try{await new Promise((resolve,reject)=>{const tx=db.transaction(['selectionHeads','draftHeads','requestHeads'],'readwrite');tx.objectStore('selectionHeads').put(pointers.head);tx.objectStore('draftHeads').put(pointers.draft);tx.objectStore('requestHeads').put(pointers.request);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});}finally{db.close();}
  },{name:sendBaseDb,pointers});
  await replaceResultOriginal(syntheticOriginal.toUpperCase());
  await assert.rejects(requestHistory(a),/CLOUD_ORIGINAL_MISMATCH/);
  await assert.rejects(completedRecovery(b),/CLOUD_ORIGINAL_MISMATCH/);await assert.rejects(completedRecovery(a,true),/CLOUD_ORIGINAL_MISMATCH/);
  await replaceResultOriginal(syntheticOriginal);assert.deepEqual(await requestHistory(b),histories[0]);
  assert.deepEqual(await reservationView(a),afterReservationEnd);
  // Real v6 occupied history upgrades to v7 and races termination in two tabs.
  await a.evaluate(async row=>{const r=indexedDB.open('cloud-update-dev-terminal-race',6);const db=await new Promise((resolve,reject)=>{r.onupgradeneeded=()=>r.result.createObjectStore('requests',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});await new Promise((resolve,reject)=>{const tx=db.transaction('requests','readwrite');tx.objectStore('requests').add(row);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();},intentRow);
  const endRace=page=>page.evaluate(input=>CloudUpdateJournal.create({dbName:'cloud-update-dev-terminal-race',enableDevelopment:true}).terminateClaim(input),terminationInput);
  const endRaces=await Promise.all([endRace(a),endRace(b)]);assert.deepEqual(endRaces[0],endRaces[1]);assert.deepEqual(await endRace(a),endRaces[0]);
  assert.equal(await a.evaluate(async()=>{const r=indexedDB.open('cloud-update-dev-terminal-race',6);return new Promise(resolve=>{r.onsuccess=()=>{r.result.close();resolve('unexpected');};r.onerror=()=>resolve(r.error.name);});}),'VersionError');

  // v5 resolved history survives upgrade; two tabs persist the same first intent.
  await a.evaluate(async row=>{const r=indexedDB.open('cloud-update-dev-intent-race',5);const db=await new Promise((resolve,reject)=>{r.onupgradeneeded=()=>r.result.createObjectStore('requests',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});await new Promise((resolve,reject)=>{const tx=db.transaction('requests','readwrite');tx.objectStore('requests').add(row);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();},resolvedRow);
  const intentRace=page=>page.evaluate(async row=>CloudUpdateJournal.create({dbName:'cloud-update-dev-intent-race',enableDevelopment:true}).recordClosureIntent({expectedRow:row}),resolvedRow);
  const intentRaces=await Promise.all([intentRace(a),intentRace(b)]);assert.deepEqual(intentRaces[0],intentRaces[1]);assert.deepEqual(await intentRace(a),intentRaces[0]);
  // A separate v4 database with the exact result association upgrades to v7;
  // two real tabs race first resolution and keep the same first timestamp.
  await a.evaluate(async row=>{const r=indexedDB.open('cloud-update-dev-resolution-race',4);const db=await new Promise((resolve,reject)=>{r.onupgradeneeded=()=>r.result.createObjectStore('requests',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});await new Promise((resolve,reject)=>{const tx=db.transaction('requests','readwrite');tx.objectStore('requests').add(row);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();},linkedRow);
  const resolveRace=page=>page.evaluate(async input=>{const j=CloudUpdateJournal.create({dbName:'cloud-update-dev-resolution-race',enableDevelopment:true});return j.resolveResultAdoption(input);},{expectedRow:linkedRow,adoption:closed.adoption.adoption});
  const races=await Promise.all([resolveRace(a),resolveRace(b)]);assert.deepEqual(races[0],races[1]);assert.equal(races[0].state,'resolved');
  assert.deepEqual(await resolveRace(a),races[0]);
  // End-to-end next cycles use real Base/project/initial/update databases and
  // synthetic remote revision CAS. Old completed proofs stay recoverable.
  const cycleStep=(page,phase,previousProof,ids,remote,receipt)=>page.evaluate(async({phase,proof,ids,remote,receipt,name,original})=>{
   const baseStore=CloudBaseStore.create({dbName:name,enableDevelopment:true});let saves=0;
   const client={getProject:async()=>structuredClone(remote),readSession:async(pw,id,revision)=>({protocol:1,bucket:'cloud-originals-v1',project_id:id,revision,token:'a'.repeat(64),expires_at:new Date(Date.now()+60000).toISOString()}),download:async()=>new Blob([original]),recoverReceipt:async()=>structuredClone(receipt),
    uploadSession:async(pw,id,requestId)=>({protocol:1,bucket:'cloud-originals-v1',object_prefix:id+'/'+requestId+'/',token:'a'.repeat(64),expires_at:new Date(Date.now()+60000).toISOString()}),
    saveProject:async(pw,input)=>{if(input.expectedRevision!==remote.revision)throw Error('synthetic revision conflict');saves++;receipt={protocol:1,id:input.projectId,request_id:input.requestId,revision:remote.revision+1,updated_at:new Date().toISOString()};remote={protocol:1,id:input.projectId,revision:receipt.revision,updated_at:receipt.updated_at,display_name:input.displayName,document:structuredClone(input.document),asset_paths:structuredClone(input.assetPaths)};if(phase==='send-lost'||phase==='workflow-lost')throw Error('synthetic next save response lost');return structuredClone(receipt);}};
   const input={enableDevelopment:true,expectedProvenance:proof,initialJournal:journal,storage:dev,baseStore,updateJournal:updates,client,masterPassword:'synthetic-next-cycle',...ids};
   const add=IDBObjectStore.prototype.add;
   if(phase==='quota')IDBObjectStore.prototype.add=function(v,...a){if(this.name==='draftHistory')throw new DOMException('synthetic next draft quota','QuotaExceededError');return add.call(this,v,...a);};
   if(phase==='workflow-quota')IDBObjectStore.prototype.add=function(v,...a){if(this.name==='resultAdoptions')throw new DOMException('synthetic workflow adoption quota','QuotaExceededError');return add.call(this,v,...a);};
   if(phase==='lost'){const start=baseStore.beginNextDraft;baseStore.beginNextDraft=async a=>{await start(a);throw Error('next draft response lost');};}
   try{
    if(['begin','quota','lost'].includes(phase))return {result:await CloudUpdateBinding.beginNextWorkingCopy(input)};
    if(phase==='prepare'){
     const current=await baseStore.readDraft(proof.binding.projectId),document=structuredClone(current.draft.document);document.project.displayName='Repeated synthetic '+remote.revision;
     const edited=await baseStore.updateDraft({projectId:proof.binding.projectId,ownerId:ids.ownerId,commandId:ids.editCommandId,expectedDraft:current.draft,document});
     const reservation=await baseStore.reserveDraftSave({projectId:proof.binding.projectId,ownerId:ids.ownerId,requestId:ids.requestId,expectedDraft:edited.draft,client,masterPassword:input.masterPassword});
     const prepared=await CloudUpdateProvenance.prepare({enableDevelopment:true,baseStore,projectId:proof.binding.projectId,initialHistory:await journal.read(proof.binding.projectId)});
     return {proof:prepared,reservation};
    }
    if(phase.startsWith('workflow')){
     const workflow=await CloudUpdateWorkflow.runReservedUpdate({...input,mode:phase==='workflow-inspect'?'recover':'send',attemptId:crypto.randomUUID()});
     const result=workflow.state==='completed-reserved-update-workflow'?await CloudUpdateBinding.recoverCompletedRequest(input):null;
     return {workflow,result,remote,receipt,saves};
    }
    if(phase==='send'||phase==='send-lost')return {result:await CloudUpdateBinding.sendReserved({...input,attemptId:crypto.randomUUID()}),remote,receipt,saves};
    if(phase==='recover-receipt')return {result:await CloudUpdateBinding.recoverReservedReceipt(input),remote,receipt,saves};
    if(phase==='finish'){
     for(const method of ['adoptReservedResult','resolveReservedResult','recordResolvedClosure','recordBaseClosure','terminateReservedClaim','terminateReservedReservation'])await CloudUpdateBinding[method](input);
     return {result:await CloudUpdateBinding.recoverCompletedRequest(input),remote,receipt,saves};
    }
    if(phase==='recover')return {result:await CloudUpdateBinding.recoverCompletedRequest({...input,client:{getProject(){throw Error('historical network');}}})};
    throw Error('unknown phase');
   }catch(e){return {error:typeof e.code==='string'?e.code:e.name,message:e.message,saves,remote,receipt};}
   finally{IDBObjectStore.prototype.add=add;}
  },{phase,proof:previousProof,ids,remote,receipt,name:sendBaseDb,original:syntheticOriginal});
  let cycleProof=sendProof,cycleReceipt=sentResult.result.row.receiptEvidence.receipt;
  let cycleRemote={protocol:1,id:sendProof.binding.projectId,revision:cycleReceipt.revision,updated_at:cycleReceipt.updated_at,display_name:sendProof.binding.reservation.payload.displayName,document:structuredClone(sendProof.binding.reservation.payload.document),asset_paths:structuredClone(sendProof.binding.reservation.payload.assetPaths)};
  const allProofs=[sendProof],allCompleted=[completedResults[0].result];
  for(let cycle=0;cycle<4;cycle++){
   // Another device may have advanced the remote before starting new work.
   cycleRemote={...cycleRemote,revision:cycleRemote.revision+1,updated_at:new Date().toISOString()};
   let ids=Object.fromEntries(['draftId','ownerId','commandId','selectionId','snapshotId','editCommandId','requestId'].map(k=>[k,randomUUID()]));
   const oldSelection=await a.evaluate(id=>CloudBaseStore.create({dbName:id.name,enableDevelopment:true}).readSelection(id.projectId),{name:sendBaseDb,projectId:sendProof.binding.projectId});
   if(cycle===0){
    const quota=await cycleStep(a,'quota',cycleProof,ids,cycleRemote,cycleReceipt);assert.equal(quota.error,'QuotaExceededError');
    assert.deepEqual(await a.evaluate(id=>CloudBaseStore.create({dbName:id.name,enableDevelopment:true}).readSelection(id.projectId),{name:sendBaseDb,projectId:sendProof.binding.projectId}),oldSelection);
    const lost=await cycleStep(a,'lost',cycleProof,ids,cycleRemote,cycleReceipt);assert.match(lost.message,/next draft response lost/);
   }
   if(cycle===1){
    const alternatives=[ids,{...ids,draftId:randomUUID(),commandId:randomUUID(),selectionId:randomUUID()}];
    const race=await Promise.all([a,b].map((page,i)=>cycleStep(page,'begin',cycleProof,alternatives[i],cycleRemote,cycleReceipt)));
    assert.equal(race.filter(x=>x.result).length,1,JSON.stringify(race));assert.equal(race.find(x=>x.error).error,'CLOUD_DRAFT_CYCLE_STALE');ids=alternatives[race.findIndex(x=>x.result)];
   }
   const starts=await Promise.all([a,b].map(page=>cycleStep(page,'begin',cycleProof,ids,cycleRemote,cycleReceipt)));
   assert.equal(starts[0].error,undefined,JSON.stringify(starts[0]));assert.deepEqual(starts[0],starts[1]);assert.equal(starts[0].result.result.draft.baseSelection.observedRevision,cycleRemote.revision);
   await a.reload();await a.waitForFunction(()=>window.ready);assert.deepEqual(await cycleStep(a,'begin',cycleProof,ids,cycleRemote,cycleReceipt),starts[0]);
   const prepared=await cycleStep(a,'prepare',cycleProof,ids,cycleRemote,cycleReceipt);assert.equal(prepared.error,undefined,JSON.stringify(prepared));cycleProof=prepared.proof;
   if(cycle===3){
    const racers=await Promise.all([a,b].map(page=>cycleStep(page,'workflow',cycleProof,ids,cycleRemote,null)));
    assert.equal(racers.reduce((n,x)=>n+(x.saves||0),0),1,JSON.stringify(racers));
    const sent=racers.find(x=>x.saves===1);cycleRemote=sent.remote;cycleReceipt=sent.receipt;
    const finished=await cycleStep(a,'workflow',cycleProof,ids,cycleRemote,cycleReceipt);assert.equal(finished.error,undefined,JSON.stringify(finished));assert.equal(finished.saves,0);assert.equal(finished.workflow.state,'completed-reserved-update-workflow');allProofs.push(cycleProof);allCompleted.push(finished.result);
    await b.reload();await b.waitForFunction(()=>window.ready);for(let i=0;i<allProofs.length;i++)assert.deepEqual((await cycleStep(b,'recover',allProofs[i],{},cycleRemote,cycleReceipt)).result,allCompleted[i]);
    continue;
   }
   if(cycle===2){
    const inspect=await cycleStep(a,'workflow-inspect',cycleProof,ids,cycleRemote,cycleReceipt);assert.equal(inspect.workflow.state,'reserved-update-awaiting-explicit-send');assert.equal(inspect.saves,0);
    const lost=await cycleStep(a,'workflow-lost',cycleProof,ids,cycleRemote,cycleReceipt);assert.match(lost.message,/next save response lost/);assert.equal(lost.saves,1);cycleRemote=lost.remote;cycleReceipt=lost.receipt;
    const absent=await cycleStep(b,'workflow',cycleProof,ids,cycleRemote,null);assert.equal(absent.workflow.state,'reserved-update-needs-receipt-recovery');assert.equal(absent.saves,0);
    const quota=await cycleStep(a,'workflow-quota',cycleProof,ids,cycleRemote,cycleReceipt);assert.equal(quota.error,'QuotaExceededError');assert.equal(quota.saves,0);
    await b.reload();await b.waitForFunction(()=>window.ready);
    const finished=await cycleStep(b,'workflow',cycleProof,ids,cycleRemote,cycleReceipt);assert.equal(finished.error,undefined,JSON.stringify(finished));assert.equal(finished.workflow.state,'completed-reserved-update-workflow');assert.equal(finished.saves,0);allProofs.push(cycleProof);allCompleted.push(finished.result);
    const retries=await Promise.all([a,b].map(page=>cycleStep(page,'workflow',cycleProof,ids,cycleRemote,null)));for(const retry of retries){assert.deepEqual(retry.result,finished.result);assert.equal(retry.saves,0);}
    for(let i=0;i<allProofs.length;i++)assert.deepEqual((await cycleStep(a,'recover',allProofs[i],{},cycleRemote,cycleReceipt)).result,allCompleted[i]);
    continue;
   }
   if(cycle===0){
    const lost=await cycleStep(a,'send-lost',cycleProof,ids,cycleRemote,cycleReceipt);assert.match(lost.message,/next save response lost/);assert.equal(lost.saves,1);cycleRemote=lost.remote;cycleReceipt=lost.receipt;
    const retry=await cycleStep(b,'send',cycleProof,ids,cycleRemote,cycleReceipt);assert.equal(retry.error,'CLOUD_BINDING_ATTEMPT_REQUIRES_RECOVERY');assert.equal(retry.saves,0);
    await a.reload();await a.waitForFunction(()=>window.ready);const recovered=await cycleStep(a,'recover-receipt',cycleProof,ids,cycleRemote,cycleReceipt);assert.equal(recovered.error,undefined,JSON.stringify(recovered));assert.equal(recovered.saves,0);
   }else{
    const sends=await Promise.all([a,b].map(page=>cycleStep(page,'send',cycleProof,ids,cycleRemote,cycleReceipt)));
    const sent=sends.find(x=>x.result);assert.ok(sent,JSON.stringify(sends));assert.equal(sends.filter(x=>x.result).length,1);assert.equal(sends.reduce((n,x)=>n+(x.saves||0),0),1);assert.ok(['CLOUD_UPDATE_RECOVERY_REQUIRED','CLOUD_BINDING_ATTEMPT_REQUIRES_RECOVERY','CLOUD_BINDING_JOURNAL_CHANGED'].includes(sends.find(x=>x.error).error),JSON.stringify(sends));cycleRemote=sent.remote;cycleReceipt=sent.receipt;
   }

   const finished=await cycleStep(a,'finish',cycleProof,ids,cycleRemote,cycleReceipt);assert.equal(finished.error,undefined,JSON.stringify(finished));allProofs.push(cycleProof);allCompleted.push(finished.result);
   await b.reload();await b.waitForFunction(()=>window.ready);
   for(let i=0;i<allProofs.length;i++)assert.deepEqual((await cycleStep(b,'recover',allProofs[i],{},cycleRemote,cycleReceipt)).result,allCompleted[i]);
  }
  assert.deepEqual(await a.evaluate(x=>snapshot(x),sixth),sixthBefore,'initial authority and original project remain frozen across cycles');
  assert.deepEqual(errors,[]);
  console.log('Cloud update journal browser: PASS (legacy/reserved two-tab exclusion, exact retry, restart, lost response, quota rollback, one-way send attempts, v1/v2/v3/v4 upgrade, adoption-bound resolution/recovery and immutable original history/bytes)');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
