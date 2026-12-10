/* Isolated development prototype: an immutable request row also owns its
 * cloud/local active claims. No send, adoption, resolution or claim release. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-document.js'):root.CloudDocument,node?require('./cloud-pending-journal.js'):root.CloudPendingJournal,node?require('./cloud-save-preflight.js'):root.CloudSavePreflight);
 if(node)module.exports=api;else root.CloudUpdateJournal=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(doc,initial,preflight){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const rev=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
 const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
 const fields=['projectId','requestId','expectedRevision','localId','expectedStorageRevision','displayName','document','assetPaths'];
 function inputValue(v){
  if(!exact(v,fields)||!uuid(v.projectId)||!uuid(v.requestId)||!rev(v.expectedRevision)||v.expectedRevision<1||!rev(v.expectedStorageRevision)||typeof v.localId!=='string'||!v.localId.trim()||typeof v.displayName!=='string'||v.displayName!==v.displayName.trim()||!v.displayName||v.displayName.length>300)throw fail('CLOUD_UPDATE_INPUT');
  doc.validateDocument(v);
  if(v.document.originalManifest.requestId!==v.requestId||v.document.project.displayName?.trim()!==v.displayName)throw fail('CLOUD_UPDATE_SCOPE');
  return v;
 }
 function historyValue(h,input){
  const history=initial.validateResolvedRow(h),a=history.resolution.authority;
  if(history.projectId!==input.projectId||history.input.localId!==input.localId||history.input.requestId===input.requestId||input.expectedRevision<history.resolution.observedRevision||a.projectId!==input.projectId)throw fail('CLOUD_UPDATE_HISTORY');
  return history;
 }
 function validRow(row){
  if(!exact(row,['id','protocol','kind','state','createdAt','input','initialHistory','payloadSha256','activeProjectId','activeLocalId'])||row.protocol!==1||row.kind!=='cloud-update-development'||row.state!=='pending'||typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt))||typeof row.payloadSha256!=='string'||!/^[a-f0-9]{64}$/.test(row.payloadSha256))throw fail('CLOUD_UPDATE_CORRUPT');
  inputValue(row.input);historyValue(row.initialHistory,row.input);
  if(row.id!==row.input.requestId||row.activeProjectId!==row.input.projectId||row.activeLocalId!==row.input.localId)throw fail('CLOUD_UPDATE_CORRUPT');
  return row;
 }
 function catalog(rows){
  const ids=new Set(),cloud=new Set(),local=new Set();
  for(const row of rows){validRow(row);if(ids.has(row.id)||cloud.has(row.activeProjectId)||local.has(row.activeLocalId))throw fail('CLOUD_UPDATE_CORRUPT');ids.add(row.id);cloud.add(row.activeProjectId);local.add(row.activeLocalId);}
 }
 function create({indexedDB=globalThis.indexedDB,dbName,enableDevelopment=false,subtle=globalThis.crypto?.subtle}={}){
  // Explicit namespace is required: never open the project's or initial
  // pending database, or a production-default database, by accident.
  if(enableDevelopment!==true)throw fail('CLOUD_UPDATE_DISABLED');
  if(!indexedDB||typeof indexedDB.open!=='function'||typeof dbName!=='string'||!/^cloud-update-dev-[A-Za-z0-9_-]+$/.test(dbName))throw fail('CLOUD_UPDATE_INPUT');
  const active=signal=>{if(signal?.aborted)throw fail('CLOUD_UPDATE_CANCELLED');};
  async function verify(row,signal){
   validRow(row);active(signal);
   if(await preflight.pendingDigest(row.input,{subtle,signal})!==row.payloadSha256||await preflight.pendingDigest(row.initialHistory.input,{subtle,signal})!==row.initialHistory.resolution.authority.payloadSha256)throw fail('CLOUD_UPDATE_DIGEST');
   active(signal);return row;
  }
  function open(){return new Promise((resolve,reject)=>{
   const r=indexedDB.open(dbName,1);let blocked=false;
   r.onblocked=()=>{blocked=true;reject(fail('CLOUD_UPDATE_BLOCKED'));};
   r.onupgradeneeded=()=>{if(blocked){r.transaction.abort();return;}r.result.createObjectStore('requests',{keyPath:'id'});};
   r.onerror=()=>reject(r.error||fail('CLOUD_UPDATE_OPEN'));
   r.onsuccess=()=>{if(blocked){r.result.close();return;}r.result.onversionchange=()=>r.result.close();resolve(r.result);};
  });}
  async function operation(mode,fn,signal){
   active(signal);const db=await open();
   try{active(signal);return await new Promise((resolve,reject)=>{
    const tx=db.transaction('requests',mode),store=tx.objectStore('requests');let result,error;
    tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(error||tx.error||fail('CLOUD_UPDATE_ABORT'));tx.onerror=()=>{};
    const r=store.getAll();r.onsuccess=()=>{try{active(signal);catalog(r.result);result=fn(r.result,store);}catch(e){error=e;tx.abort();}};
   });}finally{db.close();}
  }
  async function claim({input,initialHistory,signal}={}){
   const frozen=inputValue(structuredClone(input)),history=historyValue(structuredClone(initialHistory),frozen);active(signal);
   const row={id:frozen.requestId,protocol:1,kind:'cloud-update-development',state:'pending',createdAt:new Date().toISOString(),input:frozen,initialHistory:history,payloadSha256:await preflight.pendingDigest(frozen,{subtle,signal}),activeProjectId:frozen.projectId,activeLocalId:frozen.localId};
   await verify(row,signal);
   return operation('readwrite',(rows,store)=>{
    if(rows.some(r=>r.id===row.id||r.activeProjectId===row.activeProjectId||r.activeLocalId===row.activeLocalId))throw fail('CLOUD_UPDATE_BUSY');
    store.add(row);return row;
   },signal);
  }
  async function read(requestId,{signal}={}){
   if(!uuid(requestId))throw fail('CLOUD_UPDATE_INPUT');
   const row=await operation('readonly',rows=>rows.find(r=>r.id===requestId)||null,signal);
   return row?verify(row,signal):null;
  }
  return {claim,read};
 }
 return {create};
});
