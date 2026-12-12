/* Development-only cross-database update orchestration. Evidence-bound claim
 * termination preserves history and does not enable another editing cycle. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-update-provenance.js'):root.CloudUpdateProvenance,
  node?require('./cloud-latest-candidate.js'):root.CloudLatestCandidate,
  node?require('./cloud-base-store.js'):root.CloudBaseStore);
 if(node)module.exports=api;else root.CloudUpdateBinding=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(provenance,latest,base){
 'use strict';
  function canonical(v){
   if(v===null||typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return JSON.stringify(v);
   if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
   if(v&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
   throw fail('CLOUD_BINDING_ADOPTION_INPUT');
  }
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
   if(b.reservation.draft.cycleStart){
    const c=b.reservation.draft.cycleStart,previous=await updateJournal.read(c.previousRequestId,{signal});active();
    if(!previous?.provenance)throw fail('CLOUD_BINDING_COMPLETED_HISTORY_REQUIRED');
    const completed=await recoverCompletedRequest({enableDevelopment:true,expectedProvenance:previous.provenance,initialJournal,storage,baseStore,updateJournal,subtle,signal});active();
    if(completed.history.termination.terminationSha256!==c.previousTerminationSha256||completed.history.termination.terminalJournalSha256!==c.terminalJournalSha256||completed.history.reservation.draftSha256!==c.previousDraftSha256)throw fail('CLOUD_BINDING_COMPLETED_HISTORY_CHANGED');
   }
   await history();await authority();
  }
  await sources();active();
  // Separate databases cannot commit atomically. An ambiguous result keeps both
  // reservation and journal claim; retry only the same expected proof/request.
  const recorded=structuredClone(await updateJournal.claimReserved({provenance:expected,signal,...(b.reservation.draft.cycleStart?{beforeCommit:sources}:{})}));active();
  if(!recorded||recorded.kind!=='cloud-reserved-update-development'||!same(recorded.provenance,expected))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  await sources();
  const after=structuredClone(await updateJournal.read(b.requestId,{signal}));active();
  if(!same(after,recorded))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  await history();await authority();active();
  return {state:'recorded-reserved-update-binding',cacheState:'revalidation-required',row:after};
 }
 // Observe the exact selected remote base without sending. Even a successful
 // observation is historical: the future sender must still use server CAS.
 async function verifyReservedBase(args={}){
  const {enableDevelopment=false,baseStore,client,masterPassword,signal}=args;
  if(enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  if(typeof baseStore?.revalidate!=='function'||!client||['getProject','readSession','download'].some(k=>typeof client[k]!=='function')||typeof masterPassword!=='string'||!masterPassword.trim())throw fail('CLOUD_BINDING_INPUT');
  const expected=provenance.validatePrepared(args.expectedProvenance);
  const frozen={...args,expectedProvenance:expected};
  const selection=expected.binding.reservation.draft.baseSelection;
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  const before=await bindReserved(frozen);active();
  if(before.row.state!=='pending')throw fail('CLOUD_BINDING_RESOLVED');
  if(Object.hasOwn(before.row,'receiptEvidence'))throw fail('CLOUD_BINDING_RECEIPT_REQUIRES_RECOVERY');
  if(Object.hasOwn(before.row,'sendAttempt'))throw fail('CLOUD_BINDING_ATTEMPT_REQUIRES_RECOVERY');
  const localBefore=structuredClone(await frozen.storage.readCloudAuthority(expected.binding.origin.localId));active();
  if(!localBefore?.baseline||!same(localBefore.authority,expected.binding.initialHistory.resolution.authority))throw fail('CLOUD_BINDING_AUTHORITY_CHANGED');
  const observation=structuredClone(await baseStore.revalidate({snapshotId:selection.snapshotId,client,masterPassword,signal}));active();
  const required={state:'cloud-base-revalidated',snapshotId:selection.snapshotId,projectId:selection.projectId,observedRevision:selection.observedRevision,snapshotSha256:selection.snapshotSha256,cacheState:'revalidation-required'};
  if(!same(observation,required))throw fail('CLOUD_BINDING_BASE_MISMATCH');
  const after=await bindReserved(frozen);active();
  if(Object.hasOwn(after.row,'receiptEvidence'))throw fail('CLOUD_BINDING_RECEIPT_REQUIRES_RECOVERY');
  if(Object.hasOwn(after.row,'sendAttempt'))throw fail('CLOUD_BINDING_ATTEMPT_REQUIRES_RECOVERY');
  if(!same(before.row,after.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  const localAfter=structuredClone(await frozen.storage.readCloudAuthority(expected.binding.origin.localId));active();
  if(!same(localBefore,localAfter))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
  return {state:'verified-reserved-update-base',cacheState:'revalidation-required',row:after.row,observation};
 }
 // Receipt lookup never resends or makes the observed result a current base.
 async function recoverReservedReceipt(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const {client,masterPassword,signal,updateJournal}=args;
  if(typeof client?.recoverReceipt!=='function'||typeof updateJournal?.retainReceipt!=='function'||typeof masterPassword!=='string'||!masterPassword.trim())throw fail('CLOUD_BINDING_INPUT');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected};
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  const before=await bindReserved(frozen);active();
  if(before.row.state!=='pending')throw fail('CLOUD_BINDING_RESOLVED');
  if(!before.row.sendAttempt)throw fail('CLOUD_BINDING_ATTEMPT_REQUIRED');
  const local=structuredClone(await frozen.storage.readCloudAuthority(expected.binding.origin.localId));active();
  if(!local?.baseline||!same(local.authority,expected.binding.initialHistory.resolution.authority))throw fail('CLOUD_BINDING_AUTHORITY_CHANGED');
  const receipt=structuredClone(await client.recoverReceipt(masterPassword,structuredClone(expected.binding.reservation.payload),{signal}));active();
  const after=await bindReserved(frozen);active();
  if(!same(before.row,after.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(local,await frozen.storage.readCloudAuthority(expected.binding.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
  active();
  if(receipt===null){
   if(after.row.receiptEvidence)throw fail('CLOUD_BINDING_RECEIPT_CHANGED');
   return {state:'reserved-update-receipt-absent',cacheState:'revalidation-required',row:after.row};
  }
  // Journal validates the exact receipt schema/scope/revision, preserving the
  // attempt and first receipt timestamp. Postcommit failures keep all evidence.
  const recorded=structuredClone(await updateJournal.retainReceipt({expectedRow:after.row,receipt,signal}));active();
  const final=await bindReserved(frozen);active();
  if(!same(recorded,final.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(local,await frozen.storage.readCloudAuthority(expected.binding.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
  active();return {state:'retained-reserved-update-receipt',cacheState:'revalidation-required',row:final.row};
 }
 // Integrated development sender: no reusable send permit escapes this call.
 async function sendReserved(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const {client,masterPassword,signal,updateJournal,attemptId}=args;
  if(typeof client?.uploadSession!=='function'||typeof client?.saveProject!=='function'||typeof updateJournal?.recordSendAttempt!=='function'||typeof updateJournal?.retainReceipt!=='function'||typeof masterPassword!=='string'||!masterPassword.trim()||typeof attemptId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(attemptId))throw fail('CLOUD_BINDING_INPUT');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected};
  const payload=structuredClone(expected.binding.reservation.payload);
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  const initial=await bindReserved(frozen);active();
  if(initial.row.state!=='pending')throw fail('CLOUD_BINDING_RESOLVED');
  if(initial.row.sendAttempt||initial.row.receiptEvidence)throw fail('CLOUD_BINDING_ATTEMPT_REQUIRES_RECOVERY');
  const baseline=structuredClone(await frozen.storage.readCloudAuthority(expected.binding.origin.localId));active();
  if(!baseline?.baseline||!same(baseline.authority,expected.binding.initialHistory.resolution.authority))throw fail('CLOUD_BINDING_AUTHORITY_CHANGED');
  // Existing paths are reused; this capability is required by save RPC even
  // though this fixed-original draft does not upload any new assets.
  const session=structuredClone(await client.uploadSession(masterPassword,payload.projectId,payload.requestId,payload.expectedRevision,{signal}));active();
  const validSession=()=>session?.protocol===1&&session.bucket==='cloud-originals-v1'&&session.object_prefix===payload.projectId+'/'+payload.requestId+'/'&&/^[0-9a-f]{64}$/.test(session.token||'')&&Number.isFinite(Date.parse(session.expires_at))&&Date.parse(session.expires_at)>Date.now();
  if(!validSession())throw fail('CLOUD_BINDING_SESSION');
  const verified=await verifyReservedBase(frozen);active();
  if(!same(initial.row,verified.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  const attempt=structuredClone(await updateJournal.recordSendAttempt({expectedRow:verified.row,attemptId,signal}));active();
  const required={...verified.row,sendAttempt:attempt?.row?.sendAttempt};
  if(attempt?.state!=='recorded-update-send-attempt'||attempt.cacheState!=='revalidation-required'||!same(attempt.row,required)||attempt.row.sendAttempt?.attemptId!==attemptId||attempt.row.sendAttempt?.requestId!==payload.requestId||attempt.row.sendAttempt?.bindingSha256!==expected.bindingSha256)throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  const bound=await bindReserved(frozen);active();
  if(!same(bound.row,attempt.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(baseline,await frozen.storage.readCloudAuthority(expected.binding.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
  active();if(!validSession())throw fail('CLOUD_BINDING_SESSION');
  // Only this invocation that won the one-way CAS reaches saveProject once.
  // Any error after attempt recording is ambiguous and must use receipt lookup.
  const receipt=structuredClone(await client.saveProject(masterPassword,{...structuredClone(payload),session}, {signal}));active();
  const recorded=structuredClone(await updateJournal.retainReceipt({expectedRow:attempt.row,receipt,signal}));active();
  const final=await bindReserved(frozen);active();
  if(!same(recorded,final.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(baseline,await frozen.storage.readCloudAuthority(expected.binding.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
  active();return {state:'sent-reserved-update-receipt-retained',cacheState:'revalidation-required',row:final.row};
 }
 // A retained receipt identifies one historical save. Verify that exact result
 // against current remote bytes; never relabel a later revision as this save.
 async function verifyReservedResult(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const {client,masterPassword,signal,subtle,maxBytes,maxTotalBytes}=args;
  if(!client||['recoverReceipt','getProject','readSession','download'].some(k=>typeof client[k]!=='function')||typeof masterPassword!=='string'||!masterPassword.trim())throw fail('CLOUD_BINDING_INPUT');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected};
  const b=expected.binding,payload=b.reservation.payload;
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  const before=await bindReserved(frozen);active();
  if(before.row.state!=='pending')throw fail('CLOUD_BINDING_RESOLVED');
  if(!before.row.sendAttempt)throw fail('CLOUD_BINDING_ATTEMPT_REQUIRED');
  if(!before.row.receiptEvidence)throw fail('CLOUD_BINDING_RECEIPT_REQUIRED');
  const baseline=structuredClone(await frozen.storage.readCloudAuthority(b.origin.localId));active();
  if(!baseline?.baseline||!same(baseline.authority,b.initialHistory.resolution.authority))throw fail('CLOUD_BINDING_AUTHORITY_CHANGED');
  // Re-observe the receipt for the exact original request/payload. This is not
  // a resend; an absent or different receipt fails without releasing anything.
  const recovered=await recoverReservedReceipt(frozen);active();
  if(!same(before.row,recovered.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  const receipt=before.row.receiptEvidence.receipt;
  const required={protocol:1,id:b.projectId,revision:receipt.revision,display_name:payload.displayName,
   document:structuredClone(payload.document),asset_paths:structuredClone(payload.assetPaths),updated_at:receipt.updated_at};
  const wrapped={getProject:async(...input)=>{
   const value=await client.getProject(...input);active();
   const snapshot=value&&structuredClone({protocol:value.protocol,id:value.id,revision:value.revision,display_name:value.display_name,document:value.document,asset_paths:value.asset_paths,updated_at:value.updated_at});
   if(!same(snapshot,required))throw fail('CLOUD_BINDING_RESULT_CHANGED');
   // Do not share a mutable RPC response or the comparison object with Latest.
   return structuredClone(snapshot);
  },readSession:(...input)=>client.readSession(...input),download:(...input)=>client.download(...input)};
  const candidate=await latest.verifyLatestCloud({enableDevelopment:true,client:wrapped,masterPassword,projectId:b.projectId,candidateId:b.requestId,signal,subtle,maxBytes,maxTotalBytes});active();
  const after=await bindReserved(frozen);active();
  if(!same(before.row,after.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(baseline,await frozen.storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
  active();return {state:'verified-reserved-update-result',cacheState:'revalidation-required',row:after.row,
   observation:{projectId:b.projectId,requestId:b.requestId,observedRevision:receipt.revision,updatedAt:receipt.updated_at,assetCount:candidate.assetCount,totalBytes:candidate.totalBytes}};
 }
 // Persist the exact receipt result and its historical request association.
 // No caller-supplied observation, snapshot ID or past gate grants permission.
 async function captureReservedResult(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const {baseStore,updateJournal,client,masterPassword,signal}=args;
  if(typeof baseStore?.captureExpected!=='function'||typeof updateJournal?.recordResultSnapshot!=='function')throw fail('CLOUD_BINDING_INPUT');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected},b=expected.binding;
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  const before=await bindReserved(frozen);active();
  if(before.row.state!=='pending')throw fail('CLOUD_BINDING_RESOLVED');
  const baseline=structuredClone(await frozen.storage.readCloudAuthority(b.origin.localId));active();
  if(!baseline?.baseline||!same(baseline.authority,b.initialHistory.resolution.authority))throw fail('CLOUD_BINDING_AUTHORITY_CHANGED');
  const verified=await verifyReservedResult(frozen);active();
  if(!same(before.row,verified.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  const p=b.reservation.payload,r=verified.row.receiptEvidence.receipt;
  const required={protocol:1,id:b.projectId,revision:r.revision,display_name:p.displayName,document:structuredClone(p.document),asset_paths:structuredClone(p.assetPaths),updated_at:r.updated_at};
  async function capture(){
   active();const value=structuredClone(await baseStore.captureExpected({snapshotId:b.requestId,expectedSnapshot:structuredClone(required),client,masterPassword,signal}));active();
   const shape={state:'stored-expected-cloud-base',cacheState:'revalidation-required',snapshotId:b.requestId,projectId:b.projectId,observedRevision:r.revision,snapshotSha256:value?.snapshotSha256};
   if(!same(value,shape)||typeof value.snapshotSha256!=='string'||!/^[a-f0-9]{64}$/.test(value.snapshotSha256))throw fail('CLOUD_BINDING_RESULT_SNAPSHOT');
   return value;
  }
  async function unchanged(row){
   const bound=await bindReserved(frozen);active();
   if(!same(row,bound.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
   if(!same(baseline,await frozen.storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
   active();return bound.row;
  }
  const snapshot=await capture();
  await unchanged(verified.row);
  // Base and journal commits are separate. Either may survive a lost response;
  // retry the same request, never delete, replace, resolve, or release it.
  const recorded=structuredClone(await updateJournal.recordResultSnapshot({expectedRow:verified.row,snapshot,signal}));active();
  const original=structuredClone(recorded);delete original.resultSnapshot;
  const previous=structuredClone(verified.row);delete previous.resultSnapshot;
  if(!same(original,previous)||!same(recorded.resultSnapshot,{snapshot,recordedAt:recorded.resultSnapshot?.recordedAt})||typeof recorded.resultSnapshot?.recordedAt!=='string'||!Number.isFinite(Date.parse(recorded.resultSnapshot.recordedAt))||(verified.row.resultSnapshot&&!same(verified.row.resultSnapshot,recorded.resultSnapshot)))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  // A durable association is historical even when postcommit checks fail.
  if(!same(await capture(),snapshot))throw fail('CLOUD_BINDING_RESULT_SNAPSHOT');
  const final=await unchanged(recorded);
  return {state:'recorded-reserved-update-result-snapshot',cacheState:'revalidation-required',row:final};
 }
 // Build a detached, digest-bound proposal from this invocation's verified
 // durable result. It is historical preparation, never an adoption capability.
 async function prepareResultAdoption(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  if(typeof args.storage?.readCloudAuthority!=='function')throw fail('CLOUD_BINDING_INPUT');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected};
  const {signal,subtle=globalThis.crypto?.subtle}=frozen;
  if(!subtle||typeof subtle.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  const b=expected.binding;
  const baseline=structuredClone(await frozen.storage.readCloudAuthority(b.origin.localId));active();
  if(!baseline?.baseline||!same(baseline.authority,b.initialHistory.resolution.authority))throw fail('CLOUD_BINDING_AUTHORITY_CHANGED');
  // Neither a caller's cached observation nor a prior proposal bypasses this.
  const result=await captureReservedResult(frozen);active();
  const row=structuredClone(result.row),draft=b.reservation.draft,selection=draft.baseSelection;
  const proposal={protocol:1,kind:'cloud-result-adoption-proposal-development',
   origin:structuredClone(b.origin),
   source:{selectionId:selection.id,selectionGeneration:selection.generation,draftId:draft.draftId,draftGeneration:draft.generation,ownerId:draft.ownerId},
   target:structuredClone(row.resultSnapshot.snapshot),expectedJournal:row};
  const raw=await subtle.digest('SHA-256',new TextEncoder().encode('cloud-result-adoption-proposal-v1\n'+canonical(proposal)));active();
  const proposalSha256=Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
  const after=await bindReserved(frozen);active();
  if(!same(after.row,row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(baseline,await frozen.storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
  active();return {state:'prepared-reserved-update-adoption',cacheState:'revalidation-required',proposal,proposalSha256};
 }
 // Always prepare in this invocation. A stored adoption is historical and
 // retries still require the same receipt, originals and current remote result.
 async function adoptReservedResult(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  if(typeof args.baseStore?.adoptReservedResult!=='function')throw fail('CLOUD_BINDING_INPUT');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected},b=expected.binding;
  const {signal,client,masterPassword,baseStore}=frozen;
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  const baseline=structuredClone(await frozen.storage.readCloudAuthority(b.origin.localId));active();
  const prepared=await prepareResultAdoption(frozen);active();
  const row=prepared.proposal.expectedJournal,p=b.reservation.payload,r=row.receiptEvidence.receipt;
  const required={protocol:1,id:b.projectId,revision:r.revision,display_name:p.displayName,document:structuredClone(p.document),asset_paths:structuredClone(p.assetPaths),updated_at:r.updated_at};
  const beforeCommit=async()=>{
   const current=await bindReserved(frozen);active();
   if(!same(row,current.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
   if(!same(baseline,await frozen.storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
   active();
  };
  const result=await baseStore.adoptReservedResult({expectedReservation:b.reservation,expectedSnapshot:required,proposalSha256:prepared.proposalSha256,client,masterPassword,signal,beforeCommit});active();
  const after=await bindReserved(frozen);active();
  if(!same(row,after.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(baseline,await frozen.storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
  if(result?.state!=='recorded-cloud-result-adoption'||result.cacheState!=='revalidation-required'||!same(result.adoption?.reservation,b.reservation)||result.adoption?.proposalSha256!==prepared.proposalSha256||result.adoption?.selection?.snapshotSha256!==row.resultSnapshot.snapshot.snapshotSha256)throw fail('CLOUD_BINDING_ADOPTION_INPUT');
  active();return {state:'adopted-reserved-update-result',cacheState:'revalidation-required',adoption:result.adoption,row:after.row};
 }
 // Verify an existing adoption against the complete current pending journal.
 // Never create an adoption here or treat offline history as fresh permission.
 async function verifyResultAdoption(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const {baseStore,signal,subtle=globalThis.crypto?.subtle}=args;
  if(!baseStore||['readResultAdoption','readSelection','readDraft'].some(k=>typeof baseStore[k]!=='function')||typeof args.storage?.readCloudAuthority!=='function')throw fail('CLOUD_BINDING_INPUT');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected},b=expected.binding;
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  async function read(){
   const value=structuredClone(await baseStore.readResultAdoption(b.projectId,{signal}));active();
   if(!value)throw fail('CLOUD_BINDING_ADOPTION_REQUIRED');
   const adoption=base.validateAdoptionRecord(value.adoption);
   if(!same(value,{state:'recorded-cloud-result-adoption',cacheState:'revalidation-required',adoption})||!same(adoption.reservation,b.reservation))throw fail('CLOUD_BINDING_ADOPTION_CHANGED');
   return adoption;
  }
  const before=await read(),baseline=structuredClone(await frozen.storage.readCloudAuthority(b.origin.localId));active();
  // Reconstruct the exact original proposal from receipt/proof and current row.
  // An unrelated valid adoption digest cannot stand in for this association.
  const prepared=await prepareResultAdoption(frozen);active();
  const row=prepared.proposal.expectedJournal,target=row.resultSnapshot.snapshot;
  if(before.proposalSha256!==prepared.proposalSha256||before.id!==row.id||before.selection.snapshotId!==target.snapshotId||before.selection.snapshotSha256!==target.snapshotSha256||before.selection.observedRevision!==target.observedRevision)throw fail('CLOUD_BINDING_ADOPTION_CHANGED');
  async function digest(value,domain){
   if(typeof subtle?.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
   const raw=await subtle.digest('SHA-256',new TextEncoder().encode(domain+'\n'+canonical(value)));active();
   return Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
  }
  const unsigned=structuredClone(before);delete unsigned.adoptionSha256;
  if(await digest(unsigned,'cloud-result-adoption-v1')!==before.adoptionSha256||await digest(before.reservation.draft.baseSelection,'cloud-base-selection-v1')!==before.selection.previousSelectionSha256)throw fail('CLOUD_BINDING_ADOPTION_DIGEST');
  const selection=structuredClone(await baseStore.readSelection(b.projectId,{signal}));active();
  if(!same(selection,{state:'recorded-cloud-base-selection',cacheState:'revalidation-required',selection:before.selection})||await baseStore.readDraft(b.projectId,{signal})!==null)throw fail('CLOUD_BINDING_ADOPTION_CHANGED');
  active();const after=await read();if(!same(before,after))throw fail('CLOUD_BINDING_ADOPTION_CHANGED');
  const bound=await bindReserved(frozen);active();
  if(!same(row,bound.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(baseline,await frozen.storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
  active();return {state:'verified-reserved-update-adoption',cacheState:'revalidation-required',adoption:after,row:bound.row};
 }
 // Fresh verification for first resolution; already-resolved requests use an
 // explicitly historical, network-free recovery path. Never rebuild a proposal
 // from the resolved envelope or pretend it is a new pending request.
 async function resolveReservedResult(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected},b=expected.binding;
  const {baseStore,updateJournal,storage,signal}=frozen;
  if(!baseStore||['readResultAdoption','readSelection','readDraft'].some(k=>typeof baseStore[k]!=='function')||typeof updateJournal?.resolveResultAdoption!=='function'||typeof storage?.readCloudAuthority!=='function')throw fail('CLOUD_BINDING_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  active();const baseline=structuredClone(await storage.readCloudAuthority(b.origin.localId));active();
  if(!baseline?.baseline||!same(baseline.authority,b.initialHistory.resolution.authority))throw fail('CLOUD_BINDING_AUTHORITY_CHANGED');
  const start=(await bindReserved(frozen)).row;active();
  const alreadyResolved=start.state==='resolved';
  if(frozen.requireResolved===true&&!alreadyResolved)throw fail('CLOUD_BINDING_RESOLUTION_REQUIRED');
  if(!alreadyResolved&&start.state!=='pending')throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  const checked=alreadyResolved?null:await verifyResultAdoption(frozen);active();
  if(checked&&!same(checked.row,start))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  const adoption=base.validateAdoptionRecord(alreadyResolved?start.resolution?.adoption:checked.adoption);
  async function evidence(){
   // Actual Base read checks both local original sets and their scientific
   // restoration. It is not a current remote freshness check on recovery.
   const value=structuredClone(await baseStore.readResultAdoption(b.projectId,{signal}));active();
   if(!same(value,{state:'recorded-cloud-result-adoption',cacheState:'revalidation-required',adoption})||!same(adoption.reservation,b.reservation))throw fail('CLOUD_BINDING_ADOPTION_CHANGED');
   const selection=structuredClone(await baseStore.readSelection(b.projectId,{signal}));active();
   if(!same(selection,{state:'recorded-cloud-base-selection',cacheState:'revalidation-required',selection:adoption.selection})||await baseStore.readDraft(b.projectId,{signal})!==null)throw fail('CLOUD_BINDING_ADOPTION_CHANGED');
   active();
  }
  async function guard(row){
   await evidence();const bound=(await bindReserved(frozen)).row;active();
   if(!same(bound,row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
   if(!same(baseline,await storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
   active();
  }
  let row=start;
  if(!alreadyResolved){
   row=structuredClone(await updateJournal.resolveResultAdoption({expectedRow:start,adoption,signal,beforeCommit:()=>guard(start)}));active();
   const original=structuredClone(row);delete original.resolution;original.state='pending';
   if(row.state!=='resolved'||!same(original,start)||!same(row.resolution?.adoption,adoption))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  }
  // Failure after commit retains resolution/claim/reservation, never rolls back.
  await guard(row);await evidence();
  const final=structuredClone(await updateJournal.read(b.requestId,{signal}));active();
  if(!same(row,final))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(baseline,await storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
  active();return {state:alreadyResolved?'resolved-reserved-update-history':'resolved-reserved-update-result',cacheState:'revalidation-required',alreadyResolved,row:final};
 }
 // A closure observation, not a reusable release capability. Require a
 // resolved row before invoking historical recovery: never resolve implicitly.
 async function verifyResolvedResultForClosure(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected},b=expected.binding;
  const {baseStore,updateJournal,storage,client,masterPassword,signal}=frozen;
  if(typeof updateJournal?.read!=='function'||typeof baseStore?.revalidate!=='function'||typeof storage?.readCloudAuthority!=='function'||!client||['recoverReceipt','getProject','readSession','download'].some(k=>typeof client[k]!=='function')||typeof masterPassword!=='string'||!masterPassword.trim())throw fail('CLOUD_BINDING_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  active();const row=structuredClone(await updateJournal.read(b.requestId,{signal}));active();
  if(row?.state!=='resolved'||!same(row.provenance,expected))throw fail('CLOUD_BINDING_RESOLUTION_REQUIRED');
  if(row.claimTermination)throw fail('CLOUD_BINDING_CLAIM_TERMINATED');
  const baseline=structuredClone(await storage.readCloudAuthority(b.origin.localId));active();
  const before=await resolveReservedResult({...frozen,requireResolved:true});active();
  if(before.state!=='resolved-reserved-update-history'||!same(before.row,row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  const receipt=structuredClone(await client.recoverReceipt(masterPassword,structuredClone(b.reservation.payload),{signal}));active();
  if(!same(receipt,row.receiptEvidence.receipt))throw fail('CLOUD_BINDING_RECEIPT_CHANGED');
  const target=row.resultSnapshot.snapshot;
  const observation=structuredClone(await baseStore.revalidate({snapshotId:target.snapshotId,client,masterPassword,signal}));active();
  if(!same(observation,{state:'cloud-base-revalidated',cacheState:'revalidation-required',snapshotId:target.snapshotId,projectId:b.projectId,observedRevision:target.observedRevision,snapshotSha256:target.snapshotSha256}))throw fail('CLOUD_BINDING_RESULT_SNAPSHOT');
  const after=await resolveReservedResult({...frozen,requireResolved:true});active();
  if(!same(before,after))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(baseline,await storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
  active();return {state:'verified-resolved-update-for-closure',cacheState:'revalidation-required',row:after.row,observation};
 }
 // Persist closure intent only after internal fresh verification. Existing
 // intent recovery validates local evidence without asserting remote freshness.
 async function recordResolvedClosure(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected},b=expected.binding;
  const {updateJournal,storage,signal}=frozen;
  if(typeof updateJournal?.read!=='function'||typeof updateJournal?.recordClosureIntent!=='function'||typeof storage?.readCloudAuthority!=='function')throw fail('CLOUD_BINDING_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  active();const start=structuredClone(await updateJournal.read(b.requestId,{signal}));active();
  if(start?.state!=='resolved'||!same(start.provenance,expected))throw fail('CLOUD_BINDING_RESOLUTION_REQUIRED');
  const baseline=structuredClone(await storage.readCloudAuthority(b.origin.localId));active();
  const alreadyRecorded=Object.hasOwn(start,'closureIntent');
  if(!alreadyRecorded){const fresh=await verifyResolvedResultForClosure(frozen);active();if(!same(fresh.row,start))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');}
  async function guard(row){
   const history=await resolveReservedResult({...frozen,requireResolved:true});active();
   if(!same(history.row,row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
   if(!same(baseline,await storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');active();
  }
  let row=start;
  if(!alreadyRecorded){
   row=structuredClone(await updateJournal.recordClosureIntent({expectedRow:start,signal,beforeCommit:()=>guard(start)}));active();
   const original=structuredClone(row);delete original.closureIntent;
   if(!row.closureIntent||!same(original,start))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  }
  await guard(row);
  const final=structuredClone(await updateJournal.read(b.requestId,{signal}));active();
  if(!same(final,row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(baseline,await storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');active();
  return {state:alreadyRecorded?'recovered-resolved-update-closure-intent':'recorded-resolved-update-closure-intent',cacheState:'revalidation-required',alreadyRecorded,row:final};
 }
 // Prepare the exact cross-DB closure correspondence. A stored intent alone
 // never bypasses fresh verification, and absence never creates an intent.
 async function prepareBaseClosure(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected},b=expected.binding;
  const {updateJournal,storage,signal,subtle=globalThis.crypto?.subtle}=frozen;
  if(typeof updateJournal?.read!=='function'||typeof storage?.readCloudAuthority!=='function')throw fail('CLOUD_BINDING_INPUT');
  if(typeof subtle?.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  active();const start=structuredClone(await updateJournal.read(b.requestId,{signal}));active();
  if(start?.state!=='resolved'||!start.closureIntent||!same(start.provenance,expected))throw fail('CLOUD_BINDING_CLOSURE_REQUIRED');
  const baseline=structuredClone(await storage.readCloudAuthority(b.origin.localId));active();
  const fresh=await verifyResolvedResultForClosure(frozen);active();
  if(!same(fresh.row,start))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  const proposal={protocol:1,kind:'cloud-base-closure-proposal-development',
   requestId:b.requestId,projectId:b.projectId,origin:structuredClone(b.origin),
   expectedJournal:start,expectedAdoption:structuredClone(start.resolution.adoption)};
  const raw=await subtle.digest('SHA-256',new TextEncoder().encode('cloud-base-closure-proposal-v1\n'+canonical(proposal)));active();
  const proposalSha256=Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
  // Recheck actual local originals/adoption/selection/closed draft after hash,
  // not just the cached journal's copy of adoption.
  const after=await resolveReservedResult({...frozen,requireResolved:true});active();
  if(!same(after.row,start))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(baseline,await storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');active();
  return {state:'prepared-cloud-base-closure',cacheState:'revalidation-required',proposal,proposalSha256};
 }
 async function recordBaseClosure(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected},b=expected.binding;
  const {baseStore,storage,signal}=frozen;
  if(typeof baseStore?.recordResultClosure!=='function'||typeof baseStore?.readResultClosure!=='function'||typeof storage?.readCloudAuthority!=='function')throw fail('CLOUD_BINDING_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  active();const baseline=structuredClone(await storage.readCloudAuthority(b.origin.localId));active();
  const prepared=await prepareBaseClosure(frozen);active();const row=prepared.proposal.expectedJournal;
  async function guard(){
   const current=await resolveReservedResult({...frozen,requireResolved:true});active();
   if(!same(current.row,row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
   if(!same(baseline,await storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');active();
  }
  const result=structuredClone(await baseStore.recordResultClosure({expectedAdoption:prepared.proposal.expectedAdoption,closureIntentSha256:row.closureIntent.closureSha256,proposalSha256:prepared.proposalSha256,client:frozen.client,masterPassword:frozen.masterPassword,signal,beforeCommit:guard}));active();
  const c=result?.closure;
  if(result?.state!=='recorded-cloud-base-result-closure'||result.cacheState!=='revalidation-required'||c?.id!==b.requestId||c.projectId!==b.projectId||c.adoptionSha256!==row.resolution.adoption.adoptionSha256||c.closureIntentSha256!==row.closureIntent.closureSha256||c.proposalSha256!==prepared.proposalSha256)throw fail('CLOUD_BINDING_CLOSURE_CHANGED');
  await guard();const after=await baseStore.readResultClosure(b.projectId,{signal});active();
  if(!same(result,after))throw fail('CLOUD_BINDING_CLOSURE_CHANGED');await guard();
  return {state:'recorded-reserved-base-closure',cacheState:'revalidation-required',closure:result.closure,row};
 }
 // Verify existing correspondence without creating missing Base evidence.
 async function verifyBaseClosure(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected},b=expected.binding;
  const {baseStore,storage,signal,subtle=globalThis.crypto?.subtle}=frozen;
  if(typeof baseStore?.readResultClosure!=='function'||typeof storage?.readCloudAuthority!=='function')throw fail('CLOUD_BINDING_INPUT');
  if(typeof subtle?.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  active();const baseline=structuredClone(await storage.readCloudAuthority(b.origin.localId));active();
  const stored=structuredClone(await baseStore.readResultClosure(b.projectId,{signal}));active();
  if(!stored)throw fail('CLOUD_BINDING_CLOSURE_REQUIRED');
  if(Object.keys(stored).sort().join(',')!=='cacheState,closure,state'||stored.state!=='recorded-cloud-base-result-closure'||stored.cacheState!=='revalidation-required')throw fail('CLOUD_BINDING_CLOSURE_CHANGED');
  const closure=base.validateClosureRecord(stored.closure);
  const prepared=await prepareBaseClosure(frozen);active();const row=prepared.proposal.expectedJournal;
  if(closure.id!==b.requestId||closure.projectId!==b.projectId||closure.adoptionSha256!==row.resolution.adoption.adoptionSha256||closure.closureIntentSha256!==row.closureIntent.closureSha256||closure.proposalSha256!==prepared.proposalSha256)throw fail('CLOUD_BINDING_CLOSURE_CHANGED');
  const unsigned=structuredClone(closure);delete unsigned.closureSha256;
  const raw=await subtle.digest('SHA-256',new TextEncoder().encode('cloud-base-result-closure-v1\n'+canonical(unsigned)));active();
  if(Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('')!==closure.closureSha256)throw fail('CLOUD_BINDING_CLOSURE_CHANGED');
  const after=structuredClone(await baseStore.readResultClosure(b.projectId,{signal}));active();
  if(!same(stored,after))throw fail('CLOUD_BINDING_CLOSURE_CHANGED');
  const history=await resolveReservedResult({...frozen,requireResolved:true});active();
  if(!same(history.row,row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(baseline,await storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');active();
  return {state:'verified-reserved-base-closure',cacheState:'revalidation-required',closure,row};
 }
 async function prepareClaimTermination(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected},b=expected.binding;
  const {updateJournal,baseStore,storage,signal}=frozen;
  if(typeof updateJournal?.prepareClaimTermination!=='function'||typeof storage?.readCloudAuthority!=='function')throw fail('CLOUD_BINDING_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  active();const baseline=structuredClone(await storage.readCloudAuthority(b.origin.localId));active();
  const verified=await verifyBaseClosure(frozen);active();
  const prepared=await updateJournal.prepareClaimTermination({expectedRow:verified.row,closure:verified.closure,signal});active();
  const after=await baseStore.readResultClosure(b.projectId,{signal});active();
  if(!same(after?.closure,verified.closure))throw fail('CLOUD_BINDING_CLOSURE_CHANGED');
  const current=await resolveReservedResult({...frozen,requireResolved:true});active();
  if(!same(current.row,verified.row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(baseline,await storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');active();
  return prepared;
 }
 async function terminateReservedClaim(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected},b=expected.binding;
  const {updateJournal,baseStore,storage,signal}=frozen;
  if(typeof updateJournal?.read!=='function'||typeof updateJournal?.terminateClaim!=='function'||typeof baseStore?.readResultClosure!=='function'||typeof storage?.readCloudAuthority!=='function')throw fail('CLOUD_BINDING_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  active();const start=structuredClone(await updateJournal.read(b.requestId,{signal}));active();
  if(start?.state!=='resolved'||!start.closureIntent||!same(start.provenance,expected))throw fail('CLOUD_BINDING_CLOSURE_REQUIRED');
  if(frozen.requireTerminated===true&&!start.claimTermination)throw fail('CLOUD_BINDING_CLAIM_TERMINATION_REQUIRED');
  const baseline=structuredClone(await storage.readCloudAuthority(b.origin.localId));active();
  const alreadyTerminated=Object.hasOwn(start,'claimTermination');
  let closure;
  if(alreadyTerminated)closure=base.validateClosureRecord(start.claimTermination.termination.baseClosure);
  else{
   const fresh=await verifyBaseClosure(frozen);active();
   if(!same(fresh.row,start))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
   closure=fresh.closure;
  }
  async function guard(row){
   const stored=structuredClone(await baseStore.readResultClosure(b.projectId,{signal}));active();
   if(!same(stored,{state:'recorded-cloud-base-result-closure',cacheState:'revalidation-required',closure}))throw fail('CLOUD_BINDING_CLOSURE_CHANGED');
   const history=await resolveReservedResult({...frozen,requireResolved:true});active();
   if(!same(history.row,row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
   if(!same(baseline,await storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');active();
  }
  let row=start;
  if(!alreadyTerminated){
   row=structuredClone(await updateJournal.terminateClaim({expectedRow:start,closure,signal,beforeCommit:()=>guard(start)}));active();
   const e=row?.claimTermination,original=structuredClone(row);delete original.claimTermination;
   if(!e||Object.hasOwn(row,'activeProjectId')||Object.hasOwn(row,'activeLocalId')||!same(e.termination.originalClaims,{activeProjectId:start.activeProjectId,activeLocalId:start.activeLocalId})||!same(e.termination.baseClosure,closure))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
   Object.assign(original,e.termination.originalClaims);
   if(!same(original,start))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  }
  // History recovery is network-free, but still verifies actual Base originals,
  // adoption/closed draft, authority, initial history and complete journal.
  await guard(row);
  const final=structuredClone(await updateJournal.read(b.requestId,{signal}));active();
  if(!same(final,row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
  if(!same(baseline,await storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');active();
  return {state:alreadyTerminated?'terminated-reserved-update-history':'terminated-reserved-update-claim',cacheState:'revalidation-required',alreadyTerminated,row:final};
 }
 // Request-addressed, read-only recovery remains independent of current heads.
 // Instance reads verify journal domains and Base original bytes/science; these
 // injected adapters are trusted dependencies, not an authentication boundary.
 async function recoverCompletedRequest(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const expected=provenance.validatePrepared(args.expectedProvenance),b=expected.binding;
  const {initialJournal,updateJournal,baseStore,storage,signal,subtle=globalThis.crypto?.subtle}=args;
  if(typeof initialJournal?.read!=='function'||typeof updateJournal?.read!=='function'||typeof baseStore?.readRequestHistory!=='function'||typeof storage?.readCloudAuthority!=='function'||typeof subtle?.digest!=='function')throw fail('CLOUD_BINDING_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  const hash=async(value,domain)=>{active();const bytes=await subtle.digest('SHA-256',new TextEncoder().encode(domain+'\n'+canonical(value)));active();return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');};
  let baseline=null;
  async function origin(){
   active();const value=structuredClone(await storage.readCloudAuthority(b.origin.localId));active();
   if(!value?.baseline||!same(value.authority,b.initialHistory.resolution.authority))throw fail('CLOUD_BINDING_AUTHORITY_CHANGED');
   if(baseline&&!same(baseline,value))throw fail('CLOUD_BINDING_BASELINE_CHANGED');
   baseline=value;
   const initial=structuredClone(await initialJournal.read(b.projectId));active();
   if(!same(initial,b.initialHistory))throw fail('CLOUD_BINDING_HISTORY_CHANGED');
  }
  active();await origin();await provenance.verifyPrepared(expected,{subtle,signal});active();
  const row=structuredClone(await updateJournal.read(b.requestId,{signal}));active();
  if(row?.id!==b.requestId||row.state!=='resolved'||!row.closureIntent||!row.claimTermination||Object.hasOwn(row,'activeProjectId')||Object.hasOwn(row,'activeLocalId')||!same(row.provenance,expected))throw fail('CLOUD_BINDING_CLAIM_TERMINATION_REQUIRED');
  const history=structuredClone(await baseStore.readRequestHistory(b.projectId,b.requestId,{signal}));active();
  if(!history?.reservation||!history.adoption||!history.closure||!history.termination)throw fail('CLOUD_BINDING_COMPLETED_HISTORY_REQUIRED');
  const reservation=base.validateReservationRecord(history.reservation),adoption=base.validateAdoptionRecord(history.adoption),closure=base.validateClosureRecord(history.closure),termination=base.validateReservationTerminationRecord(history.termination);
  if(!same(history,{state:'verified-cloud-request-history',cacheState:'revalidation-required',projectId:b.projectId,requestId:b.requestId,reservation,adoption,closure,termination})||!same(reservation,b.reservation)||!same(adoption,row.resolution?.adoption)||!same(closure,row.claimTermination.termination?.baseClosure))throw fail('CLOUD_BINDING_COMPLETED_HISTORY_CHANGED');
  if(termination.id!==b.requestId||termination.projectId!==b.projectId||!same(termination.closure,closure)||termination.terminalJournalSha256!==await hash(row,'cloud-base-terminal-journal-v1')||termination.reservationSha256!==await hash(reservation,'cloud-base-reservation-history-v1'))throw fail('CLOUD_BINDING_RESERVATION_TERMINATION_CHANGED');
  const unsigned=structuredClone(termination);delete unsigned.terminationSha256;
  if(await hash(unsigned,'cloud-base-reservation-termination-v1')!==termination.terminationSha256)throw fail('CLOUD_BINDING_RESERVATION_TERMINATION_CHANGED');
  await origin();
  // Separate DBs are not atomic. Recheck evidence and bytes after hashing; a
  // concurrent change fails closed without repairing or reviving any claim.
  if(!same(await baseStore.readRequestHistory(b.projectId,b.requestId,{signal}),history))throw fail('CLOUD_BINDING_COMPLETED_HISTORY_CHANGED');active();
  if(!same(await updateJournal.read(b.requestId,{signal}),row))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');active();
  await origin();
  return {state:'recovered-completed-update-history',cacheState:'revalidation-required',row,history};
 }
 // Start a new generation only from actual completed history. Capturing the
 // latest candidate may commit before the atomic draft transition; retry keeps
 // that snapshot and the same command IDs, without releasing old evidence.
 async function beginNextWorkingCopy(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected},b=expected.binding;
  const {baseStore,storage,signal,snapshotId,selectionId,draftId,ownerId,commandId,client,masterPassword}=frozen;
  if(typeof baseStore?.beginNextDraft!=='function'||typeof baseStore?.read!=='function'||typeof baseStore?.capture!=='function'||typeof storage?.readCloudAuthority!=='function')throw fail('CLOUD_BINDING_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  const completed=await recoverCompletedRequest(frozen);active();
  const baseline=structuredClone(await storage.readCloudAuthority(b.origin.localId));active();
  async function guard(){
   const value=await recoverCompletedRequest(frozen);active();
   if(!same(value,completed))throw fail('CLOUD_BINDING_COMPLETED_HISTORY_CHANGED');
   if(!same(await storage.readCloudAuthority(b.origin.localId),baseline))throw fail('CLOUD_BINDING_BASELINE_CHANGED');active();
  }
  const existing=await baseStore.read(snapshotId,{signal});active();
  if(!existing){try{await baseStore.capture({snapshotId,projectId:b.projectId,client,masterPassword,signal});}catch(e){if(e.code!=='CLOUD_BASE_EXISTS')throw e;}active();}
  await guard();
  const result=await baseStore.beginNextDraft({projectId:b.projectId,draftId,ownerId,commandId,selectionId,snapshotId,expectedHistory:completed.history,client,masterPassword,signal,beforeCommit:guard});active();
  await guard();
  return {state:'started-next-cloud-working-copy',cacheState:'revalidation-required',result};
 }
 // Complete the Base reservation only after a durable, evidence-bound journal
 // termination. Recovery verifies historical bytes and never contacts remote.
 async function terminateReservedReservation(args={}){
  if(args.enableDevelopment!==true)throw fail('CLOUD_BINDING_DISABLED');
  const expected=provenance.validatePrepared(args.expectedProvenance),frozen={...args,expectedProvenance:expected},b=expected.binding;
  const {updateJournal,baseStore,storage,signal,subtle=globalThis.crypto?.subtle,client,masterPassword}=frozen;
  if(typeof updateJournal?.read!=='function'||typeof storage?.readCloudAuthority!=='function'||typeof subtle?.digest!=='function')throw fail('CLOUD_BINDING_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_BINDING_CANCELLED');};
  const hash=async(value,domain)=>{active();const bytes=await subtle.digest('SHA-256',new TextEncoder().encode(domain+'\n'+canonical(value)));active();return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');};
  active();const start=structuredClone(await updateJournal.read(b.requestId,{signal}));active();
  if(start?.state!=='resolved'||!start.claimTermination||!same(start.provenance,expected))throw fail('CLOUD_BINDING_CLAIM_TERMINATION_REQUIRED');
  if(typeof baseStore?.readRequestHistory==='function'){
   const history=structuredClone(await baseStore.readRequestHistory(b.projectId,b.requestId,{signal}));active();
   if(history===null)throw fail('CLOUD_BINDING_COMPLETED_HISTORY_REQUIRED');
   if(history?.termination){
    const recovered=await recoverCompletedRequest(frozen);active();
    if(!same(recovered.row,start))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
    if(!same(recovered.history,history))throw fail('CLOUD_BINDING_COMPLETED_HISTORY_CHANGED');
    return {state:'terminated-reserved-reservation-history',cacheState:'revalidation-required',alreadyTerminated:true,termination:recovered.history.termination,row:recovered.row};
   }
  }
  if(typeof baseStore?.readReservationTermination!=='function'||typeof baseStore?.terminateSaveReservation!=='function')throw fail('CLOUD_BINDING_INPUT');
  const baseline=structuredClone(await storage.readCloudAuthority(b.origin.localId));active();
  async function guard(){
   const recovered=await terminateReservedClaim({...frozen,requireTerminated:true});active();
   if(!recovered.alreadyTerminated||!same(recovered.row,start))throw fail('CLOUD_BINDING_JOURNAL_CHANGED');
   if(!same(baseline,await storage.readCloudAuthority(b.origin.localId)))throw fail('CLOUD_BINDING_BASELINE_CHANGED');active();
  }
  await guard();
  const existing=structuredClone(await baseStore.readReservationTermination(b.projectId,{signal}));active();
  const alreadyTerminated=existing!==null;
  const closure=base.validateClosureRecord(start.claimTermination.termination.baseClosure);
  const terminalJournalSha256=await hash(start,'cloud-base-terminal-journal-v1');
  const reservationSha256=await hash(b.reservation,'cloud-base-reservation-history-v1');
  await guard();
  let result=existing;
  if(!alreadyTerminated){
   if(!client||['recoverReceipt','getProject','readSession','download'].some(k=>typeof client[k]!=='function')||typeof baseStore.revalidate!=='function'||typeof masterPassword!=='string'||!masterPassword.trim())throw fail('CLOUD_BINDING_INPUT');
   // Receipt history is checked against the same payload. The current result is
   // independently revalidated; a later remote revision cannot pass as this one.
   const receipt=structuredClone(await client.recoverReceipt(masterPassword,structuredClone(b.reservation.payload),{signal}));active();
   if(!same(receipt,start.receiptEvidence.receipt))throw fail('CLOUD_BINDING_RECEIPT_CHANGED');
   const target=start.resultSnapshot.snapshot;
   const observation=structuredClone(await baseStore.revalidate({snapshotId:target.snapshotId,client,masterPassword,signal}));active();
   if(!same(observation,{state:'cloud-base-revalidated',cacheState:'revalidation-required',snapshotId:target.snapshotId,projectId:b.projectId,observedRevision:target.observedRevision,snapshotSha256:target.snapshotSha256}))throw fail('CLOUD_BINDING_RESULT_SNAPSHOT');
   await guard();
   result=structuredClone(await baseStore.terminateSaveReservation({expectedAdoption:start.resolution.adoption,expectedClosure:closure,terminalJournalSha256,client,masterPassword,signal,beforeCommit:guard}));active();
  }
  const termination=base.validateReservationTerminationRecord(result?.termination);
  if(!same(result,{state:'terminated-cloud-save-reservation-history',cacheState:'revalidation-required',termination})||!same(termination.closure,closure)||termination.id!==b.requestId||termination.projectId!==b.projectId||termination.terminalJournalSha256!==terminalJournalSha256||termination.reservationSha256!==reservationSha256)throw fail('CLOUD_BINDING_RESERVATION_TERMINATION_CHANGED');
  const unsigned=structuredClone(termination);delete unsigned.terminationSha256;
  if(await hash(unsigned,'cloud-base-reservation-termination-v1')!==termination.terminationSha256)throw fail('CLOUD_BINDING_RESERVATION_TERMINATION_CHANGED');
  await guard();
  if(!same(await baseStore.readReservationTermination(b.projectId,{signal}),result))throw fail('CLOUD_BINDING_RESERVATION_TERMINATION_CHANGED');
  await guard();
  return {state:alreadyTerminated?'terminated-reserved-reservation-history':'terminated-reserved-reservation',cacheState:'revalidation-required',alreadyTerminated,termination,row:start};
 }
 return {bindReserved,verifyReservedBase,recoverReservedReceipt,sendReserved,verifyReservedResult,captureReservedResult,prepareResultAdoption,adoptReservedResult,verifyResultAdoption,resolveReservedResult,verifyResolvedResultForClosure,recordResolvedClosure,prepareBaseClosure,recordBaseClosure,verifyBaseClosure,prepareClaimTermination,terminateReservedClaim,terminateReservedReservation,recoverCompletedRequest,beginNextWorkingCopy};
});
