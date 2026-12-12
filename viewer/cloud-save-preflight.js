/* Development-only save preflight, receipt gate and opt-in baseline/authority records.
 * No remote mutation, original deletion or runtime Viewer integration. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-migration-preview.js'):root.CloudMigrationPreview,node?require('./cloud-integrity.js'):root.CloudIntegrity,node?require('./cloud-document.js'):root.CloudDocument,node?require('./cloud-scientific-restore.js'):root.CloudScientificRestore);
 if(node)module.exports=api;else root.CloudSavePreflight=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(preview,integrity,doc,science){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const revision=v=>Number.isSafeInteger(v)&&v>=0;
 // Exact JSON payload binding, independent of property insertion order.
 // Array order remains significant; this is not a scientific fingerprint.
 function canonical(value){
  if(value===null||typeof value==='string'||typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value)))return JSON.stringify(value);
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value&&typeof value==='object'&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null))
   return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
  throw fail('CLOUD_PREFLIGHT_PAYLOAD');
 }
 async function pendingDigest(input,{subtle=globalThis.crypto?.subtle,signal}={}){
  if(signal?.aborted)throw fail('CLOUD_PREFLIGHT_CANCELLED');
  if(!subtle||typeof subtle.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
  const bytes=new TextEncoder().encode('cloud-adoption-payload-v1\n'+canonical(input));
  const raw=await subtle.digest('SHA-256',bytes);
  if(signal?.aborted)throw fail('CLOUD_PREFLIGHT_CANCELLED');
  if(raw.byteLength!==32)throw fail('CLOUD_HASH_INVALID');
  return Array.from(new Uint8Array(raw),b=>b.toString(16).padStart(2,'0')).join('');
 }
 async function withPrepared({storage,localId,expectedStorageRevision,projectId,requestId,signal,subtle,maxBytes},work){
  if(!storage||['getProject','beginBlobLease','getBlobWithLease','finishBlobLease'].some(k=>typeof storage[k]!=='function')||typeof localId!=='string'||!localId||!revision(expectedStorageRevision)||typeof work!=='function')throw fail('CLOUD_PREFLIGHT_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_PREFLIGHT_CANCELLED');};
  active();
  const initial=await storage.getProject(localId);active();
  if(!initial||initial.id!==localId||initial.storageRevision!==expectedStorageRevision)throw fail('CLOUD_PREFLIGHT_BASELINE');
  const project=structuredClone(initial),signature=JSON.stringify(project);
  const refs=preview.references(project);
  if(refs.issues.length)throw fail('CLOUD_PREFLIGHT_REFERENCES');
  science.scientific(project);
  // Existing lifetime-managed lease: borrow only, never putBlob or attach
  // a project. Explicit discard:false on close prevents even owned-byte cleanup.
  const lease=await storage.beginBlobLease({kind:'cloud-import',projectId:localId});
  let closed=false,committing=false,committedMarker=null;
  const current=async()=>{
   active();if(closed)throw fail('CLOUD_PREFLIGHT_CLOSED');
   const p=await storage.getProject(localId);active();
   if(closed||committedMarker||!p||p.id!==localId||p.storageRevision!==expectedStorageRevision||JSON.stringify(p)!==signature)throw fail('CLOUD_PREFLIGHT_LOCAL_CHANGED');
  };
  try{
   const records=new Map(),byPath=new Map();
   const options={signal,subtle,maxBytes};
   const manifest=await integrity.buildManifest({projectId,requestId,references:refs.entries,...options,
    readBlob:async id=>{
     active();const rec=await storage.getBlobWithLease(id,lease);active();
     if(!rec||rec.id!==id||!(rec.blob instanceof Blob))throw fail('CLOUD_PREFLIGHT_ORIGINAL');
     const frozen={id,blob:rec.blob};records.set(id,frozen);return frozen;
    }});
   for(const entry of manifest.entries){
    const ref=refs.entries.find(r=>r.label===entry.label),rec=records.get(ref.blobId);
    if(!byPath.has(entry.path))byPath.set(entry.path,rec.blob);
   }
   const serialized=doc.serialize({project,manifest,projectId,referenceBindings:refs.entries,expectedStorageRevision});
   // Validate a detached restoration with distinct local IDs; this detects
   // old scientific identities that would depend on original device IDs.
   await science.verifyRoundTrip({project,projectId,manifest,referenceBindings:refs.entries,expectedStorageRevision,localId:'detached-candidate',...options,
    readOriginal:async path=>({id:'verified-'+path.split('/').pop(),path,blob:byPath.get(path)})});
   await current();
   const frozen=structuredClone(serialized),manifestCopy=structuredClone(manifest);
   async function getOriginal(path){
    await current();
    const a=manifestCopy.assets.find(x=>x.path===path);
    if(!a)throw fail('CLOUD_PREFLIGHT_PATH');
    const b=byPath.get(path);await integrity.verifyOriginal(a,b,options);active();
    if(closed)throw fail('CLOUD_PREFLIGHT_CLOSED');
    return b;
   }
   // Remote callbacks must perform authenticated reads, not writes. Verify
   // exact receipt, every remote byte, and both baselines again afterwards.
   async function verifyCommitted({receipt,expectedRevision,readRemote,readOriginal}){
    if(typeof readRemote!=='function'||typeof readOriginal!=='function')throw fail('CLOUD_PREFLIGHT_READERS');
    await current();
    const check=remote=>integrity.verifyReceipt({projectId,requestId,expectedRevision,displayName:frozen.displayName,document:frozen.document,manifest:manifestCopy,receipt,remote});
    check(await readRemote());
    for(const asset of manifestCopy.assets){
     active();const b=await readOriginal(asset.path);active();
     await integrity.verifyOriginal(asset,b,options);
    }
    const result=check(await readRemote());await current();
    return result;
   }
   // The marker is committed only through this fresh verification and live
   // borrowed lease. Never expose the lease or accept a caller-supplied hash.
   async function commitPendingMarker({input,receipt,readRemote,readOriginal,assertJournal}={}){
    if(typeof storage.commitCloudAdoptionMarker!=='function'||typeof assertJournal!=='function'||committing||committedMarker)throw fail('CLOUD_PREFLIGHT_ADOPTION_DISABLED_OR_BUSY');
    committing=true;
    try{
     const payload=structuredClone(input),received=structuredClone(receipt);
     const keys=['projectId','requestId','expectedRevision','localId','expectedStorageRevision','displayName','document','assetPaths'];
     if(!payload||Object.keys(payload).sort().join(',')!==keys.sort().join(',')||payload.projectId!==projectId||payload.requestId!==requestId||payload.localId!==localId||payload.expectedStorageRevision!==expectedStorageRevision||
        !revision(payload.expectedRevision)||payload.expectedRevision>=Number.MAX_SAFE_INTEGER||
        payload.displayName!==frozen.displayName||canonical(payload.document)!==canonical(frozen.document)||!Array.isArray(payload.assetPaths)||canonical([...payload.assetPaths].sort())!==canonical(frozen.assetPaths))throw fail('CLOUD_PREFLIGHT_PAYLOAD');
     doc.validateDocument(payload);
     const payloadSha256=await pendingDigest(payload,options);
     await assertJournal();await current();
     const verified=await verifyCommitted({receipt:received,expectedRevision:payload.expectedRevision,readRemote,readOriginal});
     await assertJournal();await current();active();
     const marker=await storage.commitCloudAdoptionMarker({baseline:structuredClone(project),lease,projectId,requestId,remoteRevision:verified.revision,payloadSha256});
     if(!marker||marker.protocol!==1||marker.projectId!==projectId||marker.requestId!==requestId||marker.localId!==localId||marker.remoteRevision!==verified.revision||marker.expectedStorageRevision!==expectedStorageRevision||marker.adoptedStorageRevision!==expectedStorageRevision+1||marker.payloadSha256!==payloadSha256||!Number.isFinite(Date.parse(marker.committedAt)))throw fail('CLOUD_PREFLIGHT_MARKER_MISMATCH');
     committedMarker=structuredClone(marker);
     await assertJournal();await checkCommittedLocal();
     return {marker:structuredClone(committedMarker),assetCount:verified.assetCount};
    }finally{committing=false;}
   }
   async function checkCommittedLocal(){
    active();if(closed||!committedMarker)throw fail('CLOUD_PREFLIGHT_CLOSED');
    const p=await storage.getProject(localId);active();
    if(canonical(p)!==canonical({...project,storageRevision:committedMarker.adoptedStorageRevision,updatedAt:committedMarker.committedAt}))throw fail('CLOUD_PREFLIGHT_LOCAL_CHANGED');
   }
   // Authority selection binds a cloud identity to an immutable, verified
   // historical baseline. The lease never escapes this verification gate.
   // It does not authorize pending resolution or use of a possibly stale cache.
   async function commitPendingAuthority({input,baseline,marker,fence,receipt,readRemote,readOriginal,assertJournal}={}){
    if(typeof storage.commitCloudAuthority!=='function'||typeof assertJournal!=='function'||committing||committedMarker)throw fail('CLOUD_PREFLIGHT_AUTHORITY_DISABLED_OR_BUSY');
    committing=true;
    try{
     const payload=structuredClone(input),local=structuredClone(baseline),m=structuredClone(marker),f=structuredClone(fence);
     const received=structuredClone(receipt);
     const keys=['projectId','requestId','expectedRevision','localId','expectedStorageRevision','displayName','document','assetPaths'];
     if(!payload||Object.keys(payload).sort().join(',')!==keys.sort().join(',')||payload.projectId!==projectId||payload.requestId!==requestId||payload.localId!==localId||payload.expectedStorageRevision!==expectedStorageRevision||payload.expectedRevision!==0||
        payload.displayName!==frozen.displayName||canonical(payload.document)!==canonical(frozen.document)||!Array.isArray(payload.assetPaths)||canonical([...payload.assetPaths].sort())!==canonical(frozen.assetPaths))throw fail('CLOUD_PREFLIGHT_PAYLOAD');
     doc.validateDocument(payload);
     const digest=await pendingDigest(payload,options);
     if(!m||m.projectId!==projectId||m.localId!==localId||m.requestId!==requestId||m.payloadSha256!==digest||m.remoteRevision!==1||m.expectedStorageRevision!==expectedStorageRevision||m.adoptedStorageRevision!==expectedStorageRevision+1||
        canonical(local)!==canonical({...project,storageRevision:m.adoptedStorageRevision,updatedAt:m.committedAt})||!f||canonical(f.marker)!==canonical(m))throw fail('CLOUD_PREFLIGHT_AUTHORITY_BINDING');
     await assertJournal();await current();
     const verified=await verifyCommitted({receipt:received,expectedRevision:0,readRemote,readOriginal});
     await assertJournal();await current();active();
     const authority=await storage.commitCloudAuthority({baseline:local,lease,marker:m,fence:f,receipt:received});
     // The caller must read back the durable row and observe the cloud again.
     // A lost reply leaves the record, fence and original pending request intact.
     return {authority,assetCount:verified.assetCount};
    }finally{committing=false;}
   }
   const result=await work({snapshot:structuredClone(frozen),manifest:structuredClone(manifestCopy),assertCurrent:current,getOriginal,verifyCommitted,
    ...(typeof storage.commitCloudAdoptionMarker==='function'?{commitPendingMarker}:{}),
    ...(typeof storage.commitCloudAuthority==='function'?{commitPendingAuthority}:{})});
   if(committing)throw fail('CLOUD_PREFLIGHT_ADOPTION_DISABLED_OR_BUSY');
   if(committedMarker)await checkCommittedLocal();else await current();
   return result;
  }finally{
   closed=true;
   await storage.finishBlobLease(lease,{discard:false});
  }
 }
 return {withPrepared,pendingDigest};
});
