/* Development-only candidate serialization. Fail closed; no writes or network. */
(function(root,factory){
 const api=factory(typeof module==='object'&&module.exports?require('./cloud-integrity.js'):root.CloudIntegrity);
 if(typeof module==='object'&&module.exports)module.exports=api;else root.CloudDocument=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(integrity){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
 const id=v=>typeof v==='string'&&v.trim()!==''&&!v.includes('/')&&!['__proto__','constructor','prototype'].includes(v);
 const top=new Set(['id','storageRevision','displayName','createdAt','updatedAt','meta','anatomyPalette','sections','rois','roiHidden','memo','overlays']);
 const sensitive=/^(?:viewerPassword|adminPassword|masterPassword|masterPw|passwordHash|shareToken|publishToken|cloudToken|accessToken|refreshToken|authorization|apiKey|anonKey|serviceRoleKey|shareInfo|cloudInfo|cloudProjectId|pendingPublish)$/i;
 const transport=new Set(['blobId','storagePath','sourceUrl','sourcePath','cloudAssetPath']);
 function copy(v,stack=new Set()){
  if(v===null||typeof v==='string'||typeof v==='boolean')return v;
  if(typeof v==='number'&&Number.isFinite(v))return v;
  if(!v||typeof v!=='object'||stack.has(v))throw fail('CLOUD_DOCUMENT_NON_JSON');
  const proto=Object.getPrototypeOf(v);
  if(Array.isArray(v)?proto!==Array.prototype:proto!==Object.prototype&&proto!==null)throw fail('CLOUD_DOCUMENT_NON_JSON');
  stack.add(v);
  let out;
  if(Array.isArray(v)){
   if(Object.keys(v).length!==v.length||Object.getOwnPropertySymbols(v).length)throw fail('CLOUD_DOCUMENT_NON_JSON');
   out=Array.from(v,item=>copy(item,stack));
  }else{
   out={};
   if(Object.getOwnPropertySymbols(v).length)throw fail('CLOUD_DOCUMENT_NON_JSON');
   for(const [key,descriptor] of Object.entries(Object.getOwnPropertyDescriptors(v))){
    if(!descriptor.enumerable)continue;
    if(['__proto__','constructor','prototype'].includes(key)||sensitive.test(key)||key.startsWith('__'))throw fail('CLOUD_DOCUMENT_UNSAFE_FIELD');
    if(!own(descriptor,'value'))throw fail('CLOUD_DOCUMENT_NON_JSON');
    out[key]=copy(descriptor.value,stack);
   }
  }
  stack.delete(v);return out;
 }
 function visit(project,apply){
  if(!Array.isArray(project.sections)||!Array.isArray(project.rois))throw fail('CLOUD_DOCUMENT_STRUCTURE');
  const sections=new Set(),media=new Set();
  for(const sec of project.sections){
   if(!obj(sec)||!id(sec.id)||sections.has(sec.id))throw fail('CLOUD_DOCUMENT_SECTION_ID');
   sections.add(sec.id);
   for(const field of ['images','msiSeries','msiFiles']){
    if(sec[field]==null)continue;
    if(!obj(sec[field]))throw fail('CLOUD_DOCUMENT_STRUCTURE');
    for(const [key,entry] of Object.entries(sec[field])){
     if(!id(key)||!obj(entry))throw fail('CLOUD_DOCUMENT_REFERENCE');
     apply(entry,sec.id+'/'+field+'/'+key);
    }
   }
  }
  for(const roi of project.rois)if(!obj(roi)||!sections.has(roi.sectionId))throw fail('CLOUD_DOCUMENT_ROI_REFERENCE');
  const registry=project.meta?.roiMedia;
  if(registry!=null){
   if(!obj(registry)||!Array.isArray(registry.items))throw fail('CLOUD_DOCUMENT_STRUCTURE');
   for(const item of registry.items){
    if(!obj(item)||!id(item.id)||media.has(item.id))throw fail('CLOUD_DOCUMENT_REFERENCE');
    media.add(item.id);apply(item,'roiMedia/'+item.id);
   }
  }
 }
 function rejectTransport(v,allowed){
  if(!v||typeof v!=='object')return;
  for(const [key,val] of Object.entries(v)){
   if(transport.has(key)&&!(allowed.has(v)&&key==='cloudAssetPath'))throw fail('CLOUD_DOCUMENT_UNRESOLVED_TRANSPORT');
   rejectTransport(val,allowed);
  }
 }
 function serialize({project,manifest,projectId,expectedStorageRevision,referenceBindings}){
  if(!obj(project)||!id(project.id)||!Number.isSafeInteger(expectedStorageRevision)||expectedStorageRevision<0||
     project.storageRevision!==expectedStorageRevision||typeof project.displayName!=='string'||!project.displayName.trim())throw fail('CLOUD_DOCUMENT_BASELINE');
  for(const key of Object.keys(project))if(!top.has(key))throw fail('CLOUD_DOCUMENT_UNREVIEWED_FIELD');
  const paths=integrity.validateManifest(manifest,projectId);
  if(!Array.isArray(referenceBindings))throw fail('CLOUD_DOCUMENT_BINDINGS');
  const expected=new Map(),byLabel=new Map(manifest.entries.map(e=>[e.label,e.path]));
  for(const r of referenceBindings){
   if(!obj(r)||typeof r.label!=='string'||!id(r.blobId)||expected.has(r.label)||!byLabel.has(r.label))throw fail('CLOUD_DOCUMENT_BINDINGS');
   expected.set(r.label,r.blobId);
  }
  if(expected.size!==byLabel.size)throw fail('CLOUD_DOCUMENT_BINDINGS');
  const payload=copy(project),allowed=new Set(),seen=new Set();
  delete payload.id;delete payload.storageRevision;
  visit(payload,(entry,label)=>{
   if(seen.has(label)||!expected.has(label)||entry.blobId!==expected.get(label))throw fail('CLOUD_DOCUMENT_REFERENCE');
   seen.add(label);
   for(const key of transport)if(key!=='blobId'&&own(entry,key)&&entry[key]!=null&&entry[key]!=='')throw fail('CLOUD_DOCUMENT_UNRESOLVED_TRANSPORT');
   for(const key of transport)delete entry[key];
   entry.cloudAssetPath=byLabel.get(label);allowed.add(entry);
  });
  if(seen.size!==expected.size)throw fail('CLOUD_DOCUMENT_REFERENCE');
  rejectTransport(payload,allowed);
  return {displayName:project.displayName.trim(),document:{schema:'cloud-project-v1',project:payload,originalManifest:copy(manifest)},assetPaths:paths};
 }
 function validateDocument({document,projectId,assetPaths}){
  if(!obj(document)||document.schema!=='cloud-project-v1'||!obj(document.project)||Object.keys(document).sort().join(',')!=='originalManifest,project,schema')throw fail('CLOUD_DOCUMENT_STRUCTURE');
  const clean=copy(document);
  const paths=integrity.validateManifest(clean.originalManifest,projectId);
  if(!Array.isArray(assetPaths)||JSON.stringify([...assetPaths].sort())!==JSON.stringify(paths))throw fail('CLOUD_DOCUMENT_ASSET_SET');
  for(const key of Object.keys(clean.project))if(!top.has(key)||key==='id'||key==='storageRevision')throw fail('CLOUD_DOCUMENT_UNREVIEWED_FIELD');
  const byLabel=new Map(clean.originalManifest.entries.map(e=>[e.label,e.path])),seen=new Set(),allowed=new Set();
  visit(clean.project,(entry,label)=>{
   if(seen.has(label)||!byLabel.has(label)||entry.cloudAssetPath!==byLabel.get(label))throw fail('CLOUD_DOCUMENT_REFERENCE');
   seen.add(label);allowed.add(entry);
  });
  if(seen.size!==byLabel.size)throw fail('CLOUD_DOCUMENT_REFERENCE');
  rejectTransport(clean.project,allowed);
  return true;
 }
 // A detached candidate, never an IndexedDB write. Every supplied local
 // record must already contain the exact verified bytes for its cloud path.
 async function restoreCandidate({document,projectId,assetPaths,localId,readOriginal,subtle,signal,maxBytes}){
  validateDocument({document,projectId,assetPaths});
  if(!id(localId)||typeof readOriginal!=='function')throw fail('CLOUD_RESTORE_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_RESTORE_CANCELLED');};
  // Freeze both the validated document and manifest before the first await.
  const snapshot=copy(document),byPath=new Map(),ids=new Set();
  for(const asset of snapshot.originalManifest.assets){
   active();const rec=await readOriginal(asset.path);active();
   if(!obj(rec)||rec.path!==asset.path||!id(rec.id)||ids.has(rec.id))throw fail('CLOUD_RESTORE_ORIGINAL');
   const localBlobId=rec.id;
   await integrity.verifyOriginal(asset,rec.blob,{subtle,signal,maxBytes});active();
   byPath.set(asset.path,localBlobId);ids.add(localBlobId);
  }
  const project=snapshot.project;
  visit(project,entry=>{
   const blobId=byPath.get(entry.cloudAssetPath);
   if(!blobId)throw fail('CLOUD_RESTORE_ORIGINAL');
   delete entry.cloudAssetPath;entry.blobId=blobId;
  });
  project.id=localId;
  // No storageRevision is synthesized: the actual persistence layer must
  // use create-only CAS and attach the real committed revision separately.
  active();return project;
 }
 return {serialize,validateDocument,restoreCandidate};
});
