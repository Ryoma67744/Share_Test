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
function memoryUpdate(){
 const rows=new Map(),operations=[];let tail=Promise.resolve();
 const control={rows,operations,failNextCommit:false};
 const db={close(){},transaction(name,mode){
  assert.equal(name,'requests');let release,done=false,count=0,draft;
  const previous=tail;tail=new Promise(r=>{release=r;});
  const ready=previous.then(()=>{draft=new Map([...rows].map(([k,v])=>[k,structuredClone(v)]));});
  const tx={error:null,abort(){if(done)return;done=true;tx.onabort?.();release();},objectStore(store){
   assert.equal(store,'requests');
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
       if(op==='add'&&draft.has(value.id))throw Error('ConstraintError');
       draft.set(value.id,structuredClone(value));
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
const Update=require('../viewer/cloud-update-journal.js');
async function main(){
 const f=await fixture(),history=await f.journal.resolveVerifiedAuthority(f.args),memory=memoryUpdate();
 const make=()=>Update.create({indexedDB:memory.indexedDB,dbName:'cloud-update-dev-unit',enableDevelopment:true,subtle:webcrypto.subtle});
 const journal=make(),input=structuredClone(f.input);input.expectedRevision=1;input.requestId='44444444-4444-4444-8444-444444444444';input.document.originalManifest.requestId=input.requestId;
 assert.throws(()=>Update.create({indexedDB:memory.indexedDB,dbName:'cloud-update-dev-unit'}),/CLOUD_UPDATE_DISABLED/);
 assert.throws(()=>Update.create({indexedDB:memory.indexedDB,dbName:'desi-projects',enableDevelopment:true}),/CLOUD_UPDATE_INPUT/);
 const args={input,initialHistory:history},before=structuredClone(args);
 const attempts=await Promise.allSettled([journal.claim(args),make().claim(args)]);
 assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);assert.equal(attempts.find(r=>r.status==='rejected').reason.code,'CLOUD_UPDATE_BUSY');
 const saved=await journal.read(input.requestId);assert.deepEqual(saved.input,input);assert.deepEqual(saved.initialHistory,history);assert.deepEqual(args,before);
 await assert.rejects(journal.claim(args),{code:'CLOUD_UPDATE_BUSY'});
 const next=structuredClone(input);next.requestId='55555555-5555-4555-8555-555555555555';next.document.originalManifest.requestId=next.requestId;
 await assert.rejects(make().claim({input:next,initialHistory:history}),{code:'CLOUD_UPDATE_BUSY'});
 assert.equal(await make().read(next.requestId),null);assert.deepEqual(await make().read(input.requestId),saved);
 assert.deepEqual(await f.journal.read(projectId),history,'initial resolved history remains untouched');
 // Same local identity under a different cloud/request must also remain busy.
 const otherId='66666666-6666-4666-8666-666666666666';
 let aliasHistory=JSON.parse(JSON.stringify(history).replaceAll(projectId,otherId));
 const oldHash=aliasHistory.resolution.authority.payloadSha256,newHash=await pendingDigest(aliasHistory.input,{subtle:webcrypto.subtle});
 aliasHistory=JSON.parse(JSON.stringify(aliasHistory).replaceAll(oldHash,newHash));
 const aliasInput=JSON.parse(JSON.stringify(next).replaceAll(projectId,otherId));
 await assert.rejects(journal.claim({input:aliasInput,initialHistory:aliasHistory}),{code:'CLOUD_UPDATE_BUSY'});
 let otherLocalHistory=JSON.parse(JSON.stringify(history).replaceAll('"local"','"other-local"').replaceAll(':local"',':other-local"'));
 const h0=otherLocalHistory.resolution.authority.payloadSha256,h1=await pendingDigest(otherLocalHistory.input,{subtle:webcrypto.subtle});
 otherLocalHistory=JSON.parse(JSON.stringify(otherLocalHistory).replaceAll(h0,h1));
 await assert.rejects(journal.claim({input:{...next,localId:'other-local'},initialHistory:otherLocalHistory}),{code:'CLOUD_UPDATE_BUSY'});
 const fresh=memoryUpdate(),q=Update.create({indexedDB:fresh.indexedDB,dbName:'cloud-update-dev-abort',enableDevelopment:true,subtle:webcrypto.subtle});
 fresh.failNextCommit=true;await assert.rejects(q.claim(args),{name:'QuotaExceededError'});assert.equal(fresh.rows.size,0);
 const mutable=structuredClone(args),pending=q.claim(mutable);mutable.input.displayName='changed';mutable.initialHistory.input.displayName='changed';
 assert.deepEqual((await pending).input,input);assert.equal(fresh.rows.size,1);
 const bad=structuredClone(saved);bad.input.document.project.memo={freeNote:'tampered'};memory.rows.set(input.requestId,bad);
 await assert.rejects(journal.read(input.requestId),/CLOUD_UPDATE_DIGEST/);
 memory.rows.set(input.requestId,{...saved,activeLocalId:'different'});await assert.rejects(journal.read(input.requestId),/CLOUD_UPDATE_CORRUPT/);
 const invalid=structuredClone(args);invalid.input.expectedRevision=0;await assert.rejects(journal.claim(invalid),/CLOUD_UPDATE_INPUT/);
 invalid.input.expectedRevision=1;invalid.initialHistory.state='pending';await assert.rejects(journal.claim(invalid),/CLOUD_JOURNAL_/);
 const ac=new AbortController();ac.abort();await assert.rejects(q.claim({...args,signal:ac.signal}),/CLOUD_UPDATE_CANCELLED/);
 // Receipt CAS keeps the immutable input and active claims, even on retry.
 memory.rows.set(saved.id,structuredClone(saved));
 const receipt={protocol:1,id:projectId,request_id:saved.id,revision:2,updated_at:at};
 for(const badReceipt of [null,{...receipt,revision:1},{...receipt,request_id:requestId},{...receipt,id:otherId},{...receipt,token:'must-not-persist'},{...receipt,updated_at:42}])await assert.rejects(journal.retainReceipt({expectedRow:saved,receipt:badReceipt}),/CLOUD_UPDATE_RECEIPT/);
 const stale=structuredClone(saved);stale.createdAt='2026-12-08T00:00:00Z';
 await assert.rejects(journal.retainReceipt({expectedRow:stale,receipt}),/CLOUD_UPDATE_STALE/);
 memory.failNextCommit=true;await assert.rejects(journal.retainReceipt({expectedRow:saved,receipt}),{name:'QuotaExceededError'});
 assert.deepEqual(await journal.read(saved.id),saved);
 const concurrent=await Promise.all([journal.retainReceipt({expectedRow:saved,receipt}),make().retainReceipt({expectedRow:saved,receipt})]);
 assert.deepEqual(concurrent[0],concurrent[1]);const retained=concurrent[0];
 const without=structuredClone(retained);delete without.receiptEvidence;assert.deepEqual(without,saved);
 assert.deepEqual(await make().read(saved.id),retained,'reload retains first receipt timestamp');
 assert.deepEqual(await journal.retainReceipt({expectedRow:retained,receipt}),retained);
 await assert.rejects(journal.retainReceipt({expectedRow:saved,receipt:{...receipt,updated_at:'2026-12-10T00:00:00Z'}}),/CLOUD_UPDATE_STALE/);
 await assert.rejects(journal.retainReceipt({expectedRow:stale,receipt}),/CLOUD_UPDATE_STALE/);
 await assert.rejects(journal.claim({input:next,initialHistory:history}),/CLOUD_UPDATE_BUSY/);
 await assert.rejects(journal.retainReceipt({expectedRow:saved,receipt,signal:ac.signal}),/CLOUD_UPDATE_CANCELLED/);
 const qrow=await q.read(input.requestId),mutableReceipt={expectedRow:qrow,receipt:structuredClone(receipt)};
 const retention=q.retainReceipt(mutableReceipt);mutableReceipt.expectedRow.createdAt=at;mutableReceipt.receipt.updated_at='invalid';
 assert.deepEqual((await retention).receiptEvidence.receipt,receipt);
 assert.deepEqual(await f.journal.read(projectId),history);
 const raceMemory=memoryUpdate();raceMemory.rows.set(saved.id,structuredClone(saved));
 const race=Update.create({indexedDB:raceMemory.indexedDB,dbName:'cloud-update-dev-race',enableDevelopment:true,subtle:webcrypto.subtle});
 const different=await Promise.allSettled([receipt,{...receipt,updated_at:'2026-12-11T00:00:00Z'}].map(receipt=>race.retainReceipt({expectedRow:saved,receipt})));
 assert.equal(different.filter(r=>r.status==='fulfilled').length,1);assert.equal(different.find(r=>r.status==='rejected').reason.code,'CLOUD_UPDATE_STALE');
 const malformed=structuredClone(retained);malformed.receiptEvidence.receipt.token='synthetic';memory.rows.set(saved.id,malformed);
 await assert.rejects(journal.read(saved.id),/CLOUD_UPDATE_RECEIPT/);
 assert.deepEqual(Object.keys(q).sort(),['claim','read','retainReceipt'],'no release or send API');
 console.log('Cloud update journal: PASS (atomic claims, duplicate denial, immutable history, restart reads, quota rollback, frozen inputs, corruption, opt-in)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
