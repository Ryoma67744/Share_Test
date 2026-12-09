/* Development-only durable pending-save journal. Never stores credentials,
 * issues a save, allocates a new request, deletes originals or adopts data. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-document.js'):root.CloudDocument,node?require('./msi-ratio-model.js'):root.MsiRatioModel);
 if(node)module.exports=api;else root.CloudPendingJournal=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(doc,ratio){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const rev=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
 const fields=['projectId','requestId','expectedRevision','localId','expectedStorageRevision','displayName','document','assetPaths'];
 function validate(input){
  if(!input||Object.keys(input).sort().join(',')!==[...fields].sort().join(',')||!uuid(input.projectId)||!uuid(input.requestId)||!rev(input.expectedRevision)||!rev(input.expectedStorageRevision)||typeof input.localId!=='string'||!input.localId||typeof input.displayName!=='string'||!input.displayName.trim()||input.displayName!==input.displayName.trim()||input.displayName.length>300)throw fail('CLOUD_JOURNAL_INPUT');
  const value=structuredClone(input);
  doc.validateDocument(value);
  if(value.document.originalManifest.requestId!==value.requestId||value.document.project.displayName?.trim()!==value.displayName)throw fail('CLOUD_JOURNAL_SCOPE');
  return value;
 }
 // Exact comparison for the journal CAS, including key presence and array
 // order. Unlike a scientific fingerprint, this never omits undefined keys.
 function same(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  if(Array.isArray(a))return a.length===b.length&&a.every((v,i)=>same(v,b[i]));
  const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
  return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&same(a[k],b[k]));
 }
 function markerEvidence(marker,input){
  if(!marker||marker.protocol!==1||marker.kind!=='cloud-adoption-development'||marker.id!=='cloud-adoption-v1:'+input.projectId||marker.projectId!==input.projectId||marker.localId!==input.localId||marker.requestId!==input.requestId||
     marker.expectedStorageRevision!==input.expectedStorageRevision||marker.adoptedStorageRevision!==input.expectedStorageRevision+1||marker.remoteRevision!==input.expectedRevision+1||typeof marker.payloadSha256!=='string'||!/^[a-f0-9]{64}$/.test(marker.payloadSha256)||!Number.isFinite(Date.parse(marker.committedAt)))throw fail('CLOUD_JOURNAL_VERIFICATION_INVALID');
  return {protocol:1,kind:'verified-awaiting-authority',projectId:marker.projectId,requestId:marker.requestId,localId:marker.localId,expectedStorageRevision:marker.expectedStorageRevision,adoptedStorageRevision:marker.adoptedStorageRevision,remoteRevision:marker.remoteRevision,payloadSha256:marker.payloadSha256,committedAt:marker.committedAt};
 }
 function validateEvidence(e,input){
  const marker={...e,kind:'cloud-adoption-development',id:'cloud-adoption-v1:'+input.projectId};
  const expected=markerEvidence(marker,input);
  if(!same(e,expected))throw fail('CLOUD_JOURNAL_VERIFICATION_INVALID');
  return expected;
 }
 function create({indexedDB=globalThis.indexedDB,dbName='desi-cloud-pending-v1',enableCloudResolutionDevelopment=false,enableCloudInitialSaveDevelopment=false}={}){
  if(!indexedDB||typeof indexedDB.open!=='function')throw fail('CLOUD_JOURNAL_UNAVAILABLE');
  function open(){
   return new Promise((resolve,reject)=>{
    const r=indexedDB.open(dbName,1);let blocked=false;
    r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('pending'))r.result.createObjectStore('pending',{keyPath:'projectId'});};
    r.onblocked=()=>{blocked=true;reject(fail('CLOUD_JOURNAL_BLOCKED'));};
    r.onerror=()=>reject(r.error||fail('CLOUD_JOURNAL_OPEN'));
    r.onsuccess=()=>{if(blocked){r.result.close();return;}r.result.onversionchange=()=>r.result.close();resolve(r.result);};
   });
  }
  async function operation(mode,projectId,fn){
   if(!uuid(projectId))throw fail('CLOUD_JOURNAL_INPUT');
   const db=await open();
   try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('pending',mode),store=tx.objectStore('pending'),request=store.get(projectId);
    let result,error;
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(error||tx.error||fail('CLOUD_JOURNAL_ABORT'));
    tx.onerror=()=>{}; // onabort reports the durable transaction outcome
    request.onsuccess=()=>{try{result=fn(request.result,store);}catch(e){error=e;tx.abort();}};
   });}finally{db.close();}
  }
  function validateRow(row,id){
   if(!row||row.protocol!==1||row.projectId!==id||row.state!=='pending'||!Number.isFinite(Date.parse(row.createdAt)))throw fail('CLOUD_JOURNAL_CORRUPT');
   const input=validate(row.input);
   if(input.projectId!==id)throw fail('CLOUD_JOURNAL_SCOPE');
   if(Object.prototype.hasOwnProperty.call(row,'verification'))validateEvidence(row.verification,input);
   return {...row,input};
  }
  async function record(input){
   const value=validate(input);
   return operation('readwrite',value.projectId,(existing,store)=>{
    if(existing){
     const row=validateRow(existing,value.projectId);
     if(ratio.fingerprint(row.input)!==ratio.fingerprint(value))throw fail('CLOUD_JOURNAL_UNRESOLVED_REQUEST');
     return row;
    }
    const row={protocol:1,projectId:value.projectId,state:'pending',createdAt:new Date().toISOString(),input:value};
    store.add(row);return row;
   });
  }
  async function read(projectId){
   return operation('readonly',projectId,row=>row?validateRow(row,projectId):null);
  }
  // An absent receipt is NOT proof that the save did not commit. Positive
  // receipt is NOT proof of original integrity. Retain the immutable record
  // in both cases, including after reload, until a future verified adoption.
  async function recover(projectId,readReceipt){
   if(typeof readReceipt!=='function')throw fail('CLOUD_JOURNAL_READER');
   const row=await read(projectId);
   if(!row)return {state:'no-local-record'};
   const receipt=await readReceipt(structuredClone(row.input));
   if(receipt===null)return {state:'unresolved',requestId:row.input.requestId};
   if(!receipt||receipt.protocol!==1||receipt.id!==projectId||receipt.request_id!==row.input.requestId||receipt.revision!==row.input.expectedRevision+1||!Number.isFinite(Date.parse(receipt.updated_at)))throw fail('CLOUD_JOURNAL_RECEIPT');
   return {state:'receipt-observed',requestId:row.input.requestId,receipt:structuredClone(receipt)};
  }
  // Retain historical verification in the *same* durable pending row.
  // Never delete the request, change its state, or authorize a new request.
  // The caller must run fresh verification; this CAS does not prove that a
  // supplied marker is authentic or still current across separate databases.
  async function retainVerification({expectedRow,marker}={}){
   if(!enableCloudResolutionDevelopment)throw fail('CLOUD_JOURNAL_RESOLUTION_DISABLED');
   const expected=validateRow(structuredClone(expectedRow),expectedRow?.projectId);
   const evidence=markerEvidence(structuredClone(marker),expected.input);
   return operation('readwrite',expected.projectId,(existing,store)=>{
    if(!existing)throw fail('CLOUD_JOURNAL_CHANGED');
    const row=validateRow(existing,expected.projectId);
    if(!same(row,expected))throw fail('CLOUD_JOURNAL_CHANGED');
    if(row.verification){
     if(!same(row.verification,evidence))throw fail('CLOUD_JOURNAL_VERIFICATION_CONFLICT');
     return row;
    }
    const retained={...row,verification:evidence};
    store.put(retained);return retained;
   });
  }
  // Unlike record(), claiming a first submission never returns an existing
  // pending request as permission to send. Check local identity as well as
  // cloud identity within the same transaction.
  async function claimInitial(input){
   if(!enableCloudInitialSaveDevelopment)throw fail('CLOUD_JOURNAL_INITIAL_DISABLED');
   const value=validate(input);
   if(value.expectedRevision!==0)throw fail('CLOUD_JOURNAL_INITIAL_REVISION');
   const db=await open();
   try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('pending','readwrite'),store=tx.objectStore('pending'),r=store.getAll();
    let result,error;
    tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(error||tx.error||fail('CLOUD_JOURNAL_ABORT'));tx.onerror=()=>{};
    r.onsuccess=()=>{try{
     for(const existing of r.result){
      const row=validateRow(existing,existing.projectId);
      if(row.projectId===value.projectId||row.input.localId===value.localId)throw fail('CLOUD_JOURNAL_UNRESOLVED_REQUEST');
     }
     result={protocol:1,projectId:value.projectId,state:'pending',createdAt:new Date().toISOString(),input:value};
     store.add(result);
    }catch(e){error=e;tx.abort();}};
   });}finally{db.close();}
  }
  return {record,read,recover,...(enableCloudResolutionDevelopment?{retainVerification}:{}),...(enableCloudInitialSaveDevelopment?{claimInitial}:{})};
 }
 return {create};
});
