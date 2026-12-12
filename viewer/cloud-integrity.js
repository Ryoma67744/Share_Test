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
 const HASH_CHUNK_BYTES=1024*1024;
 async function hashBlobChunked(blob,signal){
 // SHA-256 (FIPS 180-4): process aligned chunks, then exactly one padding tail.
 // Never hash each chunk independently or concatenate chunk digests.
 const k=new Uint32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
 const h=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
 const w=new Uint32Array(64),rotr=(x,n)=>(x>>>n)|(x<<(32-n));
 function compress(view,offset){
  for(let j=0;j<16;j++)w[j]=view.getUint32(offset+j*4,false);
  for(let j=16;j<64;j++){
   const x=w[j-15],y=w[j-2];
   w[j]=(w[j-16]+(rotr(x,7)^rotr(x,18)^(x>>>3))+w[j-7]+(rotr(y,17)^rotr(y,19)^(y>>>10)))>>>0;
  }
  let [a,b,c,d,e,f,g,z]=h;
  for(let j=0;j<64;j++){
   const t1=(z+(rotr(e,6)^rotr(e,11)^rotr(e,25))+((e&f)^(~e&g))+k[j]+w[j])>>>0;
   const t2=((rotr(a,2)^rotr(a,13)^rotr(a,22))+((a&b)^(a&c)^(b&c)))>>>0;
   z=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;
  }
  h[0]=(h[0]+a)>>>0;h[1]=(h[1]+b)>>>0;h[2]=(h[2]+c)>>>0;h[3]=(h[3]+d)>>>0;
  h[4]=(h[4]+e)>>>0;h[5]=(h[5]+f)>>>0;h[6]=(h[6]+g)>>>0;h[7]=(h[7]+z)>>>0;
 }
 const tail=new Uint8Array(128);
 let remainder=0;
 for(let offset=0;offset<blob.size;){
  checkSignal(signal);
  const end=offset+Math.min(HASH_CHUNK_BYTES,blob.size-offset);
  const bytes=await blob.slice(offset,end).arrayBuffer();checkSignal(signal);
  if(bytes.byteLength!==end-offset)throw fail('CLOUD_ORIGINAL_MISMATCH');
  const view=new DataView(bytes),whole=bytes.byteLength-(bytes.byteLength%64);
  for(let i=0;i<whole;i+=64)compress(view,i);
  remainder=bytes.byteLength-whole;
  if(remainder)tail.set(new Uint8Array(bytes,whole,remainder));
  offset=end;
 }
 tail[remainder]=0x80;
 const padded=remainder<56?64:128,padView=new DataView(tail.buffer);
 // Exact 64-bit bit length without overflowing a JavaScript Number.
 padView.setUint32(padded-8,Math.floor(blob.size/0x20000000),false);
 padView.setUint32(padded-4,(blob.size%0x20000000)*8,false);
 for(let i=0;i<padded;i+=64)compress(padView,i);
 checkSignal(signal);
 return Array.from(h,v=>v.toString(16).padStart(8,'0')).join('');
}
 async function hashBlob(blob,{subtle=globalThis.crypto?.subtle,signal,maxBytes=256*1024*1024}={}){
  checkSignal(signal);
  if(!(blob instanceof Blob)||!Number.isSafeInteger(blob.size)||blob.size<=0)throw fail('CLOUD_ORIGINAL_MISSING');
  if(!Number.isSafeInteger(maxBytes)||maxBytes<=0||blob.size>maxBytes)throw fail('CLOUD_ORIGINAL_SIZE_LIMIT');
  if(!subtle||typeof subtle.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
  let sha;
  if(blob.size>HASH_CHUNK_BYTES){
   sha=await hashBlobChunked(blob,signal);
  }else{
   const bytes=await blob.arrayBuffer();checkSignal(signal);
   if(bytes.byteLength!==blob.size)throw fail('CLOUD_ORIGINAL_MISMATCH');
   const raw=await subtle.digest('SHA-256',bytes);checkSignal(signal);
   sha=Array.from(new Uint8Array(raw),v=>v.toString(16).padStart(2,'0')).join('');
  }
  checkSignal(signal);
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
