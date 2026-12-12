/* Development-only private cloud readback for a detached candidate. No local
 * DB, journal, authority change, save, upload or Viewer activation. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-document.js'):root.CloudDocument,
  node?require('./cloud-scientific-restore.js'):root.CloudScientificRestore,
  node?require('./cloud-migration-preview.js'):root.CloudMigrationPreview);
 if(node)module.exports=api;else root.CloudLatestCandidate=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(doc,science,preview){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const localId=v=>typeof v==='string'&&v.trim()!==''&&!v.includes('/')&&!['__proto__','constructor','prototype'].includes(v);
 const positive=v=>Number.isSafeInteger(v)&&v>0;
 const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
 const limit=256*1024*1024;
 function same(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  if(Array.isArray(a))return a.length===b.length&&a.every((v,i)=>same(v,b[i]));
  const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
  return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&same(a[k],b[k]));
 }
 function snapshot(remote,projectId){
  if(!remote||remote.protocol!==1||remote.id!==projectId||!positive(remote.revision)||remote.revision===Number.MAX_SAFE_INTEGER||
     typeof remote.display_name!=='string'||!remote.display_name.trim()||remote.display_name!==remote.display_name.trim()||remote.display_name.length>300||!stamp(remote.updated_at))throw fail('CLOUD_LATEST_REMOTE');
  // Snapshot reviewed fields only. Raw RPC metadata and capabilities are not
  // part of either the candidate or the comparison contract.
  const value=structuredClone({protocol:1,id:remote.id,revision:remote.revision,display_name:remote.display_name,
   document:remote.document,asset_paths:remote.asset_paths,updated_at:remote.updated_at});
  doc.validateDocument({document:value.document,projectId,assetPaths:value.asset_paths});
  if(typeof value.document.project.displayName!=='string'||value.document.project.displayName.trim()!==value.display_name)throw fail('CLOUD_LATEST_REMOTE');
  return value;
 }
 function scopedSession(value,projectId,revision){
  if(!value||value.protocol!==1||value.bucket!=='cloud-originals-v1'||value.project_id!==projectId||value.revision!==revision||
     typeof value.token!=='string'||!/^[0-9a-f]{64}$/.test(value.token)||!stamp(value.expires_at)||Date.parse(value.expires_at)<=Date.now())throw fail('CLOUD_LATEST_SESSION');
  return {protocol:1,bucket:value.bucket,project_id:projectId,revision,token:value.token,expires_at:value.expires_at};
 }
 async function verifyLatestCloud({enableDevelopment=false,client,masterPassword,projectId,candidateId,signal,subtle,maxBytes=limit,maxTotalBytes=limit}={}){
  if(enableDevelopment!==true)throw fail('CLOUD_LATEST_DISABLED');
  if(!uuid(projectId)||!localId(candidateId)||typeof masterPassword!=='string'||!masterPassword.trim()||!client||
     ['getProject','readSession','download'].some(k=>typeof client[k]!=='function')||!positive(maxBytes)||!positive(maxTotalBytes))throw fail('CLOUD_LATEST_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_LATEST_CANCELLED');};
  active();const remote=await client.getProject(masterPassword,projectId,{signal});active();
  const original=snapshot(remote,projectId),manifest=original.document.originalManifest;
  // Count distinct manifest assets, not references. Subtraction avoids an
  // overflowing sum, and no capability or transfer starts before this gate.
  let totalBytes=0;
  for(const asset of manifest.assets){
   if(asset.bytes>maxBytes||asset.bytes>maxTotalBytes-totalBytes)throw fail('CLOUD_LATEST_SIZE_LIMIT');
   totalBytes+=asset.bytes;
  }
  let session=null;
  if(manifest.assets.length){
   const ticket=await client.readSession(masterPassword,projectId,original.revision,{signal});active();
   session=scopedSession(ticket,projectId,original.revision);
  }
  const assets=new Map(manifest.assets.map((asset,i)=>[asset.path,{asset,id:candidateId+'-cloud-original-'+i}])),cache=new Map();
  async function readOriginal(path){
   active();
   const found=assets.get(path);
   if(!found)throw fail('CLOUD_LATEST_REMOTE');
   if(cache.has(path))return cache.get(path);
   scopedSession(session,projectId,original.revision);
   const blob=await client.download(projectId,structuredClone(session),path,{signal,expectedBytes:found.asset.bytes,maxBytes});active();
   const record={id:found.id,path,blob};cache.set(path,record);return record;
  }
  // restoreCandidate requests assets sequentially and verifies their exact
  // bytes and SHA-256. Scientific round-trip reuses those in-memory blobs;
  // it never downloads an original twice or modifies a stored project.
  const restored=await doc.restoreCandidate({document:original.document,projectId,assetPaths:original.asset_paths,localId:candidateId,readOriginal,subtle,signal,maxBytes});active();
  const refs=preview.references(restored);
  if(refs.issues.length)throw fail('CLOUD_LATEST_SCIENCE_MISMATCH');
  const checked=await science.verifyRoundTrip({project:{...restored,storageRevision:0},projectId,manifest,referenceBindings:refs.entries,expectedStorageRevision:0,localId:candidateId,readOriginal,subtle,signal,maxBytes});active();
  const finalRefs=preview.references(checked.project);
  if(finalRefs.issues.length)throw fail('CLOUD_LATEST_SCIENCE_MISMATCH');
  const serialized=doc.serialize({project:{...checked.project,storageRevision:0},projectId,manifest,referenceBindings:finalRefs.entries,expectedStorageRevision:0});
  // verifyRoundTrip compares its own serialized candidate. Separately bind
  // every scientific field to the originally fetched cloud document.
  if(serialized.displayName!==original.display_name||!same(serialized.document,original.document))throw fail('CLOUD_LATEST_SCIENCE_MISMATCH');
  active();const after=await client.getProject(masterPassword,projectId,{signal});active();
  if(!same(snapshot(after,projectId),original))throw fail('CLOUD_LATEST_REMOTE_CHANGED');
  return {state:'verified-cloud-candidate',cacheState:'verified-at-observation',projectId,observedRevision:original.revision,
   project:checked.project,originals:manifest.assets.map(asset=>cache.get(asset.path)),assetCount:manifest.assets.length,totalBytes};
 }
 return {verifyLatestCloud};
});
