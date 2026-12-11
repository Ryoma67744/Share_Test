(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CloudPrivateClient=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const bucket='cloud-originals-v1';
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
 const tokenPattern=/^[0-9a-f]{64}$/;
 const revision=v=>Number.isSafeInteger(v)&&v>=0;
 const fail=code=>Object.assign(new Error(code),{code});
 function id(value){if(typeof value!=='string'||!uuid.test(value))throw fail('CLOUD_INVALID_ID');return value;}
 function rev(value){if(!revision(value))throw fail('CLOUD_INVALID_REVISION');return value;}
 function credential(value){if(typeof value!=='string'||!value.trim())throw fail('CLOUD_AUTH_REQUIRED');return value;}
 function pathFor(projectId,path){
  id(projectId);
  if(typeof path!=='string'||!path.startsWith(projectId+'/')||!/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/.test(path)||path.split('/').some(x=>x==='.'||x==='..'))
   throw fail('CLOUD_INVALID_ASSET_PATH');
  return path.split('/').map(encodeURIComponent).join('/');
 }
 function ticket(value,projectId,requestId,expectedRevision){
  if(!value||value.protocol!==1||value.bucket!==bucket||!tokenPattern.test(value.token||'')||!Number.isFinite(Date.parse(value.expires_at))||Date.parse(value.expires_at)<=Date.now())
   throw fail('CLOUD_INVALID_SESSION');
  if(requestId!==undefined){
   if(value.object_prefix!==id(projectId)+'/'+id(requestId)+'/')throw fail('CLOUD_WRONG_SESSION_SCOPE');
  }else if(value.project_id!==id(projectId)||value.revision!==rev(expectedRevision))throw fail('CLOUD_WRONG_SESSION_SCOPE');
  return value;
 }
 function create({rpc,fetch:fetcher,baseUrl,anonKey,offline=false}){
  if(typeof rpc!=='function'||typeof fetcher!=='function')throw fail('CLOUD_TRANSPORT_REQUIRED');
  let origin;try{origin=new URL(baseUrl);}catch(_){throw fail('CLOUD_INVALID_URL');}
  if(origin.protocol!=='https:'||origin.username||origin.password||origin.search||origin.hash||origin.pathname!=='/')throw fail('CLOUD_INVALID_URL');
  if(typeof anonKey!=='string'||!anonKey)throw fail('CLOUD_TRANSPORT_REQUIRED');
  const enabled=()=>{if(offline||globalThis.DESI_OFFLINE===true)throw fail('CLOUD_OFFLINE');};
  async function call(name,pw,args,options){
   enabled();const value=await rpc(name,{_master_pw:credential(pw),...args},options);
   return value;
  }
  // Manifest-bound downloads refuse oversized or truncated bodies before
  // constructing the returned Blob. Blob assembly is still memory-backed;
  // this is not a resumable or disk-streaming transfer.
  async function exactBody(response,expectedBytes,signal){
   const active=()=>{if(signal?.aborted)throw fail('CLOUD_DOWNLOAD_CANCELLED');};
   let reader,complete=false;
   try{
    active();
    if(!response.body||typeof response.body.getReader!=='function')throw fail('CLOUD_DOWNLOAD_STREAM_REQUIRED');
    reader=response.body.getReader();
    const parts=[];let received=0;
    for(;;){
     active();const result=await reader.read();active();
     if(result.done)break;
     if(!(result.value instanceof Uint8Array))throw fail('CLOUD_DOWNLOAD_BODY_INVALID');
     if(result.value.byteLength>expectedBytes-received)throw fail('CLOUD_DOWNLOAD_SIZE_MISMATCH');
     if(result.value.byteLength){parts.push(result.value.slice());received+=result.value.byteLength;}
    }
    if(received!==expectedBytes)throw fail('CLOUD_DOWNLOAD_SIZE_MISMATCH');
    complete=true;
    const blob=new Blob(parts);
    active();return blob;
   }finally{
    if(reader){
     if(!complete){try{await reader.cancel();}catch(_){}}
     reader.releaseLock();
    }
   }
  }
  async function download(projectId,session,path,{signal,expectedBytes,maxBytes=256*1024*1024}={}){
   enabled();id(projectId);ticket(session,projectId,undefined,session?.revision);
   if(expectedBytes!==undefined&&(!Number.isSafeInteger(expectedBytes)||expectedBytes<=0||!Number.isSafeInteger(maxBytes)||maxBytes<=0||expectedBytes>maxBytes))throw fail('CLOUD_DOWNLOAD_SIZE_LIMIT');
   if(signal?.aborted)throw fail('CLOUD_DOWNLOAD_CANCELLED');
   pathFor(projectId,path);
   const url=origin.origin+'/functions/v1/cloud-originals-v1/read';
   const response=await fetcher(url,{method:'POST',headers:{apikey:anonKey,Authorization:'Bearer '+anonKey,'x-cloud-token':session.token,'x-cloud-project':projectId,'x-cloud-path':path,'x-cloud-revision':String(session.revision)},cache:'no-store',credentials:'omit',redirect:'error',signal});
   if(!response.ok)throw fail('CLOUD_DOWNLOAD_HTTP_'+response.status);
   return expectedBytes===undefined?response.blob():exactBody(response,expectedBytes,signal);
  }
  async function upload(projectId,requestId,session,path,blob,{signal}={}){
   enabled();id(projectId);id(requestId);ticket(session,projectId,requestId);
   pathFor(projectId,path);
   if(!path.startsWith(session.object_prefix)||path===session.object_prefix)throw fail('CLOUD_WRONG_SESSION_SCOPE');
   if(!(blob instanceof Blob))throw fail('CLOUD_INVALID_BLOB');
   if(blob.size<=0||blob.size>256*1024*1024)throw fail('CLOUD_UPLOAD_SIZE_LIMIT');
   const response=await fetcher(origin.origin+'/functions/v1/cloud-originals-v1/write',{method:'POST',
    headers:{apikey:anonKey,Authorization:'Bearer '+anonKey,'x-cloud-token':session.token,'x-cloud-project':projectId,'x-cloud-path':path,'x-cloud-bytes':String(blob.size),'Content-Type':'application/octet-stream'},
    body:blob,cache:'no-store',credentials:'omit',redirect:'error',signal});
   if(!response.ok)throw fail('CLOUD_UPLOAD_HTTP_'+response.status);
   return true;
  }
  return {
   createProject:(pw,projectId,name,options)=>call('create_cloud_project_v1',pw,{_id:id(projectId),_display_name:name},options),
   listProjects:(pw,options)=>call('list_cloud_projects_v1',pw,{},options),
   getProject:(pw,projectId,options)=>call('get_cloud_project_v1',pw,{_id:id(projectId)},options),
   async readSession(pw,projectId,expectedRevision,options){
    id(projectId);rev(expectedRevision);
    return ticket(await call('request_cloud_read_session_v1',pw,{_id:projectId},options),projectId,undefined,expectedRevision);
   },
   async uploadSession(pw,projectId,requestId,expectedRevision,options){
    id(projectId);id(requestId);rev(expectedRevision);
    return ticket(await call('request_cloud_asset_session_v1',pw,{_id:projectId,_request_id:requestId,_expected_revision:expectedRevision},options),projectId,requestId);
   },
   saveProject(pw,{projectId,requestId,expectedRevision,session,displayName,document,assetPaths},options){
    id(projectId);id(requestId);rev(expectedRevision);
    // Exact retries are accepted server-side even if the original session
    // expired. Never generate another request ID automatically.
    if(!session||session.object_prefix!==projectId+'/'+requestId+'/'||!tokenPattern.test(session.token||''))throw fail('CLOUD_WRONG_SESSION_SCOPE');
    if(!document||typeof document!=='object'||Array.isArray(document)||!Array.isArray(assetPaths)||new Set(assetPaths).size!==assetPaths.length)throw fail('CLOUD_INVALID_DOCUMENT');
    for(const path of assetPaths)pathFor(projectId,path);
    return call('save_cloud_project_v1',pw,{_id:projectId,_request_id:requestId,_expected_revision:expectedRevision,_token:session.token,_display_name:displayName,_document:document,_asset_paths:assetPaths},options);
   },
   async recoverReceipt(pw,{projectId,requestId,expectedRevision,displayName,document,assetPaths},options){
    id(projectId);id(requestId);rev(expectedRevision);
    if(expectedRevision===Number.MAX_SAFE_INTEGER||typeof displayName!=='string'||!displayName.trim()||!document||typeof document!=='object'||Array.isArray(document)||!Array.isArray(assetPaths)||new Set(assetPaths).size!==assetPaths.length)throw fail('CLOUD_INVALID_DOCUMENT');
    for(const path of assetPaths)pathFor(projectId,path);
    const result=await call('recover_cloud_save_receipt_v1',pw,{_id:projectId,_request_id:requestId,_expected_revision:expectedRevision,_display_name:displayName,_document:document,_asset_paths:assetPaths},options);
    if(!result||result.protocol!==1||result.id!==projectId||result.request_id!==requestId||typeof result.exists!=='boolean')throw fail('CLOUD_INVALID_RECEIPT');
    if(!result.exists){if(result.receipt!=null)throw fail('CLOUD_INVALID_RECEIPT');return null;}
    const r=result.receipt;
    if(!r||r.protocol!==1||r.id!==projectId||r.request_id!==requestId||r.revision!==expectedRevision+1||!Number.isFinite(Date.parse(r.updated_at)))throw fail('CLOUD_INVALID_RECEIPT');
    return r;
   },
   download,upload,
  };
 }
 return {create,pathFor,bucket};
});
