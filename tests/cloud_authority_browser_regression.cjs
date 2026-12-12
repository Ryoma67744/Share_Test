'use strict';
// Isolated real IndexedDB databases and synthetic originals only. No Supabase.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),{createHash}=require('node:crypto');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const scripts=['project-store-safety.js',...['project-archive.js','msi-ratio-model.js','cloud-migration-preview.js','cloud-integrity.js','cloud-document.js','cloud-scientific-restore.js','cloud-save-preflight.js','cloud-pending-journal.js','cloud-pending-recovery.js','cloud-authority.js'].map(n=>'viewer/'+n)];
const sources=new Map(scripts.map(n=>['/'+n,fs.readFileSync(path.join(root,n),'utf8')]));
const original='synthetic authority original';
const harness=`<!doctype html><meta charset="utf-8"><title>Cloud authority fixture</title>${scripts.map(n=>'<script src="/'+n+'"></script>').join('')}<script>
const connection=ProjectStoreSafety.createDatabaseConnection({name:'fixture-authority-projects',version:ProjectStoreSafety.VERSION,writerProtocol:ProjectStoreSafety.WRITER_PROTOCOL});
const tx=async(names,mode)=>(await connection.open()).transaction(names,mode);
const options={transaction:tx,uid:p=>p+'_'+crypto.randomUUID(),indexRowFor:p=>({id:p.id,displayName:p.displayName,storageRevision:p.storageRevision})};
window.dev=ProjectStoreSafety.create({...options,enableCloudAdoptionDevelopment:true,enableCloudWriteFenceDevelopment:true,enableCloudAuthorityDevelopment:true});
window.normal=ProjectStoreSafety.create(options);
window.journal=CloudPendingJournal.create({dbName:'fixture-authority-journal',enableCloudResolutionDevelopment:true});
const originalCommit=dev.commitCloudAuthority;
dev.commitCloudAuthority=async input=>{
 if(window.holdCommit){window.holdCommit=false;await new Promise(resolve=>{window.releaseCommit=resolve;window.commitReady=true;});}
 const record=await originalCommit(input),mode=window.afterCommit;window.afterCommit=null;
 if(mode==='lost')throw Error('synthetic authority response lost');
 if(mode==='advance')window.control.remote.revision=2;
 if(mode==='journal')await journal.retainVerification({expectedRow:await journal.read(input.marker.projectId),marker:input.marker});
 return record;
};
window.configure=input=>{
 const receipt={protocol:1,id:input.projectId,request_id:input.requestId,revision:1,updated_at:'2026-12-09T00:00:00Z'};
 window.control={receipt,remote:{protocol:1,id:input.projectId,revision:1,display_name:input.displayName,document:input.document,asset_paths:input.assetPaths,updated_at:receipt.updated_at},downloads:0,offline:false};
 window.args={enableDevelopment:true,journal,storage:dev,projectId:input.projectId,masterPassword:'synthetic-fixture-only',client:{
  recoverReceipt:async()=>{if(control.offline)throw Error('synthetic offline');return structuredClone(control.receipt);},
  getProject:async()=>{if(control.offline)throw Error('synthetic offline');return structuredClone(control.remote);},
  readSession:async()=>({revision:1}),
  download:async()=>{control.downloads++;return new Blob(['${original}']);},
  saveProject:()=>{throw Error('unexpected remote save');},upload:()=>{throw Error('unexpected remote upload');}
 }};
};
window.seed=async suffix=>{
 const projectId='11111111-1111-4111-8111-11111111111'+suffix,requestId='22222222-2222-4222-8222-22222222222'+suffix,localId='authority-local-'+suffix;
 const blobId=localId+'-raw';
 await dev.putBlob({id:blobId,filename:'original.bin',blob:new Blob(['${original}'])});
 const p=await dev.putProject({id:localId,displayName:'Synthetic authority '+suffix,memo:{freeNote:'Retain scientific interpretation'},sections:[{id:'s',images:{HE:{blobId}},meta:{pixelSizeUm:25}}],rois:[]},{createOnly:true});
 const input=await CloudSavePreflight.withPrepared({storage:dev,localId,expectedStorageRevision:p.storageRevision,projectId,requestId},async ctx=>{
  const value={projectId,requestId,localId,expectedStorageRevision:p.storageRevision,expectedRevision:0,...ctx.snapshot};
  await journal.record(value);return value;
 });
 configure(input);
 await CloudPendingRecovery.recordPendingBaseline(args);
 await CloudPendingRecovery.recordVerifiedWriteFence(args);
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
 try{
  browser=await chromium.launch({headless:true,channel:'chromium',executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  const context=await browser.newContext(),a=await context.newPage(),b=await context.newPage(),errors=[];
  for(const page of [a,b]){page.on('pageerror',error=>errors.push(error.message));await page.goto(origin);await page.waitForFunction(()=>window.ready);}
  const input=await a.evaluate(()=>seed('1'));
  await b.evaluate(value=>configure(value),input);
  const before=await a.evaluate(value=>snapshot(value),input);
  assert.equal(before.raw.hash,createHash('sha256').update(original).digest('hex'));
  // Hold both tabs immediately before their local CAS so identical adoption
  // attempts genuinely overlap instead of only testing sequential retries.
  for(const page of [a,b])await page.evaluate(()=>{window.holdCommit=true;window.work=CloudAuthority.adoptVerifiedAuthority(args).then(result=>({result}),error=>({error:error.code||error.message}));});
  await Promise.all([a,b].map(page=>page.waitForFunction(()=>window.commitReady)));
  await Promise.all([a,b].map(page=>page.evaluate(()=>{window.releaseCommit();})));
  const outcomes=await Promise.all([a,b].map(page=>page.evaluate(()=>window.work)));
  for(const out of outcomes){assert.equal(out.error,undefined);assert.equal(out.result.state,'cloud-authority-recorded-pending');assert.equal(out.result.cacheState,'verified-at-observation');}
  assert.deepEqual(outcomes[0].result.authority,outcomes[1].result.authority);
  let after=await a.evaluate(value=>snapshot(value),input);
  assert.equal(after.authorities.length,1);assert.equal(after.authorities[0].cachePolicy,'revalidate-before-use');assert.deepEqual(after.pins,[]);
  for(const key of ['project','index','raw','journal','marker','fence'])assert.deepEqual(after[key],before[key],key+' unchanged by authority selection');
  const blocked=await b.evaluate(async value=>{
   const errors=[];
   for(const action of [()=>normal.getProject(value.localId,{activate:true}),async()=>normal.putProject({...await normal.getProject(value.localId),displayName:'must not save'}),()=>normal.deleteProject(value.localId),()=>normal.renameBlob(value.localId+'-raw','must-not-change.bin')]){
    try{await action();errors.push('unexpected success');}catch(e){errors.push(e.code);}
   }
   return errors;
  },input);
  assert.deepEqual(blocked,Array(4).fill('CLOUD_LOCAL_WRITE_FENCED'));
  await a.reload();await a.waitForFunction(()=>window.ready);await a.evaluate(value=>configure(value),input);
  assert.deepEqual((await a.evaluate(()=>CloudAuthority.verifyRecordedAuthority(args))).authority,outcomes[0].result.authority);

  // A durable commit followed by a lost response is discovered after reload;
  // the original pending request and all bytes survive without resubmission.
  const lost=await a.evaluate(()=>seed('2')),lostBefore=await a.evaluate(value=>snapshot(value),lost);
  const failure=await a.evaluate(async()=>{window.afterCommit='lost';try{await CloudAuthority.adoptVerifiedAuthority(args);return null;}catch(e){return e.message;}});
  assert.equal(failure,'synthetic authority response lost');
  await a.reload();await a.waitForFunction(()=>window.ready);await a.evaluate(value=>configure(value),lost);
  const resumed=await a.evaluate(()=>CloudAuthority.verifyRecordedAuthority(args));assert.equal(resumed.cacheState,'verified-at-observation');
  after=await a.evaluate(value=>snapshot(value),lost);
  assert.equal(after.authorities.length,1);assert.deepEqual(after.pins,[]);
  for(const key of ['project','index','raw','journal','marker','fence'])assert.deepEqual(after[key],lostBefore[key],key+' retained after lost response');

  // A newer cloud revision after CAS changes the observation, never the
  // durable authority back to a writable local project.
  const advanced=await a.evaluate(()=>seed('3')),advancedBefore=await a.evaluate(value=>snapshot(value),advanced);
  const advanceResult=await a.evaluate(async()=>{window.afterCommit='advance';return CloudAuthority.adoptVerifiedAuthority(args);});
  assert.equal(advanceResult.cacheState,'refresh-required');assert.equal(advanceResult.observedRevision,2);
  await a.reload();await a.waitForFunction(()=>window.ready);await a.evaluate(value=>{configure(value);control.remote.revision=2;},advanced);
  const newer=await a.evaluate(()=>CloudAuthority.verifyRecordedAuthority(args));
  assert.equal(newer.cacheState,'refresh-required');assert.equal(await a.evaluate(()=>control.downloads),0,'A newer revision must not be verified using the old manifest');
  assert.deepEqual(newer.authority,advanceResult.authority);
  after=await a.evaluate(value=>snapshot(value),advanced);
  for(const key of ['project','index','raw','journal','marker','fence'])assert.deepEqual(after[key],advancedBefore[key],key+' retained for newer cloud revision');
  const unavailable=await a.evaluate(async()=>{control.offline=true;try{await CloudAuthority.verifyRecordedAuthority(args);return null;}catch(e){return e.message;}});
  assert.equal(unavailable,'synthetic offline');assert.deepEqual((await a.evaluate(value=>snapshot(value),advanced)).authorities,after.authorities);

  // The journal is another actual IndexedDB database. Its CAS may commit
  // after local authority selection; the cross-DB change must be detected.
  const changed=await a.evaluate(()=>seed('4')),changedBefore=await a.evaluate(value=>snapshot(value),changed);
  const changedError=await a.evaluate(async()=>{window.afterCommit='journal';try{await CloudAuthority.adoptVerifiedAuthority(args);return null;}catch(e){return e.code;}});
  assert.equal(changedError,'CLOUD_AUTHORITY_JOURNAL_CHANGED');
  after=await a.evaluate(value=>snapshot(value),changed);
  assert.equal(after.authorities.length,1);assert.equal(after.journal.state,'pending');assert.equal(after.journal.verification.kind,'verified-awaiting-authority');
  assert.deepEqual(after.journal.input,changedBefore.journal.input);assert.deepEqual(after.pins,[]);
  for(const key of ['project','index','raw','marker','fence'])assert.deepEqual(after[key],changedBefore[key],key+' retained across journal CAS');
  await a.reload();await a.waitForFunction(()=>window.ready);await a.evaluate(value=>configure(value),changed);
  assert.equal((await a.evaluate(()=>CloudAuthority.verifyRecordedAuthority(args))).cacheState,'verified-at-observation');
  const local=await b.evaluate(async()=>{
   const p=await normal.putProject({id:'unrelated-local',displayName:'Local only',sections:[],rois:[]},{createOnly:true});
   const edited=await normal.putProject({...p,displayName:'Local only edited'});
   return {name:edited.displayName,removed:await normal.deleteProject(p.id),authorityApi:typeof normal.commitCloudAuthority};
  });
  assert.deepEqual(local,{name:'Local only edited',removed:true,authorityApi:'undefined'});
  assert.deepEqual(errors,[],'No fixture page errors');
  console.log('Cloud authority browser: PASS (two-tab CAS, reload and lost response, original SHA-256 and scientific baseline retention, separate-journal race, newer remote revision, offline retention, Local only compatibility)');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
