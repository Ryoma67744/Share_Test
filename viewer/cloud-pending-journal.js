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
 function create({indexedDB=globalThis.indexedDB,dbName='desi-cloud-pending-v1'}={}){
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
  return {record,read,recover};
 }
 return {create};
});
