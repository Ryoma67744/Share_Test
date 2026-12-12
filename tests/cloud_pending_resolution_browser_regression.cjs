'use strict';
// Isolated real IndexedDB databases and synthetic originals only. No Supabase.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),{createHash}=require('node:crypto');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const scripts=['project-store-safety.js',...['project-archive.js','msi-ratio-model.js','cloud-migration-preview.js','cloud-integrity.js','cloud-document.js','cloud-scientific-restore.js','cloud-save-preflight.js','cloud-pending-journal.js','cloud-pending-recovery.js','cloud-authority.js','cloud-pending-resolution.js'].map(n=>'viewer/'+n)];
const sources=new Map(scripts.map(n=>['/'+n,fs.readFileSync(path.join(root,n),'utf8')]));
const original='synthetic resolution original';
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
  download:async()=>{control.downloads++;return new Blob(['${original}']);},
  saveProject:()=>{throw Error('unexpected remote save');},upload:()=>{throw Error('unexpected remote upload');}
 }};
};
window.seed=async suffix=>{
 const projectId='11111111-1111-4111-8111-11111111111'+suffix,requestId='22222222-2222-4222-8222-22222222222'+suffix,localId='resolution-local-'+suffix;
 const blobId=localId+'-raw';
 await dev.putBlob({id:blobId,filename:'original.bin',blob:new Blob(['${original}'])});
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
  const input=await a.evaluate(()=>seed('1'));
  await b.evaluate(value=>configure(value),input);
  const before=await a.evaluate(value=>snapshot(value),input);
  assert.equal(before.raw.hash,createHash('sha256').update(original).digest('hex'));
  assert.equal(before.journal.state,'pending');assert.equal(before.authorities.length,1);
  // Both verifiers finish before either journal CAS can commit. The second
  // transaction must reuse the exact first history, not overwrite its time.
  for(const page of [a,b])await page.evaluate(()=>{window.holdResolution=true;window.work=CloudPendingResolution.resolveVerifiedPending(args).then(result=>({result}),error=>({error:error.code||error.message}));});
  await Promise.all([a,b].map(page=>page.waitForFunction(()=>window.resolutionReady)));
  await Promise.all([a,b].map(page=>page.evaluate(()=>{window.releaseResolution();})));
  const outcomes=await Promise.all([a,b].map(page=>page.evaluate(()=>window.work)));
  for(const out of outcomes){assert.equal(out.error,undefined);assert.equal(out.result.state,'cloud-authority-resolved');assert.equal(out.result.cacheState,'revalidation-required');}
  assert.deepEqual(outcomes[0].result.resolution,outcomes[1].result.resolution);
  let after=await a.evaluate(value=>snapshot(value),input);
  unchanged(before,after);assert.equal(after.journal.state,'resolved');
  assert.deepEqual(after.journal.resolution,outcomes[0].result.resolution);
  assert.deepEqual(after.journal.resolution.authority,before.authorities[0]);
  const repeated=await b.evaluate(()=>journal.resolveVerifiedAuthority({...resolutionAttempt,observedRevision:3,cacheState:'refresh-required'}));
  assert.deepEqual(repeated,after.journal,'Later retry must preserve the first observation and resolution time');
  // Resolution does not free the first-request slot or make the local copy
  // writable. The fixture has no callable save/upload implementation.
  const blocked=await b.evaluate(async value=>{
   const errors=[];
   for(const action of [()=>journal.record(value),()=>journal.claimInitial(value),()=>normal.getProject(value.localId,{activate:true}),async()=>normal.putProject({...await normal.getProject(value.localId),displayName:'must not save'}),()=>normal.deleteProject(value.localId),()=>normal.renameBlob(value.localId+'-raw','must-not-change.bin')]){
    try{await action();errors.push('unexpected success');}catch(e){errors.push(e.code);}
   }
   return errors;
  },input);
  assert.equal(blocked.length,6);assert.deepEqual(blocked.slice(0,2),Array(2).fill('CLOUD_JOURNAL_UNRESOLVED_REQUEST'));
  assert.deepEqual(blocked.slice(2),Array(4).fill('CLOUD_LOCAL_WRITE_FENCED'));

  // A journal commit with a lost response remains resolved across reload.
  const lost=await a.evaluate(()=>seed('2')),lostBefore=await a.evaluate(value=>snapshot(value),lost);
  const failure=await a.evaluate(async()=>{window.afterResolution='lost';try{await CloudPendingResolution.resolveVerifiedPending(args);return null;}catch(e){return e.message;}});
  assert.equal(failure,'synthetic resolution response lost');
  const committed=await a.evaluate(value=>snapshot(value),lost);assert.equal(committed.journal.state,'resolved');unchanged(lostBefore,committed);
  await a.reload();await a.waitForFunction(()=>window.ready);await a.evaluate(value=>{configure(value);control.offline=true;},lost);
  const resumed=await a.evaluate(()=>CloudPendingResolution.resolveVerifiedPending(args));
  assert.equal(resumed.state,'cloud-authority-resolved');assert.equal(resumed.alreadyResolved,true);assert.equal(resumed.cacheState,'revalidation-required');
  assert.deepEqual(resumed.resolution,committed.journal.resolution);
  assert.equal(await a.evaluate(()=>control.networkReads),0,'Historical retry must not issue a remote request');
  const recovered=await a.evaluate(()=>journal.recover(args.projectId,()=>{throw Error('resolved recovery must not call remote');}));
  assert.equal(recovered.state,'resolved-history');assert.deepEqual(recovered.resolution,committed.journal.resolution);assert.equal(recovered.cacheState,'revalidation-required');
  after=await a.evaluate(value=>snapshot(value),lost);assert.deepEqual(after,committed);

  // Durable authority permits resolving historical revision 1 even after
  // cloud advancement. No revision 2 bytes are claimed to be verified.
  const advanced=await a.evaluate(()=>seed('3')),advancedBefore=await a.evaluate(value=>snapshot(value),advanced);
  const advanceResult=await a.evaluate(async()=>{control.remote.revision=2;return CloudPendingResolution.resolveVerifiedPending(args);});
  assert.equal(advanceResult.state,'cloud-authority-resolved');assert.equal(advanceResult.cacheState,'revalidation-required');
  assert.equal(advanceResult.resolution.observedRevision,2);assert.equal(advanceResult.resolution.cacheState,'refresh-required');
  assert.equal(advanceResult.resolution.authority.verifiedRevision,1);
  assert.equal(await a.evaluate(()=>control.downloads),0,'Do not read superseded remote originals');
  after=await a.evaluate(value=>snapshot(value),advanced);unchanged(advancedBefore,after);

  // An independent same-row journal CAS wins during the gap between fresh
  // verification and resolution. The stale expected row must not resolve it.
  const changed=await a.evaluate(()=>seed('4')),changedBefore=await a.evaluate(value=>snapshot(value),changed);
  await b.evaluate(value=>configure(value),changed);
  await a.evaluate(()=>{window.holdResolution=true;window.work=CloudPendingResolution.resolveVerifiedPending(args).then(result=>({result}),error=>({error:error.code||error.message}));});
  await a.waitForFunction(()=>window.resolutionReady);
  await b.evaluate(async()=>{const row=await journal.read(args.projectId),found=await dev.readCloudAdoptionMarker(args.projectId);await journal.retainVerification({expectedRow:row,marker:found.marker});});
  await a.evaluate(()=>window.releaseResolution());
  const stale=await a.evaluate(()=>window.work);assert.equal(stale.error,'CLOUD_JOURNAL_CHANGED');
  after=await a.evaluate(value=>snapshot(value),changed);
  assert.equal(after.journal.state,'pending');assert.equal(after.journal.verification.kind,'verified-awaiting-authority');
  for(const key of ['project','index','raw','marker','fence','authorities'])assert.deepEqual(after[key],changedBefore[key]);
  assert.deepEqual(after.journal.input,changedBefore.journal.input);assert.deepEqual(after.pins,[]);
  const retried=await a.evaluate(()=>CloudPendingResolution.resolveVerifiedPending(args));assert.equal(retried.state,'cloud-authority-resolved');
  assert.deepEqual((await a.evaluate(value=>snapshot(value),changed)).journal.verification,after.journal.verification);

  // Offline verification cannot resolve a pending row. Retain the exact
  // request and all existing authority/fence evidence for a later retry.
  const offline=await a.evaluate(()=>seed('5')),offlineBefore=await a.evaluate(value=>snapshot(value),offline);
  const offlineError=await a.evaluate(async()=>{control.offline=true;try{await CloudPendingResolution.resolveVerifiedPending(args);return null;}catch(e){return e.message;}});
  assert.equal(offlineError,'synthetic offline');assert.deepEqual(await a.evaluate(value=>snapshot(value),offline),offlineBefore);
  const local=await b.evaluate(async()=>{
   const p=await normal.putProject({id:'unrelated-local',displayName:'Local only',sections:[],rois:[]},{createOnly:true});
   const edited=await normal.putProject({...p,displayName:'Local only edited'});
   return {name:edited.displayName,removed:await normal.deleteProject(p.id),resolutionApi:typeof CloudPendingJournal.create({dbName:'fixture-resolution-default'}).resolveVerifiedAuthority};
  });
  assert.deepEqual(local,{name:'Local only edited',removed:true,resolutionApi:'undefined'});
  assert.deepEqual(errors,[],'No fixture page errors');
  console.log('Cloud pending resolution browser: PASS (overlapping two-tab CAS, lost response and offline reload, immutable historical evidence and SHA-256 originals, stale journal CAS, newer cloud, blocked replay and local writes, Local only compatibility)');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
