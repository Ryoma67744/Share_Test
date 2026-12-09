/* Development-only recovery gate and opt-in local baseline marker.
 * No save, upload, journal deletion, new request ID, or Viewer integration. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-save-preflight.js'):root.CloudSavePreflight,node?require('./cloud-document.js'):root.CloudDocument);
 if(node)module.exports=api;else root.CloudPendingRecovery=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(preflight,doc){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const rev=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
 function same(a,b){
  if(a===b)return true;
  if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>same(v,b[i]));
  if(!obj(a)||!obj(b))return false;
  const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
  return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&same(a[k],b[k]));
 }
 async function runRecovery({journal,storage,client,masterPassword,projectId,signal,subtle,maxBytes}={},recordMarker=false,reconcileMarker=false,retainEvidence=false,recordFence=false){
  if(recordFence&&typeof storage?.commitCloudWriteFence!=='function')throw fail('CLOUD_RECOVERY_FENCE_DISABLED');
  if(retainEvidence&&typeof journal?.retainVerification!=='function')throw fail('CLOUD_RECOVERY_RESOLUTION_DISABLED');
  if(reconcileMarker&&typeof storage?.readCloudAdoptionMarker!=='function')throw fail('CLOUD_RECOVERY_ADOPTION_DISABLED');
  if(recordMarker&&typeof storage?.commitCloudAdoptionMarker!=='function')throw fail('CLOUD_RECOVERY_ADOPTION_DISABLED');
  if(!uuid(projectId)||!journal||typeof journal.read!=='function'||!client||['recoverReceipt','getProject','readSession','download'].some(k=>typeof client[k]!=='function')||typeof masterPassword!=='string'||!masterPassword.trim())throw fail('CLOUD_RECOVERY_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_RECOVERY_CANCELLED');};
  active();const observed=await journal.read(projectId);active();
  if(!observed)return {state:'no-local-record'};
  const row=structuredClone(observed),input=row.input;
  if(row.protocol!==1||row.state!=='pending'||row.projectId!==projectId||!Number.isFinite(Date.parse(row.createdAt))||!input||input.projectId!==projectId||!uuid(input.requestId)||!rev(input.expectedRevision)||!rev(input.expectedStorageRevision)||typeof input.localId!=='string'||!input.localId||typeof input.displayName!=='string'||!input.displayName.trim()||input.displayName!==input.displayName.trim())throw fail('CLOUD_RECOVERY_JOURNAL');
  if(Object.keys(input).sort().join(',')!==['projectId','requestId','expectedRevision','localId','expectedStorageRevision','displayName','document','assetPaths'].sort().join(',')||input.displayName.length>300)throw fail('CLOUD_RECOVERY_JOURNAL');
  doc.validateDocument(input);
  if(input.document.originalManifest.requestId!==input.requestId||input.document.project.displayName?.trim()!==input.displayName)throw fail('CLOUD_RECOVERY_JOURNAL');
  async function checkJournal(){
   active();const current=await journal.read(projectId);active();
   if(!same(current,row))throw fail('CLOUD_RECOVERY_JOURNAL_CHANGED');
  }
  let marker=null,preparedStorage=storage,exactBaseline=null;
  let checkMarker=async()=>{};
  if(reconcileMarker){
   const first=await storage.readCloudAdoptionMarker(projectId);active();
   if(!first)return {state:'no-local-marker',requestId:input.requestId};
   const digest=await preflight.pendingDigest(input,{subtle,signal});
   marker=structuredClone(first.marker);
   if(first.state!=='baseline-present'||!marker||marker.id!=='cloud-adoption-v1:'+projectId||marker.protocol!==1||marker.kind!=='cloud-adoption-development'||marker.projectId!==projectId||marker.requestId!==input.requestId||marker.localId!==input.localId||
      marker.expectedStorageRevision!==input.expectedStorageRevision||marker.adoptedStorageRevision!==input.expectedStorageRevision+1||marker.remoteRevision!==input.expectedRevision+1||marker.payloadSha256!==digest||!Number.isFinite(Date.parse(marker.committedAt)))throw fail('CLOUD_RECOVERY_MARKER_MISMATCH');
   checkMarker=async()=>{
    active();const current=await storage.readCloudAdoptionMarker(projectId);active();
    if(!current||current.state!=='baseline-present'||!same(current.marker,marker))throw fail('CLOUD_RECOVERY_MARKER_CHANGED');
   };
   // Read-only except for lifetime-managed borrowing. Undo only the two
   // known marker bookkeeping fields on a detached copy; never persist it.
   preparedStorage={
    async getProject(id){
     if(id!==input.localId)throw fail('CLOUD_RECOVERY_MARKER_MISMATCH');
     await checkMarker();const p=await storage.getProject(id);active();
     if(!p||p.id!==id||p.storageRevision!==marker.adoptedStorageRevision||p.updatedAt!==marker.committedAt)throw fail('CLOUD_RECOVERY_MARKER_CHANGED');
     if(exactBaseline===null)exactBaseline=structuredClone(p);
     else if(!same(exactBaseline,p))throw fail('CLOUD_RECOVERY_MARKER_CHANGED');
     const normalized=structuredClone(p);
     normalized.storageRevision=input.expectedStorageRevision;
     if(Object.prototype.hasOwnProperty.call(input.document.project,'updatedAt'))normalized.updatedAt=input.document.project.updatedAt;
     else delete normalized.updatedAt;
     await checkMarker();return normalized;
    },
    beginBlobLease:settings=>storage.beginBlobLease(settings),
    getBlobWithLease:(id,lease)=>storage.getBlobWithLease(id,lease),
    finishBlobLease:(lease,settings)=>storage.finishBlobLease(lease,settings)
   };
  }
  // Never generate a request ID or send an upload/save. Only the original
  // persisted payload is eligible for the read-only receipt RPC.
  const receipt=await client.recoverReceipt(masterPassword,structuredClone(input),{signal});active();
  await checkJournal();await checkMarker();
  if(receipt===null)return {state:'unresolved',requestId:input.requestId};
  if(!receipt||receipt.protocol!==1||receipt.id!==projectId||receipt.request_id!==input.requestId||receipt.revision!==input.expectedRevision+1||!Number.isFinite(Date.parse(receipt.updated_at)))throw fail('CLOUD_RECOVERY_RECEIPT');
  const savedReceipt=structuredClone(receipt);
  const result=await preflight.withPrepared({storage:preparedStorage,localId:input.localId,expectedStorageRevision:input.expectedStorageRevision,projectId,requestId:input.requestId,signal,subtle,maxBytes},async ctx=>{
   // Rebuild the original manifest and exact scientific document from
   // borrowed local bytes. Receipt alone is never permission to adopt.
   if(ctx.snapshot.displayName!==input.displayName||!same(ctx.snapshot.document,input.document)||!same(ctx.snapshot.assetPaths,[...input.assetPaths].sort()))throw fail('CLOUD_RECOVERY_PAYLOAD_CHANGED');
   await checkJournal();
   let session;
   const readers={receipt:savedReceipt,expectedRevision:input.expectedRevision,
    readRemote:()=>client.getProject(masterPassword,projectId,{signal}),
    readOriginal:async path=>{
     active();
     if(!session)session=await client.readSession(masterPassword,projectId,savedReceipt.revision,{signal});
     active();
     const asset=input.document.originalManifest.assets.find(a=>a.path===path);
     if(!asset)throw fail('CLOUD_RECOVERY_ASSET_SCOPE');
     return client.download(projectId,session,path,{signal,expectedBytes:asset.bytes,maxBytes});
    }};
   if(recordMarker)return ctx.commitPendingMarker({...readers,input,assertJournal:checkJournal});
   const checked=await ctx.verifyCommitted(readers);
   await checkJournal();await ctx.assertCurrent();
   if(recordFence){
    await checkMarker();await checkJournal();active();
    const fence=await storage.commitCloudWriteFence({marker:structuredClone(marker),baseline:structuredClone(exactBaseline)});
    if(!fence||fence.id!=='cloud-write-fence-v1:'+input.localId||fence.protocol!==1||fence.kind!=='cloud-write-fence-development'||!same(fence.marker,marker)||!Number.isFinite(Date.parse(fence.createdAt)))throw fail('CLOUD_RECOVERY_FENCE_MISMATCH');
    return {...checked,fence:structuredClone(fence)};
   }
   return checked;
  });
  await checkJournal();await checkMarker();
  if(retainEvidence){
   // Record only a historical observation. Even a successful CAS cannot
   // establish an atomic authority transition across the two databases.
   const retained=await journal.retainVerification({expectedRow:row,marker:structuredClone(marker)});active();
   if(!retained||retained.state!=='pending'||!same(retained.input,input)||retained.verification?.kind!=='verified-awaiting-authority'||retained.verification.payloadSha256!==marker.payloadSha256)throw fail('CLOUD_RECOVERY_VERIFICATION_RETAIN_FAILED');
   await checkMarker();
   return {state:'verification-retained-pending',marker:structuredClone(marker),assetCount:result.assetCount};
  }
  if(recordFence)return {state:'local-write-fenced-pending',fence:result.fence,assetCount:result.assetCount};
  if(reconcileMarker)return {state:'verified-marker-baseline',marker:structuredClone(marker),assetCount:result.assetCount};
  if(recordMarker)return {state:'baseline-marker-recorded',marker:result.marker,assetCount:result.assetCount};
  // This is an observation, not an adoption capability. The snapshot lease
  // is closed on return. Future adoption must repeat the checks under a
  // local CAS transaction and retain the journal on any ambiguous outcome.
  return {state:'verified-pending-adoption',projectId,requestId:input.requestId,localId:input.localId,expectedStorageRevision:input.expectedStorageRevision,revision:result.revision,assetCount:result.assetCount};
 }
 return {verifyPending:args=>runRecovery(args,false),recordPendingBaseline:args=>runRecovery(args,true),verifyRecordedBaseline:args=>runRecovery(args,false,true),retainRecordedVerification:args=>runRecovery(args,false,true,true),recordVerifiedWriteFence:args=>runRecovery(args,false,true,false,true)};
});
