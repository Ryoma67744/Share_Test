'use strict';
const assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const {withPrepared}=require('../viewer/cloud-save-preflight.js');
const {verifyPending}=require('../viewer/cloud-pending-recovery.js');
const projectId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';
const updated_at='2026-12-08T00:00:00Z',password='fixture-password';
async function main(){
 const project={id:'local',storageRevision:4,displayName:'Synthetic',sections:[{id:'s',images:{HE:{blobId:'he'}},msiSeries:{MSI_A:{blobId:'msi',sourceFileId:'source',kind:'parquet',colIdx:1}},msiFiles:{source:{blobId:'msi'}}}],rois:[]};
 let current=structuredClone(project),row,leaseCount=0,remote,receipt,receiptCalls=0,remoteCalls=0,sessionCalls=0,downloads=0,readHook,downloadHook,remoteHook,journalHook;
 const originals=new Map();
 const storage={getProject:async()=>structuredClone(current),beginBlobLease:async()=>{leaseCount++;return {};},getBlobWithLease:async id=>({id,blob:new Blob([id])}),finishBlobLease:async(h,o)=>{assert.deepEqual(o,{discard:false});leaseCount--;}};
 const args={storage,localId:'local',expectedStorageRevision:4,projectId,requestId,subtle:webcrypto.subtle};
 await withPrepared(args,async ctx=>{
  row={protocol:1,projectId,state:'pending',createdAt:updated_at,input:{projectId,requestId,expectedRevision:0,localId:'local',expectedStorageRevision:4,...ctx.snapshot}};
  for(const path of ctx.snapshot.assetPaths)originals.set(path,await ctx.getOriginal(path));
 });
 const original=structuredClone(row);
 const goodReceipt={protocol:1,id:projectId,request_id:requestId,revision:1,updated_at};
 const goodRemote={protocol:1,id:projectId,revision:1,display_name:row.input.displayName,document:row.input.document,asset_paths:row.input.assetPaths,updated_at};
 const journal={read:async id=>{assert.equal(id,projectId);if(journalHook)journalHook();return structuredClone(row);},record:()=>{throw Error('unexpected write');}};
 const session={revision:1};
 const client={
  recoverReceipt:async(pw,input)=>{assert.equal(pw,password);assert.deepEqual(input,row.input);receiptCalls++;if(readHook)readHook();return structuredClone(receipt);},
  getProject:async(pw,id)=>{assert.equal(pw,password);assert.equal(id,projectId);remoteCalls++;if(remoteHook)remoteHook();return structuredClone(remote);},
  readSession:async(pw,id,revision)=>{assert.equal(pw,password);assert.equal(id,projectId);assert.equal(revision,1);sessionCalls++;return session;},
  download:async(id,s,path)=>{assert.equal(id,projectId);assert.equal(s,session);downloads++;return downloadHook?downloadHook(path):originals.get(path);},
  saveProject:()=>{throw Error('unexpected save');},upload:()=>{throw Error('unexpected upload');}
 };
 function reset(){row=structuredClone(original);current=structuredClone(project);remote=structuredClone(goodRemote);receipt=structuredClone(goodReceipt);receiptCalls=remoteCalls=sessionCalls=downloads=0;readHook=downloadHook=remoteHook=journalHook=null;}
 const recover=()=>verifyPending({journal,storage,client,masterPassword:password,projectId,subtle:webcrypto.subtle});
 async function rejects(pattern){await assert.rejects(recover(),pattern);assert.equal(leaseCount,0);}
 reset();row=null;assert.deepEqual(await recover(),{state:'no-local-record'});assert.equal(receiptCalls,0);
 reset();receipt=null;assert.deepEqual(await recover(),{state:'unresolved',requestId});assert.equal(remoteCalls,0);assert.deepEqual(row,original);
 reset();assert.deepEqual(await recover(),{state:'verified-pending-adoption',projectId,requestId,localId:'local',expectedStorageRevision:4,revision:1,assetCount:2});
 assert.equal(receiptCalls,1);assert.equal(remoteCalls,2);assert.equal(sessionCalls,1);assert.equal(downloads,2);assert.equal(leaseCount,0);assert.deepEqual(row,original);assert.deepEqual(current,project);
 reset();receipt.revision=2;await rejects(/CLOUD_RECOVERY_RECEIPT/);assert.equal(remoteCalls,0);
 reset();current.storageRevision++;await rejects(/CLOUD_PREFLIGHT_BASELINE/);assert.equal(remoteCalls,0);
 reset();current.displayName='edited at same revision';await rejects(/CLOUD_RECOVERY_PAYLOAD_CHANGED/);assert.equal(remoteCalls,0);
 reset();downloadHook=()=>new Blob(['bad']);await rejects(/CLOUD_ORIGINAL_MISMATCH/);assert.deepEqual(row,original);
 reset();remoteHook=()=>{if(remoteCalls===2)remote.revision=2;};await rejects(/CLOUD_READBACK_MISMATCH/);
 reset();downloadHook=path=>{current.storageRevision++;return originals.get(path);};await rejects(/CLOUD_PREFLIGHT_LOCAL_CHANGED/);
 reset();readHook=()=>{row.createdAt='2026-12-09T00:00:00Z';};await rejects(/CLOUD_RECOVERY_JOURNAL_CHANGED/);
 reset();downloadHook=path=>{row=null;return originals.get(path);};await rejects(/CLOUD_RECOVERY_JOURNAL_CHANGED/);
 reset();const ac=new AbortController();ac.abort();await assert.rejects(verifyPending({journal,storage,client,masterPassword:password,projectId,signal:ac.signal,subtle:webcrypto.subtle}),/CLOUD_RECOVERY_CANCELLED/);assert.equal(receiptCalls,0);
 console.log('Cloud pending recovery: PASS (read-only exact receipt, local candidate, remote original and revision checks, journal and lease retention)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
