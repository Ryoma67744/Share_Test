'use strict';
const assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const Journal=require('../viewer/cloud-pending-journal.js');
const {buildManifest}=require('../viewer/cloud-integrity.js'),{serialize}=require('../viewer/cloud-document.js');
const {pendingDigest}=require('../viewer/cloud-save-preflight.js');
const projectId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';
const at='2026-12-09T00:00:00Z';
// A serial, atomic journal transaction adapter. Browser coverage separately
// exercises the production IndexedDB API, two tabs, reload and lost responses.
function memoryJournal(){
 const rows=new Map(),operations=[];let tail=Promise.resolve();
 const control={rows,operations,failNextCommit:false};
 const db={close(){},transaction(name,mode){
  assert.equal(name,'pending');let release,done=false,count=0,draft;
  const previous=tail;tail=new Promise(r=>{release=r;});
  const ready=previous.then(()=>{draft=new Map([...rows].map(([k,v])=>[k,structuredClone(v)]));});
  const tx={error:null,abort(){if(done)return;done=true;tx.onabort?.();release();},objectStore(store){
   assert.equal(store,'pending');
   function issue(op,value){
    const req={};count++;
    ready.then(()=>setImmediate(()=>{
     if(done)return;
     try{
      operations.push({op,mode});
      if(op==='get')req.result=structuredClone(draft.get(value));
      else if(op==='getAll')req.result=structuredClone([...draft.values()]);
      else {
       assert.equal(mode,'readwrite');
       if(op==='add'&&draft.has(value.projectId))throw Error('ConstraintError');
       draft.set(value.projectId,structuredClone(value));
      }
      req.onsuccess?.();
     }catch(e){req.error=tx.error=e;req.onerror?.();tx.abort();}
     count--;
     if(!count&&!done)setImmediate(()=>{
      if(done||count)return;
      if(control.failNextCommit){control.failNextCommit=false;tx.error=Object.assign(Error('quota'),{name:'QuotaExceededError'});tx.abort();return;}
      done=true;if(mode==='readwrite'){rows.clear();for(const [k,v] of draft)rows.set(k,structuredClone(v));}
      tx.oncomplete?.();release();
     });
    }));return req;
   }
   return {get:id=>issue('get',id),getAll:()=>issue('getAll'),put:r=>issue('put',r),add:r=>issue('add',r)};
  }};return tx;
 }};
 control.indexedDB={open(name,version){assert.equal(version,1);const req={};setImmediate(()=>{req.result=db;req.onsuccess?.();});return req;}};
 return control;
}
async function fixture(){
 const memory=memoryJournal(),create=enabled=>Journal.create({indexedDB:memory.indexedDB,enableCloudResolutionDevelopment:enabled,enableCloudInitialSaveDevelopment:enabled}),journal=create(true);
 const project={id:'local',storageRevision:4,displayName:'Synthetic',sections:[{id:'s',images:{HE:{blobId:'raw'}}}],rois:[]},referenceBindings=[{label:'s/images/HE',blobId:'raw'}];
 const manifest=await buildManifest({projectId,requestId,references:referenceBindings,readBlob:async()=>({id:'raw',blob:new Blob(['immutable original'])}),subtle:webcrypto.subtle});
 const input={projectId,requestId,expectedRevision:0,localId:'local',expectedStorageRevision:4,...serialize({project,projectId,manifest,referenceBindings,expectedStorageRevision:4})};
 const row=await journal.record(input),digest=await pendingDigest(input,{subtle:webcrypto.subtle});
 const marker={id:'cloud-adoption-v1:'+projectId,protocol:1,kind:'cloud-adoption-development',localId:'local',projectId,requestId,remoteRevision:1,expectedStorageRevision:4,payloadSha256:digest,adoptedStorageRevision:5,committedAt:at};
 const fence={id:'cloud-write-fence-v1:local',protocol:1,kind:'cloud-write-fence-development',marker,createdAt:at};
 const authority={id:'cloud-authority-v1:local',protocol:1,kind:'cloud-authority-development',authority:'cloud',projectId,localId:'local',requestId,verifiedRevision:1,payloadSha256:digest,localStorageRevision:5,marker,fence,receipt:{protocol:1,id:projectId,request_id:requestId,revision:1,updated_at:at},dbVersion:7,writerProtocol:1,cachePolicy:'revalidate-before-use',committedAt:at};
 return {memory,create,journal,input,row,authority,marker,args:{expectedRow:row,authority,observedRevision:1,cacheState:'verified-at-observation'}};
}
async function main(){
 let f=await fixture();
 assert.equal(f.create(false).resolveVerifiedAuthority,undefined);
 const history=await f.journal.resolveVerifiedAuthority(f.args);
 assert.equal(history.state,'resolved');assert.deepEqual(history.input,f.input);assert.equal(history.createdAt,f.row.createdAt);
 assert.deepEqual(history.resolution.authority,f.authority);assert.equal(history.resolution.observedRevision,1);
 assert.equal(history.resolution.cacheState,'verified-at-observation');assert.ok(Number.isFinite(Date.parse(history.resolution.resolvedAt)));
 assert.deepEqual(await f.create(false).read(projectId),history);
 assert.deepEqual(Journal.validateResolvedRow(history),history);
 assert.deepEqual(await f.journal.resolveVerifiedAuthority({...f.args,observedRevision:2,cacheState:'refresh-required'}),history,'idempotence preserves the first observation');
 await assert.rejects(f.journal.record(f.input),{code:'CLOUD_JOURNAL_UNRESOLVED_REQUEST'});
 const newRequest=JSON.parse(JSON.stringify(f.input).replaceAll(requestId,'44444444-4444-4444-8444-444444444444'));
 await assert.rejects(f.journal.record(newRequest),{code:'CLOUD_JOURNAL_UNRESOLVED_REQUEST'});
 await assert.rejects(f.journal.claimInitial(f.input),{code:'CLOUD_JOURNAL_UNRESOLVED_REQUEST'});
 await assert.rejects(f.journal.retainVerification({expectedRow:history,marker:f.marker}),{code:'CLOUD_JOURNAL_RESOLVED'});
 const recovered=await f.create(false).recover(projectId,()=>{throw Error('must not contact server for historical recovery');});
 assert.equal(recovered.state,'resolved-history');assert.equal(recovered.cacheState,'revalidation-required');assert.deepEqual(recovered.resolution,history.resolution);
 assert.deepEqual(await f.journal.recover(projectId),recovered);
 const other=structuredClone(f.input);other.projectId='33333333-3333-4333-8333-333333333333';
 // Scope-valid other cloud identity with the same local ID must remain blocked.
 other.document.originalManifest.projectId=other.projectId;
 const encoded=JSON.stringify(other).replaceAll(projectId,other.projectId),localAlias=JSON.parse(encoded);
 await assert.rejects(f.journal.claimInitial(localAlias),{code:'CLOUD_JOURNAL_UNRESOLVED_REQUEST'});
 assert.ok(!f.memory.operations.some(x=>x.op==='delete'));

 f=await fixture();const retained=await f.journal.retainVerification({expectedRow:f.row,marker:f.marker});
 await assert.rejects(f.journal.resolveVerifiedAuthority(f.args),{code:'CLOUD_JOURNAL_CHANGED'});
 const withEvidence=await f.journal.resolveVerifiedAuthority({...f.args,expectedRow:retained});
 assert.deepEqual(withEvidence.verification,retained.verification);
 assert.deepEqual(withEvidence.input,retained.input);assert.equal(withEvidence.createdAt,retained.createdAt);
 f=await fixture();const wrongMarker=structuredClone(f.marker);wrongMarker.payloadSha256='f'.repeat(64);
 const conflicting=await f.journal.retainVerification({expectedRow:f.row,marker:wrongMarker});
 await assert.rejects(f.journal.resolveVerifiedAuthority({...f.args,expectedRow:conflicting}),{code:'CLOUD_JOURNAL_VERIFICATION_CONFLICT'});
 assert.deepEqual(await f.journal.read(projectId),conflicting);

 // Every malformed authority field or surplus credential fails before write.
 const edits=[a=>{a.token='secret';},a=>{a.receipt.token='secret';},a=>{a.marker.token='secret';},a=>{a.fence.token='secret';},a=>{a.dbVersion=6;},a=>{a.writerProtocol=2;},a=>{a.cachePolicy='current';},a=>{a.projectId=requestId;},a=>{a.requestId=projectId;},a=>{a.localStorageRevision=4;},a=>{a.verifiedRevision=2;},a=>{a.payloadSha256='f'.repeat(64);},a=>{a.receipt.revision=2;},a=>{a.fence.marker.payloadSha256='f'.repeat(64);},a=>{a.committedAt='invalid';}];
 for(const edit of edits){
  f=await fixture();const bad=structuredClone(f.authority);edit(bad);
  await assert.rejects(f.journal.resolveVerifiedAuthority({...f.args,authority:bad}),/CLOUD_JOURNAL_(AUTHORITY_INVALID|VERIFICATION_INVALID)/);
  assert.deepEqual(await f.journal.read(projectId),f.row);
 }
 for(const [observedRevision,cacheState] of [[0,'verified-at-observation'],[2,'verified-at-observation'],[1,'refresh-required'],[Number.MAX_SAFE_INTEGER,'refresh-required'],[1,'current']]){
  f=await fixture();await assert.rejects(f.journal.resolveVerifiedAuthority({...f.args,observedRevision,cacheState}),{code:'CLOUD_JOURNAL_OBSERVATION_INVALID'});assert.deepEqual(await f.journal.read(projectId),f.row);
 }
 f=await fixture();const expected=structuredClone(f.row);expected.createdAt=at;
 await assert.rejects(f.journal.resolveVerifiedAuthority({...f.args,expectedRow:expected}),{code:'CLOUD_JOURNAL_CHANGED'});
 f.memory.rows.delete(projectId);
 await assert.rejects(f.journal.resolveVerifiedAuthority(f.args),{code:'CLOUD_JOURNAL_CHANGED'});
 f.memory.rows.set(projectId,structuredClone(f.row));
 f.memory.failNextCommit=true;
 await assert.rejects(f.journal.resolveVerifiedAuthority(f.args),{name:'QuotaExceededError'});
 assert.deepEqual(await f.journal.read(projectId),f.row);
 const concurrent=await Promise.all([f.journal.resolveVerifiedAuthority(f.args),f.create(true).resolveVerifiedAuthority(f.args)]);
 assert.deepEqual(concurrent[0],concurrent[1]);assert.equal(f.memory.rows.size,1);
 const changed=structuredClone(f.authority);changed.committedAt='2026-12-08T00:00:00Z';
 await assert.rejects(f.journal.resolveVerifiedAuthority({...f.args,authority:changed}),{code:'CLOUD_JOURNAL_RESOLUTION_CONFLICT'});
 assert.deepEqual(await f.journal.read(projectId),concurrent[0]);

 // Inputs must be frozen before IndexedDB open yields to another task.
 f=await fixture();const pending=structuredClone(f.args),resolving=f.journal.resolveVerifiedAuthority(pending);
 pending.expectedRow.input.displayName='mutated';pending.authority.receipt.updated_at='invalid';pending.authority.marker.payloadSha256='f'.repeat(64);
 const frozen=await resolving;assert.deepEqual(frozen.input,f.input);assert.deepEqual(frozen.resolution.authority,f.authority);
 const corruptions=[r=>{r.resolution.secret='secret';},r=>{r.resolution.authority.receipt.secret='secret';},r=>{r.resolution.observedRevision=2;},r=>{r.createdAt=123;},r=>{r.resolution.resolvedAt='invalid';},r=>{r.resolution.authority.localId='other';},r=>{r.extra='secret';}];
 for(const change of corruptions){
  const bad=structuredClone(frozen);change(bad);f.memory.rows.set(projectId,bad);
  await assert.rejects(f.journal.read(projectId),/CLOUD_JOURNAL_/);
  assert.throws(()=>Journal.validateResolvedRow(bad),/CLOUD_JOURNAL_/);
 }
 console.log('Cloud resolution journal: PASS (exact retained history, strict evidence, atomic CAS, idempotence, stale snapshots, quota rollback, frozen inputs, resolved save blocking)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
