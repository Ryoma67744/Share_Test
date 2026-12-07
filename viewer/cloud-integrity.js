/* Development-only: byte manifest and verified save acknowledgement.
 * No network calls, migration, deletion or local state updates. */
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CloudIntegrity=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
 const revision=v=>Number.isSafeInteger(v)&&v>=0;
 const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const nonempty=v=>typeof v==='string'&&v.trim()!=='';
 function checkSignal(signal){if(signal?.aborted)throw fail('CLOUD_INTEGRITY_CANCELLED');}
 function identity(projectId,requestId){if(!uuid(projectId)||!uuid(requestId))throw fail('CLOUD_INTEGRITY_ID');}
 function sameJSON(a,b){
  if(a===b)return true;
  if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>sameJSON(v,b[i]));
  if(!obj(a)||!obj(b))return false;
  const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
  return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&sameJSON(a[k],b[k]));
 }
 function validPath(projectId,path,sha){
  return typeof path==='string'&&path.startsWith(projectId+'/')&&uuid(path.split('/')[1])&&path===projectId+'/'+path.split('/')[1]+'/'+sha+'.bin';
 }
 async function hashBlob(blob,{subtle=globalThis.crypto?.subtle,signal,maxBytes=256*1024*1024}={}){
  checkSignal(signal);
  if(!(blob instanceof Blob)||!Number.isSafeInteger(blob.size)||blob.size<=0)throw fail('CLOUD_ORIGINAL_MISSING');
  if(!Number.isSafeInteger(maxBytes)||maxBytes<=0||blob.size>maxBytes)throw fail('CLOUD_ORIGINAL_SIZE_LIMIT');
  if(!subtle||typeof subtle.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
  const bytes=await blob.arrayBuffer();checkSignal(signal);
  const raw=await subtle.digest('SHA-256',bytes);checkSignal(signal);
  const sha=Array.from(new Uint8Array(raw),v=>v.toString(16).padStart(2,'0')).join('');
  if(!digest(sha))throw fail('CLOUD_HASH_INVALID');
  return sha;
 }
 // The caller must pin the full local snapshot and collect references using
 // the schema-aware preview. This is not permission to migrate a candidate.
 async function buildManifest({projectId,requestId,references,readBlob,signal,subtle,maxBytes}){
  identity(projectId,requestId);
  if(!Array.isArray(references)||typeof readBlob!=='function')throw fail('CLOUD_MANIFEST_INPUT');
  const ids=new Set(), labels=new Set(), entries=[], assets=new Map(), hashes=new Map();
  for(const ref of references){
   checkSignal(signal);
   if(!obj(ref)||!nonempty(ref.blobId)||!nonempty(ref.label)||labels.has(ref.label))throw fail('CLOUD_MANIFEST_REFERENCE');
   labels.add(ref.label);ids.add(ref.blobId);
  }
  // Read one distinct Blob at a time; identical bytes share an immutable path.
  for(const id of ids){
   checkSignal(signal);const record=await readBlob(id);checkSignal(signal);
   if(!record||record.id!==id)throw fail('CLOUD_ORIGINAL_MISSING');
   const sha=await hashBlob(record.blob,{subtle,signal,maxBytes});
   const asset={path:projectId+'/'+requestId+'/'+sha+'.bin',sha256:sha,bytes:record.blob.size};
   const prior=assets.get(asset.path);
   if(prior&&prior.bytes!==asset.bytes)throw fail('CLOUD_MANIFEST_HASH_COLLISION');
   assets.set(asset.path,asset);hashes.set(id,asset.path);
  }
  for(const ref of references)entries.push({label:ref.label,path:hashes.get(ref.blobId)});
  return {protocol:1,projectId,requestId,entries,assets:[...assets.values()].sort((a,b)=>a.path.localeCompare(b.path))};
 }
 function validateManifest(m,projectId){
  if(!uuid(projectId)||!obj(m)||m.protocol!==1||m.projectId!==projectId||!uuid(m.requestId)||!Array.isArray(m.entries)||!Array.isArray(m.assets))throw fail('CLOUD_MANIFEST_INVALID');
  const paths=new Map(),labels=new Set(),used=new Set();
  for(const a of m.assets){
   if(!obj(a)||!digest(a.sha256)||!Number.isSafeInteger(a.bytes)||a.bytes<=0||!validPath(projectId,a.path,a.sha256)||paths.has(a.path))throw fail('CLOUD_MANIFEST_ASSET');
   paths.set(a.path,a);
  }
  for(const e of m.entries){
   if(!obj(e)||!nonempty(e.label)||labels.has(e.label)||!paths.has(e.path))throw fail('CLOUD_MANIFEST_REFERENCE');
   labels.add(e.label);used.add(e.path);
  }
  if(used.size!==paths.size)throw fail('CLOUD_MANIFEST_UNREFERENCED');
  return [...paths.keys()].sort();
 }
 async function verifyOriginal(asset,blob,options={}){
  if(!obj(asset)||!digest(asset.sha256)||!(blob instanceof Blob)||blob.size!==asset.bytes)throw fail('CLOUD_ORIGINAL_MISMATCH');
  if(await hashBlob(blob,options)!==asset.sha256)throw fail('CLOUD_ORIGINAL_MISMATCH');
  return true;
 }
 // Save acknowledgement is deliberately distinct from updating local state.
 // A subsequent revision (even legitimate) requires reconciliation, not success.
 function verifyReceipt({projectId,requestId,expectedRevision,displayName,document,manifest,receipt,remote}){
  identity(projectId,requestId);
  if(!revision(expectedRevision)||expectedRevision===Number.MAX_SAFE_INTEGER||!nonempty(displayName)||!obj(document))throw fail('CLOUD_RECEIPT_INPUT');
  const paths=validateManifest(manifest,projectId);
  if(manifest.requestId!==requestId||!sameJSON(document.originalManifest,manifest))throw fail('CLOUD_RECEIPT_MANIFEST');
  const next=expectedRevision+1;
  if(!obj(receipt)||receipt.protocol!==1||receipt.id!==projectId||receipt.request_id!==requestId||receipt.revision!==next||!Number.isFinite(Date.parse(receipt.updated_at)))throw fail('CLOUD_RECEIPT_MISMATCH');
  if(!obj(remote)||remote.protocol!==1||remote.id!==projectId||remote.revision!==next||remote.display_name!==displayName.trim()||Date.parse(remote.updated_at)!==Date.parse(receipt.updated_at)||!sameJSON(remote.document,document)||!Array.isArray(remote.asset_paths)||!sameJSON([...remote.asset_paths].sort(),paths))throw fail('CLOUD_READBACK_MISMATCH');
  return {verified:true,projectId,requestId,revision:next,assetCount:paths.length};
 }
 return {buildManifest,validateManifest,verifyOriginal,verifyReceipt};
});
