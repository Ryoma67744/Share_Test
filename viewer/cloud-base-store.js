/* Development-only immutable cloud snapshots. No current-cache pointer,
 * authority adoption, draft editing, save permission or original deletion. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-latest-candidate.js'):root.CloudLatestCandidate,
  node?require('./cloud-document.js'):root.CloudDocument,
  node?require('./cloud-scientific-restore.js'):root.CloudScientificRestore,
  node?require('./cloud-migration-preview.js'):root.CloudMigrationPreview);
 if(node)module.exports=api;else root.CloudBaseStore=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(latest,doc,science,preview){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const positive=v=>Number.isSafeInteger(v)&&v>0;
 const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
 const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
 const snapshotKeys=['protocol','id','revision','display_name','document','asset_paths','updated_at'];
 const limit=256*1024*1024;
 function canonical(v){
  if(v===null||typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return JSON.stringify(v);
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  if(v&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
  throw fail('CLOUD_BASE_CORRUPT');
 }
 function selected(remote){
  if(!remote||typeof remote!=='object')throw fail('CLOUD_BASE_CORRUPT');
  return structuredClone(Object.fromEntries(snapshotKeys.map(k=>[k,remote[k]])));
 }
 function create({indexedDB=globalThis.indexedDB,dbName,enableDevelopment=false,subtle=globalThis.crypto?.subtle,maxBytes=limit,maxTotalBytes=limit}={}){
  if(enableDevelopment!==true)throw fail('CLOUD_BASE_DISABLED');
  if(!indexedDB||typeof indexedDB.open!=='function'||typeof dbName!=='string'||!/^cloud-base-dev-[A-Za-z0-9_-]+$/.test(dbName)||!positive(maxBytes)||!positive(maxTotalBytes))throw fail('CLOUD_BASE_INPUT');
  const active=signal=>{if(signal?.aborted)throw fail('CLOUD_BASE_CANCELLED');};
  function validate(row){
   if(!exact(row,['id','protocol','kind','createdAt','snapshot','snapshotSha256','originals'])||!uuid(row.id)||row.protocol!==1||row.kind!=='cloud-base-development'||!stamp(row.createdAt)||typeof row.snapshotSha256!=='string'||!/^[a-f0-9]{64}$/.test(row.snapshotSha256)||!Array.isArray(row.originals))throw fail('CLOUD_BASE_CORRUPT');
   const s=row.snapshot;
   if(!exact(s,snapshotKeys)||s.protocol!==1||!uuid(s.id)||!positive(s.revision)||s.revision===Number.MAX_SAFE_INTEGER||!stamp(s.updated_at)||typeof s.display_name!=='string'||!s.display_name||s.display_name!==s.display_name.trim()||s.display_name.length>300)throw fail('CLOUD_BASE_CORRUPT');
   doc.validateDocument({projectId:s.id,document:s.document,assetPaths:s.asset_paths});
   if(s.document.project.displayName?.trim()!==s.display_name)throw fail('CLOUD_BASE_CORRUPT');
   const assets=s.document.originalManifest.assets;let bytes=0;
   if(assets.length!==row.originals.length)throw fail('CLOUD_BASE_CORRUPT');
   for(let i=0;i<assets.length;i++){
    const a=assets[i],o=row.originals[i];
    if(a.bytes>maxBytes||a.bytes>maxTotalBytes-bytes)throw fail('CLOUD_BASE_SIZE_LIMIT');bytes+=a.bytes;
    if(!exact(o,['id','path','blob'])||o.id!==row.id+'-cloud-original-'+i||o.path!==a.path||!(o.blob instanceof Blob))throw fail('CLOUD_BASE_CORRUPT');
   }
   return bytes;
  }
  async function digest(snapshot,signal){
   active(signal);if(!subtle||typeof subtle.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
   const raw=await subtle.digest('SHA-256',new TextEncoder().encode('cloud-base-snapshot-v1\n'+canonical(snapshot)));active(signal);
   return Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
  }
  async function verify(row,signal){
   active(signal);const totalBytes=validate(row),s=row.snapshot;
   if(await digest(s,signal)!==row.snapshotSha256)throw fail('CLOUD_BASE_DIGEST');
   const originals=new Map(row.originals.map(o=>[o.path,o]));
   const readOriginal=async path=>{active(signal);const o=originals.get(path);if(!o)throw fail('CLOUD_BASE_CORRUPT');return o;};
   const project=await doc.restoreCandidate({document:s.document,projectId:s.id,assetPaths:s.asset_paths,localId:row.id,readOriginal,subtle,signal,maxBytes});
   const refs=preview.references(project);if(refs.issues.length)throw fail('CLOUD_BASE_CORRUPT');
   const checked=await science.verifyRoundTrip({project:{...project,storageRevision:0},projectId:s.id,manifest:s.document.originalManifest,referenceBindings:refs.entries,expectedStorageRevision:0,localId:row.id,readOriginal,subtle,signal,maxBytes});
   const finalRefs=preview.references(checked.project);if(finalRefs.issues.length)throw fail('CLOUD_BASE_CORRUPT');
   const serialized=doc.serialize({project:{...checked.project,storageRevision:0},projectId:s.id,manifest:s.document.originalManifest,referenceBindings:finalRefs.entries,expectedStorageRevision:0});
   if(serialized.displayName!==s.display_name||canonical(serialized.document)!==canonical(s.document))throw fail('CLOUD_BASE_CORRUPT');
   active(signal);
   return {state:'stored-cloud-base',cacheState:'revalidation-required',snapshotId:row.id,projectId:s.id,observedRevision:s.revision,project:checked.project,originals:row.originals,assetCount:row.originals.length,totalBytes};
  }
  function open(){return new Promise((resolve,reject)=>{
   const r=indexedDB.open(dbName,1);let blocked=false;
   r.onblocked=()=>{blocked=true;reject(fail('CLOUD_BASE_BLOCKED'));};
   r.onupgradeneeded=()=>{if(blocked){r.transaction.abort();return;}r.result.createObjectStore('snapshots',{keyPath:'id'});};
   r.onerror=()=>reject(r.error||fail('CLOUD_BASE_OPEN'));
   r.onsuccess=()=>{if(blocked){r.result.close();return;}r.result.onversionchange=()=>r.result.close();resolve(r.result);};
  });}
  async function operation(mode,id,row,signal){
   active(signal);const db=await open();
   try{active(signal);return await new Promise((resolve,reject)=>{
    const tx=db.transaction('snapshots',mode),store=tx.objectStore('snapshots');let result,error;
    tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(error||tx.error||fail('CLOUD_BASE_ABORT'));tx.onerror=()=>{};
    const r=store.get(id);r.onsuccess=()=>{try{
     active(signal);
     if(mode==='readwrite'){if(r.result!==undefined)throw fail('CLOUD_BASE_EXISTS');store.add(row);result=row;}
     else result=r.result===undefined?null:r.result;
    }catch(e){error=e;tx.abort();}};
   });}finally{db.close();}
  }
  async function capture({snapshotId,projectId,client,masterPassword,signal}={}){
   if(!uuid(snapshotId)||!uuid(projectId)||!client||['getProject','readSession','download'].some(k=>typeof client[k]!=='function'))throw fail('CLOUD_BASE_INPUT');
   active(signal);let snapshot;
   // Return an isolated reviewed clone to Latest as well as retaining one.
   // Shared mutable RPC responses cannot diverge across the await boundary.
   const wrapped={getProject:async(...args)=>{const s=selected(await client.getProject(...args));snapshot=s;return structuredClone(s);},readSession:(...args)=>client.readSession(...args),download:(...args)=>client.download(...args)};
   const candidate=await latest.verifyLatestCloud({enableDevelopment:true,client:wrapped,masterPassword,projectId,candidateId:snapshotId,signal,subtle,maxBytes,maxTotalBytes});active(signal);
   if(snapshot.id!==candidate.projectId||snapshot.revision!==candidate.observedRevision)throw fail('CLOUD_BASE_CORRUPT');
   const row={id:snapshotId,protocol:1,kind:'cloud-base-development',createdAt:new Date().toISOString(),snapshot:structuredClone(snapshot),snapshotSha256:await digest(snapshot,signal),originals:structuredClone(candidate.originals)};
   const result=await verify(row,signal);
   await operation('readwrite',snapshotId,row,signal);
   // An abort after durable commit is ambiguous; keep the row for read(id).
   active(signal);return result;
  }
  async function read(snapshotId,{signal}={}){
   if(!uuid(snapshotId))throw fail('CLOUD_BASE_INPUT');
   const row=await operation('readonly',snapshotId,null,signal);active(signal);
   if(row&&row.id!==snapshotId)throw fail('CLOUD_BASE_CORRUPT');
   return row?verify(row,signal):null;
  }
  // Read-only gate for future base-selection CAS. Neither this observation
  // nor its digest grants authority, current-cache adoption or send permission.
  async function revalidate({snapshotId,client,masterPassword,signal}={}){
   if(!uuid(snapshotId)||!client||['getProject','readSession','download'].some(k=>typeof client[k]!=='function'))throw fail('CLOUD_BASE_INPUT');
   const row=await operation('readonly',snapshotId,null,signal);active(signal);
   if(!row)throw fail('CLOUD_BASE_MISSING');
   if(row.id!==snapshotId)throw fail('CLOUD_BASE_CORRUPT');
   await verify(row,signal);
   const expected=canonical(row.snapshot);
   const wrapped={getProject:async(...args)=>{
    const value=selected(await client.getProject(...args));
    if(canonical(value)!==expected)throw fail('CLOUD_BASE_REMOTE_CHANGED');
    return value;
   },readSession:(...args)=>client.readSession(...args),download:(...args)=>client.download(...args)};
   await latest.verifyLatestCloud({enableDevelopment:true,client:wrapped,masterPassword,projectId:row.snapshot.id,candidateId:snapshotId,signal,subtle,maxBytes,maxTotalBytes});active(signal);
   const after=await operation('readonly',snapshotId,null,signal);active(signal);
   if(!after||after.id!==row.id||after.createdAt!==row.createdAt||after.snapshotSha256!==row.snapshotSha256||canonical(after.snapshot)!==expected)throw fail('CLOUD_BASE_LOCAL_CHANGED');
   await verify(after,signal);
   return {state:'cloud-base-revalidated',snapshotId,projectId:row.snapshot.id,observedRevision:row.snapshot.revision,snapshotSha256:row.snapshotSha256,cacheState:'revalidation-required'};
  }
  return {capture,read,revalidate};
 }
 return {create};
});
