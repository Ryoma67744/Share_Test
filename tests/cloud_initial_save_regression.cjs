'use strict';
const assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const {submitInitial}=require('../viewer/cloud-initial-save.js');
const projectId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222',at='2026-12-08T00:00:00Z';
function fixture(){
 const project={id:'local',storageRevision:4,displayName:'Synthetic',sections:[{id:'s',images:{HE:{blobId:'raw'}}}],rois:[]};
 const c={p:structuredClone(project),row:null,remote:{protocol:1,id:projectId,revision:0,document:{},asset_paths:[]},lease:0,events:[],files:new Map()};
 const storage={getProject:async()=>structuredClone(c.p),beginBlobLease:async()=>{c.lease++;return {};},getBlobWithLease:async id=>({id,blob:new Blob(['original'])}),finishBlobLease:async(h,o)=>{assert.deepEqual(o,{discard:false});c.lease--;}};
 const journal={read:async()=>structuredClone(c.row),claimInitial:async input=>{
  if(c.row)throw Error('CLOUD_JOURNAL_UNRESOLVED_REQUEST');
  c.events.push('claim');c.row={protocol:1,projectId,state:'pending',createdAt:at,input:structuredClone(input)};return structuredClone(c.row);
 }};
 const client={getProject:async()=>structuredClone(c.remote),uploadSession:async()=>{assert.ok(c.row);c.events.push('session');return {token:'fixture-token'};},
 upload:async(id,r,s,path,blob)=>{assert.ok(c.row);c.events.push('upload');if(c.uploadHook)await c.uploadHook();c.files.set(path,blob);return true;},
 saveProject:async(pw,input)=>{assert.ok(c.row);c.events.push('save');const {session,...payload}=input;assert.deepEqual(payload,c.row.input);c.remote={protocol:1,id:projectId,revision:1,display_name:input.displayName,document:input.document,asset_paths:input.assetPaths,updated_at:at};if(c.saveHook)await c.saveHook();return {protocol:1,id:projectId,request_id:requestId,revision:1,updated_at:at};},
 readSession:async(pw,id,rev)=>{assert.equal(rev,1);return {};},
 download:async(id,s,path,opts)=>{assert.equal(opts.expectedBytes,8);return c.downloadHook?c.downloadHook():c.files.get(path);}};
 const args={enableDevelopment:true,storage,journal,client,masterPassword:'fixture-secret',localId:'local',expectedStorageRevision:4,projectId,requestId,subtle:webcrypto.subtle};
 return {c,args,project};
}
async function main(){
 let f=fixture();await assert.rejects(submitInitial({...f.args,enableDevelopment:false}),/CLOUD_INITIAL_DISABLED/);assert.deepEqual(f.c.events,[]);
 const out=await submitInitial(f.args);assert.equal(out.state,'verified-pending-adoption');assert.equal(out.revision,1);assert.equal(out.assetCount,1);assert.deepEqual(f.c.events,['claim','session','upload','save']);assert.deepEqual(f.c.p,f.project);assert.equal(f.c.lease,0);assert.equal(f.c.row.state,'pending');assert.ok(!JSON.stringify(f.c.row).includes('fixture-secret'));assert.ok(!JSON.stringify(f.c.row).includes('fixture-token'));
 await assert.rejects(submitInitial(f.args),/CLOUD_JOURNAL_UNRESOLVED_REQUEST/);assert.equal(f.c.events.length,4);
 f=fixture();f.c.remote.revision=1;await assert.rejects(submitInitial(f.args),/CLOUD_INITIAL_REMOTE_NOT_EMPTY/);assert.equal(f.c.row,null);assert.equal(f.c.lease,0);
 f=fixture();f.c.uploadHook=()=>{throw Error('upload interrupted');};await assert.rejects(submitInitial(f.args),/upload interrupted/);assert.ok(f.c.row);assert.equal(f.c.lease,0);assert.ok(!f.c.events.includes('save'));
 f=fixture();f.c.uploadHook=()=>{f.c.p.storageRevision++;};await assert.rejects(submitInitial(f.args),/CLOUD_PREFLIGHT_LOCAL_CHANGED/);assert.ok(f.c.row);assert.equal(f.c.lease,0);assert.ok(!f.c.events.includes('save'));
 f=fixture();f.c.saveHook=()=>{throw Error('response lost');};await assert.rejects(submitInitial(f.args),/response lost/);assert.equal(f.c.remote.revision,1);assert.ok(f.c.row);assert.equal(f.c.lease,0);await assert.rejects(submitInitial(f.args),/CLOUD_JOURNAL_UNRESOLVED_REQUEST/);
 f=fixture();f.c.downloadHook=()=>new Blob(['corrupt!']);await assert.rejects(submitInitial(f.args),/CLOUD_ORIGINAL_MISMATCH/);assert.ok(f.c.row);assert.equal(f.c.lease,0);
 console.log('Cloud initial save: PASS (durable claim, remote CAS, original verification, ambiguous response retention)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
