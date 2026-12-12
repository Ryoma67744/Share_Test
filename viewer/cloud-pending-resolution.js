/* Development-only completion of a verified initial request. Resolution is
 * immutable history, not cache freshness, local edit or new-save permission. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-authority.js'):root.CloudAuthority,
  node?require('./cloud-save-preflight.js'):root.CloudSavePreflight,
  node?require('./cloud-pending-journal.js'):root.CloudPendingJournal);
 if(node)module.exports=api;else root.CloudPendingResolution=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(authorityGate,preflight,journalSchema){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 function same(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  if(Array.isArray(a))return a.length===b.length&&a.every((v,i)=>same(v,b[i]));
  const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
  return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&same(a[k],b[k]));
 }
 async function resolveVerifiedPending(args={}){
  const {enableDevelopment=false,journal,storage,projectId,signal,subtle}=args;
  if(enableDevelopment!==true||typeof journal?.resolveVerifiedAuthority!=='function')throw fail('CLOUD_RESOLUTION_DISABLED');
  if(!uuid(projectId)||typeof journal?.read!=='function'||typeof storage?.readCloudAuthority!=='function')throw fail('CLOUD_RESOLUTION_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_RESOLUTION_CANCELLED');};
  active();const initial=await journal.read(projectId);active();
  if(!initial)return {state:'no-local-record'};
  const row=structuredClone(initial);
  if(!row.input||row.projectId!==projectId||!['pending','resolved'].includes(row.state)||typeof row.input.localId!=='string'||!row.input.localId)throw fail('CLOUD_RESOLUTION_INPUT');
  const localId=row.input.localId;
  let durable=null;
  async function stableAuthority(){
   active();const current=await storage.readCloudAuthority(localId);active();
   if(!current)throw fail('CLOUD_RESOLUTION_NOT_VERIFIED');
   if(durable){
    if(!same(current.authority,durable.authority))throw fail('CLOUD_RESOLUTION_AUTHORITY_CHANGED');
    if(!same(current.baseline,durable.baseline))throw fail('CLOUD_RESOLUTION_LOCAL_CHANGED');
   }else durable=structuredClone(current);
   return current;
  }
  async function stableJournal(expected){
   active();const current=await journal.read(projectId);active();
   if(!same(current,expected))throw fail('CLOUD_RESOLUTION_JOURNAL_CHANGED');
  }
  async function checkedHistory(value,expectedPending){
   const validated=journalSchema.validateResolvedRow(value);
   if(validated.projectId!==projectId||validated.input.localId!==localId)throw fail('CLOUD_RESOLUTION_HISTORY');
   if(expectedPending){
    const {resolution,state,...original}=validated;
    if(!same({...original,state:'pending'},expectedPending))throw fail('CLOUD_RESOLUTION_HISTORY');
   }
   const digest=await preflight.pendingDigest(validated.input,{subtle,signal});active();
   if(validated.resolution.authority.payloadSha256!==digest)throw fail('CLOUD_RESOLUTION_HISTORY');
   await stableAuthority();
   if(!same(validated.resolution.authority,durable.authority))throw fail('CLOUD_RESOLUTION_AUTHORITY_CHANGED');
   return validated;
  }
  function result(history,alreadyResolved){
   // The immutable resolution records what was observed previously. Even a
   // successful call cannot authorize use of the cache or another save.
   return {state:'cloud-authority-resolved',resolution:structuredClone(history.resolution),cacheState:'revalidation-required',alreadyResolved};
  }
  if(row.state==='resolved'){
   // A retry reads historical completion only. Do not reconstruct a pending
   // row to bypass Stage 2X, send a request, or require superseded originals.
   const history=await checkedHistory(row);
   await stableJournal(history);await stableAuthority();await stableJournal(history);
   return result(history,true);
  }
  await stableAuthority();
  const verified=await authorityGate.verifyRecordedAuthority(args);active();
  if(verified.state!=='cloud-authority-recorded-pending'||!same(verified.authority,durable.authority))throw fail('CLOUD_RESOLUTION_NOT_VERIFIED');
  await stableJournal(row);await stableAuthority();await stableJournal(row);active();
  // Project DB and journal DB cannot share a transaction. The exact journal
  // CAS is followed by observations in both databases. Failure after commit
  // retains history/fence/authority; never roll back to a writable local master.
  const resolved=await journal.resolveVerifiedAuthority({expectedRow:structuredClone(row),authority:structuredClone(durable.authority),observedRevision:verified.observedRevision,cacheState:verified.cacheState});
  active();const history=await checkedHistory(resolved,row);
  await stableJournal(history);await stableAuthority();await stableJournal(history);
  return result(history,false);
 }
 return {resolveVerifiedPending};
});
