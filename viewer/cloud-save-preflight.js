/* Development-only save preflight and receipt gate. No remote mutation,
 * project writes, original deletion, or runtime Viewer integration. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-migration-preview.js'):root.CloudMigrationPreview,node?require('./cloud-integrity.js'):root.CloudIntegrity,node?require('./cloud-document.js'):root.CloudDocument,node?require('./cloud-scientific-restore.js'):root.CloudScientificRestore);
 if(node)module.exports=api;else root.CloudSavePreflight=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(preview,integrity,doc,science){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const revision=v=>Number.isSafeInteger(v)&&v>=0;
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
  let closed=false;
  const current=async()=>{
   active();if(closed)throw fail('CLOUD_PREFLIGHT_CLOSED');
   const p=await storage.getProject(localId);active();
   if(closed||!p||p.id!==localId||p.storageRevision!==expectedStorageRevision||JSON.stringify(p)!==signature)throw fail('CLOUD_PREFLIGHT_LOCAL_CHANGED');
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
   const result=await work({snapshot:structuredClone(frozen),manifest:structuredClone(manifestCopy),assertCurrent:current,getOriginal,verifyCommitted});
   await current();return result;
  }finally{
   closed=true;
   await storage.finishBlobLease(lease,{discard:false});
  }
 }
 return {withPrepared};
});
