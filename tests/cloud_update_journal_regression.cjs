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
 const control={rows,operations,failNextCommit:false,afterCommit:null};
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
      if(mode==='readwrite')control.afterCommit?.();tx.oncomplete?.();release();
     });
    }));return req;
   }
   return {get:id=>issue('get',id),getAll:()=>issue('getAll'),put:r=>issue('put',r),add:r=>issue('add',r)};
  }};return tx;
 }};
 control.indexedDB={open(name,version){assert.equal(version,8);const req={};setImmediate(()=>{req.result=db;req.onsuccess?.();});return req;}};
 return control;
}
const Update=require('../viewer/cloud-update-journal.js');
function canonical(v){
 if(v===null||typeof v!=='object')return JSON.stringify(v);
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
 return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
}
async function hash(value,domain){return Buffer.from(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode(domain+'\n'+canonical(value)))).toString('hex');}
async function rehashProof(proof){
 const b=proof.binding,r=b.reservation,d=r.draft;
 d.documentSha256=await hash(d.document,'cloud-working-document-v1');
 r.draftSha256=await hash(d,'cloud-working-draft-v1');
 r.payloadSha256=await hash(r.payload,'cloud-save-reservation-payload-v1');
 proof.bindingSha256=await hash(b,'cloud-update-provenance-v1');return proof;
}
async function reservedProof(history,id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'){
 const a=history.resolution.authority,projectId=history.projectId;
 const selection={id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',protocol:1,kind:'cloud-base-selection-development',projectId,generation:1,previousSelectionId:null,previousSelectionSha256:null,snapshotId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',snapshotSha256:'1'.repeat(64),observedRevision:1,selectedAt:at,cacheState:'revalidation-required'};
 const document=structuredClone(history.input.document);
 const draft={id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',draftId:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',ownerId:'ffffffff-ffff-4fff-8fff-ffffffffffff',projectId,protocol:1,kind:'cloud-working-draft-development',generation:1,previousCommandId:null,previousDraftSha256:null,baseSelection:selection,document,documentSha256:'0'.repeat(64),createdAt:at,updatedAt:at,cacheState:'revalidation-required'};
 const payload={projectId,requestId:id,expectedRevision:1,displayName:document.project.displayName.trim(),document:structuredClone(document),assetPaths:document.originalManifest.assets.map(a=>a.path).sort()};payload.document.originalManifest.requestId=id;
 const reservation={id,protocol:1,kind:'cloud-save-reservation-development',state:'reserved',createdAt:at,projectId,draftId:draft.draftId,draft,draftSha256:'0'.repeat(64),payload,payloadSha256:'0'.repeat(64),cacheState:'revalidation-required'};
 const binding={protocol:1,kind:'cloud-update-provenance-development',projectId,requestId:id,origin:{localId:a.localId,initialRequestId:a.requestId,frozenStorageRevision:a.localStorageRevision},workingCopy:{draftId:draft.draftId,ownerId:draft.ownerId,commandId:draft.id,generation:draft.generation,selectionId:selection.id,snapshotId:selection.snapshotId,cloudRevision:1},initialHistory:structuredClone(history),reservation,cacheState:'revalidation-required'};
 return rehashProof({state:'prepared-historical-update-provenance',cacheState:'revalidation-required',binding,bindingSha256:'0'.repeat(64)});
}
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
 assert.deepEqual(Object.keys(q).sort(),['claim','claimReserved','prepareClaimTermination','read','recordClosureIntent','recordResultSnapshot','recordSendAttempt','resolveResultAdoption','retainReceipt','terminateClaim'],'only the evidence-bound termination API ends a claim; no network-send or next-cycle API');
 // Reserved draft provenance is retained in a separate row variant; the
 // initial local identity and frozen revision never become a draft generation.
 const proof=await reservedProof(history),proofCopy=structuredClone(proof),boundMemory=memoryUpdate();
 const bound=()=>Update.create({indexedDB:boundMemory.indexedDB,dbName:'cloud-update-dev-reserved',enableDevelopment:true,subtle:webcrypto.subtle});
 const boundJournal=bound(),claimArgs={provenance:proof};
 const together=await Promise.all([boundJournal.claimReserved(claimArgs),bound().claimReserved(claimArgs)]);
 assert.deepEqual(together[0],together[1]);const boundRow=together[0];
 assert.equal(boundRow.kind,'cloud-reserved-update-development');assert.equal(boundRow.state,'pending');assert.equal(boundRow.id,proof.binding.requestId);
 assert.deepEqual(boundRow.provenance,proofCopy);assert.equal(boundRow.activeProjectId,projectId);assert.equal(boundRow.activeLocalId,'local');
 assert.equal(boundRow.provenance.binding.origin.frozenStorageRevision,5);assert.equal(boundRow.provenance.binding.workingCopy.generation,1);
 assert.ok(!Object.hasOwn(boundRow,'input'));assert.equal(boundMemory.rows.size,1);assert.deepEqual(await bound().read(boundRow.id),boundRow);
 assert.deepEqual(await boundJournal.claimReserved(claimArgs),boundRow);assert.deepEqual(proof,proofCopy);
 const changedProof=structuredClone(proof);changedProof.binding.reservation.createdAt='2026-12-10T00:00:00Z';await rehashProof(changedProof);
 await assert.rejects(boundJournal.claimReserved({provenance:changedProof}),/CLOUD_UPDATE_STALE/);
 const proofRaceMemory=memoryUpdate(),proofRace=()=>Update.create({indexedDB:proofRaceMemory.indexedDB,dbName:'cloud-update-dev-reserved-race',enableDevelopment:true,subtle:webcrypto.subtle});
 const competing=await Promise.allSettled([proof,changedProof].map(provenance=>proofRace().claimReserved({provenance})));
 assert.equal(competing.filter(r=>r.status==='fulfilled').length,1);assert.equal(competing.find(r=>r.status==='rejected').reason.code,'CLOUD_UPDATE_STALE');assert.equal(proofRaceMemory.rows.size,1);
 assert.deepEqual(await proofRace().read(boundRow.id),competing.find(r=>r.status==='fulfilled').value);
 const replacement=await reservedProof(history,'abababab-abab-4aba-8aba-abababababab');
 await assert.rejects(boundJournal.claimReserved({provenance:replacement}),/CLOUD_UPDATE_BUSY/);
 await assert.rejects(boundJournal.claim({input:next,initialHistory:history}),/CLOUD_UPDATE_BUSY/);
 // Legacy and reserved rows exclude each other regardless of which came first.
 const legacyMemory=memoryUpdate(),legacy=Update.create({indexedDB:legacyMemory.indexedDB,dbName:'cloud-update-dev-legacy-first',enableDevelopment:true,subtle:webcrypto.subtle});
 await legacy.claim(args);await assert.rejects(legacy.claimReserved(claimArgs),/CLOUD_UPDATE_BUSY/);
 const sameLegacyId=await reservedProof(history,input.requestId);await assert.rejects(legacy.claimReserved({provenance:sameLegacyId}),/CLOUD_UPDATE_STALE/);
 // Origin-local exclusion also spans cloud IDs; project exclusion spans origins.
 const aliasProof=await reservedProof(aliasHistory,'acacacac-acac-4aca-8aca-acacacacacac');
 await assert.rejects(boundJournal.claimReserved({provenance:aliasProof}),/CLOUD_UPDATE_BUSY/);
 const otherOrigin=await reservedProof(otherLocalHistory,'adadadad-adad-4ada-8ada-adadadadadad');
 await assert.rejects(boundJournal.claimReserved({provenance:otherOrigin}),/CLOUD_UPDATE_BUSY/);
 const rsReceipt={protocol:1,id:projectId,request_id:boundRow.id,revision:2,updated_at:at};
 const receiptRows=await Promise.all([boundJournal.retainReceipt({expectedRow:boundRow,receipt:rsReceipt}),bound().retainReceipt({expectedRow:boundRow,receipt:rsReceipt})]);
 assert.deepEqual(receiptRows[0],receiptRows[1]);const withReceipt=receiptRows[0];
 const withoutReceipt=structuredClone(withReceipt);delete withoutReceipt.receiptEvidence;assert.deepEqual(withoutReceipt,boundRow);
 assert.deepEqual(await bound().claimReserved(claimArgs),withReceipt,'retry never removes receipt evidence or changes first timestamps');
 assert.deepEqual(await bound().read(boundRow.id),withReceipt);
 await assert.rejects(boundJournal.retainReceipt({expectedRow:boundRow,receipt:{...rsReceipt,revision:3}}),/CLOUD_UPDATE_RECEIPT/);
 await assert.rejects(boundJournal.retainReceipt({expectedRow:boundRow,receipt:{...rsReceipt,updated_at:'2026-12-11T00:00:00Z'}}),/CLOUD_UPDATE_STALE/);
 const newMemory=memoryUpdate(),newJournal=Update.create({indexedDB:newMemory.indexedDB,dbName:'cloud-update-dev-reserved-abort',enableDevelopment:true,subtle:webcrypto.subtle});
 newMemory.failNextCommit=true;await assert.rejects(newJournal.claimReserved(claimArgs),{name:'QuotaExceededError'});assert.equal(newMemory.rows.size,0);
 const preAbort=new AbortController();preAbort.abort();await assert.rejects(newJournal.claimReserved({...claimArgs,signal:preAbort.signal}),/CLOUD_UPDATE_CANCELLED|CLOUD_UPDATE_PROVENANCE_CANCELLED/);assert.equal(newMemory.rows.size,0);
 const mutableProof=structuredClone(proof),inflight=newJournal.claimReserved({provenance:mutableProof});mutableProof.binding.origin.localId='changed';mutableProof.binding.reservation.payload.document.project.displayName='changed';
 const frozenRow=await inflight;assert.deepEqual(frozenRow.provenance,proofCopy);
 const lostMemory=memoryUpdate(),lostJournal=Update.create({indexedDB:lostMemory.indexedDB,dbName:'cloud-update-dev-reserved-lost',enableDevelopment:true,subtle:webcrypto.subtle}),lostSignal=new AbortController();
 lostMemory.afterCommit=()=>lostSignal.abort();await assert.rejects(lostJournal.claimReserved({...claimArgs,signal:lostSignal.signal}),/CLOUD_UPDATE_CANCELLED|CLOUD_UPDATE_PROVENANCE_CANCELLED/);
 assert.equal(lostMemory.rows.size,1);lostMemory.afterCommit=null;const durable=structuredClone([...lostMemory.rows.values()][0]);assert.deepEqual(await lostJournal.claimReserved(claimArgs),durable);assert.deepEqual(await lostJournal.read(durable.id),durable);
 const lostReceiptSignal=new AbortController();lostMemory.afterCommit=()=>lostReceiptSignal.abort();
 await assert.rejects(lostJournal.retainReceipt({expectedRow:durable,receipt:rsReceipt,signal:lostReceiptSignal.signal}),/CLOUD_UPDATE_CANCELLED|CLOUD_UPDATE_PROVENANCE_CANCELLED/);
 lostMemory.afterCommit=null;const durableReceipt=structuredClone([...lostMemory.rows.values()][0]);assert.deepEqual(durableReceipt.receiptEvidence.receipt,rsReceipt);
 assert.deepEqual(await lostJournal.claimReserved(claimArgs),durableReceipt);assert.deepEqual(await lostJournal.retainReceipt({expectedRow:durable,receipt:rsReceipt}),durableReceipt);
 // Strict nested schema and every named digest fail closed on write and read.
 const mutations=[p=>{p.extra='secret';},p=>{p.binding.extra='secret';},p=>{p.binding.origin.extra='secret';},p=>{p.binding.origin.localId='wrong';},p=>{p.binding.origin.frozenStorageRevision++;},p=>{p.binding.workingCopy.generation++;},p=>{p.binding.reservation.extra='secret';},p=>{p.binding.reservation.draft.extra='secret';},p=>{p.binding.reservation.draft.baseSelection.extra='secret';},p=>{p.binding.reservation.payload.extra='secret';},p=>{p.binding.initialHistory.input.document.project.displayName='tampered';},p=>{p.bindingSha256='0'.repeat(64);},p=>{p.binding.reservation.draft.documentSha256='0'.repeat(64);},p=>{p.binding.reservation.draftSha256='0'.repeat(64);},p=>{p.binding.reservation.payloadSha256='0'.repeat(64);}];
 for(const mutate of mutations){
  const damagedProof=structuredClone(proof);mutate(damagedProof);
  await assert.rejects(newJournal.claimReserved({provenance:damagedProof}),/CLOUD_/);
  boundMemory.rows.set(boundRow.id,{...structuredClone(boundRow),provenance:damagedProof});await assert.rejects(boundJournal.read(boundRow.id),/CLOUD_/);
 }
 // Recompute every digest after adding unknown fields: schema rejection must
 // not depend only on a stale outer hash, and no invalid claim may be stored.
 const invalidMemory=memoryUpdate(),invalidJournal=Update.create({indexedDB:invalidMemory.indexedDB,dbName:'cloud-update-dev-reserved-invalid',enableDevelopment:true,subtle:webcrypto.subtle});
 const strictMutations=[p=>{p.extra='secret';},p=>{p.binding.extra='secret';},p=>{p.binding.origin.extra='secret';},p=>{p.binding.workingCopy.extra='secret';},p=>{p.binding.reservation.extra='secret';},p=>{p.binding.reservation.draft.extra='secret';},p=>{p.binding.reservation.draft.baseSelection.extra='secret';},p=>{p.binding.reservation.payload.extra='secret';}];
 for(const mutate of strictMutations){
  const damaged=structuredClone(proof);mutate(damaged);await rehashProof(damaged);
  await assert.rejects(invalidJournal.claimReserved({provenance:damaged}),/CLOUD_/);assert.equal(invalidMemory.rows.size,0);
  boundMemory.rows.set(boundRow.id,{...structuredClone(boundRow),provenance:damaged});await assert.rejects(boundJournal.read(boundRow.id),/CLOUD_/);
 }
 // Inner domain separation is independently checked even when every enclosing
 // digest correctly reflects the changed evidence.
 const wrongDomains=[];
 let wrong=structuredClone(proof);wrong.binding.reservation.draft.documentSha256=await hash(wrong.binding.reservation.draft.document,'cloud-working-draft-v1');wrong.binding.reservation.draftSha256=await hash(wrong.binding.reservation.draft,'cloud-working-draft-v1');wrong.bindingSha256=await hash(wrong.binding,'cloud-update-provenance-v1');wrongDomains.push(wrong);
 wrong=structuredClone(proof);wrong.binding.reservation.draftSha256=await hash(wrong.binding.reservation.draft,'cloud-working-document-v1');wrong.bindingSha256=await hash(wrong.binding,'cloud-update-provenance-v1');wrongDomains.push(wrong);
 wrong=structuredClone(proof);wrong.binding.reservation.payloadSha256=await hash(wrong.binding.reservation.payload,'cloud-update-provenance-v1');wrong.bindingSha256=await hash(wrong.binding,'cloud-update-provenance-v1');wrongDomains.push(wrong);
 wrong=structuredClone(proof);wrong.bindingSha256=await hash(wrong.binding,'cloud-save-reservation-payload-v1');wrongDomains.push(wrong);
 wrong=structuredClone(proof);wrong.binding.initialHistory.input.document.project.memo={freeNote:'altered initial history'};await rehashProof(wrong);wrongDomains.push(wrong);
 for(const damaged of wrongDomains){
  await assert.rejects(invalidJournal.claimReserved({provenance:damaged}),/CLOUD_UPDATE_PROVENANCE_DIGEST/);assert.equal(invalidMemory.rows.size,0);
  boundMemory.rows.set(boundRow.id,{...structuredClone(boundRow),provenance:damaged});await assert.rejects(boundJournal.read(boundRow.id),/CLOUD_UPDATE_PROVENANCE_DIGEST/);
 }
 boundMemory.rows.set(boundRow.id,structuredClone(withReceipt));
 for(const mutate of [r=>{r.activeLocalId='wrong';},r=>{r.activeProjectId=otherId;},r=>{r.input=input;},r=>{r.receiptEvidence.receipt.token='secret';}]){
  const damagedRow=structuredClone(withReceipt);mutate(damagedRow);boundMemory.rows.set(boundRow.id,damagedRow);await assert.rejects(boundJournal.read(boundRow.id),/CLOUD_/);
 }
 boundMemory.rows.set(boundRow.id,structuredClone(withReceipt));assert.deepEqual(await boundJournal.read(boundRow.id),withReceipt);
 assert.deepEqual(await f.journal.read(projectId),history);assert.deepEqual(proof,proofCopy);

 const Binding=require('../viewer/cloud-update-binding.js');
 const bindMemory=memoryUpdate(),bindingJournal=Update.create({indexedDB:bindMemory.indexedDB,dbName:'cloud-update-dev-binding',enableDevelopment:true,subtle:webcrypto.subtle});
 const current={authority:structuredClone(history.resolution.authority),baseline:{id:'local',storageRevision:5}},initialCurrent=structuredClone(history);
 const baseResult={state:'reserved-draft-save',cacheState:'revalidation-required',reservation:proof.binding.reservation};
 const bindingArgs={enableDevelopment:true,expectedProvenance:proof,initialJournal:{read:async()=>structuredClone(initialCurrent)},storage:{readCloudAuthority:async()=>structuredClone(current)},baseStore:{readSaveReservation:async()=>structuredClone(baseResult)},updateJournal:bindingJournal,subtle:webcrypto.subtle};
 await assert.rejects(Binding.bindReserved({...bindingArgs,enableDevelopment:false}),/CLOUD_BINDING_DISABLED/);
 await assert.rejects(Binding.bindReserved({...bindingArgs,storage:{readCloudAuthority:async()=>null}}),/CLOUD_BINDING_AUTHORITY_CHANGED/);assert.equal(bindMemory.rows.size,0);
 await assert.rejects(Binding.bindReserved({...bindingArgs,initialJournal:{read:async()=>null}}),/CLOUD_BINDING_HISTORY_CHANGED/);assert.equal(bindMemory.rows.size,0);
 const boundResults=await Promise.all([Binding.bindReserved(bindingArgs),Binding.bindReserved(bindingArgs)]);
 assert.deepEqual(boundResults[0],boundResults[1]);assert.equal(boundResults[0].cacheState,'revalidation-required');
 assert.deepEqual(await Binding.bindReserved(bindingArgs),boundResults[0]);
 let authorityReads=0;
 await assert.rejects(Binding.bindReserved({...bindingArgs,storage:{readCloudAuthority:async()=>({...structuredClone(current),baseline:{...current.baseline,storageRevision:++authorityReads===1?5:6}})}}),/CLOUD_BINDING_BASELINE_CHANGED/);
 const originalClaim=bindingJournal.claimReserved;
 bindingJournal.claimReserved=async args=>{await originalClaim(args);throw Error('lost binding response');};
 await assert.rejects(Binding.bindReserved(bindingArgs),/lost binding response/);
 bindingJournal.claimReserved=originalClaim;assert.deepEqual(await Binding.bindReserved(bindingArgs),boundResults[0]);
 bindingJournal.claimReserved=async args=>{const row=await originalClaim(args);current.baseline.storageRevision=6;return row;};
 await assert.rejects(Binding.bindReserved(bindingArgs),/CLOUD_BINDING_BASELINE_CHANGED/);
 current.baseline.storageRevision=5;bindingJournal.claimReserved=originalClaim;
 assert.deepEqual(await bindingJournal.read(boundRow.id),boundResults[0].row,'postcommit failures retain request');
 let sourceReads=0;
 await assert.rejects(Binding.bindReserved({...bindingArgs,baseStore:{readSaveReservation:async()=>++sourceReads===3?null:structuredClone(baseResult)}}),/CLOUD_UPDATE_PROVENANCE_MISSING/);
 const cancelBinding=new AbortController();bindingJournal.claimReserved=async args=>{const row=await originalClaim(args);cancelBinding.abort();return row;};
 await assert.rejects(Binding.bindReserved({...bindingArgs,signal:cancelBinding.signal}),/CLOUD_BINDING_CANCELLED/);
 bindingJournal.claimReserved=originalClaim;assert.deepEqual(await Binding.bindReserved(bindingArgs),boundResults[0]);
 const callerProof=structuredClone(proof),frozenBinding=Binding.bindReserved({...bindingArgs,expectedProvenance:callerProof});callerProof.binding.origin.localId='changed-after-call';
 assert.deepEqual(await frozenBinding,boundResults[0]);
 let journalReads=0;
 await assert.rejects(Binding.bindReserved({...bindingArgs,initialJournal:{read:async()=>++journalReads>=3?null:structuredClone(initialCurrent)}}),/CLOUD_BINDING_HISTORY_CHANGED/);
 await assert.rejects(Binding.bindReserved({...bindingArgs,updateJournal:{claimReserved:originalClaim,read:async()=>null}}),/CLOUD_BINDING_JOURNAL_CHANGED/);
 assert.deepEqual(await bindingJournal.read(boundRow.id),boundResults[0].row);
 assert.deepEqual(await f.journal.read(projectId),history);
 const sel=proof.binding.reservation.draft.baseSelection;
 const observation={state:'cloud-base-revalidated',snapshotId:sel.snapshotId,projectId,observedRevision:sel.observedRevision,snapshotSha256:sel.snapshotSha256,cacheState:'revalidation-required'};
 let remoteCalls=0;
 const remoteArgs={...bindingArgs,client:{getProject(){},readSession(){},download(){}},masterPassword:'synthetic-only',baseStore:{...bindingArgs.baseStore,revalidate:async input=>{remoteCalls++;assert.equal(input.snapshotId,sel.snapshotId);return structuredClone(observation);}}};
 const verifiedBase=await Binding.verifyReservedBase(remoteArgs);assert.equal(verifiedBase.state,'verified-reserved-update-base');assert.equal(verifiedBase.cacheState,'revalidation-required');assert.equal(remoteCalls,1);
 assert.deepEqual(verifiedBase.row,boundResults[0].row);assert.ok(!JSON.stringify(verifiedBase).includes('synthetic-only'));
 for(const key of ['snapshotId','projectId','observedRevision','snapshotSha256','state','cacheState']){
  await assert.rejects(Binding.verifyReservedBase({...remoteArgs,baseStore:{...remoteArgs.baseStore,revalidate:async()=>({...observation,[key]:'wrong'})}}),/CLOUD_BINDING_BASE_MISMATCH/);
 }
 await assert.rejects(Binding.verifyReservedBase({...remoteArgs,baseStore:{...remoteArgs.baseStore,revalidate:async()=>{throw Error('offline');}}}),/offline/);
 const gateCancel=new AbortController();
 await assert.rejects(Binding.verifyReservedBase({...remoteArgs,signal:gateCancel.signal,baseStore:{...remoteArgs.baseStore,revalidate:async()=>{gateCancel.abort();return observation;}}}),/CLOUD_BINDING_CANCELLED/);
 await assert.rejects(Binding.verifyReservedBase({...remoteArgs,baseStore:{...remoteArgs.baseStore,revalidate:async()=>{current.authority=null;return observation;}}}),/CLOUD_BINDING_AUTHORITY_CHANGED/);
 current.authority=structuredClone(history.resolution.authority);
 await assert.rejects(Binding.verifyReservedBase({...remoteArgs,baseStore:{...remoteArgs.baseStore,revalidate:async()=>{current.baseline.storageRevision=6;return observation;}}}),/CLOUD_BINDING_BASELINE_CHANGED/);
 current.baseline.storageRevision=5;
 const receivedDuring=await bindingJournal.read(boundRow.id);
 await assert.rejects(Binding.verifyReservedBase({...remoteArgs,baseStore:{...remoteArgs.baseStore,revalidate:async()=>{await bindingJournal.retainReceipt({expectedRow:receivedDuring,receipt:rsReceipt});return observation;}}}),/CLOUD_BINDING_RECEIPT_REQUIRES_RECOVERY/);
 remoteCalls=0;await assert.rejects(Binding.verifyReservedBase(remoteArgs),/CLOUD_BINDING_RECEIPT_REQUIRES_RECOVERY/);assert.equal(remoteCalls,0,'receipt is recovery-only, before network');
 assert.ok((await bindingJournal.read(boundRow.id)).receiptEvidence);assert.deepEqual(await f.journal.read(projectId),history);
 // Durable one-way send attempts are shared across instances. Historical
 // claim retry remains readable but must never clear the attempt or re-arm it.
 const attemptMemory=memoryUpdate(),attemptJournal=Update.create({indexedDB:attemptMemory.indexedDB,dbName:'cloud-update-dev-attempt',enableDevelopment:true,subtle:webcrypto.subtle});
 const attemptRow=await attemptJournal.claimReserved({provenance:proof});
 const attemptId='12121212-1212-4212-8212-121212121212',secondAttemptId='13131313-1313-4313-8313-131313131313';
 const attemptArgs={expectedRow:attemptRow,attemptId};
 await assert.rejects(journal.recordSendAttempt({expectedRow:saved,attemptId}),/CLOUD_UPDATE_INPUT/);
 await assert.rejects(attemptJournal.recordSendAttempt({...attemptArgs,attemptId:'invalid'}),/CLOUD_UPDATE_INPUT/);
 const staleAttempt=structuredClone(attemptRow);staleAttempt.createdAt=at;
 await assert.rejects(attemptJournal.recordSendAttempt({...attemptArgs,expectedRow:staleAttempt}),/CLOUD_UPDATE_STALE/);
 attemptMemory.failNextCommit=true;await assert.rejects(attemptJournal.recordSendAttempt(attemptArgs),{name:'QuotaExceededError'});
 assert.deepEqual(await attemptJournal.read(attemptRow.id),attemptRow);
 const preCancel=new AbortController();preCancel.abort();await assert.rejects(attemptJournal.recordSendAttempt({...attemptArgs,signal:preCancel.signal}),/CANCELLED/);
 assert.deepEqual(await attemptJournal.read(attemptRow.id),attemptRow);
 const mutableExpected=structuredClone(attemptRow),racing=attemptJournal.recordSendAttempt({expectedRow:mutableExpected,attemptId});mutableExpected.provenance.binding.origin.localId='caller-mutated';
 const sendRace=await Promise.allSettled([racing,attemptJournal.recordSendAttempt({...attemptArgs,attemptId:secondAttemptId})]);
 assert.equal(sendRace.filter(x=>x.status==='fulfilled').length,1);assert.equal(sendRace.find(x=>x.status==='rejected').reason.code,'CLOUD_UPDATE_RECOVERY_REQUIRED');
 const attempted=sendRace.find(x=>x.status==='fulfilled').value;assert.equal(attempted.state,'recorded-update-send-attempt');assert.equal(attempted.cacheState,'revalidation-required');
 const attemptRecord=attempted.row;assert.deepEqual(attemptRecord.provenance,proof);assert.equal(attemptRecord.createdAt,attemptRow.createdAt);assert.equal(attemptRecord.sendAttempt.bindingSha256,proof.bindingSha256);
 for(const id of [attemptId,secondAttemptId])await assert.rejects(attemptJournal.recordSendAttempt({...attemptArgs,attemptId:id}),/CLOUD_UPDATE_RECOVERY_REQUIRED/);
 assert.deepEqual(await attemptJournal.claimReserved({provenance:proof}),attemptRecord);
 const attemptedRemote={...remoteArgs,updateJournal:attemptJournal};remoteCalls=0;
 await assert.rejects(Binding.verifyReservedBase(attemptedRemote),/CLOUD_BINDING_ATTEMPT_REQUIRES_RECOVERY/);assert.equal(remoteCalls,0);
 const attemptReceipt=await attemptJournal.retainReceipt({expectedRow:attemptRecord,receipt:rsReceipt});assert.deepEqual(attemptReceipt.sendAttempt,attemptRecord.sendAttempt);
 assert.deepEqual(await attemptJournal.retainReceipt({expectedRow:attemptRecord,receipt:rsReceipt}),attemptReceipt);
 await assert.rejects(attemptJournal.recordSendAttempt({expectedRow:attemptReceipt,attemptId}),/CLOUD_UPDATE_RECOVERY_REQUIRED/);
 for(const change of [a=>{a.requestId=secondAttemptId;},a=>{a.bindingSha256='0'.repeat(64);},a=>{a.attemptId='bad';},a=>{a.startedAt='bad';},a=>{a.extra='bad';}]){
  const damaged=structuredClone(attemptReceipt);change(damaged.sendAttempt);attemptMemory.rows.set(damaged.id,damaged);await assert.rejects(attemptJournal.read(damaged.id),/CLOUD_UPDATE_CORRUPT/);
 }
 attemptMemory.rows.set(attemptReceipt.id,structuredClone(attemptReceipt));
 const lostAttemptMemory=memoryUpdate(),lostAttemptJournal=Update.create({indexedDB:lostAttemptMemory.indexedDB,dbName:'cloud-update-dev-attempt-lost',enableDevelopment:true,subtle:webcrypto.subtle});
 const lostAttemptRow=await lostAttemptJournal.claimReserved({provenance:proof}),cancelAttempt=new AbortController();
 lostAttemptMemory.afterCommit=()=>cancelAttempt.abort();
 await assert.rejects(lostAttemptJournal.recordSendAttempt({expectedRow:lostAttemptRow,attemptId,signal:cancelAttempt.signal}),/CANCELLED/);lostAttemptMemory.afterCommit=null;
 const restart=Update.create({indexedDB:lostAttemptMemory.indexedDB,dbName:'cloud-update-dev-attempt-lost',enableDevelopment:true,subtle:webcrypto.subtle});
 const lostAttempt=await restart.read(lostAttemptRow.id);assert.equal(lostAttempt.sendAttempt.attemptId,attemptId);
 await assert.rejects(restart.recordSendAttempt({expectedRow:lostAttemptRow,attemptId}),/CLOUD_UPDATE_RECOVERY_REQUIRED/);
 const duringMemory=memoryUpdate(),duringJournal=Update.create({indexedDB:duringMemory.indexedDB,dbName:'cloud-update-dev-attempt-during',enableDevelopment:true,subtle:webcrypto.subtle});
 await assert.rejects(Binding.verifyReservedBase({...remoteArgs,updateJournal:duringJournal,baseStore:{...remoteArgs.baseStore,revalidate:async()=>{await duringJournal.recordSendAttempt({expectedRow:await duringJournal.read(proof.binding.requestId),attemptId});return observation;}}}),/CLOUD_BINDING_ATTEMPT_REQUIRES_RECOVERY/);
 assert.equal((await duringJournal.read(proof.binding.requestId)).sendAttempt.attemptId,attemptId);
 // Concurrent receipt with a stale pre-attempt row cannot overwrite the attempt.
 await assert.rejects(restart.retainReceipt({expectedRow:lostAttemptRow,receipt:rsReceipt}),/CLOUD_UPDATE_STALE/);
 assert.deepEqual(await restart.read(lostAttemptRow.id),lostAttempt);
 await assert.rejects(bindingJournal.recordSendAttempt({expectedRow:await bindingJournal.read(boundRow.id),attemptId}),/CLOUD_UPDATE_RECOVERY_REQUIRED/);
 assert.deepEqual(await f.journal.read(projectId),history);assert.deepEqual(proof,proofCopy);
 const recoveryArgs={...bindingArgs,updateJournal:restart,masterPassword:'synthetic-recovery',client:{recoverReceipt:async(pw,payload)=>{assert.equal(pw,'synthetic-recovery');assert.deepEqual(payload,proof.binding.reservation.payload);return null;}}};
 const absent=await Binding.recoverReservedReceipt(recoveryArgs);assert.equal(absent.state,'reserved-update-receipt-absent');assert.deepEqual(absent.row,lostAttempt);
 await assert.rejects(Binding.recoverReservedReceipt({...recoveryArgs,enableDevelopment:false}),/DISABLED/);
 await assert.rejects(Binding.recoverReservedReceipt({...recoveryArgs,updateJournal:bindingJournal}),/ATTEMPT_REQUIRED/);
 await assert.rejects(Binding.recoverReservedReceipt({...recoveryArgs,client:{recoverReceipt:async()=>{throw Error('offline');}}}),/offline/);
 await assert.rejects(Binding.recoverReservedReceipt({...recoveryArgs,client:{recoverReceipt:async()=>({...rsReceipt,revision:99})}}),/CLOUD_UPDATE_RECEIPT/);
 await assert.rejects(Binding.recoverReservedReceipt({...recoveryArgs,client:{recoverReceipt:async()=>{current.baseline.storageRevision=6;return null;}}}),/CLOUD_BINDING_BASELINE_CHANGED/);current.baseline.storageRevision=5;
 assert.deepEqual(await restart.read(lostAttempt.id),lostAttempt);
 const recoveryCancel=new AbortController();
 await assert.rejects(Binding.recoverReservedReceipt({...recoveryArgs,signal:recoveryCancel.signal,client:{recoverReceipt:async()=>{recoveryCancel.abort();return rsReceipt;}}}),/CANCELLED/);
 assert.deepEqual(await restart.read(lostAttempt.id),lostAttempt);
 const realRetain=restart.retainReceipt;restart.retainReceipt=async x=>{await realRetain(x);throw Error('receipt response lost');};
 const receiptArgs={...recoveryArgs,client:{recoverReceipt:async()=>structuredClone(rsReceipt)}};
 await assert.rejects(Binding.recoverReservedReceipt(receiptArgs),/receipt response lost/);restart.retainReceipt=realRetain;
 const recoveredReceipt=await Binding.recoverReservedReceipt(receiptArgs);assert.equal(recoveredReceipt.state,'retained-reserved-update-receipt');assert.equal(recoveredReceipt.cacheState,'revalidation-required');assert.deepEqual(recoveredReceipt.row.sendAttempt,lostAttempt.sendAttempt);
 assert.deepEqual(await Binding.recoverReservedReceipt(receiptArgs),recoveredReceipt);
 await assert.rejects(Binding.recoverReservedReceipt(recoveryArgs),/CLOUD_BINDING_RECEIPT_CHANGED/);
 await assert.rejects(restart.recordSendAttempt({expectedRow:recoveredReceipt.row,attemptId}),/RECOVERY_REQUIRED/);
 assert.deepEqual(await f.journal.read(projectId),history);
 async function senderFixture(){
  const m=memoryUpdate(),j=Update.create({indexedDB:m.indexedDB,dbName:'cloud-update-dev-sender',enableDevelopment:true,subtle:webcrypto.subtle});let sends=0,sessions=0;
  const client={...remoteArgs.client,uploadSession:async(pw,pid,rid,rev)=>{sessions++;assert.equal(pid,projectId);assert.equal(rid,proof.binding.requestId);assert.equal(rev,1);return {protocol:1,bucket:'cloud-originals-v1',object_prefix:pid+'/'+rid+'/',token:'a'.repeat(64),expires_at:new Date(Date.now()+60000).toISOString()};},saveProject:async(pw,input)=>{sends++;const {session,...payload}=input;assert.deepEqual(payload,proof.binding.reservation.payload);assert.equal(session.token,'a'.repeat(64));return structuredClone(rsReceipt);}};
  return {m,j,client,args:{...remoteArgs,client,updateJournal:j,attemptId},counts:()=>({sends,sessions})};
 }
 const sender=await senderFixture();const sent=await Binding.sendReserved(sender.args);assert.equal(sent.state,'sent-reserved-update-receipt-retained');assert.equal(sent.cacheState,'revalidation-required');assert.equal(sender.counts().sends,1);assert.ok(!JSON.stringify(sent).includes('synthetic-only'));
 await assert.rejects(Binding.sendReserved(sender.args),/REQUIRES_RECOVERY/);assert.equal(sender.counts().sends,1);
 const racingSender=await senderFixture();const sendResults=await Promise.allSettled([Binding.sendReserved(racingSender.args),Binding.sendReserved({...racingSender.args,attemptId:secondAttemptId})]);assert.equal(sendResults.filter(x=>x.status==='fulfilled').length,1);assert.equal(racingSender.counts().sends,1);
 const badSession=await senderFixture();await assert.rejects(Binding.sendReserved({...badSession.args,client:{...badSession.client,uploadSession:async()=>({token:'bad'})}}),/CLOUD_BINDING_SESSION/);assert.equal(badSession.counts().sends,0);assert.equal((await badSession.j.read(proof.binding.requestId)).sendAttempt,undefined);
 const conflictSender=await senderFixture();await assert.rejects(Binding.sendReserved({...conflictSender.args,client:{...conflictSender.client,saveProject:async()=>{throw Error('cloud_revision_conflict');}}}),/cloud_revision_conflict/);assert.ok((await conflictSender.j.read(proof.binding.requestId)).sendAttempt);
 const lostSender=await senderFixture();let dispatched=0;
 const lostSendArgs={...lostSender.args,client:{...lostSender.client,saveProject:async()=>{dispatched++;throw Error('save response lost');},recoverReceipt:async()=>rsReceipt}};
 await assert.rejects(Binding.sendReserved(lostSendArgs),/save response lost/);await assert.rejects(Binding.sendReserved(lostSendArgs),/REQUIRES_RECOVERY/);assert.equal(dispatched,1);
 assert.equal((await Binding.recoverReservedReceipt(lostSendArgs)).state,'retained-reserved-update-receipt');
 const cancelledSender=await senderFixture(),sendAbort=new AbortController();cancelledSender.m.afterCommit=()=>{if([...cancelledSender.m.rows.values()].some(r=>r.sendAttempt))sendAbort.abort();};
 await assert.rejects(Binding.sendReserved({...cancelledSender.args,signal:sendAbort.signal}),/CANCELLED/);assert.equal(cancelledSender.counts().sends,0);assert.ok((await cancelledSender.j.read(proof.binding.requestId)).sendAttempt);
 const changedSender=await senderFixture(),recordAttempt=changedSender.j.recordSendAttempt;changedSender.j.recordSendAttempt=async args=>{const value=await recordAttempt(args);current.baseline.storageRevision=6;return value;};
 await assert.rejects(Binding.sendReserved(changedSender.args),/CLOUD_BINDING_BASELINE_CHANGED/);assert.equal(changedSender.counts().sends,0);current.baseline.storageRevision=5;
 assert.deepEqual(await f.journal.read(projectId),history);
 // Saved-result verification downloads actual synthetic bytes through Latest;
 // receipt history cannot stand in for current content or a newer revision.
 const savedPayload=proof.binding.reservation.payload;
 const savedRemote={protocol:1,id:projectId,revision:rsReceipt.revision,display_name:savedPayload.displayName,document:structuredClone(savedPayload.document),asset_paths:structuredClone(savedPayload.assetPaths),updated_at:rsReceipt.updated_at};
 let resultGets=0,resultDownloads=0;
 const resultClient={recoverReceipt:async()=>structuredClone(rsReceipt),getProject:async()=>{resultGets++;return structuredClone(savedRemote);},
  readSession:async(pw,id,revision)=>{assert.equal(id,projectId);assert.equal(revision,2);return {protocol:1,bucket:'cloud-originals-v1',project_id:id,revision,token:'a'.repeat(64),expires_at:new Date(Date.now()+60000).toISOString()};},
  download:async(id,ticket,path)=>{resultDownloads++;assert.equal(ticket.revision,2);assert.ok(savedPayload.assetPaths.includes(path));return new Blob(['immutable original']);},
  saveProject:()=>{throw Error('unexpected resend');}};
 const resultArgs={...sender.args,client:resultClient};
 const result=await Binding.verifyReservedResult(resultArgs);
 assert.equal(result.state,'verified-reserved-update-result');assert.equal(result.cacheState,'revalidation-required');assert.equal(result.observation.observedRevision,2);assert.equal(resultDownloads,1);assert.equal(resultGets,2);assert.deepEqual(result.row,sent.row);
 assert.deepEqual(await Binding.verifyReservedResult(resultArgs),result);
 assert.ok(!JSON.stringify(result).includes('synthetic-only'));assert.equal(sender.counts().sends,1);
 const mutableResultProof=structuredClone(proof),resultPromise=Binding.verifyReservedResult({...resultArgs,expectedProvenance:mutableResultProof});mutableResultProof.binding.origin.localId='changed';assert.deepEqual(await resultPromise,result);
 await assert.rejects(Binding.verifyReservedResult({...resultArgs,enableDevelopment:false}),/DISABLED/);
 await assert.rejects(Binding.verifyReservedResult({...resultArgs,updateJournal:conflictSender.j}),/RECEIPT_REQUIRED/);
 await assert.rejects(Binding.verifyReservedResult({...resultArgs,client:{...resultClient,recoverReceipt:async()=>null}}),/RECEIPT_CHANGED/);
 for(const change of [v=>{v.revision=3;},v=>{v.updated_at='2026-12-10T00:00:00Z';},v=>{v.document.project.displayName='Other';},v=>{v.asset_paths=[];}]){
  const changed=structuredClone(savedRemote);change(changed);
  await assert.rejects(Binding.verifyReservedResult({...resultArgs,client:{...resultClient,getProject:async()=>changed}}),/CLOUD_BINDING_RESULT_CHANGED/);
 }
 let resultRead=0;
 await assert.rejects(Binding.verifyReservedResult({...resultArgs,client:{...resultClient,getProject:async()=>({...structuredClone(savedRemote),revision:++resultRead===1?2:3})}}),/CLOUD_BINDING_RESULT_CHANGED/);
 await assert.rejects(Binding.verifyReservedResult({...resultArgs,client:{...resultClient,download:async()=>new Blob(['IMMUTABLE ORIGINAL'])}}),/CLOUD_ORIGINAL_MISMATCH/);
 await assert.rejects(Binding.verifyReservedResult({...resultArgs,client:{...resultClient,download:async()=>{throw Error('offline');}}}),/offline/);
 await assert.rejects(Binding.verifyReservedResult({...resultArgs,maxBytes:1}),/SIZE_LIMIT/);
 const resultCancel=new AbortController();
 await assert.rejects(Binding.verifyReservedResult({...resultArgs,signal:resultCancel.signal,client:{...resultClient,download:async()=>{resultCancel.abort();return new Blob(['immutable original']);}}}),/CANCELLED/);
 await assert.rejects(Binding.verifyReservedResult({...resultArgs,client:{...resultClient,download:async()=>{current.baseline.storageRevision=6;return new Blob(['immutable original']);}}}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;
 const resultRow=structuredClone(sent.row);
 await assert.rejects(Binding.verifyReservedResult({...resultArgs,client:{...resultClient,download:async()=>{const row=sender.m.rows.get(proof.binding.requestId);row.receiptEvidence.recordedAt=at;return new Blob(['immutable original']);}}}),/JOURNAL_CHANGED/);
 sender.m.rows.set(proof.binding.requestId,resultRow);
 assert.deepEqual(await sender.j.read(proof.binding.requestId),sent.row);assert.deepEqual(await f.journal.read(projectId),history);
 // Persistent request/result association is scoped to the exact receipt and
 // payload digest. Low-level recording itself supplies no cross-DB freshness.
 const snapshot={state:'stored-expected-cloud-base',cacheState:'revalidation-required',snapshotId:proof.binding.requestId,projectId,observedRevision:2,snapshotSha256:await hash(savedRemote,'cloud-base-snapshot-v1')};
 const resultExpected=await sender.j.read(proof.binding.requestId),snapshotArgs={expectedRow:resultExpected,snapshot};
 for(const mutate of [s=>{s.snapshotId=secondAttemptId;},s=>{s.projectId=secondAttemptId;},s=>{s.observedRevision=3;},s=>{s.cacheState='fresh';},s=>{s.extra='token';},s=>{s.snapshotSha256='0'.repeat(64);}]){
  const bad=structuredClone(snapshot);mutate(bad);await assert.rejects(sender.j.recordResultSnapshot({...snapshotArgs,snapshot:bad}),/CLOUD_UPDATE_RESULT_/);
 }
 await assert.rejects(sender.j.recordResultSnapshot({...snapshotArgs,expectedRow:{...resultExpected,createdAt:at}}),/CLOUD_UPDATE_STALE/);
 await assert.rejects(attemptJournal.recordResultSnapshot({expectedRow:attemptRow,snapshot}),/RESULT_SNAPSHOT/);
 sender.m.failNextCommit=true;await assert.rejects(sender.j.recordResultSnapshot(snapshotArgs),{name:'QuotaExceededError'});
 assert.deepEqual(await sender.j.read(resultExpected.id),resultExpected);
 const mutableSnapshot=structuredClone(snapshot),mutableRow=structuredClone(resultExpected);
 const captureRace=sender.j.recordResultSnapshot({expectedRow:mutableRow,snapshot:mutableSnapshot});mutableSnapshot.snapshotSha256='0'.repeat(64);mutableRow.createdAt=at;
 const recordedPair=await Promise.all([captureRace,sender.j.recordResultSnapshot(snapshotArgs)]);assert.deepEqual(recordedPair[0],recordedPair[1]);
 const linked=recordedPair[0];assert.deepEqual(linked.resultSnapshot.snapshot,snapshot);assert.equal(linked.state,'pending');assert.equal(linked.activeLocalId,'local');
 assert.deepEqual(await sender.j.recordResultSnapshot(snapshotArgs),linked);
 assert.deepEqual(await sender.j.claimReserved({provenance:proof}),linked);
 assert.deepEqual(await sender.j.retainReceipt({expectedRow:linked,receipt:rsReceipt}),linked);
 await assert.rejects(sender.j.retainReceipt({expectedRow:resultExpected,receipt:rsReceipt}),/STALE/);
 for(const mutate of [r=>{r.resultSnapshot.extra='token';},r=>{r.resultSnapshot.recordedAt='bad';},r=>{r.resultSnapshot.snapshot.snapshotId=secondAttemptId;},r=>{r.resultSnapshot.snapshot.snapshotSha256='0'.repeat(64);},r=>{delete r.sendAttempt;},r=>{r.receiptEvidence.receipt.updated_at='2026-12-12T00:00:00Z';}]){
  const bad=structuredClone(linked);mutate(bad);sender.m.rows.set(bad.id,bad);await assert.rejects(sender.j.read(bad.id),/CLOUD_UPDATE_/);
 }
 sender.m.rows.set(linked.id,structuredClone(resultExpected));
 const snapshotAbort=new AbortController();sender.m.afterCommit=()=>snapshotAbort.abort();
 await assert.rejects(sender.j.recordResultSnapshot({...snapshotArgs,signal:snapshotAbort.signal}),/CANCELLED/);sender.m.afterCommit=null;
 const afterAbort=await sender.j.read(resultExpected.id);assert.deepEqual(afterAbort.resultSnapshot.snapshot,snapshot);
 assert.deepEqual(await sender.j.recordResultSnapshot(snapshotArgs),afterAbort);
 // Orchestration fault injection: Base-only durable state, journal-committed
 // response loss, postcommit cancellation/other-DB change, and exact retry.
 let captures=0,stored=null;
 const captureBase={...resultArgs.baseStore,captureExpected:async input=>{
  captures++;assert.equal(input.snapshotId,proof.binding.requestId);assert.deepEqual(input.expectedSnapshot,savedRemote);assert.equal(input.client,resultClient);
  stored??=structuredClone(snapshot);return structuredClone(stored);
 }};
 const captureArgs={...resultArgs,baseStore:captureBase};
 await assert.rejects(Binding.captureReservedResult({...captureArgs,enableDevelopment:false}),/DISABLED/);
 const actualRecord=sender.j.recordResultSnapshot;
 sender.m.rows.set(linked.id,structuredClone(resultExpected));
 sender.j.recordResultSnapshot=async()=>{throw Error('journal unavailable');};
 await assert.rejects(Binding.captureReservedResult(captureArgs),/journal unavailable/);
 assert.deepEqual(stored,snapshot);assert.deepEqual(await sender.j.read(linked.id),resultExpected);
 sender.j.recordResultSnapshot=async input=>{await actualRecord(input);throw Error('association response lost');};
 await assert.rejects(Binding.captureReservedResult(captureArgs),/association response lost/);
 const responseLost=await sender.j.read(linked.id);assert.deepEqual(responseLost.resultSnapshot.snapshot,snapshot);
 sender.j.recordResultSnapshot=actualRecord;
 const captured=await Binding.captureReservedResult(captureArgs);assert.equal(captured.state,'recorded-reserved-update-result-snapshot');assert.equal(captured.cacheState,'revalidation-required');assert.deepEqual(captured.row,responseLost);
 const frozenCaptureProof=structuredClone(proof),frozenCapture=Binding.captureReservedResult({...captureArgs,expectedProvenance:frozenCaptureProof});frozenCaptureProof.binding.origin.localId='caller-change';
 assert.deepEqual(await frozenCapture,captured);assert.ok(captures>=6);
 const captureAbort=new AbortController();sender.j.recordResultSnapshot=async input=>{const row=await actualRecord(input);captureAbort.abort();return row;};
 await assert.rejects(Binding.captureReservedResult({...captureArgs,signal:captureAbort.signal}),/CANCELLED/);
 sender.j.recordResultSnapshot=async input=>{const row=await actualRecord(input);current.baseline.storageRevision=6;return row;};
 await assert.rejects(Binding.captureReservedResult(captureArgs),/BASELINE_CHANGED/);current.baseline.storageRevision=5;sender.j.recordResultSnapshot=actualRecord;
 await assert.rejects(Binding.captureReservedResult({...captureArgs,baseStore:{...captureBase,captureExpected:async()=>({...snapshot,observedRevision:3})}}),/RESULT_SNAPSHOT/);
 await assert.rejects(Binding.captureReservedResult({...captureArgs,baseStore:{...captureBase,captureExpected:async()=>({...snapshot,snapshotSha256:'0'.repeat(64)})}}),/RESULT_DIGEST/);
 await assert.rejects(Binding.captureReservedResult({...captureArgs,client:{...resultClient,getProject:async()=>({...savedRemote,revision:3})}}),/RESULT_CHANGED/);
 assert.deepEqual(await sender.j.read(linked.id),captured.row);assert.deepEqual(await f.journal.read(projectId),history);assert.deepEqual(proof,proofCopy);assert.equal(sender.counts().sends,1);
 const proposalResult=await Binding.prepareResultAdoption(captureArgs);
 assert.equal(proposalResult.state,'prepared-reserved-update-adoption');assert.equal(proposalResult.cacheState,'revalidation-required');
 assert.deepEqual(proposalResult.proposal.expectedJournal,captured.row);assert.deepEqual(proposalResult.proposal.origin,proof.binding.origin);
 assert.deepEqual(proposalResult.proposal.target,snapshot);assert.equal(proposalResult.proposal.source.draftGeneration,proof.binding.reservation.draft.generation);
 assert.equal(proposalResult.proposal.source.selectionGeneration,proof.binding.reservation.draft.baseSelection.generation);
 assert.equal(proposalResult.proposalSha256,await hash(proposalResult.proposal,'cloud-result-adoption-proposal-v1'));
 assert.deepEqual(await Binding.prepareResultAdoption(captureArgs),proposalResult);
 const proposalCaller=structuredClone(proof),preparing=Binding.prepareResultAdoption({...captureArgs,expectedProvenance:proposalCaller});proposalCaller.binding.origin.localId='changed';assert.deepEqual(await preparing,proposalResult);
 await assert.rejects(Binding.prepareResultAdoption({...captureArgs,enableDevelopment:false}),/DISABLED/);
 await assert.rejects(Binding.prepareResultAdoption({...captureArgs,client:{...resultClient,recoverReceipt:async()=>null}}),/RECEIPT_CHANGED/);
 await assert.rejects(Binding.prepareResultAdoption({...captureArgs,client:{...resultClient,getProject:async()=>({...savedRemote,revision:3})}}),/RESULT_CHANGED/);
 const proposalAbort=new AbortController();
 const hashing={digest:async(algorithm,bytes)=>{
  if(new TextDecoder().decode(bytes).startsWith('cloud-result-adoption-proposal-v1'))proposalAbort.abort();
  return webcrypto.subtle.digest(algorithm,bytes);
 }};
 await assert.rejects(Binding.prepareResultAdoption({...captureArgs,subtle:hashing,signal:proposalAbort.signal}),/CANCELLED/);
 const changedHashing={digest:async(algorithm,bytes)=>{if(new TextDecoder().decode(bytes).startsWith('cloud-result-adoption-proposal-v1'))current.baseline.storageRevision=6;return webcrypto.subtle.digest(algorithm,bytes);}};
 await assert.rejects(Binding.prepareResultAdoption({...captureArgs,subtle:changedHashing}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;
 assert.deepEqual(await sender.j.read(linked.id),captured.row);assert.deepEqual(await f.journal.read(projectId),history);
 // The integrated adoption never accepts a caller's cached proposal. The
 // separate Base commit is guarded again after its asynchronous verification.
 let adoptionCalls=0,guardCalls=0,phase='normal';
 const adoptionBase={...captureBase,adoptReservedResult:async input=>{
  adoptionCalls++;assert.deepEqual(input.expectedReservation,proof.binding.reservation);assert.deepEqual(input.expectedSnapshot,savedRemote);assert.equal(input.proposalSha256,proposalResult.proposalSha256);
  if(phase==='before')current.baseline.storageRevision=6;
  await input.beforeCommit();guardCalls++;
  if(phase==='after')current.baseline.storageRevision=6;
  return {state:'recorded-cloud-result-adoption',cacheState:'revalidation-required',adoption:{reservation:structuredClone(input.expectedReservation),proposalSha256:input.proposalSha256,selection:{snapshotSha256:snapshot.snapshotSha256}}};
 }};
 const adopted=await Binding.adoptReservedResult({...captureArgs,baseStore:adoptionBase});assert.equal(adopted.state,'adopted-reserved-update-result');assert.deepEqual(adopted.row,captured.row);assert.equal(guardCalls,1);
 for(phase of ['before','after']){await assert.rejects(Binding.adoptReservedResult({...captureArgs,baseStore:adoptionBase}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;}
 assert.equal(adoptionCalls,3);assert.equal(guardCalls,2);
 await assert.rejects(Binding.adoptReservedResult({...captureArgs,baseStore:adoptionBase,client:{...resultClient,recoverReceipt:async()=>null}}),/RECEIPT_CHANGED/);assert.equal(adoptionCalls,3);
 assert.deepEqual(await sender.j.read(linked.id),captured.row);
 {
 const oldSelection=proof.binding.reservation.draft.baseSelection;
 const selection={...oldSelection,id:captured.row.id,generation:oldSelection.generation+1,previousSelectionId:oldSelection.id,previousSelectionSha256:await hash(oldSelection,'cloud-base-selection-v1'),snapshotId:snapshot.snapshotId,snapshotSha256:snapshot.snapshotSha256,observedRevision:snapshot.observedRevision,selectedAt:at};
 const evidence={id:captured.row.id,protocol:1,kind:'cloud-result-adoption-development',projectId,reservation:structuredClone(proof.binding.reservation),selection,proposalSha256:proposalResult.proposalSha256,adoptedAt:at,cacheState:'revalidation-required'};
 evidence.adoptionSha256=await hash(evidence,'cloud-result-adoption-v1');
 const verifiedBase={...captureBase,readResultAdoption:async()=>({state:'recorded-cloud-result-adoption',cacheState:'revalidation-required',adoption:structuredClone(evidence)}),readSelection:async()=>({state:'recorded-cloud-base-selection',cacheState:'revalidation-required',selection:structuredClone(selection)}),readDraft:async()=>null};
 const verifyArgs={...captureArgs,baseStore:verifiedBase};
 const checked=await Binding.verifyResultAdoption(verifyArgs);assert.equal(checked.state,'verified-reserved-update-adoption');assert.deepEqual(checked.row,captured.row);assert.deepEqual(checked.adoption,evidence);
 const caller=structuredClone(proof),verifying=Binding.verifyResultAdoption({...verifyArgs,expectedProvenance:caller});caller.binding.origin.localId='changed';assert.deepEqual(await verifying,checked);
 for(const mode of ['absent','extra','proposal','digest','selection','draft','late']){
  let reads=0;const changed={...verifiedBase,readResultAdoption:async()=>{const value=await verifiedBase.readResultAdoption();reads++;if(mode==='absent')return null;if(mode==='extra')value.adoption.extra=true;if(mode==='proposal'){value.adoption.proposalSha256='f'.repeat(64);const unsigned=structuredClone(value.adoption);delete unsigned.adoptionSha256;value.adoption.adoptionSha256=await hash(unsigned,'cloud-result-adoption-v1');}if(mode==='digest')value.adoption.adoptionSha256='f'.repeat(64);if(mode==='late'&&reads===2)value.adoption.adoptedAt='2026-01-01T00:00:00Z';return value;}};
  if(mode==='selection')changed.readSelection=async()=>null;if(mode==='draft')changed.readDraft=async()=>({draft:'still active'});
  await assert.rejects(Binding.verifyResultAdoption({...verifyArgs,baseStore:changed}),/ADOPTION/);
 }
 await assert.rejects(Binding.verifyResultAdoption({...verifyArgs,client:{...resultClient,getProject:async()=>({...savedRemote,revision:3})}}),/RESULT_CHANGED/);
 await assert.rejects(Binding.verifyResultAdoption({...verifyArgs,client:{...resultClient,recoverReceipt:async()=>null}}),/RECEIPT_CHANGED/);
 const abort=new AbortController(),hashAbort={digest:async(a,b)=>{if(new TextDecoder().decode(b).startsWith('cloud-result-adoption-v1'))abort.abort();return webcrypto.subtle.digest(a,b);}};
 await assert.rejects(Binding.verifyResultAdoption({...verifyArgs,subtle:hashAbort,signal:abort.signal}),/CANCELLED/);
 const hashChange={digest:async(a,b)=>{if(new TextDecoder().decode(b).startsWith('cloud-result-adoption-v1'))current.baseline.storageRevision=6;return webcrypto.subtle.digest(a,b);}};
 await assert.rejects(Binding.verifyResultAdoption({...verifyArgs,subtle:hashChange}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;
 assert.deepEqual(await sender.j.read(linked.id),captured.row);
 // Resolution binds the original pending envelope, including all timestamps.
 function resolutionFixture(){const m=memoryUpdate();m.rows.set(captured.row.id,structuredClone(captured.row));const j=Update.create({indexedDB:m.indexedDB,dbName:'cloud-update-dev-resolution',enableDevelopment:true,subtle:webcrypto.subtle});return {m,j};}
 const resolutionArgs={expectedRow:captured.row,adoption:evidence};
 for(const mode of ['schema','proposal','target','pending']){
  const f=resolutionFixture(),input=structuredClone(resolutionArgs);
  if(mode==='schema')input.adoption.extra=true;
  if(mode==='proposal'){input.adoption.proposalSha256='e'.repeat(64);const unsigned=structuredClone(input.adoption);delete unsigned.adoptionSha256;input.adoption.adoptionSha256=await hash(unsigned,'cloud-result-adoption-v1');}
  if(mode==='target')input.adoption.selection.snapshotSha256='e'.repeat(64);
  if(mode==='pending')input.expectedRow.createdAt='2026-01-01T00:00:00Z';
  await assert.rejects(f.j.resolveResultAdoption(input),/ADOPTION|RESOLUTION/);assert.deepEqual(await f.j.read(captured.row.id),captured.row);
 }
 const q=resolutionFixture();q.m.failNextCommit=true;await assert.rejects(q.j.resolveResultAdoption(resolutionArgs),/quota/);assert.deepEqual(await q.j.read(captured.row.id),captured.row);
 const f=resolutionFixture(),frozenInput=structuredClone(resolutionArgs),pending=f.j.resolveResultAdoption(frozenInput);frozenInput.adoption.proposalSha256='e'.repeat(64);frozenInput.expectedRow.createdAt='changed';
 const resolved=await pending;assert.equal(resolved.state,'resolved');assert.equal(resolved.activeProjectId,captured.row.activeProjectId);assert.equal(resolved.activeLocalId,captured.row.activeLocalId);
 const original=structuredClone(resolved);delete original.resolution;original.state='pending';assert.deepEqual(original,captured.row);
 assert.deepEqual(await f.j.resolveResultAdoption(resolutionArgs),resolved);assert.deepEqual(await f.j.claimReserved({provenance:proof}),resolved);
 const race=resolutionFixture(),two=await Promise.all([race.j.resolveResultAdoption(resolutionArgs),race.j.resolveResultAdoption(resolutionArgs)]);assert.deepEqual(two[0],two[1]);
 const stale=resolutionFixture();await assert.rejects(stale.j.resolveResultAdoption({...resolutionArgs,beforeCommit:async()=>{stale.m.rows.get(captured.row.id).createdAt='2026-02-01T00:00:00Z';}}),/STALE/);
 const cancelled=resolutionFixture(),controller=new AbortController();cancelled.m.afterCommit=()=>controller.abort();await assert.rejects(cancelled.j.resolveResultAdoption({...resolutionArgs,signal:controller.signal}),/CANCELLED/);assert.equal((await cancelled.j.read(captured.row.id)).state,'resolved');
 for(const row of [captured.row,resolved]){
  await assert.rejects(f.j.recordSendAttempt({expectedRow:row,attemptId:'12121212-1212-4212-8212-121212121212'}),/RESOLVED/);
  await assert.rejects(f.j.retainReceipt({expectedRow:row,receipt:row.receiptEvidence.receipt}),/RESOLVED/);
  await assert.rejects(f.j.recordResultSnapshot({expectedRow:row,snapshot:row.resultSnapshot.snapshot}),/RESOLVED/);
 }
 for(const mutate of [r=>r.resolution.extra=true,r=>r.resolution.adoption.proposalSha256='f'.repeat(64),r=>r.createdAt='2026-02-01T00:00:00Z',r=>r.resolution.adoption.adoptionSha256='f'.repeat(64)]){
  const corrupt=structuredClone(resolved);mutate(corrupt);f.m.rows.set(resolved.id,corrupt);await assert.rejects(f.j.read(resolved.id),/RESOLUTION/);
 }f.m.rows.set(resolved.id,resolved);
 const other=structuredClone(proof);other.binding.requestId='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';other.binding.reservation.id=other.binding.requestId;other.binding.reservation.payload.requestId=other.binding.requestId;other.binding.reservation.payload.document.originalManifest.requestId=other.binding.requestId;await rehashProof(other);
 await assert.rejects(f.j.claimReserved({provenance:other}),/BUSY/);
 // Integrated path: fresh remote result required until the first CAS.
 await assert.rejects(Binding.resolveReservedResult({...verifyArgs,client:{...resultClient,getProject:async()=>({...savedRemote,revision:3})}}),/RESULT_CHANGED/);
 assert.deepEqual(await sender.j.read(linked.id),captured.row);
 const guarded={...sender.j,resolveResultAdoption:async input=>{current.baseline.storageRevision=6;return sender.j.resolveResultAdoption(input);}};
 await assert.rejects(Binding.resolveReservedResult({...verifyArgs,updateJournal:guarded}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;assert.deepEqual(await sender.j.read(linked.id),captured.row);
 const abortIntegration=resolutionFixture(),abortAfter=new AbortController(),cancelJournal={...abortIntegration.j,resolveResultAdoption:async input=>{const row=await abortIntegration.j.resolveResultAdoption(input);abortAfter.abort();return row;}};
 await assert.rejects(Binding.resolveReservedResult({...verifyArgs,updateJournal:cancelJournal,signal:abortAfter.signal}),/CANCELLED/);assert.equal((await abortIntegration.j.read(linked.id)).state,'resolved');
 const postIntegration=resolutionFixture(),postJournal={...postIntegration.j,resolveResultAdoption:async input=>{const row=await postIntegration.j.resolveResultAdoption(input);current.baseline.storageRevision=6;return row;}};
 await assert.rejects(Binding.resolveReservedResult({...verifyArgs,updateJournal:postJournal}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;assert.equal((await postIntegration.j.read(linked.id)).state,'resolved');
 const integration=resolutionFixture(),done=await Binding.resolveReservedResult({...verifyArgs,updateJournal:integration.j});assert.equal(done.state,'resolved-reserved-update-result');assert.equal(done.alreadyResolved,false);assert.equal(done.row.state,'resolved');
 const lost={...sender.j,resolveResultAdoption:async input=>{await sender.j.resolveResultAdoption(input);throw Error('resolution response lost');}};
 await assert.rejects(Binding.resolveReservedResult({...verifyArgs,updateJournal:lost}),/response lost/);
 const savedResolution=await sender.j.read(linked.id);assert.equal(savedResolution.state,'resolved');
 const noNetwork=new Proxy({}, {get(){throw Error('historical recovery must not use network');}});
 const recovery=await Binding.resolveReservedResult({...verifyArgs,client:noNetwork});assert.equal(recovery.state,'resolved-reserved-update-history');assert.equal(recovery.alreadyResolved,true);assert.deepEqual(recovery.row,savedResolution);
 await assert.rejects(Binding.resolveReservedResult({...verifyArgs,baseStore:{...verifiedBase,readResultAdoption:async()=>null}}),/ADOPTION_CHANGED/);
 await assert.rejects(Binding.resolveReservedResult({...verifyArgs,baseStore:{...verifiedBase,readDraft:async()=>({active:true})}}),/ADOPTION_CHANGED/);
 const late={...sender.j,read:async(...args)=>{const row=await sender.j.read(...args);current.baseline.storageRevision=6;return row;}};
 await assert.rejects(Binding.resolveReservedResult({...verifyArgs,updateJournal:late}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;
 for(const method of ['sendReserved','verifyReservedBase','recoverReservedReceipt','verifyReservedResult'])await assert.rejects(Binding[method]({...verifyArgs,attemptId:'12121212-1212-4212-8212-121212121212',client:{...resultClient,uploadSession:()=>{throw Error('must not request session');},saveProject:()=>{throw Error('must not resend');}}}),/RESOLVED/);
 assert.deepEqual(await sender.j.read(linked.id),savedResolution);

 let closureReads=0;
 const closureObservation={state:'cloud-base-revalidated',cacheState:'revalidation-required',snapshotId:snapshot.snapshotId,projectId,observedRevision:snapshot.observedRevision,snapshotSha256:snapshot.snapshotSha256};
 const closureBase={...verifiedBase,revalidate:async input=>{closureReads++;assert.equal(input.snapshotId,savedResolution.id);return structuredClone(closureObservation);}};
 const closureArgs={...verifyArgs,baseStore:closureBase};
 const closure=await Binding.verifyResolvedResultForClosure(closureArgs);assert.equal(closure.state,'verified-resolved-update-for-closure');assert.deepEqual(closure.row,savedResolution);assert.equal(closureReads,1);
 const closureCaller=structuredClone(proof),closurePromise=Binding.verifyResolvedResultForClosure({...closureArgs,expectedProvenance:closureCaller});closureCaller.binding.origin.localId='changed';assert.deepEqual(await closurePromise,closure);
 const unresolved=resolutionFixture();await assert.rejects(Binding.verifyResolvedResultForClosure({...closureArgs,updateJournal:unresolved.j}),/RESOLUTION_REQUIRED/);assert.deepEqual(await unresolved.j.read(linked.id),captured.row);
 for(const receipt of [null,{...savedResolution.receiptEvidence.receipt,revision:3},{...savedResolution.receiptEvidence.receipt,extra:true}])await assert.rejects(Binding.verifyResolvedResultForClosure({...closureArgs,client:{...resultClient,recoverReceipt:async()=>receipt}}),/RECEIPT_CHANGED/);
 for(const value of [{...closureObservation,observedRevision:3},{...closureObservation,extra:true},null])await assert.rejects(Binding.verifyResolvedResultForClosure({...closureArgs,baseStore:{...closureBase,revalidate:async()=>value}}),/RESULT_SNAPSHOT/);
 const closureAbort=new AbortController();await assert.rejects(Binding.verifyResolvedResultForClosure({...closureArgs,signal:closureAbort.signal,baseStore:{...closureBase,revalidate:async()=>{closureAbort.abort();return closureObservation;}}}),/CANCELLED/);
 await assert.rejects(Binding.verifyResolvedResultForClosure({...closureArgs,baseStore:{...closureBase,revalidate:async()=>{current.baseline.storageRevision=6;return closureObservation;}}}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;
 await assert.rejects(Binding.verifyResolvedResultForClosure({...closureArgs,baseStore:{...closureBase,revalidate:async()=>{throw Error('offline');}}}),/offline/);
 assert.deepEqual(await sender.j.read(linked.id),savedResolution);

 await assert.rejects(Binding.verifyResolvedResultForClosure({...closureArgs,baseStore:{...closureBase,revalidate:async()=>{sender.m.rows.get(linked.id).resolution.resolvedAt='2026-12-11T00:00:00Z';return closureObservation;}}}),/JOURNAL_CHANGED/);sender.m.rows.set(linked.id,structuredClone(savedResolution));
 let reverted=false;const rollbackStorage={readCloudAuthority:async()=>{if(!reverted){reverted=true;sender.m.rows.set(linked.id,structuredClone(captured.row));}return structuredClone(current);}};
 await assert.rejects(Binding.verifyResolvedResultForClosure({...closureArgs,storage:rollbackStorage}),/RESOLUTION_REQUIRED/);assert.deepEqual(await sender.j.read(linked.id),captured.row);sender.m.rows.set(linked.id,structuredClone(savedResolution));

 // Closure intent binds the full resolved history; it does not release claims.
 function intentFixture(subtle=webcrypto.subtle){const m=memoryUpdate();m.rows.set(savedResolution.id,structuredClone(savedResolution));const j=Update.create({indexedDB:m.indexedDB,dbName:'cloud-update-dev-intent',enableDevelopment:true,subtle});return {m,j};}
 const intentInput={expectedRow:savedResolution},intent= intentFixture();
 const intentCaller=structuredClone(intentInput),intentPromise=intent.j.recordClosureIntent(intentCaller);intentCaller.expectedRow.resolution.resolvedAt='changed';
 const marked=await intentPromise,unmarked=structuredClone(marked);delete unmarked.closureIntent;assert.deepEqual(unmarked,savedResolution);
 assert.equal(marked.closureIntent.resolvedSha256,await hash(savedResolution,'cloud-update-resolved-history-v1'));
 const unsignedIntent=structuredClone(marked.closureIntent);delete unsignedIntent.closureSha256;
 assert.equal(marked.closureIntent.closureSha256,await hash(unsignedIntent,'cloud-update-closure-intent-v1'));
 assert.deepEqual(await intent.j.recordClosureIntent(intentInput),marked);assert.deepEqual(await intent.j.claimReserved({provenance:proof}),marked);
 assert.deepEqual(await intent.j.resolveResultAdoption(resolutionArgs),marked,'old pending projection remains identical after intent');
 await assert.rejects(intent.j.claimReserved({provenance:other}),/BUSY/);
 await assert.rejects(intent.j.recordClosureIntent({expectedRow:captured.row}),/CLOSURE_REQUIRED/);
 await assert.rejects(intent.j.recordClosureIntent({expectedRow:marked}),/CLOSURE_REQUIRED/);
 const simultaneous=intentFixture(),marks=await Promise.all([simultaneous.j.recordClosureIntent(intentInput),simultaneous.j.recordClosureIntent(intentInput)]);assert.deepEqual(marks[0],marks[1]);
 const quotaIntent=intentFixture();quotaIntent.m.failNextCommit=true;await assert.rejects(quotaIntent.j.recordClosureIntent(intentInput),/quota/);assert.deepEqual(await quotaIntent.j.read(linked.id),savedResolution);
 const staleIntent=intentFixture();await assert.rejects(staleIntent.j.recordClosureIntent({...intentInput,beforeCommit:async()=>{staleIntent.m.rows.get(linked.id).resolution.resolvedAt='2026-02-01T00:00:00Z';}}),/STALE/);
 const cancelIntent=intentFixture(),cancelIntentSignal=new AbortController();cancelIntent.m.afterCommit=()=>cancelIntentSignal.abort();await assert.rejects(cancelIntent.j.recordClosureIntent({...intentInput,signal:cancelIntentSignal.signal}),/CANCELLED/);assert.ok((await cancelIntent.j.read(linked.id)).closureIntent);
 for(const mutate of [r=>r.closureIntent.extra=true,r=>r.closureIntent.requestId=requestId,r=>r.closureIntent.adoptionSha256='f'.repeat(64),r=>r.closureIntent.resolvedSha256='f'.repeat(64),r=>r.closureIntent.closureSha256='f'.repeat(64),r=>r.resolution.resolvedAt='2026-02-01T00:00:00Z']){
  const corrupt=structuredClone(marked);mutate(corrupt);intent.m.rows.set(linked.id,corrupt);await assert.rejects(intent.j.read(linked.id),/CLOSURE/);
 }intent.m.rows.set(linked.id,structuredClone(marked));
 const beforeIntent=intentFixture();
 await assert.rejects(Binding.recordResolvedClosure({...closureArgs,updateJournal:beforeIntent.j,client:{...resultClient,recoverReceipt:async()=>null}}),/RECEIPT_CHANGED/);assert.deepEqual(await beforeIntent.j.read(linked.id),savedResolution);
 const changedAtHash=intentFixture({digest:async(a,b)=>{if(new TextDecoder().decode(b).startsWith('cloud-update-closure-intent-v1'))current.baseline.storageRevision=6;return webcrypto.subtle.digest(a,b);}});
 await assert.rejects(Binding.recordResolvedClosure({...closureArgs,updateJournal:changedAtHash.j}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;assert.deepEqual(await changedAtHash.j.read(linked.id),savedResolution);
 const integrationIntent=intentFixture(),intentProof=structuredClone(proof);
 const intentIntegration=Binding.recordResolvedClosure({...closureArgs,updateJournal:integrationIntent.j,expectedProvenance:intentProof});intentProof.binding.origin.localId='changed';
 const intentDone=await intentIntegration;assert.equal(intentDone.state,'recorded-resolved-update-closure-intent');assert.equal(intentDone.alreadyRecorded,false);
 const intentRecovered=await Binding.recordResolvedClosure({...closureArgs,updateJournal:integrationIntent.j,client:noNetwork});assert.equal(intentRecovered.state,'recovered-resolved-update-closure-intent');assert.equal(intentRecovered.alreadyRecorded,true);assert.deepEqual(intentRecovered.row,intentDone.row);
 await assert.rejects(Binding.recordResolvedClosure({...closureArgs,updateJournal:integrationIntent.j,client:noNetwork,baseStore:{...closureBase,readResultAdoption:async()=>null}}),/ADOPTION_CHANGED/);
 const intentLost=intentFixture();await assert.rejects(Binding.recordResolvedClosure({...closureArgs,updateJournal:{...intentLost.j,recordClosureIntent:async input=>{await intentLost.j.recordClosureIntent(input);throw Error('intent response lost');}}}),/response lost/);
 assert.ok((await Binding.recordResolvedClosure({...closureArgs,updateJournal:intentLost.j,client:noNetwork})).row.closureIntent);
 const postIntent=intentFixture();await assert.rejects(Binding.recordResolvedClosure({...closureArgs,updateJournal:{...postIntent.j,recordClosureIntent:async input=>{const row=await postIntent.j.recordClosureIntent(input);current.baseline.storageRevision=6;return row;}}}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;assert.ok((await postIntent.j.read(linked.id)).closureIntent);
 const postCancelIntent=intentFixture(),postCancelSignal=new AbortController();await assert.rejects(Binding.recordResolvedClosure({...closureArgs,signal:postCancelSignal.signal,updateJournal:{...postCancelIntent.j,recordClosureIntent:async input=>{const row=await postCancelIntent.j.recordClosureIntent(input);postCancelSignal.abort();return row;}}}),/CANCELLED/);assert.ok((await postCancelIntent.j.read(linked.id)).closureIntent);
 assert.deepEqual(await sender.j.read(linked.id),savedResolution);

 const baseClosureArgs={...closureArgs,updateJournal:integrationIntent.j};
 const preparedClosure=await Binding.prepareBaseClosure(baseClosureArgs);
 assert.equal(preparedClosure.state,'prepared-cloud-base-closure');assert.equal(preparedClosure.cacheState,'revalidation-required');
 assert.deepEqual(preparedClosure.proposal.expectedJournal,intentDone.row);assert.deepEqual(preparedClosure.proposal.expectedAdoption,evidence);
 assert.deepEqual(preparedClosure.proposal.origin,proof.binding.origin);assert.equal(preparedClosure.proposal.requestId,linked.id);
 assert.equal(preparedClosure.proposalSha256,await hash(preparedClosure.proposal,'cloud-base-closure-proposal-v1'));
 const preparedCaller=structuredClone(proof),preparingClosure=Binding.prepareBaseClosure({...baseClosureArgs,expectedProvenance:preparedCaller});preparedCaller.binding.origin.localId='changed';assert.deepEqual(await preparingClosure,preparedClosure);
 await assert.rejects(Binding.prepareBaseClosure(closureArgs),/CLOSURE_REQUIRED/);assert.deepEqual(await sender.j.read(linked.id),savedResolution);
 await assert.rejects(Binding.prepareBaseClosure({...baseClosureArgs,client:{...resultClient,recoverReceipt:async()=>null}}),/RECEIPT_CHANGED/);
 await assert.rejects(Binding.prepareBaseClosure({...baseClosureArgs,baseStore:{...closureBase,revalidate:async()=>{throw Error('offline');}}}),/offline/);
 const preparationAbort=new AbortController();
 const preparationHash={digest:async(a,b)=>{if(new TextDecoder().decode(b).startsWith('cloud-base-closure-proposal-v1'))preparationAbort.abort();return webcrypto.subtle.digest(a,b);}};
 await assert.rejects(Binding.prepareBaseClosure({...baseClosureArgs,subtle:preparationHash,signal:preparationAbort.signal}),/CANCELLED/);
 const preparationChange={digest:async(a,b)=>{if(new TextDecoder().decode(b).startsWith('cloud-base-closure-proposal-v1'))current.baseline.storageRevision=6;return webcrypto.subtle.digest(a,b);}};
 await assert.rejects(Binding.prepareBaseClosure({...baseClosureArgs,subtle:preparationChange}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;
 let missingAdoption=false;
 const preparationBase={...closureBase,readResultAdoption:async()=>missingAdoption?null:closureBase.readResultAdoption()};
 const adoptionChange={digest:async(a,b)=>{if(new TextDecoder().decode(b).startsWith('cloud-base-closure-proposal-v1'))missingAdoption=true;return webcrypto.subtle.digest(a,b);}};
 await assert.rejects(Binding.prepareBaseClosure({...baseClosureArgs,baseStore:preparationBase,subtle:adoptionChange}),/ADOPTION_CHANGED/);
 assert.deepEqual(await integrationIntent.j.read(linked.id),intentDone.row);
 assert.deepEqual(await Binding.prepareBaseClosure(baseClosureArgs),preparedClosure);
 // Integrated persistence always prepares fresh and guards the other DBs after hashing.
 let baseMarker=null,baseWrites=0;
 const persistenceBase={...closureBase,recordResultClosure:async input=>{
  assert.deepEqual(input.expectedAdoption,evidence);assert.equal(input.closureIntentSha256,intentDone.row.closureIntent.closureSha256);assert.equal(input.proposalSha256,preparedClosure.proposalSha256);
  await input.beforeCommit();baseWrites++;
  baseMarker ||= {state:'recorded-cloud-base-result-closure',cacheState:'revalidation-required',closure:{id:linked.id,projectId,adoptionSha256:evidence.adoptionSha256,closureIntentSha256:input.closureIntentSha256,proposalSha256:input.proposalSha256}};
  return structuredClone(baseMarker);
 },readResultClosure:async()=>structuredClone(baseMarker)};
 const persistArgs={...baseClosureArgs,baseStore:persistenceBase},persistCaller=structuredClone(proof);
 const persisting=Binding.recordBaseClosure({...persistArgs,expectedProvenance:persistCaller});persistCaller.binding.origin.localId='mutated';
 const persisted=await persisting;assert.equal(persisted.state,'recorded-reserved-base-closure');assert.deepEqual(persisted.row,intentDone.row);assert.equal(baseWrites,1);
 assert.deepEqual(await Binding.recordBaseClosure(persistArgs),persisted);
 await assert.rejects(Binding.recordBaseClosure({...persistArgs,client:{...resultClient,recoverReceipt:async()=>null}}),/RECEIPT_CHANGED/);assert.equal(baseWrites,2);
 await assert.rejects(Binding.recordBaseClosure({...persistArgs,baseStore:{...persistenceBase,recordResultClosure:async input=>{current.baseline.storageRevision=6;return persistenceBase.recordResultClosure(input);}}}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;assert.equal(baseWrites,2);
 await assert.rejects(Binding.recordBaseClosure({...persistArgs,baseStore:{...persistenceBase,recordResultClosure:async input=>{const result=await persistenceBase.recordResultClosure(input);current.baseline.storageRevision=6;return result;}}}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;assert.ok(baseMarker);
 await assert.rejects(Binding.recordBaseClosure({...persistArgs,baseStore:{...persistenceBase,readResultClosure:async()=>null}}),/CLOSURE_CHANGED/);
 const persistAbort=new AbortController();await assert.rejects(Binding.recordBaseClosure({...persistArgs,signal:persistAbort.signal,baseStore:{...persistenceBase,recordResultClosure:async input=>{const result=await persistenceBase.recordResultClosure(input);persistAbort.abort();return result;}}}),/CANCELLED/);
 assert.deepEqual(await integrationIntent.j.read(linked.id),intentDone.row);assert.deepEqual(await Binding.recordBaseClosure(persistArgs),persisted);


 const closureUnsigned={id:linked.id,projectId,protocol:1,kind:'cloud-base-result-closure-development',adoptionSha256:evidence.adoptionSha256,closureIntentSha256:intentDone.row.closureIntent.closureSha256,proposalSha256:preparedClosure.proposalSha256,recordedAt:'2026-12-11T00:00:00Z',cacheState:'revalidation-required'};
 const checkedMarker={state:'recorded-cloud-base-result-closure',cacheState:'revalidation-required',closure:{...closureUnsigned,closureSha256:await hash(closureUnsigned,'cloud-base-result-closure-v1')}};
 const verifyClosureArgs={...baseClosureArgs,baseStore:{...closureBase,readResultClosure:async()=>structuredClone(checkedMarker)}};
 const verifiedClosure=await Binding.verifyBaseClosure(verifyClosureArgs);assert.equal(verifiedClosure.state,'verified-reserved-base-closure');assert.deepEqual(verifiedClosure.row,intentDone.row);
 const cloneProof=structuredClone(proof),checkingClosure=Binding.verifyBaseClosure({...verifyClosureArgs,expectedProvenance:cloneProof});cloneProof.binding.origin.localId='changed';assert.deepEqual(await checkingClosure,verifiedClosure);
 await assert.rejects(Binding.verifyBaseClosure({...verifyClosureArgs,baseStore:{...closureBase,readResultClosure:async()=>null}}),/CLOSURE_REQUIRED/);
 for(const mutate of [r=>r.closure.extra=true,r=>r.closure.closureSha256='f'.repeat(64),r=>r.closure.closureIntentSha256='f'.repeat(64),r=>r.extra=true]){
  const bad=structuredClone(checkedMarker);mutate(bad);await assert.rejects(Binding.verifyBaseClosure({...verifyClosureArgs,baseStore:{...closureBase,readResultClosure:async()=>bad}}),/CLOSURE/);
 }
 const different=structuredClone(checkedMarker);different.closure.proposalSha256='f'.repeat(64);const u=structuredClone(different.closure);delete u.closureSha256;different.closure.closureSha256=await hash(u,'cloud-base-result-closure-v1');
 await assert.rejects(Binding.verifyBaseClosure({...verifyClosureArgs,baseStore:{...closureBase,readResultClosure:async()=>different}}),/CLOSURE_CHANGED/);
 let closureReadCount=0;await assert.rejects(Binding.verifyBaseClosure({...verifyClosureArgs,baseStore:{...closureBase,readResultClosure:async()=>++closureReadCount===1?checkedMarker:null}}),/CLOSURE_CHANGED/);
 const checkAbort=new AbortController(),checkHash={digest:async(a,b)=>{if(new TextDecoder().decode(b).startsWith('cloud-base-result-closure-v1'))checkAbort.abort();return webcrypto.subtle.digest(a,b);}};
 await assert.rejects(Binding.verifyBaseClosure({...verifyClosureArgs,signal:checkAbort.signal,subtle:checkHash}),/CANCELLED/);
 const changeHash={digest:async(a,b)=>{if(new TextDecoder().decode(b).startsWith('cloud-base-result-closure-v1'))current.baseline.storageRevision=6;return webcrypto.subtle.digest(a,b);}};
 await assert.rejects(Binding.verifyBaseClosure({...verifyClosureArgs,subtle:changeHash}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;
 assert.deepEqual(await integrationIntent.j.read(linked.id),intentDone.row);

 const terminationArgs={expectedRow:intentDone.row,closure:checkedMarker.closure};
 const termination=await integrationIntent.j.prepareClaimTermination(terminationArgs);
 assert.equal(termination.state,'prepared-update-claim-termination');assert.deepEqual(termination.termination.originalClaims,{activeProjectId:intentDone.row.activeProjectId,activeLocalId:intentDone.row.activeLocalId});
 assert.equal(termination.termination.expectedJournalSha256,await hash(intentDone.row,'cloud-update-occupied-history-v1'));
 assert.equal(termination.terminationSha256,await hash(termination.termination,'cloud-update-claim-termination-v1'));
 const termCaller=structuredClone(terminationArgs),termPromise=integrationIntent.j.prepareClaimTermination(termCaller);termCaller.expectedRow.activeLocalId='changed';termCaller.closure.proposalSha256='f'.repeat(64);assert.deepEqual(await termPromise,termination);
 for(const change of [r=>r.extra=true,r=>r.closureSha256='f'.repeat(64),r=>r.closureIntentSha256='f'.repeat(64),r=>r.id=requestId]){const c=structuredClone(checkedMarker.closure);change(c);await assert.rejects(integrationIntent.j.prepareClaimTermination({...terminationArgs,closure:c}),/CLOSURE/);}
 await assert.rejects(integrationIntent.j.prepareClaimTermination({...terminationArgs,closure:different.closure}),/BASE_CLOSURE/);
 await assert.rejects(sender.j.prepareClaimTermination({...terminationArgs,expectedRow:savedResolution}),/CLOSURE_REQUIRED/);
 await assert.rejects(sender.j.prepareClaimTermination(terminationArgs),/STALE/);
 const termAbort=new AbortController();termAbort.abort();await assert.rejects(integrationIntent.j.prepareClaimTermination({...terminationArgs,signal:termAbort.signal}),/CANCELLED/);
 assert.deepEqual(await integrationIntent.j.read(linked.id),intentDone.row);await assert.rejects(integrationIntent.j.claimReserved({provenance:other}),/BUSY/);
 assert.deepEqual(await Binding.prepareClaimTermination(verifyClosureArgs),termination);
 await assert.rejects(Binding.prepareClaimTermination({...verifyClosureArgs,updateJournal:{...integrationIntent.j,prepareClaimTermination:async input=>{const result=await integrationIntent.j.prepareClaimTermination(input);current.baseline.storageRevision=6;return result;}}}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;


 // Stage 5H-G: active fields end atomically; the occupied history remains exact.
 function terminalFixture(subtle=webcrypto.subtle){const m=memoryUpdate();m.rows.set(linked.id,structuredClone(intentDone.row));const j=Update.create({indexedDB:m.indexedDB,dbName:'cloud-update-dev-terminal',enableDevelopment:true,subtle});return {m,j};}
 const ended=terminalFixture(),endCaller=structuredClone(terminationArgs),endPromise=ended.j.terminateClaim(endCaller);
 endCaller.expectedRow.createdAt='changed';endCaller.closure.recordedAt='changed';
 const terminalRow=await endPromise;
 function restoreOccupied(row){const original=structuredClone(row),claims=original.claimTermination.termination.originalClaims;delete original.claimTermination;return Object.assign(original,claims);}
 assert.equal(Object.hasOwn(terminalRow,'activeProjectId'),false);assert.equal(Object.hasOwn(terminalRow,'activeLocalId'),false);
 assert.deepEqual(restoreOccupied(terminalRow),intentDone.row);assert.deepEqual(terminalRow.claimTermination.termination,termination.termination);
 assert.equal(terminalRow.claimTermination.terminationSha256,termination.terminationSha256);
 const unsignedEnd=structuredClone(terminalRow.claimTermination);delete unsignedEnd.recordSha256;assert.equal(terminalRow.claimTermination.recordSha256,await hash(unsignedEnd,'cloud-update-claim-termination-record-v1'));
 assert.deepEqual(await ended.j.terminateClaim(terminationArgs),terminalRow);assert.deepEqual(await ended.j.read(linked.id),terminalRow);
 assert.deepEqual(await ended.j.claimReserved({provenance:proof}),terminalRow);
 assert.deepEqual(await ended.j.resolveResultAdoption(resolutionArgs),terminalRow);
 assert.deepEqual(await ended.j.recordClosureIntent({expectedRow:savedResolution}),terminalRow);
 await assert.rejects(ended.j.claimReserved({provenance:other}),/NEXT_CYCLE_REQUIRED/);
 await assert.rejects(ended.j.claim({input:next,initialHistory:history}),/NEXT_CYCLE_REQUIRED/);
 await assert.rejects(ended.j.terminateClaim({...terminationArgs,expectedRow:terminalRow}),/CLOSURE_REQUIRED/);
 for(const method of ['recordSendAttempt','retainReceipt','recordResultSnapshot'])await assert.rejects(ended.j[method]({expectedRow:terminalRow,attemptId:'12121212-1212-4212-8212-121212121212',receipt:savedResolution.receiptEvidence.receipt,snapshot:snapshot}),/RESOLVED/);
 await assert.rejects(ended.j.terminateClaim({...terminationArgs,closure:different.closure}),/BASE_CLOSURE/);
 const raceEnd=terminalFixture(),endRaces=await Promise.all([raceEnd.j.terminateClaim(terminationArgs),raceEnd.j.terminateClaim(terminationArgs)]);assert.deepEqual(endRaces[0],endRaces[1]);
 const quotaEnd=terminalFixture();quotaEnd.m.failNextCommit=true;await assert.rejects(quotaEnd.j.terminateClaim(terminationArgs),/quota/);assert.deepEqual(await quotaEnd.j.read(linked.id),intentDone.row);
 const staleEnd=terminalFixture();await assert.rejects(staleEnd.j.terminateClaim({...terminationArgs,beforeCommit:async()=>{staleEnd.m.rows.get(linked.id).createdAt='2026-01-01T00:00:00Z';}}),/STALE/);
 const cancelEnd=terminalFixture(),cancelEndSignal=new AbortController();cancelEnd.m.afterCommit=()=>cancelEndSignal.abort();await assert.rejects(cancelEnd.j.terminateClaim({...terminationArgs,signal:cancelEndSignal.signal}),/CANCELLED/);assert.ok((await cancelEnd.j.read(linked.id)).claimTermination);
 const hashEndSignal=new AbortController(),hashEnd=terminalFixture({digest:async(a,b)=>{if(new TextDecoder().decode(b).startsWith('cloud-update-claim-termination-v1'))hashEndSignal.abort();return webcrypto.subtle.digest(a,b);}});
 await assert.rejects(hashEnd.j.terminateClaim({...terminationArgs,signal:hashEndSignal.signal}),/CANCELLED/);assert.deepEqual(hashEnd.m.rows.get(linked.id),intentDone.row);
 for(const mutate of [r=>r.claimTermination.extra=true,r=>r.claimTermination.terminatedAt='invalid',r=>r.claimTermination.terminatedAt='2026-01-01T00:00:00Z',r=>r.claimTermination.recordSha256='f'.repeat(64),r=>r.activeProjectId=projectId,r=>r.claimTermination.termination.extra=true,r=>r.claimTermination.termination.originalClaims.activeLocalId='wrong',r=>r.claimTermination.termination.expectedJournalSha256='f'.repeat(64),r=>r.claimTermination.terminationSha256='f'.repeat(64),r=>r.claimTermination.termination.baseClosure.proposalSha256='f'.repeat(64),r=>r.claimTermination.termination.baseClosure.closureSha256='f'.repeat(64),r=>r.createdAt='2026-01-01T00:00:00Z']){
  const bad=structuredClone(terminalRow);mutate(bad);ended.m.rows.set(linked.id,bad);await assert.rejects(ended.j.read(linked.id),/TERMINATION|CORRUPT|BASE_CLOSURE|RESOLUTION_DIGEST/);
 }ended.m.rows.set(linked.id,structuredClone(terminalRow));
 const liveEnd=terminalFixture(),liveProof=structuredClone(proof),livePromise=Binding.terminateReservedClaim({...verifyClosureArgs,updateJournal:liveEnd.j,expectedProvenance:liveProof});liveProof.binding.origin.localId='changed';
 const liveDone=await livePromise;assert.equal(liveDone.state,'terminated-reserved-update-claim');assert.equal(liveDone.alreadyTerminated,false);assert.deepEqual(restoreOccupied(liveDone.row),intentDone.row);
 const liveRecovered=await Binding.terminateReservedClaim({...verifyClosureArgs,updateJournal:liveEnd.j,client:noNetwork});assert.equal(liveRecovered.state,'terminated-reserved-update-history');assert.equal(liveRecovered.alreadyTerminated,true);assert.deepEqual(liveRecovered.row,liveDone.row);
 await assert.rejects(Binding.verifyBaseClosure({...verifyClosureArgs,updateJournal:liveEnd.j}),/CLAIM_TERMINATED/);
 await assert.rejects(Binding.terminateReservedClaim({...verifyClosureArgs,updateJournal:liveEnd.j,client:noNetwork,baseStore:{...verifyClosureArgs.baseStore,readResultClosure:async()=>null}}),/CLOSURE_CHANGED/);
 await assert.rejects(Binding.terminateReservedClaim({...verifyClosureArgs,updateJournal:liveEnd.j,client:noNetwork,baseStore:{...verifyClosureArgs.baseStore,readResultAdoption:async()=>null}}),/ADOPTION_CHANGED/);
 const absentEnd=terminalFixture();await assert.rejects(Binding.terminateReservedClaim({...verifyClosureArgs,updateJournal:absentEnd.j,client:{...resultClient,recoverReceipt:async()=>null}}),/RECEIPT_CHANGED/);assert.deepEqual(await absentEnd.j.read(linked.id),intentDone.row);
 const hashGuardEnd=terminalFixture({digest:async(a,b)=>{if(new TextDecoder().decode(b).startsWith('cloud-update-claim-termination-v1'))current.baseline.storageRevision=6;return webcrypto.subtle.digest(a,b);}});
 await assert.rejects(Binding.terminateReservedClaim({...verifyClosureArgs,updateJournal:hashGuardEnd.j}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;assert.deepEqual(hashGuardEnd.m.rows.get(linked.id),intentDone.row);
 const changedBaseEnd=terminalFixture();let closureGone=false;await assert.rejects(Binding.terminateReservedClaim({...verifyClosureArgs,baseStore:{...verifyClosureArgs.baseStore,readResultClosure:async()=>closureGone?null:structuredClone(checkedMarker)},updateJournal:{...changedBaseEnd.j,terminateClaim:input=>changedBaseEnd.j.terminateClaim({...input,beforeCommit:async()=>{closureGone=true;await input.beforeCommit();}})}}),/CLOSURE_CHANGED/);assert.deepEqual(await changedBaseEnd.j.read(linked.id),intentDone.row);
 assert.equal(liveDone.cacheState,'revalidation-required');assert.equal(liveRecovered.cacheState,'revalidation-required');
 const lossEnd=terminalFixture();await assert.rejects(Binding.terminateReservedClaim({...verifyClosureArgs,updateJournal:{...lossEnd.j,terminateClaim:async input=>{await lossEnd.j.terminateClaim(input);throw Error('termination response lost');}}}),/response lost/);
 assert.equal((await Binding.terminateReservedClaim({...verifyClosureArgs,updateJournal:lossEnd.j,client:noNetwork})).alreadyTerminated,true);
 const postEnd=terminalFixture();await assert.rejects(Binding.terminateReservedClaim({...verifyClosureArgs,updateJournal:{...postEnd.j,terminateClaim:async input=>{const row=await postEnd.j.terminateClaim(input);current.baseline.storageRevision=6;return row;}}}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;assert.ok((await postEnd.j.read(linked.id)).claimTermination);
 const postEndCancel=terminalFixture(),postEndController=new AbortController();await assert.rejects(Binding.terminateReservedClaim({...verifyClosureArgs,signal:postEndController.signal,updateJournal:{...postEndCancel.j,terminateClaim:async input=>{const row=await postEndCancel.j.terminateClaim(input);postEndController.abort();return row;}}}),/CANCELLED/);assert.ok((await postEndCancel.j.read(linked.id)).claimTermination);
 assert.deepEqual(await integrationIntent.j.read(linked.id),intentDone.row);
 // Base reservation completion requires an already terminated request; neither
 // a historical closure alone nor a pending journal may authorize it.
 function reservationEndFixture(){
  const state={marker:null,writes:0};
  const b={...verifyClosureArgs.baseStore,readReservationTermination:async()=>structuredClone(state.marker),terminateSaveReservation:async input=>{
   assert.deepEqual(input.expectedAdoption,evidence);assert.deepEqual(input.expectedClosure,checkedMarker.closure);
   assert.equal(input.terminalJournalSha256,await hash(liveDone.row,'cloud-base-terminal-journal-v1'));
   await input.beforeCommit();state.writes++;
   const unsigned={id:linked.id,projectId,protocol:1,kind:'cloud-base-reservation-termination-development',closure:structuredClone(checkedMarker.closure),reservationSha256:await hash(proof.binding.reservation,'cloud-base-reservation-history-v1'),terminalJournalSha256:input.terminalJournalSha256,terminatedAt:'2026-12-11T00:00:00Z',cacheState:'revalidation-required'};
   state.marker ||= {state:'terminated-cloud-save-reservation-history',cacheState:'revalidation-required',termination:{...unsigned,terminationSha256:await hash(unsigned,'cloud-base-reservation-termination-v1')}};
   return structuredClone(state.marker);
  }};
  return {state,b,args:{...verifyClosureArgs,baseStore:b,updateJournal:liveEnd.j}};
 }
 const reservationEnd=reservationEndFixture(),reservationCaller=structuredClone(proof),reservationPromise=Binding.terminateReservedReservation({...reservationEnd.args,expectedProvenance:reservationCaller});reservationCaller.binding.origin.localId='changed';
 const reservationDone=await reservationPromise;assert.equal(reservationDone.state,'terminated-reserved-reservation');assert.equal(reservationDone.alreadyTerminated,false);assert.equal(reservationDone.cacheState,'revalidation-required');assert.deepEqual(reservationDone.row,liveDone.row);assert.equal(reservationEnd.state.writes,1);
 const reservationRecovery=await Binding.terminateReservedReservation({...reservationEnd.args,client:noNetwork});assert.equal(reservationRecovery.state,'terminated-reserved-reservation-history');assert.equal(reservationRecovery.alreadyTerminated,true);assert.deepEqual(reservationRecovery.termination,reservationDone.termination);assert.equal(reservationEnd.state.writes,1);
 const beforeEnd=reservationEndFixture();await assert.rejects(Binding.terminateReservedReservation({...beforeEnd.args,updateJournal:integrationIntent.j}),/CLAIM_TERMINATION_REQUIRED/);assert.equal(beforeEnd.state.writes,0);assert.deepEqual(await integrationIntent.j.read(linked.id),intentDone.row);
 for(const kind of ['receipt','offline','observation','baseline','journal']){
  const f=reservationEndFixture();let extra={};
  if(kind==='receipt')extra.client={...resultClient,recoverReceipt:async()=>null};
  if(kind==='offline')extra.client={...resultClient,recoverReceipt:async()=>{throw Error('offline');}};
  if(kind==='observation')extra.baseStore={...f.b,revalidate:async()=>({})};
  if(kind==='baseline')extra.baseStore={...f.b,revalidate:async input=>{const value=await f.b.revalidate(input);current.baseline.storageRevision=6;return value;}};
  if(kind==='journal'){let change=false;extra.client={...resultClient,recoverReceipt:async()=>{change=true;return liveDone.row.receiptEvidence.receipt;}};extra.updateJournal={...liveEnd.j,read:async(...args)=>{const row=await liveEnd.j.read(...args);if(change)row.createdAt='changed';return row;}};}
  await assert.rejects(Binding.terminateReservedReservation({...f.args,...extra}),{receipt:/RECEIPT_CHANGED/,offline:/offline/,observation:/RESULT_SNAPSHOT/,baseline:/BASELINE_CHANGED/,journal:/JOURNAL_CHANGED/}[kind]);current.baseline.storageRevision=5;assert.equal(f.state.writes,0);
 }
 const rollbackEnd=reservationEndFixture();let terminalReads=0,unexpectedTerminations=0;await assert.rejects(Binding.terminateReservedReservation({...rollbackEnd.args,client:noNetwork,updateJournal:{...liveEnd.j,read:async()=>structuredClone(++terminalReads===1?liveDone.row:intentDone.row),terminateClaim:async()=>{unexpectedTerminations++;throw Error('unexpected termination');}}}),/CLAIM_TERMINATION_REQUIRED/);assert.equal(unexpectedTerminations,0);assert.equal(rollbackEnd.state.writes,0);
 const reservationHashAbort=new AbortController(),reservationHashEnd=reservationEndFixture();await assert.rejects(Binding.terminateReservedReservation({...reservationHashEnd.args,signal:reservationHashAbort.signal,subtle:{digest:async(a,v)=>{if(new TextDecoder().decode(v).startsWith('cloud-base-terminal-journal-v1'))reservationHashAbort.abort();return webcrypto.subtle.digest(a,v);}}}),/CANCELLED/);assert.equal(reservationHashEnd.state.writes,0);
 const reservationGuard=reservationEndFixture();await assert.rejects(Binding.terminateReservedReservation({...reservationGuard.args,baseStore:{...reservationGuard.b,terminateSaveReservation:async input=>{current.baseline.storageRevision=6;return reservationGuard.b.terminateSaveReservation(input);}}}),/BASELINE_CHANGED/);current.baseline.storageRevision=5;assert.equal(reservationGuard.state.writes,0);
 const reservationLost=reservationEndFixture();await assert.rejects(Binding.terminateReservedReservation({...reservationLost.args,baseStore:{...reservationLost.b,terminateSaveReservation:async input=>{await reservationLost.b.terminateSaveReservation(input);throw Error('reservation response lost');}}}),/response lost/);assert.ok(reservationLost.state.marker);assert.equal((await Binding.terminateReservedReservation({...reservationLost.args,client:noNetwork})).alreadyTerminated,true);
 for(const kind of ['cancel','baseline']){const f=reservationEndFixture(),controller=new AbortController();await assert.rejects(Binding.terminateReservedReservation({...f.args,signal:controller.signal,baseStore:{...f.b,terminateSaveReservation:async input=>{const value=await f.b.terminateSaveReservation(input);if(kind==='cancel')controller.abort();else current.baseline.storageRevision=6;return value;}}}),kind==='cancel'?/CANCELLED/:/BASELINE_CHANGED/);current.baseline.storageRevision=5;assert.ok(f.state.marker);assert.equal((await Binding.terminateReservedReservation({...f.args,client:noNetwork})).alreadyTerminated,true);}
 const originalMarker=structuredClone(reservationEnd.state.marker);
 for(const kind of ['schema','digest','journal','reread']){
  reservationEnd.state.marker=structuredClone(originalMarker);let extra={};
  if(kind==='schema')reservationEnd.state.marker.termination.extra=true;
  if(kind==='digest')reservationEnd.state.marker.termination.terminatedAt='2026-12-12T00:00:00Z';
  if(kind==='journal'){const t=reservationEnd.state.marker.termination;t.terminalJournalSha256='f'.repeat(64);const u=structuredClone(t);delete u.terminationSha256;t.terminationSha256=await hash(u,'cloud-base-reservation-termination-v1');}
  if(kind==='reread'){let reads=0;extra.baseStore={...reservationEnd.b,readReservationTermination:async()=>++reads===1?structuredClone(originalMarker):null};}
  await assert.rejects(Binding.terminateReservedReservation({...reservationEnd.args,client:noNetwork,...extra}),/TERMINATION_(CHANGED|CORRUPT)/);
 }
 reservationEnd.state.marker=originalMarker;assert.deepEqual((await Binding.terminateReservedReservation({...reservationEnd.args,client:noNetwork})).termination,reservationDone.termination);assert.deepEqual(await liveEnd.j.read(linked.id),liveDone.row);

 // Completed recovery uses only request-addressed instance reads. Current-head
 // APIs, mutations and network must not be needed even if the heads are gone.
 const completedHistory={state:'verified-cloud-request-history',cacheState:'revalidation-required',projectId,requestId:proof.binding.requestId,reservation:structuredClone(proof.binding.reservation),adoption:structuredClone(evidence),closure:structuredClone(checkedMarker.closure),termination:structuredClone(reservationDone.termination)};
 const completedArgs={enableDevelopment:true,expectedProvenance:proof,initialJournal:bindingArgs.initialJournal,storage:bindingArgs.storage,subtle:webcrypto.subtle,client:noNetwork,
  baseStore:{readRequestHistory:async(p,r)=>{assert.equal(p,projectId);assert.equal(r,proof.binding.requestId);return structuredClone(completedHistory);}},
  updateJournal:{read:(...args)=>liveEnd.j.read(...args)}};
 const recoveredCompleted=await Binding.recoverCompletedRequest(completedArgs);
 assert.deepEqual(recoveredCompleted,{state:'recovered-completed-update-history',cacheState:'revalidation-required',row:liveDone.row,history:completedHistory});
 const frozenCompleted=structuredClone(proof),frozenCompletedPromise=Binding.recoverCompletedRequest({...completedArgs,expectedProvenance:frozenCompleted});frozenCompleted.binding.origin.localId='changed';assert.deepEqual(await frozenCompletedPromise,recoveredCompleted);
 const completedRetry=await Binding.terminateReservedReservation(completedArgs);assert.equal(completedRetry.state,'terminated-reserved-reservation-history');assert.equal(completedRetry.alreadyTerminated,true);assert.deepEqual(completedRetry.termination,reservationDone.termination);assert.deepEqual(completedRetry.row,liveDone.row);
 recoveredCompleted.history.reservation.createdAt='caller mutation';assert.deepEqual((await Binding.recoverCompletedRequest(completedArgs)).history,completedHistory);
 await assert.rejects(Binding.recoverCompletedRequest({...completedArgs,enableDevelopment:false}),/DISABLED/);
 await assert.rejects(Binding.recoverCompletedRequest({...completedArgs,baseStore:{}}),/INPUT/);
 await assert.rejects(Binding.recoverCompletedRequest({...completedArgs,updateJournal:integrationIntent.j}),/CLAIM_TERMINATION_REQUIRED/);
 await assert.rejects(Binding.recoverCompletedRequest({...completedArgs,storage:{readCloudAuthority:async()=>null}}),/AUTHORITY_CHANGED/);
 await assert.rejects(Binding.recoverCompletedRequest({...completedArgs,initialJournal:{read:async()=>null}}),/HISTORY_CHANGED/);
 for(const kind of ['absent','unfinished','schema','scope','reservation','adoption','closure','terminal-digest','record-digest','reread']){
  const h=structuredClone(completedHistory);let reads=0;
  if(kind==='unfinished')h.termination=null;
  if(kind==='schema')h.extra=true;
  if(kind==='scope')h.requestId=projectId;
  if(kind==='reservation')h.reservation.createdAt='2026-12-12T00:00:00Z';
  if(kind==='adoption')h.adoption.proposalSha256='f'.repeat(64);
  if(kind==='closure')h.closure.proposalSha256='f'.repeat(64);
  if(kind==='terminal-digest'){h.termination.terminalJournalSha256='f'.repeat(64);const u=structuredClone(h.termination);delete u.terminationSha256;h.termination.terminationSha256=await hash(u,'cloud-base-reservation-termination-v1');}
  if(kind==='record-digest')h.termination.terminatedAt='2026-12-12T00:00:00Z';
  const extra={baseStore:{readRequestHistory:async()=>kind==='absent'||(kind==='reread'&&++reads>1)?null:structuredClone(h)}};
  await assert.rejects(Binding.recoverCompletedRequest({...completedArgs,...extra}),/COMPLETED_HISTORY_(REQUIRED|CHANGED)|RESERVATION_TERMINATION_CHANGED/);
 }
 for(const kind of ['cancel','baseline','initial','journal','base']){
  let changed=false;const controller=new AbortController();
  const extra={signal:controller.signal,subtle:{digest:async(a,v)=>{const out=await webcrypto.subtle.digest(a,v);if(new TextDecoder().decode(v).startsWith('cloud-base-terminal-journal-v1')){changed=true;if(kind==='cancel')controller.abort();}return out;}}};
  if(kind==='baseline')extra.storage={readCloudAuthority:async()=>{const v=structuredClone(current);if(changed)v.baseline.storageRevision=6;return v;}};
  if(kind==='initial')extra.initialJournal={read:async()=>changed?null:structuredClone(initialCurrent)};
  if(kind==='journal')extra.updateJournal={read:async(...a)=>{const v=await liveEnd.j.read(...a);if(changed)v.createdAt='changed';return v;}};
  if(kind==='base')extra.baseStore={readRequestHistory:async()=>changed?null:structuredClone(completedHistory)};
  await assert.rejects(Binding.recoverCompletedRequest({...completedArgs,...extra}),{cancel:/CANCELLED/,baseline:/BASELINE_CHANGED/,initial:/HISTORY_CHANGED/,journal:/JOURNAL_CHANGED/,base:/COMPLETED_HISTORY_CHANGED/}[kind]);
 }
 let completedReads=0;await assert.rejects(Binding.terminateReservedReservation({...completedArgs,baseStore:{readRequestHistory:async()=>++completedReads===1?structuredClone(completedHistory):null}}),/COMPLETED_HISTORY_REQUIRED/);
 assert.deepEqual(await liveEnd.j.read(linked.id),liveDone.row);assert.deepEqual(await bindingArgs.initialJournal.read(projectId),initialCurrent);assert.equal(current.baseline.storageRevision,5);assert.equal(reservationEnd.state.writes,1);
 // A nextCycleProof claim must identify the exact terminal predecessor and cannot fork.
 async function nextProof(id){
  const p=structuredClone(proof),r=p.binding.reservation,d=r.draft,previous=liveDone.row.provenance.binding.reservation,selection=liveDone.row.resolution.adoption.selection;
  r.id=id;r.draftId=d.draftId='cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd';d.id='cacacaca-caca-4aca-8aca-cacacacacaca';d.generation=previous.draft.generation+1;d.previousCommandId=previous.draft.id;d.previousDraftSha256=previous.draftSha256;d.createdAt=d.updatedAt='2026-12-11T00:00:00Z';
  d.baseSelection={...structuredClone(selection),id:'cbcbcbcb-cbcb-4bcb-8bcb-cbcbcbcbcbcb',generation:selection.generation+1,previousSelectionId:selection.id,previousSelectionSha256:await hash(selection,'cloud-base-selection-v1')};
  d.document=structuredClone(previous.payload.document);d.documentSha256=await hash(d.document,'cloud-working-document-v1');
  d.cycleStart={protocol:1,previousRequestId:previous.id,previousTerminationSha256:reservationDone.termination.terminationSha256,terminalJournalSha256:await hash(liveDone.row,'cloud-base-terminal-journal-v1'),previousDraftId:previous.draftId,previousCommandId:previous.draft.id,previousDraftSha256:previous.draftSha256,firstCommandId:d.id,firstGeneration:d.generation};
  r.payload={projectId,requestId:id,expectedRevision:selection.observedRevision,displayName:d.document.project.displayName.trim(),document:structuredClone(d.document),assetPaths:d.document.originalManifest.assets.map(a=>a.path).sort()};r.payload.document.originalManifest.requestId=id;r.draftSha256=await hash(d,'cloud-working-draft-v1');r.payloadSha256=await hash(r.payload,'cloud-save-reservation-payload-v1');
  p.binding.requestId=id;p.binding.workingCopy={draftId:d.draftId,ownerId:d.ownerId,commandId:d.id,generation:d.generation,selectionId:d.baseSelection.id,snapshotId:d.baseSelection.snapshotId,cloudRevision:r.payload.expectedRevision};p.bindingSha256=await hash(p.binding,'cloud-update-provenance-v1');return p;
 }
 const nextCycleProof=await nextProof('cececece-cece-4ece-8ece-cececececece');
 function nextJournal(){const m=memoryUpdate();m.rows.set(linked.id,structuredClone(liveDone.row));return {m,j:Update.create({indexedDB:m.indexedDB,dbName:'cloud-update-dev-nextCycleProof',enableDevelopment:true,subtle:webcrypto.subtle})};}
 const nextMissing=nextJournal();nextMissing.m.rows.delete(linked.id);await assert.rejects(nextMissing.j.claimReserved({provenance:nextCycleProof}),/NEXT_CYCLE_REQUIRED/);
 const nextHash=nextJournal(),wrong=structuredClone(nextCycleProof);wrong.binding.reservation.draft.cycleStart.terminalJournalSha256='f'.repeat(64);wrong.binding.reservation.draftSha256=await hash(wrong.binding.reservation.draft,'cloud-working-draft-v1');wrong.bindingSha256=await hash(wrong.binding,'cloud-update-provenance-v1');await assert.rejects(nextHash.j.claimReserved({provenance:wrong}),/NEXT_CYCLE_REQUIRED/);
 const nextGuard=nextJournal();await assert.rejects(nextGuard.j.claimReserved({provenance:nextCycleProof,beforeCommit:async()=>{nextGuard.m.rows.get(linked.id).createdAt='2026-12-12T00:00:00Z';}}),/NEXT_CYCLE_REQUIRED/);assert.equal(nextGuard.m.rows.size,1);
 const nextQuota=nextJournal();await assert.rejects(nextQuota.j.claimReserved({provenance:nextCycleProof,beforeCommit:async()=>{nextQuota.m.failNextCommit=true;}}),/quota/);assert.deepEqual(await nextQuota.j.read(linked.id),liveDone.row);assert.equal(nextQuota.m.rows.size,1);
 const nextRace=nextJournal(),raceProof=structuredClone(nextCycleProof),racePending=nextRace.j.claimReserved({provenance:raceProof});raceProof.binding.origin.localId='caller-changed';const nextRows=await Promise.all([racePending,nextRace.j.claimReserved({provenance:nextCycleProof})]);assert.deepEqual(nextRows[0],nextRows[1]);assert.deepEqual(await nextRace.j.read(linked.id),liveDone.row);
 const sibling=await nextProof('cfcfcfcf-cfcf-4fcf-8fcf-cfcfcfcfcfcf');await assert.rejects(nextRace.j.claimReserved({provenance:sibling}),/BUSY/);
 assert.deepEqual(await nextRace.j.claimReserved({provenance:proof}),liveDone.row,'old proof remains historical and cannot resurrect its claim');
 const nextCancel=nextJournal(),nextController=new AbortController();nextCancel.m.afterCommit=()=>nextController.abort();await assert.rejects(nextCancel.j.claimReserved({provenance:nextCycleProof,signal:nextController.signal}),/CANCELLED/);nextCancel.m.afterCommit=null;assert.deepEqual((await nextCancel.j.claimReserved({provenance:nextCycleProof})).provenance,nextCycleProof);assert.deepEqual(await nextCancel.j.read(linked.id),liveDone.row);

 }
 console.log('Cloud update journal: PASS (legacy/reserved atomic claims, immutable provenance, strict schemas/domains, receipt recovery, restart reads, quota rollback, frozen inputs, corruption, opt-in)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
