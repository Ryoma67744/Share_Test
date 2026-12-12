/* Development-only save/recovery coordinator for an already reserved request.
 * It does not create drafts, reservations, identities or UI write authority. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-update-binding.js'):root.CloudUpdateBinding,node?require('./cloud-update-provenance.js'):root.CloudUpdateProvenance);
 if(node)module.exports=api;else root.CloudUpdateWorkflow=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(binding,provenance){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 function same(a,b){
  if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&same(a[k],b[k]));
 }
 async function runReservedUpdate(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_WORKFLOW_DISABLED');
  const mode=args.mode===undefined?'recover':args.mode;
  if(!['send','recover'].includes(mode)||typeof args.updateJournal?.read!=='function')throw fail('CLOUD_WORKFLOW_INPUT');
  // Freeze all scalar options and the complete proof before the first await.
  // Existing orchestrators continue to verify actual stores/authority/remote.
  const expected=provenance.validatePrepared(args.expectedProvenance),requestId=expected.binding.requestId;
  const frozen={...args,expectedProvenance:expected},signal=frozen.signal;
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_WORKFLOW_CANCELLED');};
  active();await provenance.verifyPrepared(expected,{subtle:frozen.subtle,signal});active();
  function rowMatches(row){
   if(!row||row.id!==requestId||row.kind!=='cloud-reserved-update-development'||!['pending','resolved'].includes(row.state)||!same(row.provenance,expected))throw fail('CLOUD_WORKFLOW_REQUEST_CHANGED');
   return row;
  }
  async function invoke(name){active();const value=await binding[name](frozen);active();return value;}
  async function complete(){
   // This handles Base termination committed / response lost, and historical
   // requests after a newer cycle. It never revives a claim or sends a save.
   await invoke('terminateReservedReservation');
   const completed=await invoke('recoverCompletedRequest');
   if(completed.state!=='recovered-completed-update-history'||completed.cacheState!=='revalidation-required')throw fail('CLOUD_WORKFLOW_RESULT');
   rowMatches(completed.row);
   return {state:'completed-reserved-update-workflow',cacheState:'revalidation-required',requestId,row:completed.row,history:completed.history};
  }
  let row=await frozen.updateJournal.read(requestId,{signal});active();
  if(row){rowMatches(row);if(row.claimTermination)return complete();}
  const bound=await invoke('bindReserved');row=rowMatches(bound.row);
  if(row.claimTermination)return complete();
  if(row.state==='pending'){
   if(row.sendAttempt){
    // Even mode=send cannot resend an attempted request. Receipt absence is
    // ambiguous, including a crash between attempt CAS and server invocation.
    const recovered=await invoke('recoverReservedReceipt');
    if(recovered.state==='reserved-update-receipt-absent')return {state:'reserved-update-needs-receipt-recovery',cacheState:'revalidation-required',requestId};
    if(recovered.state!=='retained-reserved-update-receipt')throw fail('CLOUD_WORKFLOW_RESULT');
   }else{
    if(row.receiptEvidence)throw fail('CLOUD_WORKFLOW_ATTEMPT_REQUIRED');
    if(mode==='recover')return {state:'reserved-update-awaiting-explicit-send',cacheState:'revalidation-required',requestId};
    // The existing sender performs fresh checks, attempt CAS and server CAS.
    // If another tab wins or any response is lost, propagate; never retry here.
    await invoke('sendReserved');
   }
   await invoke('adoptReservedResult');
   await invoke('resolveReservedResult');
  }
  // Resolved/intent/Base-only interruption states resume through their exact
  // existing APIs. No cached gate/proposal is passed as fresh permission.
  await invoke('recordResolvedClosure');
  await invoke('recordBaseClosure');
  await invoke('terminateReservedClaim');
  return complete();
 }
 return {runReservedUpdate};
});
