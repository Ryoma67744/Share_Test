/* Development-only cloud authority selection. No remote save, UI activation,
 * cache replacement, original deletion or pending resolution. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-save-preflight.js'):root.CloudSavePreflight,
  node?require('./cloud-document.js'):root.CloudDocument,node?require('./cloud-integrity.js'):root.CloudIntegrity);
 if(node)module.exports=api;else root.CloudAuthority=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(preflight,doc,integrity){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const rev=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
 function same(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  if(Array.isArray(a))return a.length===b.length&&a.every((v,i)=>same(v,b[i]));
  const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
  return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&same(a[k],b[k]));
 }
 async function run({enableDevelopment=false,journal,storage,client,masterPassword,projectId,signal,subtle,maxBytes}={},adopt=false){
  if(adopt&&(enableDevelopment!==true||typeof storage?.commitCloudAuthority!=='function'))throw fail('CLOUD_AUTHORITY_DISABLED');
  if(!uuid(projectId)||typeof journal?.read!=='function'||!storage||['readCloudAdoptionMarker','readCloudWriteFence','readCloudAuthority'].some(k=>typeof storage[k]!=='function')||
     !client||['recoverReceipt','getProject','readSession','download'].some(k=>typeof client[k]!=='function')||typeof masterPassword!=='string'||!masterPassword.trim())throw fail('CLOUD_AUTHORITY_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_AUTHORITY_CANCELLED');};
  active();const observed=await journal.read(projectId);active();
  if(!observed)return {state:'no-local-record'};
  const row=structuredClone(observed),input=row.input;
  const keys=['projectId','requestId','expectedRevision','localId','expectedStorageRevision','displayName','document','assetPaths'];
  if(row.protocol!==1||row.state!=='pending'||row.projectId!==projectId||!Number.isFinite(Date.parse(row.createdAt))||!input||Object.keys(input).sort().join(',')!==keys.sort().join(',')||
     input.projectId!==projectId||!uuid(input.requestId)||input.expectedRevision!==0||!rev(input.expectedStorageRevision)||typeof input.localId!=='string'||!input.localId||
     typeof input.displayName!=='string'||!input.displayName.trim()||input.displayName!==input.displayName.trim()||input.displayName.length>300)throw fail('CLOUD_AUTHORITY_JOURNAL');
  doc.validateDocument(input);
  if(input.document.originalManifest.requestId!==input.requestId||input.document.project.displayName?.trim()!==input.displayName)throw fail('CLOUD_AUTHORITY_JOURNAL');
  const digest=await preflight.pendingDigest(input,{subtle,signal});active();
  const first=await storage.readCloudAdoptionMarker(projectId);active();
  const marker=first&&structuredClone(first.marker);
  if(first?.state!=='baseline-present'||!marker||marker.id!=='cloud-adoption-v1:'+projectId||marker.protocol!==1||marker.kind!=='cloud-adoption-development'||
     marker.projectId!==projectId||marker.localId!==input.localId||marker.requestId!==input.requestId||marker.remoteRevision!==1||marker.expectedStorageRevision!==input.expectedStorageRevision||
     marker.adoptedStorageRevision!==input.expectedStorageRevision+1||marker.payloadSha256!==digest||!Number.isFinite(Date.parse(marker.committedAt)))throw fail('CLOUD_AUTHORITY_MARKER');
  const fence=structuredClone(await storage.readCloudWriteFence(input.localId));active();
  if(!fence||fence.id!=='cloud-write-fence-v1:'+input.localId||fence.protocol!==1||fence.kind!=='cloud-write-fence-development'||!same(fence.marker,marker)||!Number.isFinite(Date.parse(fence.createdAt)))throw fail('CLOUD_AUTHORITY_FENCE');
  let recorded=null,exactBaseline=null,received=null;
  function checkAuthority(a){
   if(!a||a.id!=='cloud-authority-v1:'+input.localId||a.protocol!==1||a.kind!=='cloud-authority-development'||a.authority!=='cloud'||a.projectId!==projectId||a.localId!==input.localId||a.requestId!==input.requestId||
      a.verifiedRevision!==1||a.payloadSha256!==digest||a.localStorageRevision!==marker.adoptedStorageRevision||a.dbVersion!==7||a.writerProtocol!==1||a.cachePolicy!=='revalidate-before-use'||
      !same(a.marker,marker)||!same(a.fence,fence)||!Number.isFinite(Date.parse(a.committedAt))||(received&&!same(a.receipt,received)))throw fail('CLOUD_AUTHORITY_BINDING');
  }
  async function readAuthority(){
   const found=await storage.readCloudAuthority(input.localId);active();
   if(!found){if(recorded)throw fail('CLOUD_AUTHORITY_CHANGED');return null;}
   checkAuthority(found.authority);
   if(recorded&&!same(found.authority,recorded))throw fail('CLOUD_AUTHORITY_CHANGED');
   if(exactBaseline&&!same(found.baseline,exactBaseline))throw fail('CLOUD_AUTHORITY_LOCAL_CHANGED');
   recorded=structuredClone(found.authority);return found;
  }
  await readAuthority();
  if(!adopt&&!recorded)return {state:'no-cloud-authority',projectId,localId:input.localId};
  async function stable(){
   active();const current=await journal.read(projectId);active();
   if(!same(current,row))throw fail('CLOUD_AUTHORITY_JOURNAL_CHANGED');
   const m=await storage.readCloudAdoptionMarker(projectId);active();
   if(m?.state!=='baseline-present'||!same(m.marker,marker))throw fail('CLOUD_AUTHORITY_MARKER_CHANGED');
   const f=await storage.readCloudWriteFence(input.localId);active();
   if(!same(f,fence))throw fail('CLOUD_AUTHORITY_FENCE_CHANGED');
   await readAuthority();
  }
  const receipt=await client.recoverReceipt(masterPassword,structuredClone(input),{signal});active();
  await stable();
  if(receipt===null)return {state:'unresolved',projectId,requestId:input.requestId};
  if(!receipt||receipt.protocol!==1||receipt.id!==projectId||receipt.request_id!==input.requestId||receipt.revision!==1||!Number.isFinite(Date.parse(receipt.updated_at)))throw fail('CLOUD_AUTHORITY_RECEIPT');
  // Whitelist receipt fields: capabilities or credentials from a callback
  // are never persisted in the authority row.
  received={protocol:1,id:receipt.id,request_id:receipt.request_id,revision:receipt.revision,updated_at:receipt.updated_at};
  if(recorded)checkAuthority(recorded);
  const preparedStorage={
   async getProject(id){
    if(id!==input.localId)throw fail('CLOUD_AUTHORITY_LOCAL_CHANGED');
    await stable();const p=await storage.getProject(id);active();
    if(!p||p.id!==id||p.storageRevision!==marker.adoptedStorageRevision||p.updatedAt!==marker.committedAt)throw fail('CLOUD_AUTHORITY_LOCAL_CHANGED');
    if(exactBaseline===null)exactBaseline=structuredClone(p);
    else if(!same(p,exactBaseline))throw fail('CLOUD_AUTHORITY_LOCAL_CHANGED');
    const normalized=structuredClone(p);normalized.storageRevision=input.expectedStorageRevision;
    if(Object.prototype.hasOwnProperty.call(input.document.project,'updatedAt'))normalized.updatedAt=input.document.project.updatedAt;
    else delete normalized.updatedAt;
    await stable();return normalized;
   },
   beginBlobLease:settings=>storage.beginBlobLease(settings),
   getBlobWithLease:(id,lease)=>storage.getBlobWithLease(id,lease),
   finishBlobLease:(lease,settings)=>storage.finishBlobLease(lease,settings),
   ...(adopt?{commitCloudAuthority:settings=>storage.commitCloudAuthority(settings)}:{})
  };
  function remoteRevision(remote){
   if(!remote||remote.protocol!==1||remote.id!==projectId||!rev(remote.revision)||remote.revision<1)throw fail('CLOUD_AUTHORITY_REMOTE');
   return remote.revision;
  }
  // Every retry rebuilds the scientific local snapshot and hashes every local
  // original. Only a recorded binding may survive a legitimately newer cloud.
  return preflight.withPrepared({storage:preparedStorage,localId:input.localId,expectedStorageRevision:input.expectedStorageRevision,projectId,requestId:input.requestId,signal,subtle,maxBytes},async ctx=>{
   if(ctx.snapshot.displayName!==input.displayName||!same(ctx.snapshot.document,input.document)||!same(ctx.snapshot.assetPaths,[...input.assetPaths].sort()))throw fail('CLOUD_AUTHORITY_PAYLOAD_CHANGED');
   await stable();
   let session;
   const readers={receipt:received,expectedRevision:0,
    readRemote:()=>client.getProject(masterPassword,projectId,{signal}),
    readOriginal:async path=>{
     active();
     if(!session)session=await client.readSession(masterPassword,projectId,1,{signal});
     active();const asset=input.document.originalManifest.assets.find(a=>a.path===path);
     if(!asset)throw fail('CLOUD_AUTHORITY_ASSET_SCOPE');
     return client.download(projectId,session,path,{signal,expectedBytes:asset.bytes,maxBytes});
    }};
   const before=await readers.readRemote();active();const beforeRevision=remoteRevision(before);
   if(!recorded||beforeRevision===1){
    if(adopt){
     const result=await ctx.commitPendingAuthority({...readers,input,baseline:structuredClone(exactBaseline),marker,fence,assertJournal:stable});
     active();checkAuthority(result.authority);
     if(recorded&&!same(result.authority,recorded))throw fail('CLOUD_AUTHORITY_CHANGED');
     recorded=structuredClone(result.authority);
    }else await ctx.verifyCommitted(readers);
   }
   // A final read cannot create a distributed transaction. Always persist a
   // revalidation policy, never a durable "latest" or new-save permission.
   await stable();await ctx.assertCurrent();
   const after=await readers.readRemote();active();const observedRevision=remoteRevision(after);
   if(observedRevision<beforeRevision)throw fail('CLOUD_AUTHORITY_REMOTE_REGRESSION');
   if(observedRevision===1)integrity.verifyReceipt({projectId,requestId:input.requestId,expectedRevision:0,displayName:input.displayName,document:input.document,manifest:ctx.manifest,receipt:received,remote:after});
   await stable();await ctx.assertCurrent();
   if(!recorded)throw fail('CLOUD_AUTHORITY_NOT_RECORDED');
   return {state:'cloud-authority-recorded-pending',authority:structuredClone(recorded),observedRevision,
    cacheState:observedRevision===1?'verified-at-observation':'refresh-required',assetCount:ctx.manifest.assets.length};
  });
 }
 return {adoptVerifiedAuthority:args=>run(args,true),verifyRecordedAuthority:args=>run(args,false)};
});
