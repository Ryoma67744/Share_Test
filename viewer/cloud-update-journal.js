/* Isolated development prototype: request history owns cloud/local active
 * claims until evidence-bound termination. History and originals are retained. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-document.js'):root.CloudDocument,node?require('./cloud-pending-journal.js'):root.CloudPendingJournal,node?require('./cloud-save-preflight.js'):root.CloudSavePreflight,node?require('./cloud-update-provenance.js'):root.CloudUpdateProvenance,node?require('./cloud-base-store.js'):root.CloudBaseStore);
 if(node)module.exports=api;else root.CloudUpdateJournal=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(doc,initial,preflight,provenanceApi,base){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const rev=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
 const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
 const fields=['projectId','requestId','expectedRevision','localId','expectedStorageRevision','displayName','document','assetPaths'];
 function inputValue(v){
  if(!exact(v,fields)||!uuid(v.projectId)||!uuid(v.requestId)||!rev(v.expectedRevision)||v.expectedRevision<1||!rev(v.expectedStorageRevision)||typeof v.localId!=='string'||!v.localId.trim()||typeof v.displayName!=='string'||v.displayName!==v.displayName.trim()||!v.displayName||v.displayName.length>300)throw fail('CLOUD_UPDATE_INPUT');
  doc.validateDocument(v);
  if(v.document.originalManifest.requestId!==v.requestId||v.document.project.displayName?.trim()!==v.displayName)throw fail('CLOUD_UPDATE_SCOPE');
  return v;
 }
 function historyValue(h,input){
  const history=initial.validateResolvedRow(h),a=history.resolution.authority;
  if(history.projectId!==input.projectId||history.input.localId!==input.localId||history.input.requestId===input.requestId||input.expectedRevision<history.resolution.observedRevision||a.projectId!==input.projectId)throw fail('CLOUD_UPDATE_HISTORY');
  return history;
 }
 function same(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
 }
 function receiptValue(r,input){
  if(!exact(r,['protocol','id','request_id','revision','updated_at'])||r.protocol!==1||r.id!==input.projectId||r.request_id!==input.requestId||r.revision!==input.expectedRevision+1||!Number.isSafeInteger(r.revision)||typeof r.updated_at!=='string'||!Number.isFinite(Date.parse(r.updated_at)))throw fail('CLOUD_UPDATE_RECEIPT');
  return r;
 }
 const isReserved=row=>row?.kind==='cloud-reserved-update-development';
 const remoteInput=row=>isReserved(row)?row.provenance.binding.reservation.payload:row.input;
 const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 function occupiedHistory(row){
  const original=structuredClone(row);
  if(Object.hasOwn(original||{},'claimTermination')){
   const e=original.claimTermination,t=e?.termination,c=t?.originalClaims;
   if(!exact(e,['termination','terminationSha256','terminatedAt','recordSha256'])||!sha(e.recordSha256)||!sha(e.terminationSha256)||typeof e.terminatedAt!=='string'||!Number.isFinite(Date.parse(e.terminatedAt))||
      !exact(t,['protocol','kind','requestId','originalClaims','baseClosure','expectedJournalSha256','cacheState'])||t.protocol!==1||t.kind!=='cloud-update-claim-termination-development'||t.requestId!==original.id||!sha(t.expectedJournalSha256)||t.cacheState!=='revalidation-required'||
      !exact(c,['activeProjectId','activeLocalId'])||!uuid(c.activeProjectId)||typeof c.activeLocalId!=='string'||!c.activeLocalId.trim()||original.state!=='resolved'||!isReserved(original)||!original.closureIntent||Object.hasOwn(original,'activeProjectId')||Object.hasOwn(original,'activeLocalId'))throw fail('CLOUD_UPDATE_TERMINATION');
   base.validateClosureRecord(t.baseClosure);
   delete original.claimTermination;Object.assign(original,c);
  }
  return original;
 }
 function pendingHistory(row){
  const original=occupiedHistory(row);delete original.resolution;delete original.closureIntent;original.state='pending';return original;
 }
 function validRow(row){
  if(Object.hasOwn(row||{},'claimTermination')){validRow(occupiedHistory(row));return row;}
  if(row?.state==='resolved'){
   if(!isReserved(row)||!Object.hasOwn(row,'resolution'))throw fail('CLOUD_UPDATE_CORRUPT');
   const original=pendingHistory(row);validRow(original);
   resolutionValue(row.resolution,original);if(Object.hasOwn(row,'closureIntent'))closureValue(row.closureIntent,row);return row;
  }
  const reserved=isReserved(row);
  const keys=['id','protocol','kind','state','createdAt','activeProjectId','activeLocalId',...(reserved?['provenance']:['input','initialHistory','payloadSha256']),...(Object.hasOwn(row||{},'receiptEvidence')?['receiptEvidence']:[]),...(Object.hasOwn(row||{},'sendAttempt')?['sendAttempt']:[]),...(Object.hasOwn(row||{},'resultSnapshot')?['resultSnapshot']:[])];
  if(!exact(row,keys)||row.protocol!==1||(!reserved&&row.kind!=='cloud-update-development')||row.state!=='pending'||typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt)))throw fail('CLOUD_UPDATE_CORRUPT');
  if(reserved){
   const p=provenanceApi.validatePrepared(row.provenance),b=p.binding;
   if(row.id!==b.requestId||row.activeProjectId!==b.projectId||row.activeLocalId!==b.origin.localId)throw fail('CLOUD_UPDATE_CORRUPT');
  }else{
   if(typeof row.payloadSha256!=='string'||!/^[a-f0-9]{64}$/.test(row.payloadSha256))throw fail('CLOUD_UPDATE_CORRUPT');
   inputValue(row.input);historyValue(row.initialHistory,row.input);
   if(row.id!==row.input.requestId||row.activeProjectId!==row.input.projectId||row.activeLocalId!==row.input.localId)throw fail('CLOUD_UPDATE_CORRUPT');
  }
  if(Object.hasOwn(row,'sendAttempt')){
   const a=row.sendAttempt;
   if(!reserved||!exact(a,['protocol','attemptId','requestId','bindingSha256','startedAt'])||a.protocol!==1||!uuid(a.attemptId)||a.requestId!==row.id||a.bindingSha256!==row.provenance.bindingSha256||typeof a.startedAt!=='string'||!Number.isFinite(Date.parse(a.startedAt)))throw fail('CLOUD_UPDATE_CORRUPT');
  }
  if(Object.hasOwn(row,'receiptEvidence')){
   const e=row.receiptEvidence;
   if(!exact(e,['receipt','recordedAt'])||typeof e.recordedAt!=='string'||!Number.isFinite(Date.parse(e.recordedAt)))throw fail('CLOUD_UPDATE_CORRUPT');
   receiptValue(e.receipt,remoteInput(row));
  }
  if(Object.hasOwn(row,'resultSnapshot')){
   const e=row.resultSnapshot;
   if(!exact(e,['snapshot','recordedAt'])||typeof e.recordedAt!=='string'||!Number.isFinite(Date.parse(e.recordedAt)))throw fail('CLOUD_UPDATE_CORRUPT');
   snapshotValue(e.snapshot,row);
  }
  return row;
 }
 // A historical association, never evidence that another database is present
 // or fresh. The integrated binder checks the actual snapshot before and after.
 function snapshotValue(s,row){
  if(!isReserved(row)||!row.sendAttempt||!row.receiptEvidence||!exact(s,['state','cacheState','snapshotId','projectId','observedRevision','snapshotSha256'])||s.state!=='stored-expected-cloud-base'||s.cacheState!=='revalidation-required'||s.snapshotId!==row.id||s.projectId!==row.activeProjectId||s.observedRevision!==row.receiptEvidence.receipt.revision||typeof s.snapshotSha256!=='string'||!/^[a-f0-9]{64}$/.test(s.snapshotSha256))throw fail('CLOUD_UPDATE_RESULT_SNAPSHOT');
 }
 function resolutionValue(value,row){
  if(!exact(value,['protocol','kind','adoption','resolvedAt','cacheState'])||value.protocol!==1||value.kind!=='cloud-update-resolution-development'||value.cacheState!=='revalidation-required'||typeof value.resolvedAt!=='string'||!Number.isFinite(Date.parse(value.resolvedAt))||!isReserved(row)||row.state!=='pending'||!row.resultSnapshot)throw fail('CLOUD_UPDATE_RESOLUTION');
  const adoption=base.validateAdoptionRecord(value.adoption),target=row.resultSnapshot.snapshot;
  if(!same(adoption.reservation,row.provenance.binding.reservation)||adoption.id!==row.id||adoption.projectId!==row.activeProjectId||adoption.selection.snapshotId!==target.snapshotId||adoption.selection.snapshotSha256!==target.snapshotSha256||adoption.selection.observedRevision!==target.observedRevision)throw fail('CLOUD_UPDATE_RESOLUTION');
 }
 function resolvedHistory(row){const value=occupiedHistory(row);delete value.closureIntent;return value;}
 function closureValue(value,row){
  const keys=['protocol','kind','requestId','projectId','localId','adoptionSha256','resolvedSha256','recordedAt','cacheState','closureSha256'];
  if(row.state!=='resolved'||!isReserved(row)||!exact(value,keys)||value.protocol!==1||value.kind!=='cloud-update-closure-intent-development'||value.requestId!==row.id||value.projectId!==row.activeProjectId||value.localId!==row.activeLocalId||value.adoptionSha256!==row.resolution.adoption.adoptionSha256||value.cacheState!=='revalidation-required'||typeof value.recordedAt!=='string'||!Number.isFinite(Date.parse(value.recordedAt))||!['resolvedSha256','closureSha256'].every(k=>typeof value[k]==='string'&&/^[a-f0-9]{64}$/.test(value[k])))throw fail('CLOUD_UPDATE_CLOSURE');
 }
 function canonical(v){
  if(v===null||typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return JSON.stringify(v);
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  if(v&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
  throw fail('CLOUD_UPDATE_CORRUPT');
 }
 function catalog(rows){
  const ids=new Set(),cloud=new Set(),local=new Set();
  for(const row of rows){
   validRow(row);if(ids.has(row.id))throw fail('CLOUD_UPDATE_CORRUPT');ids.add(row.id);
   if(row.claimTermination)continue;
   if(cloud.has(row.activeProjectId)||local.has(row.activeLocalId))throw fail('CLOUD_UPDATE_CORRUPT');cloud.add(row.activeProjectId);local.add(row.activeLocalId);
  }
  for(const row of rows)if(row.provenance?.binding.reservation.draft.cycleStart)cyclePredecessor(row,rows.find(r=>r.id===row.provenance.binding.reservation.draft.cycleStart.previousRequestId));
 }
 function cyclePredecessor(row,previous){
  const b=row.provenance?.binding,c=b?.reservation.draft.cycleStart,p=previous?.provenance?.binding;
  if(!c||!previous?.claimTermination||previous.id!==c.previousRequestId||!p||b.projectId!==p.projectId||!same(b.origin,p.origin)||!same(b.initialHistory,p.initialHistory)||c.previousDraftId!==p.reservation.draftId||c.previousCommandId!==p.reservation.draft.id||c.previousDraftSha256!==p.reservation.draftSha256||c.firstGeneration!==p.reservation.draft.generation+1||b.reservation.draft.baseSelection.previousSelectionId!==previous.resolution.adoption.selection.id||b.reservation.draft.baseSelection.generation!==previous.resolution.adoption.selection.generation+1||b.reservation.payload.expectedRevision<previous.resolution.adoption.selection.observedRevision)throw fail('CLOUD_UPDATE_NEXT_CYCLE_REQUIRED');
 }
 function nextCycleBlocked(rows,projectId,localId){
  return rows.some(r=>r.claimTermination&&(r.claimTermination.termination.originalClaims.activeProjectId===projectId||r.claimTermination.termination.originalClaims.activeLocalId===localId));
 }
 function create({indexedDB=globalThis.indexedDB,dbName,enableDevelopment=false,subtle=globalThis.crypto?.subtle}={}){
  // Explicit namespace is required: never open the project's or initial
  // pending database, or a production-default database, by accident.
  if(enableDevelopment!==true)throw fail('CLOUD_UPDATE_DISABLED');
  if(!indexedDB||typeof indexedDB.open!=='function'||typeof dbName!=='string'||!/^cloud-update-dev-[A-Za-z0-9_-]+$/.test(dbName))throw fail('CLOUD_UPDATE_INPUT');
  const active=signal=>{if(signal?.aborted)throw fail('CLOUD_UPDATE_CANCELLED');};
  async function verify(row,signal){
   validRow(row);active(signal);
   const occupied=occupiedHistory(row);
   if(isReserved(row))await provenanceApi.verifyPrepared(row.provenance,{subtle,signal});
   else if(await preflight.pendingDigest(row.input,{subtle,signal})!==row.payloadSha256||await preflight.pendingDigest(row.initialHistory.input,{subtle,signal})!==row.initialHistory.resolution.authority.payloadSha256)throw fail('CLOUD_UPDATE_DIGEST');
   if(row.resultSnapshot)await verifySnapshot(row.resultSnapshot.snapshot,occupied,signal);
   if(row.state==='resolved')await verifyResolution(row.resolution,pendingHistory(row),signal);
   if(row.closureIntent)await verifyClosure(row.closureIntent,occupied,signal);
   if(row.claimTermination){
    const expected=await terminationEvidence(occupied,row.claimTermination.termination.baseClosure,signal);
    if(!same(expected.termination,row.claimTermination.termination)||expected.terminationSha256!==row.claimTermination.terminationSha256)throw fail('CLOUD_UPDATE_TERMINATION_DIGEST');
    const unsigned=structuredClone(row.claimTermination);delete unsigned.recordSha256;
    if(await digest(unsigned,'cloud-update-claim-termination-record-v1',signal)!==row.claimTermination.recordSha256)throw fail('CLOUD_UPDATE_TERMINATION_DIGEST');
   }
   const cycle=row.provenance?.binding.reservation.draft.cycleStart;
   if(cycle){
    const previous=await operation('readonly',rows=>rows.find(r=>r.id===cycle.previousRequestId)||null,signal);
    cyclePredecessor(row,previous);await verify(previous,signal);
    if(await digest(previous,'cloud-base-terminal-journal-v1',signal)!==cycle.terminalJournalSha256)throw fail('CLOUD_UPDATE_NEXT_CYCLE_REQUIRED');
   }
   active(signal);return row;
  }
  async function verifySnapshot(snapshot,row,signal){
   snapshotValue(snapshot,row);active(signal);
   const p=remoteInput(row),r=row.receiptEvidence.receipt;
   const expected={protocol:1,id:p.projectId,revision:r.revision,display_name:p.displayName,document:p.document,asset_paths:p.assetPaths,updated_at:r.updated_at};
   if(!subtle||typeof subtle.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
   const raw=await subtle.digest('SHA-256',new TextEncoder().encode('cloud-base-snapshot-v1\n'+canonical(expected)));active(signal);
   const digest=Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
   if(snapshot.snapshotSha256!==digest)throw fail('CLOUD_UPDATE_RESULT_DIGEST');
  }
  async function verifyResolution(value,row,signal){
   resolutionValue(value,row);active(signal);
   const b=row.provenance.binding,d=b.reservation.draft,s=d.baseSelection,a=value.adoption;
   const proposal={protocol:1,kind:'cloud-result-adoption-proposal-development',origin:b.origin,
    source:{selectionId:s.id,selectionGeneration:s.generation,draftId:d.draftId,draftGeneration:d.generation,ownerId:d.ownerId},
    target:row.resultSnapshot.snapshot,expectedJournal:row};
   async function digest(value,domain){
    if(typeof subtle?.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
    const raw=await subtle.digest('SHA-256',new TextEncoder().encode(domain+'\n'+canonical(value)));active(signal);
    return Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
   }
   const unsigned=structuredClone(a);delete unsigned.adoptionSha256;
   if(await digest(proposal,'cloud-result-adoption-proposal-v1')!==a.proposalSha256||await digest(unsigned,'cloud-result-adoption-v1')!==a.adoptionSha256||await digest(s,'cloud-base-selection-v1')!==a.selection.previousSelectionSha256)throw fail('CLOUD_UPDATE_RESOLUTION_DIGEST');
  }
  async function digest(value,domain,signal){
   if(typeof subtle?.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
   const raw=await subtle.digest('SHA-256',new TextEncoder().encode(domain+'\n'+canonical(value)));active(signal);
   return Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
  }
  async function verifyClosure(value,row,signal){
   closureValue(value,row);const unsigned=structuredClone(value);delete unsigned.closureSha256;
   if(await digest(resolvedHistory(row),'cloud-update-resolved-history-v1',signal)!==value.resolvedSha256||await digest(unsigned,'cloud-update-closure-intent-v1',signal)!==value.closureSha256)throw fail('CLOUD_UPDATE_CLOSURE_DIGEST');
  }
  // Pure evidence preparation. No release; the eventual CAS must recheck the
  // actual Base and current journal and retain original claim identities.
  async function prepareClaimTermination({expectedRow,closure,signal}={}){
   const expected=structuredClone(expectedRow),value=base.validateClosureRecord(closure);
   await verify(expected,signal);
   const prepared=await terminationEvidence(expected,value,signal);
   const current=await read(expected.id,{signal});active(signal);
   if(!same(current,expected))throw fail('CLOUD_UPDATE_STALE');
   return prepared;
  }
  async function terminationEvidence(expected,value,signal){
   if(expected.state!=='resolved'||!expected.closureIntent||expected.claimTermination)throw fail('CLOUD_UPDATE_CLOSURE_REQUIRED');
   const b=expected.provenance.binding;
   const proposal={protocol:1,kind:'cloud-base-closure-proposal-development',requestId:b.requestId,projectId:b.projectId,origin:structuredClone(b.origin),expectedJournal:expected,expectedAdoption:expected.resolution.adoption};
   const unsigned=structuredClone(value);delete unsigned.closureSha256;
   if(value.id!==expected.id||value.projectId!==expected.activeProjectId||value.adoptionSha256!==expected.resolution.adoption.adoptionSha256||value.closureIntentSha256!==expected.closureIntent.closureSha256||await digest(proposal,'cloud-base-closure-proposal-v1',signal)!==value.proposalSha256||await digest(unsigned,'cloud-base-result-closure-v1',signal)!==value.closureSha256)throw fail('CLOUD_UPDATE_BASE_CLOSURE');
   const termination={protocol:1,kind:'cloud-update-claim-termination-development',requestId:expected.id,originalClaims:{activeProjectId:expected.activeProjectId,activeLocalId:expected.activeLocalId},baseClosure:value,expectedJournalSha256:await digest(expected,'cloud-update-occupied-history-v1',signal),cacheState:'revalidation-required'};
   const terminationSha256=await digest(termination,'cloud-update-claim-termination-v1',signal);
   return {state:'prepared-update-claim-termination',cacheState:'revalidation-required',termination,terminationSha256};
  }
  function open(){return new Promise((resolve,reject)=>{
   const r=indexedDB.open(dbName,8);let blocked=false;
   r.onblocked=()=>{blocked=true;reject(fail('CLOUD_UPDATE_BLOCKED'));};
   r.onupgradeneeded=event=>{if(blocked){r.transaction.abort();return;}if(event.oldVersion<1)r.result.createObjectStore('requests',{keyPath:'id'});};
   r.onerror=()=>reject(r.error||fail('CLOUD_UPDATE_OPEN'));
   r.onsuccess=()=>{if(blocked){r.result.close();return;}r.result.onversionchange=()=>r.result.close();resolve(r.result);};
  });}
  async function operation(mode,fn,signal){
   active(signal);const db=await open();
   try{active(signal);return await new Promise((resolve,reject)=>{
    const tx=db.transaction('requests',mode),store=tx.objectStore('requests');let result,error;
    tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(error||tx.error||fail('CLOUD_UPDATE_ABORT'));tx.onerror=()=>{};
    const r=store.getAll();r.onsuccess=()=>{try{active(signal);catalog(r.result);result=fn(r.result,store);}catch(e){error=e;tx.abort();}};
   });}finally{db.close();}
  }
  async function claim({input,initialHistory,signal}={}){
   const frozen=inputValue(structuredClone(input)),history=historyValue(structuredClone(initialHistory),frozen);active(signal);
   const row={id:frozen.requestId,protocol:1,kind:'cloud-update-development',state:'pending',createdAt:new Date().toISOString(),input:frozen,initialHistory:history,payloadSha256:await preflight.pendingDigest(frozen,{subtle,signal}),activeProjectId:frozen.projectId,activeLocalId:frozen.localId};
   await verify(row,signal);
   return operation('readwrite',(rows,store)=>{
    if(rows.some(r=>r.id===row.id||r.activeProjectId===row.activeProjectId||r.activeLocalId===row.activeLocalId))throw fail('CLOUD_UPDATE_BUSY');
    if(nextCycleBlocked(rows,row.activeProjectId,row.activeLocalId))throw fail('CLOUD_UPDATE_NEXT_CYCLE_REQUIRED');
    store.add(row);return row;
   },signal);
  }
  // Historical provenance only. This durable claim grants no fresh authority,
  // current-base validity or permission to send. Other databases are not in
  // this transaction, and a lost response never releases the original claim.
  async function claimReserved({provenance,signal,beforeCommit}={}){
   if(beforeCommit!==undefined&&typeof beforeCommit!=='function')throw fail('CLOUD_UPDATE_INPUT');
   const frozen=provenanceApi.validatePrepared(provenance);active(signal);
   await provenanceApi.verifyPrepared(frozen,{subtle,signal});active(signal);
   const b=frozen.binding;
   const row={id:b.requestId,protocol:1,kind:'cloud-reserved-update-development',state:'pending',createdAt:new Date().toISOString(),provenance:frozen,activeProjectId:b.projectId,activeLocalId:b.origin.localId};
   validRow(row);
   const cycle=b.reservation.draft.cycleStart;
   let previous=null;
   if(cycle){previous=await read(cycle.previousRequestId,{signal});cyclePredecessor(row,previous);if(await digest(previous,'cloud-base-terminal-journal-v1',signal)!==cycle.terminalJournalSha256)throw fail('CLOUD_UPDATE_NEXT_CYCLE_REQUIRED');}
   if(beforeCommit)await beforeCommit();active(signal);
   const recorded=await operation('readwrite',(rows,store)=>{
    const current=rows.find(r=>r.id===row.id);
    if(current){
     if(!isReserved(current)||!same(current.provenance,frozen))throw fail('CLOUD_UPDATE_STALE');
     return current;
    }
    if(rows.some(r=>r.activeProjectId===row.activeProjectId||r.activeLocalId===row.activeLocalId))throw fail('CLOUD_UPDATE_BUSY');
    if(cycle){
     const related=rows.filter(r=>r.claimTermination&&(r.claimTermination.termination.originalClaims.activeProjectId===row.activeProjectId||r.claimTermination.termination.originalClaims.activeLocalId===row.activeLocalId)).sort((a,b)=>a.provenance.binding.reservation.draft.generation-b.provenance.binding.reservation.draft.generation);
     if(!same(related.at(-1),previous)||!same(rows.find(r=>r.id===previous.id),previous))throw fail('CLOUD_UPDATE_NEXT_CYCLE_REQUIRED');
    }else if(nextCycleBlocked(rows,row.activeProjectId,row.activeLocalId))throw fail('CLOUD_UPDATE_NEXT_CYCLE_REQUIRED');
    store.add(row);return row;
   },signal);
   // Verify the returned durable evidence even on an exact historical retry.
   // Cancellation/digest failure after commit leaves the row for read/retry.
   return verify(recorded,signal);
  }
  async function read(requestId,{signal}={}){
   if(!uuid(requestId))throw fail('CLOUD_UPDATE_INPUT');
   const row=await operation('readonly',rows=>rows.find(r=>r.id===requestId)||null,signal);
   return row?verify(row,signal):null;
  }
  // One-way attempt record only, not a send capability. A future integrated
  // sender must freshly verify sources/base and use server CAS. Once recorded,
  // neither the same attempt nor a replacement may retry this operation: even
  // a response lost before network dispatch is ambiguous and recovery-only.
  async function recordSendAttempt({expectedRow,attemptId,signal}={}){
   const expected=structuredClone(expectedRow);
   validRow(expected);
   if(expected.state!=='pending')throw fail('CLOUD_UPDATE_RESOLVED');
   if(!isReserved(expected)||!uuid(attemptId))throw fail('CLOUD_UPDATE_INPUT');
   await verify(expected,signal);
   const recorded=await operation('readwrite',(rows,store)=>{
    const current=rows.find(r=>r.id===expected.id);
    if(!current)throw fail('CLOUD_UPDATE_STALE');
    if(current.state!=='pending')throw fail('CLOUD_UPDATE_RESOLVED');
    if(current.receiptEvidence||current.sendAttempt)throw fail('CLOUD_UPDATE_RECOVERY_REQUIRED');
    if(!same(current,expected))throw fail('CLOUD_UPDATE_STALE');
    const next={...current,sendAttempt:{protocol:1,attemptId,requestId:current.id,bindingSha256:current.provenance.bindingSha256,startedAt:new Date().toISOString()}};
    validRow(next);store.put(next);return next;
   },signal);
   // Postcommit cancellation or verification failure retains the attempt.
   await verify(recorded,signal);
   return {state:'recorded-update-send-attempt',cacheState:'revalidation-required',row:recorded};
  }
  // This low-level CAS records an observation, not fresh remote integrity,
  // cache adoption, or permission to send. The active claim remains pending.
  async function retainReceipt({expectedRow,receipt,signal}={}){
   const expected=structuredClone(expectedRow),received=structuredClone(receipt);
   validRow(expected);if(expected.state!=='pending')throw fail('CLOUD_UPDATE_RESOLVED');receiptValue(received,remoteInput(expected));await verify(expected,signal);
   const recorded=await operation('readwrite',(rows,store)=>{
    const current=rows.find(r=>r.id===expected.id);
    if(!current)throw fail('CLOUD_UPDATE_STALE');
    if(current.state!=='pending')throw fail('CLOUD_UPDATE_RESOLVED');
    if(current.receiptEvidence){
     const original=structuredClone(current);delete original.receiptEvidence;
     if((same(current,expected)||same(original,expected))&&same(current.receiptEvidence.receipt,received))return current;
     throw fail('CLOUD_UPDATE_STALE');
    }
    if(!same(current,expected))throw fail('CLOUD_UPDATE_STALE');
    const next={...current,receiptEvidence:{receipt:received,recordedAt:new Date().toISOString()}};
    validRow(next);store.put(next);return next;
   },signal);
   // The observation remains durable if cancellation or verification makes
   // the response ambiguous after commit; recovery uses the same request.
   return verify(recorded,signal);
  }
  // Low-level evidence CAS; it cannot inspect the Base DB or remote. Exact
  // retry recovers only this association and preserves the first timestamp.
  async function recordResultSnapshot({expectedRow,snapshot,signal}={}){
   const expected=structuredClone(expectedRow),value=structuredClone(snapshot);
   await verify(expected,signal);if(expected.state!=='pending')throw fail('CLOUD_UPDATE_RESOLVED');await verifySnapshot(value,expected,signal);
   const recorded=await operation('readwrite',(rows,store)=>{
    const current=rows.find(r=>r.id===expected.id);
    if(!current)throw fail('CLOUD_UPDATE_STALE');
    if(current.state!=='pending')throw fail('CLOUD_UPDATE_RESOLVED');
    if(current.resultSnapshot){
     const original=structuredClone(current);delete original.resultSnapshot;
     if((same(current,expected)||same(original,expected))&&same(current.resultSnapshot.snapshot,value))return current;
     throw fail('CLOUD_UPDATE_STALE');
    }
    if(!same(current,expected))throw fail('CLOUD_UPDATE_STALE');
    const next={...current,resultSnapshot:{snapshot:value,recordedAt:new Date().toISOString()}};
    validRow(next);store.put(next);return next;
   },signal);
   return verify(recorded,signal);
  }
  // Historical completion only: claims remain occupied. The caller must verify
  // the actual Base/authority/remote afresh; this CAS proves journal coherence.
  async function resolveResultAdoption({expectedRow,adoption,signal,beforeCommit}={}){
   const expected=structuredClone(expectedRow),value=base.validateAdoptionRecord(adoption);
   await verify(expected,signal);
   if(expected.state!=='pending')throw fail('CLOUD_UPDATE_RESOLVED');
   const resolution={protocol:1,kind:'cloud-update-resolution-development',adoption:value,resolvedAt:new Date().toISOString(),cacheState:'revalidation-required'};
   await verifyResolution(resolution,expected,signal);
   if(beforeCommit!==undefined){if(typeof beforeCommit!=='function')throw fail('CLOUD_UPDATE_INPUT');await beforeCommit();active(signal);}
   const recorded=await operation('readwrite',(rows,store)=>{
    const current=rows.find(r=>r.id===expected.id);
    if(!current)throw fail('CLOUD_UPDATE_STALE');
    if(current.state==='resolved'){
     if(same(pendingHistory(current),expected)&&same(current.resolution.adoption,value))return current;
     throw fail('CLOUD_UPDATE_STALE');
    }
    if(!same(current,expected))throw fail('CLOUD_UPDATE_STALE');
    const next={...current,state:'resolved',resolution};validRow(next);store.put(next);return next;
   },signal);
   return verify(recorded,signal);
  }
  // Durable intent for later cross-DB closure, not a release or fresh capability.
  // The original resolved envelope and both active claims remain unchanged.
  async function recordClosureIntent({expectedRow,signal,beforeCommit}={}){
   const expected=structuredClone(expectedRow);await verify(expected,signal);
   if(expected.state!=='resolved'||expected.closureIntent)throw fail('CLOUD_UPDATE_CLOSURE_REQUIRED');
   const value={protocol:1,kind:'cloud-update-closure-intent-development',requestId:expected.id,projectId:expected.activeProjectId,localId:expected.activeLocalId,adoptionSha256:expected.resolution.adoption.adoptionSha256,resolvedSha256:await digest(expected,'cloud-update-resolved-history-v1',signal),recordedAt:new Date().toISOString(),cacheState:'revalidation-required'};
   value.closureSha256=await digest(value,'cloud-update-closure-intent-v1',signal);
   if(beforeCommit!==undefined){if(typeof beforeCommit!=='function')throw fail('CLOUD_UPDATE_INPUT');await beforeCommit();active(signal);}
   const recorded=await operation('readwrite',(rows,store)=>{
    const current=rows.find(r=>r.id===expected.id);
    if(!current||!same(resolvedHistory(current),expected))throw fail('CLOUD_UPDATE_STALE');
    if(current.closureIntent)return current;
    const next={...current,closureIntent:value};validRow(next);store.put(next);return next;
   },signal);
   return verify(recorded,signal);
  }
  // The CAS proves only journal coherence. The integrated orchestrator supplies
  // fresh Base/authority checks and a post-hash guard. No next cycle is granted.
  async function terminateClaim({expectedRow,closure,signal,beforeCommit}={}){
   const expected=structuredClone(expectedRow),value=base.validateClosureRecord(closure);
   await verify(expected,signal);
   const prepared=await terminationEvidence(expected,value,signal);
   const claimTermination={termination:prepared.termination,terminationSha256:prepared.terminationSha256,terminatedAt:new Date().toISOString()};
   claimTermination.recordSha256=await digest(claimTermination,'cloud-update-claim-termination-record-v1',signal);
   if(beforeCommit!==undefined){if(typeof beforeCommit!=='function')throw fail('CLOUD_UPDATE_INPUT');await beforeCommit();active(signal);}
   const recorded=await operation('readwrite',(rows,store)=>{
    const current=rows.find(r=>r.id===expected.id);
    if(!current||!same(occupiedHistory(current),expected))throw fail('CLOUD_UPDATE_STALE');
    if(current.claimTermination){
     if(!same(current.claimTermination.termination,prepared.termination)||current.claimTermination.terminationSha256!==prepared.terminationSha256)throw fail('CLOUD_UPDATE_STALE');
     return current;
    }
    const next={...current,claimTermination};delete next.activeProjectId;delete next.activeLocalId;
    validRow(next);store.put(next);return next;
   },signal);
   // Ambiguous postcommit failure preserves the terminal history and never
   // reopens the old claim or deletes originals in another database.
   return verify(recorded,signal);
  }
  return {claim,claimReserved,read,retainReceipt,recordSendAttempt,recordResultSnapshot,resolveResultAdoption,recordClosureIntent,prepareClaimTermination,terminateClaim};
 }
 return {create};
});
