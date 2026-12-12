/* Development-only historical provenance. No claim, send, adoption or release. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-pending-journal.js'):root.CloudPendingJournal,node?require('./cloud-save-preflight.js'):root.CloudSavePreflight,node?require('./cloud-base-store.js'):root.CloudBaseStore);
 if(node)module.exports=api;else root.CloudUpdateProvenance=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(initial,preflight,base){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 function canonical(v){
  if(v===null||typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return JSON.stringify(v);
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  if(v&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
  throw fail('CLOUD_UPDATE_PROVENANCE_INPUT');
 }
 const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
 const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 function identities(history,reservation){
  const authority=history.resolution.authority,draft=reservation.draft;
  return {
   origin:{localId:authority.localId,initialRequestId:authority.requestId,frozenStorageRevision:authority.localStorageRevision},
   workingCopy:{draftId:draft.draftId,ownerId:draft.ownerId,commandId:draft.id,generation:draft.generation,selectionId:draft.baseSelection.id,snapshotId:draft.baseSelection.snapshotId,cloudRevision:reservation.payload.expectedRevision}
  };
 }
 function validatePrepared(value){
  const p=structuredClone(value);
  if(!exact(p,['state','cacheState','binding','bindingSha256'])||p.state!=='prepared-historical-update-provenance'||p.cacheState!=='revalidation-required'||!hash(p.bindingSha256))throw fail('CLOUD_UPDATE_PROVENANCE_INPUT');
  const b=p.binding;
  if(!exact(b,['protocol','kind','projectId','requestId','origin','workingCopy','initialHistory','reservation','cacheState'])||b.protocol!==1||b.kind!=='cloud-update-provenance-development'||b.cacheState!=='revalidation-required')throw fail('CLOUD_UPDATE_PROVENANCE_INPUT');
  const h=initial.validateResolvedRow(b.initialHistory),r=base.validateReservationRecord(b.reservation),scope=identities(h,r);
  if(b.projectId!==h.projectId||b.projectId!==r.projectId||b.requestId!==r.id||b.requestId===h.input.requestId||r.payload.expectedRevision<h.resolution.observedRevision||canonical(b.origin)!==canonical(scope.origin)||canonical(b.workingCopy)!==canonical(scope.workingCopy))throw fail('CLOUD_UPDATE_PROVENANCE_SCOPE');
  return p;
 }
 async function digest(value,domain,subtle,signal){
  if(signal?.aborted)throw fail('CLOUD_UPDATE_PROVENANCE_CANCELLED');
  if(!subtle||typeof subtle.digest!=='function')throw fail('CLOUD_UPDATE_PROVENANCE_INPUT');
  const raw=await subtle.digest('SHA-256',new TextEncoder().encode(domain+'\n'+canonical(value)));
  if(signal?.aborted)throw fail('CLOUD_UPDATE_PROVENANCE_CANCELLED');
  return Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
 }
 async function verifyPrepared(value,{subtle=globalThis.crypto?.subtle,signal}={}){
  const p=validatePrepared(value),b=p.binding,r=b.reservation,d=r.draft;
  if(await preflight.pendingDigest(b.initialHistory.input,{subtle,signal})!==b.initialHistory.resolution.authority.payloadSha256||
   await digest(d.document,'cloud-working-document-v1',subtle,signal)!==d.documentSha256||
   await digest(d,'cloud-working-draft-v1',subtle,signal)!==r.draftSha256||
   await digest(r.payload,'cloud-save-reservation-payload-v1',subtle,signal)!==r.payloadSha256||
   await digest(b,'cloud-update-provenance-v1',subtle,signal)!==p.bindingSha256)throw fail('CLOUD_UPDATE_PROVENANCE_DIGEST');
  return p;
 }
 async function prepare({enableDevelopment=false,baseStore,projectId,initialHistory,subtle=globalThis.crypto?.subtle,signal}={}){
  if(enableDevelopment!==true)throw fail('CLOUD_UPDATE_PROVENANCE_DISABLED');
  if(!baseStore||typeof baseStore.readSaveReservation!=='function'||!subtle||typeof subtle.digest!=='function')throw fail('CLOUD_UPDATE_PROVENANCE_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_UPDATE_PROVENANCE_CANCELLED');};
  // Capture caller evidence before any asynchronous verification.
  const history=initial.validateResolvedRow(initialHistory),authority=history.resolution.authority;
  if(history.projectId!==projectId)throw fail('CLOUD_UPDATE_PROVENANCE_SCOPE');
  active();
  if(await preflight.pendingDigest(history.input,{subtle,signal})!==authority.payloadSha256)throw fail('CLOUD_UPDATE_PROVENANCE_DIGEST');
  const first=await baseStore.readSaveReservation(projectId,{signal});active();
  if(!first||first.state!=='reserved-draft-save'||first.cacheState!=='revalidation-required')throw fail('CLOUD_UPDATE_PROVENANCE_MISSING');
  // baseStore is the trusted CloudBaseStore instance: its read verifies strict
  // rows, digests, all original bytes and both scientific round-trips.
  const reservation=structuredClone(first.reservation),payload=reservation.payload,draft=reservation.draft;
  if(reservation.projectId!==projectId||payload.projectId!==projectId||reservation.id!==payload.requestId||payload.requestId===history.input.requestId||payload.expectedRevision<history.resolution.observedRevision||draft.baseSelection.projectId!==projectId||draft.baseSelection.observedRevision!==payload.expectedRevision)throw fail('CLOUD_UPDATE_PROVENANCE_SCOPE');
  const binding={protocol:1,kind:'cloud-update-provenance-development',projectId,requestId:reservation.id,
   origin:{localId:authority.localId,initialRequestId:authority.requestId,frozenStorageRevision:authority.localStorageRevision},
   workingCopy:{draftId:draft.draftId,ownerId:draft.ownerId,commandId:draft.id,generation:draft.generation,selectionId:draft.baseSelection.id,snapshotId:draft.baseSelection.snapshotId,cloudRevision:payload.expectedRevision},
   initialHistory:history,reservation,cacheState:'revalidation-required'};
  const raw=await subtle.digest('SHA-256',new TextEncoder().encode('cloud-update-provenance-v1\n'+canonical(binding)));active();
  const bindingSha256=Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
  const after=await baseStore.readSaveReservation(projectId,{signal});active();
  if(!after||after.state!=='reserved-draft-save'||after.cacheState!=='revalidation-required'||canonical(after.reservation)!==canonical(reservation))throw fail('CLOUD_UPDATE_PROVENANCE_CHANGED');
  // This is detached historical evidence, not an eight-field journal input.
  // In particular no draft generation is synthesized as a storage revision.
  return verifyPrepared({state:'prepared-historical-update-provenance',cacheState:'revalidation-required',binding,bindingSha256},{subtle,signal});
 }
 return {prepare,validatePrepared,verifyPrepared};
});
