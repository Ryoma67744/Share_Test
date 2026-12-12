/* Development-only migration inventory. No upload, write, deletion or ID allocation. */
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CloudMigrationPreview=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const nonempty=v=>typeof v==='string'&&v.trim().length>0;
 const revision=v=>Number.isSafeInteger(v)&&v>=0;
 const nameKey=v=>nonempty(v)?v.trim().normalize('NFKC').toLowerCase():'';
 const fail=code=>Object.assign(new Error(code),{code});
 function catalog(rows,idKey){
  if(!Array.isArray(rows))throw fail('CLOUD_PREVIEW_CATALOG_REQUIRED');
  const seen=new Set();
  for(const row of rows){
   if(!object(row)||!nonempty(row[idKey])||seen.has(row[idKey]))throw fail('CLOUD_PREVIEW_CATALOG_INVALID');
   seen.add(row[idKey]);
  }
  return rows;
 }
 function abort(signal){if(signal?.aborted)throw fail('CLOUD_PREVIEW_CANCELLED');}
 function references(p){
  const entries=[],issues=[],seenSections=new Set(),seenMedia=new Set();
  if(!Array.isArray(p.sections))return {entries,issues:['invalid-sections']};
  function add(entry,label){
   if(!object(entry)){issues.push('invalid-entry:'+label);return;}
   if(!nonempty(entry.blobId)){issues.push('unresolved-original:'+label);return;}
   entries.push({blobId:entry.blobId,label});
  }
  for(const sec of p.sections){
   if(!object(sec)||!nonempty(sec.id)||seenSections.has(sec.id)){issues.push('invalid-section-identity');continue;}
   seenSections.add(sec.id);
   for(const field of ['images','msiSeries','msiFiles']){
    if(sec[field]==null)continue;
    if(!object(sec[field])){issues.push('invalid-collection:'+sec.id+'/'+field);continue;}
    for(const [key,entry] of Object.entries(sec[field]))add(entry,sec.id+'/'+field+'/'+key);
   }
  }
  const media=p.meta?.roiMedia;
  if(media!=null&&(!object(media)||!Array.isArray(media.items)))issues.push('invalid-roi-media');
  for(const item of Array.isArray(media?.items)?media.items:[]){
   if(!object(item)||!nonempty(item.id)||seenMedia.has(item.id)){issues.push('invalid-media-identity');continue;}
   seenMedia.add(item.id);add(item,'roiMedia/'+item.id);
  }
  return {entries,issues};
 }
 async function inspect({localRows,publishedRows,cloudRows,readProject,readBlob,signal}){
  catalog(localRows,'id');catalog(publishedRows,'slug');catalog(cloudRows,'id');
  if(typeof readProject!=='function'||typeof readBlob!=='function')throw fail('CLOUD_PREVIEW_READERS_REQUIRED');
  // Catalogs must be complete authenticated snapshots supplied by the caller.
  // Matching by name is a review warning, never evidence of identity.
  const localsByName=new Map();
  for(const row of localRows){const key=nameKey(row.displayName);localsByName.set(key,(localsByName.get(key)||0)+1);}
  const externalNames=new Set([...publishedRows,...cloudRows].map(r=>nameKey(r.display_name)));
  const publishedSlugs=new Set(publishedRows.map(r=>r.slug));
  const cloudIds=new Set(cloudRows.map(r=>r.id));
  const result=[];
  for(const row of localRows){
   abort(signal);
   const item={localId:row.id,displayName:row.displayName||'',status:'review',reasons:[],sectionCount:null,originalCount:0,originalBytes:0,expectedStorageRevision:null,sharedSlug:null,cloudId:null};
   result.push(item);
   const p=await readProject(row.id);abort(signal);
   if(!object(p)||p.id!==row.id||p.__summary){item.reasons.push('full-project-unavailable');continue;}
   item.displayName=p.displayName||'';
   item.expectedStorageRevision=revision(p.storageRevision)?p.storageRevision:null;
   item.sectionCount=Array.isArray(p.sections)?p.sections.length:null;
   if(!revision(row.storageRevision)||item.expectedStorageRevision!==row.storageRevision)item.reasons.push('local-revision-unknown-or-changed');
   if(p.displayName!==row.displayName)item.reasons.push('local-name-changed');
   if(p.__share)item.reasons.push('recipient-copy');
   if(p.__importFailures||p.__publishPending||p.pendingPublish||p.shareInfo?.pendingPublish||p.shareInfo?.alignmentRepairReview||p.meta?.pendingPublish)item.reasons.push('incomplete-or-pending');
   const slug=p.shareInfo?.slug;
   if(nonempty(slug)){
    item.sharedSlug=slug;
    item.reasons.push(publishedSlugs.has(slug)?'existing-published-authority':'published-link-unresolved');
   }else if(p.shareInfo?.url||row.shareInfo?.slug||row.shareInfo?.url)item.reasons.push('published-link-unresolved');
   // An existing private identity needs a dedicated reconciliation protocol.
   // Do not infer that two records are identical from either a name or a local ID.
   const privateId=p.cloudInfo?.id;
   if(nonempty(privateId)){item.cloudId=privateId;item.reasons.push(cloudIds.has(privateId)?'existing-private-authority':'private-link-unresolved');}
   else if(p.cloudInfo!=null||p.cloudProjectId!=null||p.meta?.cloudInfo!=null||p.meta?.cloudProjectId!=null)item.reasons.push('private-identity-review');
   const key=nameKey(p.displayName);
   if(!key||localsByName.get(key)>1||externalNames.has(key))item.reasons.push('name-collision-or-unknown');
   if(/サーバー版取り込み前|位置合わせ復旧前|recovery|backup/i.test(item.displayName))item.reasons.push('possible-recovery-copy');
   const refs=references(p);item.reasons.push(...refs.issues);
   const ids=[...new Set(refs.entries.map(x=>x.blobId))];
   item.originalCount=ids.length;
   // Read each distinct original once per project, including ROI photographs.
   // A lazy remote-only reference cannot be treated as an available local original.
   for(const id of ids){
    abort(signal);const rec=await readBlob(id);abort(signal);
    if(!rec||rec.id!==id||!(rec.blob instanceof Blob)||rec.blob.size<=0)item.reasons.push('missing-original:'+id);
    else item.originalBytes+=rec.blob.size;
   }
   const after=await readProject(row.id);abort(signal);
   if(!object(after)||after.id!==p.id||after.storageRevision!==p.storageRevision||
      JSON.stringify(after)!==JSON.stringify(p))item.reasons.push('local-project-changed-during-preview');
   if(item.reasons.length===0)item.status='candidate-for-review';
  }
  return {protocol:1,previewOnly:true,projects:result};
 }
 return {inspect,references};
});
