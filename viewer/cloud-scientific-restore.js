/* Development-only round-trip gate; uses the existing archive and ratio
 * validators. Does not write local storage, upload, or activate a Viewer. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-document.js'):root.CloudDocument,node?require('./project-archive.js'):root.ProjectArchive,node?require('./msi-ratio-model.js'):root.MsiRatioModel);
 if(node)module.exports=api;else root.CloudScientificRestore=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(doc,archive,ratio){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 function scientific(project){
  if(!archive||!ratio||typeof archive.validateAlignmentContracts!=='function'||typeof ratio.validateProjectReferences!=='function')throw fail('CLOUD_SCIENCE_VALIDATOR_UNAVAILABLE');
  try{
   // Alignment roots contain records keyed by image layer. The nested
   // collection names cannot stand in for a missing layer wrapper.
   const roots=[project?.alignment,project?.meta?.alignment,...(project?.sections||[]).map(s=>s?.meta?.alignment)];
   for(const root of roots)if(root!=null){
    if(typeof root!=='object'||Array.isArray(root))throw Error('invalid alignment root');
    for(const key of ['bySource','byFrame','sharedByCoordinate','byGroup','alignmentContractVersion','renderContract','T_he_to_msi'])
     if(Object.prototype.hasOwnProperty.call(root,key))throw Error('alignment layer wrapper missing');
   }
   archive.validateAlignmentContracts(project);
  }catch(_){throw fail('CLOUD_SCIENCE_ALIGNMENT_INVALID');}
  const checked=ratio.validateProjectReferences(project);
  if(!checked.valid||!checked.supported)throw fail('CLOUD_SCIENCE_RATIO_INVALID');
 }
 // Compare all serialized scientific fields, not just section counts. Replace
 // only known transport bindings with stable manifest paths for comparison.
 async function verifyRoundTrip({project,projectId,manifest,referenceBindings,expectedStorageRevision,localId,readOriginal,subtle,signal,maxBytes}){
  scientific(project);
  const saved=doc.serialize({project,projectId,manifest,referenceBindings,expectedStorageRevision});
  const restored=await doc.restoreCandidate({...saved,projectId,localId,readOriginal,subtle,signal,maxBytes});
  scientific(restored);
  const refs=[];
  for(const sec of restored.sections)for(const field of ['images','msiSeries','msiFiles'])for(const [key,entry] of Object.entries(sec[field]||{}))refs.push({label:sec.id+'/'+field+'/'+key,blobId:entry.blobId});
  for(const item of restored.meta?.roiMedia?.items||[])refs.push({label:'roiMedia/'+item.id,blobId:item.blobId});
  // This revision exists only on a temporary copy to exercise serialization;
  // the returned candidate is still detached and has no local CAS baseline.
  const again=doc.serialize({project:{...restored,storageRevision:0},projectId,manifest,referenceBindings:refs,expectedStorageRevision:0});
  if(ratio.fingerprint(saved.document)!==ratio.fingerprint(again.document))throw fail('CLOUD_SCIENCE_ROUNDTRIP_MISMATCH');
  return {verified:true,project:restored,assetCount:saved.assetPaths.length};
 }
 return {scientific,verifyRoundTrip};
});
