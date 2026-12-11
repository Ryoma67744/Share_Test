/* Development-only bridge from the viewer's detached project format to an
 * existing managed draft. No original writes, publication, send or enrollment. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-document.js'):root.CloudDocument,node?require('./cloud-migration-preview.js'):root.CloudMigrationPreview);
 if(node)module.exports=api;else root.CloudManagedEditor=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(doc,preview){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const copy=value=>structuredClone(value);
 const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
 function canonical(value){
  if(value===null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value);
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value&&typeof value==='object'&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null))return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
  throw fail('CLOUD_EDITOR_INPUT');
 }
 const same=(a,b)=>canonical(a)===canonical(b);
 async function open({enableDevelopment=false,baseStore,projectId,expectedDraft,client,masterPassword,signal}={}){
  if(enableDevelopment!==true)throw fail('CLOUD_EDITOR_DISABLED');
  if(!uuid(projectId)||!baseStore||['readDraft','readSelection','readActiveSaveReservation','read','revalidate','updateDraft'].some(k=>typeof baseStore[k]!=='function'))throw fail('CLOUD_EDITOR_INPUT');
  // The dependency must be the application's real CloudBaseStore, whose reads
  // verify digests, all original bytes and science. This is not an auth boundary
  // against arbitrary same-origin code replacing that dependency.
  let expected=copy(expectedDraft),closed=false,busy=false,pending=null,last=null;
  if(!expected||expected.projectId!==projectId||!uuid(expected.draftId)||!uuid(expected.ownerId)||!expected.baseSelection)throw fail('CLOUD_EDITOR_INPUT');
  const scope=copy({draftId:expected.draftId,ownerId:expected.ownerId,selection:expected.baseSelection});
  const active=s=>{if(closed)throw fail('CLOUD_EDITOR_CLOSED');if(signal?.aborted||s?.aborted)throw fail('CLOUD_EDITOR_CANCELLED');};
  async function current(row,s){
   active(s);
   const draft=await baseStore.readDraft(projectId,{signal:s||signal});active(s);
   if(!draft||draft.state!=='stored-working-draft'||draft.cacheState!=='revalidation-required'||!same(draft.draft,row))throw fail('CLOUD_EDITOR_STALE');
   const selection=await baseStore.readSelection(projectId,{signal:s||signal});active(s);
   if(!selection||selection.state!=='recorded-cloud-base-selection'||selection.cacheState!=='revalidation-required'||!same(selection.selection,scope.selection))throw fail('CLOUD_EDITOR_STALE');
   if(await baseStore.readActiveSaveReservation(projectId,{signal:s||signal}))throw fail('CLOUD_EDITOR_RESERVED');active(s);
   return draft;
  }
  const first=await current(expected,signal);
  const observation=await baseStore.revalidate({snapshotId:scope.selection.snapshotId,client,masterPassword,signal});active(signal);
  if(!observation||observation.state!=='cloud-base-revalidated'||observation.cacheState!=='revalidation-required'||observation.projectId!==projectId||observation.snapshotId!==scope.selection.snapshotId||observation.snapshotSha256!==scope.selection.snapshotSha256||observation.observedRevision!==scope.selection.observedRevision)throw fail('CLOUD_EDITOR_BASE');
  const snapshot=await baseStore.read(scope.selection.snapshotId,{signal});active(signal);
  if(!snapshot||snapshot.state!=='stored-cloud-base'||snapshot.cacheState!=='revalidation-required'||snapshot.snapshotId!==scope.selection.snapshotId||snapshot.projectId!==projectId||snapshot.observedRevision!==scope.selection.observedRevision)throw fail('CLOUD_EDITOR_BASE');
  await current(expected,signal);active(signal);
  const refs=preview.references(first.project);
  if(refs.issues.length||first.project.id!==scope.draftId)throw fail('CLOUD_EDITOR_INPUT');
  const bindings=copy(refs.entries),manifest=copy(expected.document.originalManifest);
  const originalIds=new Set(snapshot.originals.map(o=>o.id));
  if(bindings.some(r=>!originalIds.has(r.blobId)))throw fail('CLOUD_EDITOR_BASE');
  function serialize(project){
   // Never reinterpret the draft generation as the original local revision.
   // Zero is used only by the pure detached-document serializer, not persisted
   // as a local baseline or returned as an editor/storage revision.
   if(!project||(Object.getPrototypeOf(project)!==Object.prototype&&Object.getPrototypeOf(project)!==null)||project.id!==scope.draftId||Reflect.ownKeys(project).some(k=>typeof k!=='string'||k==='storageRevision'||!Object.getOwnPropertyDescriptor(project,k).enumerable||!Object.hasOwn(Object.getOwnPropertyDescriptor(project,k),'value')))throw fail('CLOUD_EDITOR_PROJECT');
   return doc.serialize({project:{...project,storageRevision:0},projectId,manifest,referenceBindings:bindings,expectedStorageRevision:0}).document;
  }
  if(!same(serialize(first.project),expected.document))throw fail('CLOUD_EDITOR_BASE');
  async function readProject({signal:s}={}){
   active(s);if(busy)throw fail('CLOUD_EDITOR_BUSY');if(pending)throw fail('CLOUD_EDITOR_RECOVERY_REQUIRED');
   const value=await current(expected,s);active(s);return copy(value);
  }
  async function readOriginal(id,{signal:s}={}){
   active(s);if(!originalIds.has(id))throw fail('CLOUD_EDITOR_ORIGINAL_SCOPE');
   const row=copy(expected);await current(row,s);
   const value=await baseStore.read(scope.selection.snapshotId,{signal:s||signal});active(s);
   const original=value?.originals.find(o=>o.id===id);if(!original)throw fail('CLOUD_EDITOR_BASE');
   await current(row,s);active(s);return {id:original.id,blob:original.blob};
  }
  async function saveProject({project,expectedDraft,commandId,signal:s}={}){
   active(s);if(busy)throw fail('CLOUD_EDITOR_BUSY');
   if(!uuid(commandId))throw fail('CLOUD_EDITOR_INPUT');
   // Serialization and all expected inputs are fixed before the first await.
   const document=serialize(project),view=copy(expectedDraft);
   if(!view||view.projectId!==projectId||view.draftId!==scope.draftId||view.ownerId!==scope.ownerId||!same(view.baseSelection,scope.selection))throw fail('CLOUD_EDITOR_INPUT');
   let operation=pending||(last?.commandId===commandId?last:null);
   if(operation){if(operation.commandId!==commandId||!same(operation.document,document)||!same(operation.expectedDraft,view))throw fail('CLOUD_EDITOR_RECOVERY_REQUIRED');}
   else{if(!same(view,expected))throw fail('CLOUD_EDITOR_STALE');operation={commandId,document:copy(document),expectedDraft:view};}
   pending=operation;busy=true;
   try{
    const saved=await baseStore.updateDraft({projectId,ownerId:scope.ownerId,commandId,expectedDraft:operation.expectedDraft,document:operation.document,signal:s||signal});active(s);
    // Exact historical retry is valid, but must not silently roll this editor
    // back or report an old command as the current draft after another edit.
    if(!saved||saved.state!=='stored-working-draft'||saved.cacheState!=='revalidation-required'||saved.draft?.id!==commandId||saved.draft.draftId!==scope.draftId||!same(saved.draft.document,document))throw fail('CLOUD_EDITOR_BASE');
    await current(saved.draft,s);active(s);
    expected=copy(saved.draft);last=operation;pending=null;
    return {state:'stored-managed-editor-draft',cacheState:'revalidation-required',draft:copy(saved.draft),project:copy(saved.project)};
   }finally{busy=false;}
  }
  return Object.freeze({readProject,readOriginal,saveProject,close(){closed=true;}});
 }
 return Object.freeze({open});
});
