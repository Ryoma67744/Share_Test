'use strict';
const assert=require('node:assert/strict'),{webcrypto,createHash}=require('node:crypto');
const Store=require('../project-store-safety.js'),memoryIdb=require('./helpers/memory-idb.cjs');
const {withPrepared,pendingDigest}=require('../viewer/cloud-save-preflight.js');
const {verifyPending,recordPendingBaseline,verifyRecordedBaseline,recordVerifiedWriteFence}=require('../viewer/cloud-pending-recovery.js');
const projectId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';
const now='2026-12-08T00:00:00Z';
const before='2026-12-07T00:00:00Z';
async function fixture(){
 const memory=memoryIdb();let seq=0,clock=before;
 const make=enabled=>Store.create({transaction:memory.transaction,locks:null,uid:p=>p+'-'+(++seq),nowIso:()=>clock,indexRowFor:p=>({id:p.id,storageRevision:p.storageRevision}),enableCloudAdoptionDevelopment:enabled,enableCloudWriteFenceDevelopment:enabled});
 const storage=make(true),other=make(true);
 await storage.putBlob({id:'raw',blob:new Blob(['original bytes'])});
 const baseline=await storage.putProject({id:'local',displayName:'Synthetic',sections:[{id:'s',images:{HE:{blobId:'raw'}}}],rois:[]},{createOnly:true});
 clock=now;
 const originals=new Map();let row;
 await withPrepared({storage,localId:baseline.id,expectedStorageRevision:baseline.storageRevision,projectId,requestId,subtle:webcrypto.subtle},async ctx=>{
  row={protocol:1,projectId,state:'pending',createdAt:now,input:{projectId,requestId,expectedRevision:0,localId:baseline.id,expectedStorageRevision:baseline.storageRevision,...ctx.snapshot}};
  for(const path of ctx.snapshot.assetPaths)originals.set(path,await ctx.getOriginal(path));
 });
 const receipt={protocol:1,id:projectId,request_id:requestId,revision:1,updated_at:now};
 const remote={protocol:1,id:projectId,revision:1,display_name:row.input.displayName,document:row.input.document,asset_paths:row.input.assetPaths,updated_at:now};
 const control={receipt,remote,downloadHook:null,receiptCalls:0,remoteCalls:0};
 const journal={read:async()=>structuredClone(row),record:()=>{throw Error('unexpected journal write');}};
 const client={
  recoverReceipt:async(pw,input)=>{assert.equal(pw,'fixture');assert.deepEqual(input,row.input);control.receiptCalls++;return structuredClone(control.receipt);},
  getProject:async()=>{control.remoteCalls++;return structuredClone(control.remote);},
  readSession:async(pw,id,rev)=>{assert.equal(id,projectId);assert.equal(rev,1);return {revision:rev};},
  download:async(id,s,path)=>control.downloadHook?control.downloadHook(path):originals.get(path),
  saveProject:()=>{throw Error('unexpected save');},upload:()=>{throw Error('unexpected upload');}
 };
 const args={journal,storage,client,masterPassword:'fixture',projectId,subtle:webcrypto.subtle};
 return {memory,storage,other,make,baseline,row,args,control,originals};
}
async function main(){
 const sample={z:[2,1],a:{y:true,x:'日本'}};
 assert.equal(await pendingDigest(sample,{subtle:webcrypto.subtle}),createHash('sha256').update('cloud-adoption-payload-v1\n{"a":{"x":"日本","y":true},"z":[2,1]}').digest('hex'));
 assert.equal(await pendingDigest(sample,{subtle:webcrypto.subtle}),await pendingDigest({a:{x:'日本',y:true},z:[2,1]},{subtle:webcrypto.subtle}));
 assert.notEqual(await pendingDigest(sample,{subtle:webcrypto.subtle}),await pendingDigest({a:{x:'日本',y:true},z:[1,2]},{subtle:webcrypto.subtle}));
 let f=await fixture();
 assert.equal((await verifyPending(f.args)).state,'verified-pending-adoption');
 assert.equal(await f.storage.readCloudAdoptionMarker(projectId),null);
 await assert.rejects(recordPendingBaseline({...f.args,storage:f.make(false)}),/CLOUD_RECOVERY_ADOPTION_DISABLED/);
 const out=await recordPendingBaseline(f.args);
 assert.equal(out.state,'baseline-marker-recorded');assert.equal(out.assetCount,1);
 assert.equal(out.marker.payloadSha256,await pendingDigest(f.row.input,{subtle:webcrypto.subtle}));
 assert.equal(out.marker.adoptedStorageRevision,f.baseline.storageRevision+1);
 assert.deepEqual((await f.other.readCloudAdoptionMarker(projectId)).marker,out.marker);
 assert.deepEqual(await f.args.journal.read(projectId),f.row);
 assert.equal(await f.memory.stores.blobs.get('raw').blob.text(),'original bytes');
 assert.deepEqual(await f.other.getProject('local'),{...f.baseline,storageRevision:2,updatedAt:now});
 assert.equal(f.memory.stores.blob_pins.size,0);
 // The journal stays pending after a successful commit. A new invocation
 // cannot treat an old baseline as current; crash reconciliation is later.
 await assert.rejects(recordPendingBaseline(f.args),/CLOUD_PREFLIGHT_BASELINE/);
 assert.deepEqual(await f.args.journal.read(projectId),f.row);
 f=await fixture();f.control.receipt=null;
 assert.equal((await recordPendingBaseline(f.args)).state,'unresolved');assert.equal(await f.storage.readCloudAdoptionMarker(projectId),null);
 f=await fixture();f.control.downloadHook=()=>new Blob(['bad']);
 await assert.rejects(recordPendingBaseline(f.args),/CLOUD_ORIGINAL_MISMATCH/);assert.equal(await f.storage.readCloudAdoptionMarker(projectId),null);assert.equal(f.memory.stores.blob_pins.size,0);
 f=await fixture();f.control.downloadHook=async path=>{const p=await f.other.getProject('local');p.displayName='Other tab edit';await f.other.putProject(p);return f.originals.get(path);};
 await assert.rejects(recordPendingBaseline(f.args),/CLOUD_PREFLIGHT_LOCAL_CHANGED/);assert.equal(await f.storage.readCloudAdoptionMarker(projectId),null);
 f=await fixture();const commit=f.storage.commitCloudAdoptionMarker;
 f.storage.commitCloudAdoptionMarker=async input=>{f.memory.failNextCommit=true;return commit(input);};
 await assert.rejects(recordPendingBaseline(f.args),{name:'QuotaExceededError'});assert.equal(await f.storage.readCloudAdoptionMarker(projectId),null);assert.deepEqual(await f.other.getProject('local'),f.baseline);assert.equal(f.memory.stores.blob_pins.size,0);
 f=await fixture();const realCommit=f.storage.commitCloudAdoptionMarker;
 f.storage.commitCloudAdoptionMarker=async input=>{await realCommit(input);throw Error('response lost after commit');};
 await assert.rejects(recordPendingBaseline(f.args),/response lost after commit/);assert.equal((await f.other.readCloudAdoptionMarker(projectId)).state,'baseline-present');assert.deepEqual(await f.args.journal.read(projectId),f.row);assert.equal(f.memory.stores.blob_pins.size,0);
 const restarted={...f.args,storage:f.make(true)};
 const verified=await verifyRecordedBaseline(restarted);
 assert.equal(verified.state,'verified-marker-baseline');assert.equal(verified.assetCount,1);
 assert.equal(verified.marker.payloadSha256,await pendingDigest(f.row.input,{subtle:webcrypto.subtle}));
 assert.equal((await f.other.getProject('local')).updatedAt,now);
 assert.equal(f.row.input.document.project.updatedAt,before);
 assert.deepEqual(await f.args.journal.read(projectId),f.row);
 assert.equal(f.memory.stores.blob_pins.size,0);
 f.control.receipt=null;assert.equal((await verifyRecordedBaseline(restarted)).state,'unresolved');
 f.control.receipt={protocol:1,id:projectId,request_id:requestId,revision:1,updated_at:now};
 f.control.downloadHook=()=>new Blob(['corrupt remote']);
 await assert.rejects(verifyRecordedBaseline(restarted),/CLOUD_ORIGINAL_MISMATCH/);
 f.control.downloadHook=null;
 const p=await f.other.getProject('local');p.displayName='Later edit';await f.other.putProject(p);
 await assert.rejects(verifyRecordedBaseline(restarted),/CLOUD_RECOVERY_MARKER_MISMATCH/);
 f=await fixture();assert.equal((await verifyRecordedBaseline(f.args)).state,'no-local-marker');
 await recordPendingBaseline(f.args);
 // Same-revision mutation is not a valid scientific baseline even if a
 // damaged/legacy writer failed to increment the revision.
 f.memory.stores.projects.get('local').displayName='Tampered metadata';
 await assert.rejects(verifyRecordedBaseline(f.args),/CLOUD_RECOVERY_PAYLOAD_CHANGED/);
 f=await fixture();await recordPendingBaseline(f.args);
 f.row.input.expectedRevision=1;
 await assert.rejects(verifyRecordedBaseline(f.args),/CLOUD_RECOVERY_MARKER_MISMATCH/);
 f=await fixture();await recordPendingBaseline(f.args);
 f.memory.stores.blobs.delete('raw');
 await assert.rejects(verifyRecordedBaseline(f.args),/CLOUD_PREFLIGHT_ORIGINAL/);
 assert.equal(f.memory.stores.blob_pins.size,0);
 f=await fixture();await recordPendingBaseline(f.args);
 f.control.downloadHook=async path=>{const p=await f.other.getProject('local');p.displayName='Concurrent restart edit';await f.other.putProject(p);return f.originals.get(path);};
 await assert.rejects(verifyRecordedBaseline(f.args),/CLOUD_RECOVERY_MARKER_CHANGED/);
 assert.deepEqual(await f.args.journal.read(projectId),f.row);assert.equal(f.memory.stores.blob_pins.size,0);
 f=await fixture();
 await assert.rejects(recordVerifiedWriteFence({...f.args,storage:f.make(false)}),/CLOUD_RECOVERY_FENCE_DISABLED/);
 assert.equal((await recordVerifiedWriteFence(f.args)).state,'no-local-marker');
 await recordPendingBaseline(f.args);
 f.control.downloadHook=()=>new Blob(['bad']);
 await assert.rejects(recordVerifiedWriteFence(f.args),/CLOUD_ORIGINAL_MISMATCH/);
 assert.equal(await f.storage.readCloudWriteFence('local'),null);
 f.control.downloadHook=null;
 const fenced=await recordVerifiedWriteFence(f.args);
 assert.equal(fenced.state,'local-write-fenced-pending');
 assert.deepEqual(await f.make(true).readCloudWriteFence('local'),fenced.fence);
 assert.deepEqual(await recordVerifiedWriteFence(f.args),fenced);
 assert.deepEqual(await f.args.journal.read(projectId),f.row);
 assert.equal(f.memory.stores.blob_pins.size,0);
 await assert.rejects(f.make(false).getProject('local',{activate:true}),/CLOUD_LOCAL_WRITE_FENCED/);
 f=await fixture();await recordPendingBaseline(f.args);
 const realFence=f.storage.commitCloudWriteFence;
 f.storage.commitCloudWriteFence=async input=>{await realFence(input);throw Error('fence response lost');};
 await assert.rejects(recordVerifiedWriteFence(f.args),/fence response lost/);
 assert.deepEqual(await f.args.journal.read(projectId),f.row);
 assert.equal((await recordVerifiedWriteFence({...f.args,storage:f.make(true)})).state,'local-write-fenced-pending');
 console.log('Cloud pending adoption: PASS (canonical digest, live verification and atomic marker, concurrent edit, rollback, ambiguous response, pending retention)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
