/* Development-only cross-database binding. No send, adoption or release. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-update-provenance.js'):root.CloudUpdateProvenance);
 if(node)module.exports=api;else root.CloudUpdateBinding=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(provenance){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 function same(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  if(Array.isArray(a)&&a.length!==b.length)return false;
  const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
  return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&same(a[k],b[k]));
 }
 async function bindReserved({enableDevelopment=false,expectedProvenance,initialJournal,storage,baseStore,updateJournal,subtle,signal}={}){
  if(enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  if(typeof initialJournal?.read!=='function'||typeof storage?.readCloudAuthority!=='function'||typeof baseStore?.readSaveReservation!=='function'||typeof updateJournal?.claimReserved!=='function'||typeof updateJournal?.read!=='function')throw fail('CLOUD_BINDING_INPUT');
  // Freeze caller expectations before the first await; never adopt a changed request.
  const expected=provenance.validatePrepared(expectedProvenance),b=expected.binding;
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  active();await provenance.verifyPrepared(expected,{subtle,signal});active();
  let durable=null;
  async function authority(){
   active();const value=structuredClone(await storage.readCloudAuthority(b.origin.localId));active();
   if(!value||!value.baseline||!same(value.authority,b.initialHistory.resolution.authority))throw fail('CLOUD_BINDING_AUTHORITY_CHANGED');
   if(durable&&!same(value,durable))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
   durable=value;
  }
  async function history(){
   active();const row=structuredClone(await initialJournal.read(b.projectId));active();
   if(!same(row,b.initialHistory))throw fail('CLOUD_BINDING_HISTORY_CHANGED');
   return row;
  }
  async function sources(){
   await authority();const row=await history();
   // Trusted Base instance rereads original bytes and scientific round-trips.
   const prepared=await provenance.prepare({enableDevelopment:true,baseStore,projectId:b.projectId,initialHistory:row,subtle,signal});active();
   if(!same(prepared,expected))throw fail('CLOUD_BINDING_RESERVATION_CHANGED');
   await history();await authority();
  }
  await sources();active();
  // Separate databases cannot commit atomically. An ambiguous result keeps both
  // reservation and journal claim; retry only the same expected proof/request.
  const recorded=structuredClone(await updateJournal.claimReserved({provenance:expected,signal}));active();
  if(!recorded||recorded.kind!=='cloud-reserved-update-development'||!same(recorded.provenance,expected))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  await sources();
  const after=structuredClone(await updateJournal.read(b.requestId,{signal}));active();
  if(!same(after,recorded))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  await history();await authority();active();
  return {state:'recorded-reserved-update-binding',cacheState:'revalidation-required',row:after};
 }
 return {bindReserved};
});
