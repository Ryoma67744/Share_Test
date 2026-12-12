'use strict';
const assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const {withPrepared}=require('../viewer/cloud-save-preflight.js');
const projectId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';
async function main(){
 const project={id:'local',storageRevision:4,displayName:'Synthetic',sections:[{id:'s',images:{HE:{blobId:'he'}},msiSeries:{MSI_A:{blobId:'msi',sourceFileId:'source',kind:'parquet',colIdx:1}},msiFiles:{source:{blobId:'msi'}}}],rois:[]};
 const lease={},calls=[];let current=project;
 const storage={getProject:async()=>structuredClone(current),beginBlobLease:async s=>{assert.equal(s.projectId,'local');calls.push('begin');return lease;},getBlobWithLease:async(id,h)=>{assert.equal(h,lease);calls.push(id);return{id,blob:new Blob([id])};},finishBlobLease:async(h,o)=>{assert.equal(h,lease);assert.deepEqual(o,{discard:false});calls.push('finish');}};
 const args={storage,localId:'local',expectedStorageRevision:4,projectId,requestId,subtle:webcrypto.subtle};
 let escaped;
 const out=await withPrepared(args,async ctx=>{
  escaped=ctx;const {snapshot,manifest}=ctx;
  assert.equal(snapshot.assetPaths.length,2);
  const updated_at='2026-12-07T00:00:00Z';
  const receipt={protocol:1,id:projectId,request_id:requestId,revision:1,updated_at};
  const remote={protocol:1,id:projectId,revision:1,display_name:snapshot.displayName,document:snapshot.document,asset_paths:snapshot.assetPaths,updated_at};
  const opts={receipt,expectedRevision:0,readRemote:async()=>structuredClone(remote),readOriginal:path=>ctx.getOriginal(path)};
  await assert.rejects(ctx.verifyCommitted({...opts,readOriginal:async()=>new Blob(['bad'])}),/CLOUD_ORIGINAL_MISMATCH/);
  let count=0;
  await assert.rejects(ctx.verifyCommitted({...opts,readRemote:async()=>({...remote,revision:++count===1?1:2})}),/CLOUD_READBACK_MISMATCH/);
  // Worker's copy cannot change the private expected document.
  const result=await ctx.verifyCommitted(opts);snapshot.document.project.displayName='changed';
  assert.equal(result.verified,true);assert.equal(manifest.assets.length,2);return result;
 });
 assert.equal(out.verified,true);assert.deepEqual(calls,['begin','he','msi','finish']);
 await assert.rejects(escaped.getOriginal('x'),/CLOUD_PREFLIGHT_CLOSED/);
 await assert.rejects(withPrepared(args,async()=>{current={...project,storageRevision:5};}),/CLOUD_PREFLIGHT_LOCAL_CHANGED/);
 assert.equal(calls.at(-1),'finish');current=project;
 await assert.rejects(withPrepared({...args,expectedStorageRevision:3},async()=>{}),/CLOUD_PREFLIGHT_BASELINE/);
 await assert.rejects(withPrepared(args,async()=>{throw Error('work failed');}),/work failed/);
 assert.equal(calls.at(-1),'finish');
 console.log('Cloud save preflight: PASS (borrowed Blob lifetime, detached restore, exact receipt, remote bytes and revision recheck, cleanup)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
