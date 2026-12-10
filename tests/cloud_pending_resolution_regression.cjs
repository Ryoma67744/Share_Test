'use strict';
const assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const Store=require('../project-store-safety.js'),memoryIdb=require('./helpers/memory-idb.cjs');
const {withPrepared,pendingDigest}=require('../viewer/cloud-save-preflight.js');
const {recordPendingBaseline,recordVerifiedWriteFence}=require('../viewer/cloud-pending-recovery.js');
const {adoptVerifiedAuthority}=require('../viewer/cloud-authority.js');
const {resolveVerifiedPending}=require('../viewer/cloud-pending-resolution.js');
const {validateResolvedRow}=require('../viewer/cloud-pending-journal.js');
const projectId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';
const before='2026-12-07T00:00:00Z',at='2026-12-09T00:00:00Z';
const authorityKey='cloud-authority-v1:local',markerKey='cloud-adoption-v1:'+projectId,fenceKey='cloud-write-fence-v1:local';
async function fixture(){
 const memory=memoryIdb();let seq=0,clock=before;
 const make=(enabled=true)=>Store.create({transaction:memory.transaction,locks:null,uid:p=>p+'-'+(++seq),nowIso:()=>clock,
  indexRowFor:p=>({id:p.id,storageRevision:p.storageRevision}),enableCloudAdoptionDevelopment:enabled,
  enableCloudWriteFenceDevelopment:enabled,enableCloudAuthorityDevelopment:enabled});
 const storage=make();
 await storage.putBlob({id:'raw',filename:'original.bin',blob:new Blob(['immutable original bytes'])});
 const original=await storage.putProject({id:'local',displayName:'Synthetic authority',sections:[{id:'s',images:{HE:{blobId:'raw'}}}],rois:[]},{createOnly:true});
 clock=at;
 const originals=new Map();let row;
 await withPrepared({storage,localId:'local',expectedStorageRevision:original.storageRevision,projectId,requestId,subtle:webcrypto.subtle},async ctx=>{
  row={protocol:1,projectId,state:'pending',createdAt:at,input:{projectId,requestId,expectedRevision:0,localId:'local',expectedStorageRevision:original.storageRevision,...ctx.snapshot}};
  for(const path of ctx.snapshot.assetPaths)originals.set(path,await ctx.getOriginal(path));
 });
 const control={row,receipt:{protocol:1,id:projectId,request_id:requestId,revision:1,updated_at:at},
  remote:{protocol:1,id:projectId,revision:1,display_name:row.input.displayName,document:structuredClone(row.input.document),asset_paths:row.input.assetPaths,updated_at:at},
  journalReads:0,receiptCalls:0,remoteCalls:0,downloads:0,journalHook:null,receiptHook:null,remoteHook:null,downloadHook:null,casHook:null,afterCasHook:null,resolutions:0};
 const journal={read:async id=>{assert.equal(id,projectId);control.journalReads++;if(control.journalHook)await control.journalHook();return structuredClone(control.row);},
  resolveVerifiedAuthority:async value=>{
   if(control.casHook)await control.casHook();
   if(!require('node:util').isDeepStrictEqual(control.row,value.expectedRow))throw Object.assign(Error('stale journal CAS'),{code:'CLOUD_JOURNAL_CHANGED'});
   control.row=validateResolvedRow({...control.row,state:'resolved',resolution:{protocol:1,kind:'cloud-authority-resolution-development',authority:structuredClone(value.authority),observedRevision:value.observedRevision,cacheState:value.cacheState,resolvedAt:at}});
   control.resolutions++;if(control.afterCasHook)await control.afterCasHook();
   return structuredClone(control.row);
  },record:()=>{throw Error('unexpected journal write');}};
 const client={
  recoverReceipt:async(pw,input)=>{assert.equal(pw,'synthetic-secret');assert.deepEqual(input,control.row.input);control.receiptCalls++;if(control.receiptHook)await control.receiptHook();return structuredClone(control.receipt);},
  getProject:async()=>{control.remoteCalls++;if(control.remoteHook)await control.remoteHook();return structuredClone(control.remote);},
  readSession:async(pw,id,revision)=>{assert.equal(id,projectId);assert.equal(revision,1);return {revision};},
  download:async(id,session,path,options)=>{control.downloads++;assert.equal(options.expectedBytes,24);return control.downloadHook?control.downloadHook(path):originals.get(path);},
  saveProject:()=>{throw Error('unexpected save');},upload:()=>{throw Error('unexpected upload');},createProject:()=>{throw Error('unexpected remote project creation');}
 };
 const args={enableDevelopment:true,storage,journal,client,masterPassword:'synthetic-secret',projectId,subtle:webcrypto.subtle};
 await recordPendingBaseline(args);await recordVerifiedWriteFence(args);
 const baseline=await storage.getProject('local'),savedRow=structuredClone(row),marker=await storage.readCloudAdoptionMarker(projectId),fence=await storage.readCloudWriteFence('local');
 await adoptVerifiedAuthority(args);
 control.journalReads=control.receiptCalls=control.remoteCalls=control.downloads=0;memory.operations.length=0;
 return {memory,make,storage,journal,client,args,control,originals,original,baseline,savedRow,marker:marker.marker,fence};
}
async function preserved(f,expectState='pending'){
 assert.equal(f.control.row.state,expectState);
 assert.deepEqual(f.control.row.input,f.savedRow.input);
 assert.equal(f.control.row.createdAt,f.savedRow.createdAt);
 assert.deepEqual(await f.make().getProject('local'),f.baseline);
 assert.equal(await f.memory.stores.blobs.get('raw').blob.text(),'immutable original bytes');
 assert.deepEqual(f.memory.stores.preferences.get(fenceKey),f.fence);
 assert.equal([...f.memory.stores.blob_pins.values()].filter(x=>x.kind==='blob-lease').length,0);
}
async function main(){
 let f=await fixture();
 await assert.rejects(resolveVerifiedPending({...f.args,enableDevelopment:false}),{code:'CLOUD_RESOLUTION_DISABLED'});
 await assert.rejects(resolveVerifiedPending({...f.args,journal:{read:f.journal.read}}),{code:'CLOUD_RESOLUTION_DISABLED'});
 assert.equal(f.control.receiptCalls,0);assert.equal(f.control.resolutions,0);
 assert.deepEqual(await resolveVerifiedPending({...f.args,journal:{...f.journal,read:async()=>null}}),{state:'no-local-record'});
 f.control.receipt.token='must-not-persist';
 const out=await resolveVerifiedPending(f.args);
 assert.equal(out.state,'cloud-authority-resolved');assert.equal(out.alreadyResolved,false);assert.equal(out.cacheState,'revalidation-required');
 assert.equal(out.resolution.cacheState,'verified-at-observation');assert.equal(out.resolution.observedRevision,1);assert.equal(f.control.resolutions,1);
 assert.ok(f.control.downloads>0,'initial resolution freshly verifies remote originals');
 assert.ok(!JSON.stringify(out).includes('must-not-persist'));assert.ok(!JSON.stringify(f.control.row).includes('synthetic-secret'));
 await preserved(f,'resolved');
 assert.ok(!f.memory.operations.some(x=>['projects','project_index','blobs','preferences'].includes(x.store)&&['add','put','delete'].includes(x.op)));
 const history=structuredClone(f.control.row),calls=f.control.receiptCalls;
 f.control.receiptHook=()=>{throw Error('offline historical retry must not use network');};
 const retry=await resolveVerifiedPending({...f.args,client:undefined,masterPassword:undefined});
 assert.equal(retry.alreadyResolved,true);assert.deepEqual(retry.resolution,out.resolution);assert.equal(retry.cacheState,'revalidation-required');
 assert.equal(f.control.receiptCalls,calls);assert.deepEqual(f.control.row,history);await preserved(f,'resolved');
 await assert.rejects(f.make(false).putProject(f.baseline),{code:'CLOUD_LOCAL_WRITE_FENCED'});
 const local=await f.make(false).putProject({id:'unrelated',displayName:'Local only',sections:[],rois:[]},{createOnly:true});
 assert.equal((await f.make(false).patchProject(local.id,p=>{p.displayName='Editable';})).applied,true);

 // A newer cloud head completes only the original request's historical
 // lifecycle. It does not require superseded remote bytes or certify new data.
 f=await fixture();f.control.remote.revision=2;f.control.downloadHook=()=>{throw Error('obsolete originals unavailable');};
 const newer=await resolveVerifiedPending(f.args);
 assert.equal(newer.resolution.observedRevision,2);assert.equal(newer.resolution.cacheState,'refresh-required');assert.equal(newer.cacheState,'revalidation-required');
 assert.equal(f.control.downloads,0);await preserved(f,'resolved');

 for(const fault of ['offline','unknown-receipt','bad-receipt','bad-remote-bytes','bad-local-bytes','local-metadata','draft','no-authority']){
  f=await fixture();
  if(fault==='offline')f.control.receiptHook=()=>{throw Error('offline');};
  if(fault==='unknown-receipt')f.control.receipt=null;
  if(fault==='bad-receipt')f.control.receipt.request_id=projectId;
  if(fault==='bad-remote-bytes')f.control.downloadHook=()=>new Blob(['corrupt original bytes']);
  if(fault==='bad-local-bytes')f.memory.stores.blobs.get('raw').blob=new Blob(['corrupt local bytes']);
  if(fault==='local-metadata')f.control.downloadHook=path=>{f.memory.stores.projects.get('local').displayName='Concurrent metadata edit';return f.originals.get(path);};
  if(fault==='draft')f.memory.stores.project_recovery.set('late',{id:'late',projectId:'local'});
  if(fault==='no-authority')f.memory.stores.preferences.delete(authorityKey);
  await assert.rejects(resolveVerifiedPending(f.args));assert.equal(f.control.resolutions,0);assert.equal(f.control.row.state,'pending');
  assert.deepEqual(f.control.row,f.savedRow);
  if(fault!=='bad-local-bytes')assert.equal(await f.memory.stores.blobs.get('raw').blob.text(),'immutable original bytes');
 }
 // Exact CAS prevents resolving a request changed after fresh verification.
 f=await fixture();f.control.casHook=()=>{f.control.row.createdAt=before;};
 await assert.rejects(resolveVerifiedPending(f.args),{code:'CLOUD_JOURNAL_CHANGED'});assert.equal(f.control.row.state,'pending');assert.equal(f.control.resolutions,0);
 // Lost CAS response leaves committed history discoverable on restart.
 f=await fixture();f.control.afterCasHook=()=>{throw Error('lost resolution response');};
 await assert.rejects(resolveVerifiedPending(f.args),/lost resolution response/);await preserved(f,'resolved');
 const lost=structuredClone(f.control.row);f.control.afterCasHook=null;
 assert.equal((await resolveVerifiedPending(f.args)).alreadyResolved,true);assert.deepEqual(f.control.row,lost);
 // A late change in another DB is detected after commit without rolling back
 // resolved history or restoring a writable local master.
 for(const timing of ['before','after'])for(const fault of ['baseline','authority','fence','draft','journal']){
  if(timing==='before'&&fault==='journal')continue; // exact CAS rejection tested above
  f=await fixture();f.control[timing==='before'?'casHook':'afterCasHook']=()=>{
   if(fault==='baseline')f.memory.stores.projects.get('local').displayName='Direct writer';
   if(fault==='authority')f.memory.stores.preferences.delete(authorityKey);
   if(fault==='fence')f.memory.stores.preferences.delete(fenceKey);
   if(fault==='draft')f.memory.stores.project_recovery.set('late',{id:'late',projectId:'local'});
   if(fault==='journal')f.control.row.createdAt=before;
  };
  await assert.rejects(resolveVerifiedPending(f.args));assert.equal(f.control.row.state,'resolved');assert.equal(f.control.resolutions,1);
  await assert.rejects(f.make(false).putProject(f.baseline),{code:'CLOUD_LOCAL_WRITE_FENCED'});
  assert.equal(await f.memory.stores.blobs.get('raw').blob.text(),'immutable original bytes');
 }
 for(const timing of ['before','download','after-cas']){
  f=await fixture();const ac=new AbortController();
  if(timing==='before')ac.abort();
  if(timing==='download')f.control.downloadHook=path=>{ac.abort();return f.originals.get(path);};
  if(timing==='after-cas')f.control.afterCasHook=()=>ac.abort();
  await assert.rejects(resolveVerifiedPending({...f.args,signal:ac.signal}),/CLOUD_(RESOLUTION|AUTHORITY|PREFLIGHT)_CANCELLED/);
  await preserved(f,timing==='after-cas'?'resolved':'pending');
 }
 // A valid-looking historical document with a different payload is rejected
 // by its digest, even when the injected journal reader bypasses validation.
 f=await fixture();await resolveVerifiedPending(f.args);
 f.control.row.input.displayName='Tampered';f.control.row.input.document.project.displayName='Tampered';
 await assert.rejects(resolveVerifiedPending(f.args),{code:'CLOUD_RESOLUTION_HISTORY'});assert.equal(f.control.resolutions,1);
 f=await fixture();await resolveVerifiedPending(f.args);
 f.control.row.resolution.authority.receipt.token='unexpected credential';
 await assert.rejects(resolveVerifiedPending(f.args),/CLOUD_JOURNAL_AUTHORITY_INVALID/);
 f=await fixture();await resolveVerifiedPending(f.args);
 f.memory.stores.preferences.get(authorityKey).committedAt=before;
 await assert.rejects(resolveVerifiedPending(f.args),{code:'CLOUD_RESOLUTION_AUTHORITY_CHANGED'});
 console.log('Cloud pending resolution: PASS (fresh verification, immutable history, newer remote revision, offline retry, stale CAS, crash, cancellation, cross-database races, digest and original preservation)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
