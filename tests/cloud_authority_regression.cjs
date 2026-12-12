'use strict';
const assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const Store=require('../project-store-safety.js'),memoryIdb=require('./helpers/memory-idb.cjs');
const {withPrepared,pendingDigest}=require('../viewer/cloud-save-preflight.js');
const {recordPendingBaseline,recordVerifiedWriteFence}=require('../viewer/cloud-pending-recovery.js');
const {adoptVerifiedAuthority,verifyRecordedAuthority}=require('../viewer/cloud-authority.js');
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
  journalReads:0,receiptCalls:0,remoteCalls:0,downloads:0,journalHook:null,receiptHook:null,remoteHook:null,downloadHook:null};
 const journal={read:async id=>{assert.equal(id,projectId);control.journalReads++;if(control.journalHook)await control.journalHook();return structuredClone(control.row);},
  record:()=>{throw Error('unexpected journal write');},resolve:()=>{throw Error('unexpected journal resolution');}};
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
 control.journalReads=control.receiptCalls=control.remoteCalls=control.downloads=0;memory.operations.length=0;
 return {memory,make,storage,journal,client,args,control,originals,original,baseline,savedRow,marker:marker.marker,fence};
}
function rawAuthority(f){return f.memory.stores.preferences.get(authorityKey);}
async function preserved(f,{project=true,bytes=true,journal=f.savedRow}={}){
 assert.deepEqual(f.control.row,journal,'the pending request remains durable and unresolved');
 if(project)assert.deepEqual(await f.make().getProject('local'),f.baseline);
 if(bytes)assert.equal(await f.memory.stores.blobs.get('raw').blob.text(),'immutable original bytes');
 assert.deepEqual(f.memory.stores.preferences.get(fenceKey),f.fence);
 assert.equal([...f.memory.stores.blob_pins.values()].filter(x=>x.kind==='blob-lease').length,0,'borrowed leases are released');
}
async function primitiveInput(f,storage=f.storage){
 const lease=await storage.beginBlobLease({kind:'cloud-import',projectId:'local'});await storage.getBlobWithLease('raw',lease);
 return {baseline:structuredClone(f.baseline),lease,marker:structuredClone(f.marker),fence:structuredClone(f.fence),receipt:structuredClone(f.control.receipt)};
}
async function main(){
 let f=await fixture();
 assert.equal(f.make(false).commitCloudAuthority,undefined);assert.equal(f.make(false).readCloudAuthority,undefined);
 await assert.rejects(adoptVerifiedAuthority({...f.args,enableDevelopment:false}),{code:'CLOUD_AUTHORITY_DISABLED'});
 await assert.rejects(adoptVerifiedAuthority({...f.args,storage:f.make(false)}),{code:'CLOUD_AUTHORITY_DISABLED'});
 assert.equal(f.control.receiptCalls,0);
 assert.equal((await verifyRecordedAuthority(f.args)).state,'no-cloud-authority');
 assert.equal(f.control.receiptCalls,0);assert.equal(rawAuthority(f),undefined);
 assert.equal((await adoptVerifiedAuthority({...f.args,journal:{read:async()=>null}})).state,'no-local-record');
 f.control.receipt.token='must-not-persist';f.control.receipt.masterPassword='must-not-persist';
 const out=await adoptVerifiedAuthority(f.args);
 assert.equal(out.state,'cloud-authority-recorded-pending');assert.equal(out.cacheState,'verified-at-observation');assert.equal(out.observedRevision,1);assert.equal(out.assetCount,1);
 const authority=out.authority;
 assert.equal(authority.authority,'cloud');assert.equal(authority.verifiedRevision,1);assert.equal(authority.localStorageRevision,f.baseline.storageRevision);
 assert.equal(authority.payloadSha256,await pendingDigest(f.savedRow.input,{subtle:webcrypto.subtle}));
 assert.equal(authority.cachePolicy,'revalidate-before-use');assert.equal(authority.dbVersion,7);assert.equal(authority.writerProtocol,1);
 assert.deepEqual(authority.marker,f.marker);assert.deepEqual(authority.fence,f.fence);
 assert.deepEqual(Object.keys(authority.receipt).sort(),['id','protocol','request_id','revision','updated_at']);
 assert.ok(!JSON.stringify(authority).includes('synthetic-secret'));assert.ok(!JSON.stringify(authority).includes('must-not-persist'));
 assert.deepEqual(await f.make().readCloudAuthority('local'),{authority,baseline:f.baseline});
 assert.ok(!f.memory.operations.some(x=>['projects','project_index','blobs'].includes(x.store)&&['put','add','delete'].includes(x.op)));
 await preserved(f);
 const downloads=f.control.downloads;assert.deepEqual(await adoptVerifiedAuthority(f.args),out);assert.ok(f.control.downloads>downloads,'retry revalidates original bytes');
 f.memory.operations.length=0;
 assert.deepEqual(await verifyRecordedAuthority({...f.args,storage:f.make(),enableDevelopment:false}),out);
 assert.ok(!f.memory.operations.some(x=>['preferences','projects','project_index','blobs'].includes(x.store)&&['put','add','delete'].includes(x.op)),'read-only verification does not rewrite authority or project');
 await preserved(f);
 // The normal store cannot become a second writer, even if the fence is
 // damaged: authority itself keeps the local record fail-closed.
 f.memory.stores.preferences.delete(fenceKey);
 for(const fn of [()=>f.make(false).getProject('local',{activate:true}),()=>f.make(false).putProject({...f.baseline,displayName:'blocked'}),()=>f.make(false).patchProject('local',p=>{p.displayName='blocked';}),()=>f.make(false).deleteProject('local'),()=>f.make(false).renameBlob('raw','blocked.bin')])
  await assert.rejects(fn(),{code:'CLOUD_LOCAL_WRITE_FENCED'});
 await assert.rejects(verifyRecordedAuthority(f.args),/CLOUD_AUTHORITY_FENCE/);assert.deepEqual(rawAuthority(f),authority);
 f.memory.stores.preferences.set(fenceKey,f.fence);await preserved(f);

 for(const which of [markerKey,fenceKey]){
  f=await fixture();f.memory.stores.preferences.delete(which);
  await assert.rejects(adoptVerifiedAuthority(f.args),/CLOUD_AUTHORITY_(MARKER|FENCE)/);assert.equal(rawAuthority(f),undefined);
 }
 for(const version of [6,undefined,8]){
  f=await fixture();f.memory.databaseVersion=version;
  await assert.rejects(adoptVerifiedAuthority(f.args),{code:'CLOUD_AUTHORITY_VERSION_BARRIER'});
  assert.equal(f.control.receiptCalls,0);assert.equal(rawAuthority(f),undefined);f.memory.databaseVersion=7;await preserved(f);
 }
 f=await fixture();f.control.row.input.expectedRevision=1;
 await assert.rejects(adoptVerifiedAuthority(f.args),{code:'CLOUD_AUTHORITY_JOURNAL'});assert.equal(rawAuthority(f),undefined);
 f=await fixture();f.control.row.input.displayName='Changed pending name';f.control.row.input.document.project.displayName='Changed pending name';
 await assert.rejects(adoptVerifiedAuthority(f.args),{code:'CLOUD_AUTHORITY_MARKER'});assert.equal(rawAuthority(f),undefined);await preserved(f,{journal:f.control.row});
 f=await fixture();f.control.receipt=null;
 assert.equal((await adoptVerifiedAuthority(f.args)).state,'unresolved');assert.equal(rawAuthority(f),undefined);await preserved(f);
 f=await fixture();f.control.receipt.request_id=projectId;
 await assert.rejects(adoptVerifiedAuthority(f.args),{code:'CLOUD_AUTHORITY_RECEIPT'});assert.equal(rawAuthority(f),undefined);await preserved(f);
 f=await fixture();f.control.downloadHook=()=>new Blob(['wrong remote bytes']);
 await assert.rejects(adoptVerifiedAuthority(f.args),/CLOUD_ORIGINAL_MISMATCH/);assert.equal(rawAuthority(f),undefined);await preserved(f);
 f=await fixture();f.memory.stores.blobs.get('raw').blob=new Blob(['different local bytes']);
 await assert.rejects(adoptVerifiedAuthority(f.args),/CLOUD_(AUTHORITY_PAYLOAD_CHANGED|ORIGINAL_MISMATCH|READBACK_MISMATCH)/);assert.equal(rawAuthority(f),undefined);await preserved(f,{bytes:false});
 f=await fixture();f.memory.stores.blobs.delete('raw');
 await assert.rejects(adoptVerifiedAuthority(f.args),/CLOUD_PREFLIGHT_ORIGINAL/);assert.equal(rawAuthority(f),undefined);await preserved(f,{bytes:false});
 f=await fixture();f.memory.stores.projects.get('local').displayName='Same-revision scientific metadata edit';
 await assert.rejects(adoptVerifiedAuthority(f.args),/CLOUD_AUTHORITY_PAYLOAD_CHANGED/);assert.equal(rawAuthority(f),undefined);await preserved(f,{project:false});
 f=await fixture();f.control.downloadHook=path=>{f.memory.stores.projects.get('local').displayName='Edit during verification';return f.originals.get(path);};
 await assert.rejects(adoptVerifiedAuthority(f.args),/CLOUD_(AUTHORITY_LOCAL_CHANGED|PREFLIGHT_LOCAL_CHANGED)/);assert.equal(rawAuthority(f),undefined);await preserved(f,{project:false});
 f=await fixture();f.control.receiptHook=()=>{f.control.row.createdAt=before;};
 await assert.rejects(adoptVerifiedAuthority(f.args),{code:'CLOUD_AUTHORITY_JOURNAL_CHANGED'});assert.equal(rawAuthority(f),undefined);await preserved(f,{journal:f.control.row});
 f=await fixture();f.control.downloadHook=path=>{f.control.row.verification={unexpected:'changed in another database'};return f.originals.get(path);};
 await assert.rejects(adoptVerifiedAuthority(f.args),{code:'CLOUD_AUTHORITY_JOURNAL_CHANGED'});assert.equal(rawAuthority(f),undefined);await preserved(f,{journal:f.control.row});

 // A changed head before fresh verification is not an adoptable initial
 // revision. The receipt remains historical and cannot override this check.
 f=await fixture();f.control.remote.revision=2;
 await assert.rejects(adoptVerifiedAuthority(f.args),/CLOUD_READBACK_MISMATCH/);assert.equal(rawAuthority(f),undefined);await preserved(f);
 f=await fixture();f.control.downloadHook=path=>{f.control.remote.revision=2;return f.originals.get(path);};
 await assert.rejects(adoptVerifiedAuthority(f.args),/CLOUD_READBACK_MISMATCH/);assert.equal(rawAuthority(f),undefined);await preserved(f);
 // Remote and IDB cannot commit atomically. A new head in the final gap or
 // immediately after the local CAS leaves a historical authority binding,
 // requires refresh, and must never make the old local cache writable.
 for(const timing of ['before','after']){
  f=await fixture();const commit=f.storage.commitCloudAuthority;
  f.storage.commitCloudAuthority=async input=>{if(timing==='before')f.control.remote.revision=2;const result=await commit(input);if(timing==='after')f.control.remote.revision=2;return result;};
  const result=await adoptVerifiedAuthority(f.args);assert.equal(result.cacheState,'refresh-required');assert.equal(result.observedRevision,2);assert.equal(result.authority.verifiedRevision,1);
  await assert.rejects(f.make(false).putProject(f.baseline),{code:'CLOUD_LOCAL_WRITE_FENCED'});await preserved(f);
  const count=f.control.downloads;f.control.downloadHook=()=>{throw Error('historical remote originals need not remain downloadable');};
  assert.equal((await verifyRecordedAuthority({...f.args,storage:f.make()})).cacheState,'refresh-required');assert.equal(f.control.downloads,count);
 }
 f=await fixture();const quotaCommit=f.storage.commitCloudAuthority;
 f.storage.commitCloudAuthority=async input=>{f.memory.failNextCommit=true;return quotaCommit(input);};
 await assert.rejects(adoptVerifiedAuthority(f.args),{name:'QuotaExceededError'});assert.equal(rawAuthority(f),undefined);await preserved(f);
 f=await fixture();const lostCommit=f.storage.commitCloudAuthority;
 f.storage.commitCloudAuthority=async input=>{await lostCommit(input);throw Error('lost authority response');};
 await assert.rejects(adoptVerifiedAuthority(f.args),/lost authority response/);assert.ok(rawAuthority(f));await preserved(f);
 const lost=structuredClone(rawAuthority(f));
 assert.deepEqual((await adoptVerifiedAuthority({...f.args,storage:f.make()})).authority,lost);await preserved(f);
 for(const timing of ['before','after']){
  f=await fixture();const journalCommit=f.storage.commitCloudAuthority;
  f.storage.commitCloudAuthority=async input=>{
   if(timing==='before')f.control.row.createdAt=before;
   const result=await journalCommit(input);
   if(timing==='after')f.control.row.createdAt=before;
   return result;
  };
  await assert.rejects(adoptVerifiedAuthority(f.args),{code:'CLOUD_AUTHORITY_JOURNAL_CHANGED'});assert.ok(rawAuthority(f));await preserved(f,{journal:f.control.row});
 }
 f=await fixture();f.control.remoteHook=()=>{if(rawAuthority(f))throw Error('offline after local commit');};
 await assert.rejects(adoptVerifiedAuthority(f.args),/offline after local commit/);assert.ok(rawAuthority(f));await preserved(f);
 f.control.remoteHook=null;f.control.remote.revision=2;
 assert.equal((await verifyRecordedAuthority({...f.args,storage:f.make()})).cacheState,'refresh-required');await preserved(f);
 for(const timing of ['before','download','after-commit']){
  f=await fixture();const ac=new AbortController(),args={...f.args,signal:ac.signal};
  if(timing==='before')ac.abort();
  if(timing==='download')f.control.downloadHook=path=>{ac.abort();return f.originals.get(path);};
  if(timing==='after-commit'){const commit=f.storage.commitCloudAuthority;f.storage.commitCloudAuthority=async input=>{const result=await commit(input);ac.abort();return result;};}
  await assert.rejects(adoptVerifiedAuthority(args),/CLOUD_(AUTHORITY|PREFLIGHT)_CANCELLED/);
  assert.equal(!!rawAuthority(f),timing==='after-commit');await preserved(f);
 }
 // Fail closed even on the restart/newer-head shortcut: a late recovery
 // draft or editing pin is not erased or ignored by historical authority.
 for(const revision of [1,2])for(const action of [adoptVerifiedAuthority,verifyRecordedAuthority])for(const kind of ['editing-session','draft']){
  f=await fixture();await adoptVerifiedAuthority(f.args);const saved=structuredClone(rawAuthority(f));f.control.remote.revision=revision;
  const rows=kind==='draft'?f.memory.stores.project_recovery:f.memory.stores.blob_pins;
  rows.set('late',{id:'late',kind,projectId:'local'});
  await assert.rejects(action({...f.args,storage:f.make()}),{code:'CLOUD_AUTHORITY_LOCAL_EDIT'});
  assert.deepEqual(rawAuthority(f),saved);assert.ok(rows.has('late'));await preserved(f);
 }
 // Low-level CAS evidence is cloned before its first asynchronous operation.
 f=await fixture();let input=await primitiveInput(f);const originalInput=structuredClone({...input,lease:undefined});
 for(const version of [6,undefined,8]){
  f.memory.databaseVersion=version;
  await assert.rejects(f.storage.commitCloudAuthority(input),{code:'CLOUD_AUTHORITY_VERSION_BARRIER'});assert.equal(rawAuthority(f),undefined);
 }
 f.memory.databaseVersion=7;
 const committing=f.storage.commitCloudAuthority(input);input.baseline.displayName='mutated caller';input.marker.payloadSha256='b'.repeat(64);input.fence.createdAt=before;input.receipt.updated_at=before;
 const frozen=await committing;
 assert.deepEqual(frozen.marker,originalInput.marker);assert.deepEqual(frozen.fence,originalInput.fence);assert.deepEqual(frozen.receipt,originalInput.receipt);
 await f.storage.finishBlobLease(input.lease,{discard:false});await preserved(f);
 // An idempotent primitive call still validates current edits and evidence.
 input=await primitiveInput(f);assert.deepEqual(await f.storage.commitCloudAuthority(input),frozen);
 f.memory.stores.project_recovery.set('late',{id:'late',projectId:'local'});
 await assert.rejects(f.storage.commitCloudAuthority(input),{code:'CLOUD_AUTHORITY_LOCAL_EDIT'});
 f.memory.stores.project_recovery.delete('late');
 await assert.rejects(f.storage.commitCloudAuthority({...input,receipt:{...input.receipt,token:'reject-extra'}}),/CLOUD_AUTHORITY_DISABLED_OR_INPUT/);
 await assert.rejects(f.make().commitCloudAuthority(input),{code:'BLOB_LEASE_OWNER'});
 await f.storage.finishBlobLease(input.lease,{discard:false});await preserved(f);
 // Two store instances sharing a transactional database select the same
 // binding; real tab and cross-database behavior is tested in Chromium.
 f=await fixture();const parallel=await Promise.all([adoptVerifiedAuthority(f.args),adoptVerifiedAuthority({...f.args,storage:f.make()})]);
 assert.deepEqual(parallel[0].authority,parallel[1].authority);assert.equal([...f.memory.stores.preferences.keys()].filter(x=>x.startsWith('cloud-authority-v1:')).length,1);await preserved(f);
 const normal=f.make(false),other=await normal.putProject({id:'unrelated',displayName:'Local only',sections:[],rois:[]},{createOnly:true});
 assert.equal((await normal.patchProject(other.id,p=>{p.displayName='Still editable';})).applied,true);assert.equal(await normal.deleteProject(other.id),true);await preserved(f);
 console.log('Cloud authority: PASS (fresh verification, historical binding, atomic CAS, stale journal, remote races, lost response, restart, cancellation, edit/draft refusal, original and pending retention)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
