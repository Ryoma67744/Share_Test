// No dependencies and no client-supplied upstream URL, bucket, or credentials.
// Capabilities stay in headers. Public responses never contain Storage headers,
// redirect locations, tokens, privileged keys, or upstream error messages.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const baseHeaders={
 'Access-Control-Allow-Origin':'*',
 'Access-Control-Allow-Methods':'POST, OPTIONS',
 'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-cloud-token, x-cloud-project, x-cloud-path, x-cloud-revision, x-cloud-bytes',
 'Cache-Control':'private, no-store, max-age=0',
 'CDN-Cache-Control':'no-store','Surrogate-Control':'no-store',
 'Vary':'Authorization, x-cloud-token','X-Content-Type-Options':'nosniff'
};
const reply=(status,code)=>new Response(JSON.stringify({code}),{status,headers:{...baseHeaders,'Content-Type':'application/json'}});
const fault=(status,code)=>Object.assign(new Error(code),{status,code});
const positive=v=>typeof v==='string'&&/^[1-9][0-9]*$/.test(v)&&Number.isSafeInteger(Number(v));
// Pull one chunk at a time: never assemble a full original in Edge memory.
function limited(body,limit,exact){
 if(!body)throw fault(502,'CLOUD_GATEWAY_BODY');
 const reader=body.getReader();let total=0;
 return new ReadableStream({
  async pull(controller){
   try{
    const {done,value}=await reader.read();
    if(done){if(exact!==undefined&&total!==exact)throw fault(400,'CLOUD_GATEWAY_SIZE');controller.close();reader.releaseLock();return;}
    total+=value.byteLength;if(total>limit)throw fault(413,'CLOUD_GATEWAY_SIZE');controller.enqueue(value);
   }catch(error){try{await reader.cancel();}catch(_){}controller.error(error);}
  },
  async cancel(reason){try{await reader.cancel(reason);}finally{reader.releaseLock();}}
 });
}
export function createGateway({baseUrl,serviceKey,fetch:transport=fetch,maxBytes=256*1024*1024}){
 const origin=new URL(baseUrl);
 if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||!serviceKey||!Number.isSafeInteger(maxBytes)||maxBytes<1)throw Error('Invalid gateway configuration');
 const serverHeaders={apikey:serviceKey,Authorization:'Bearer '+serviceKey};
 return async function handle(request){
  let upstream;
  try{
   const url=new URL(request.url);
   if(url.search||!/^\/cloud-originals-v1\/(read|write)$/.test(url.pathname.replace(/^\/functions\/v1/,'')))return reply(404,'CLOUD_GATEWAY_ROUTE');
   if(request.method==='OPTIONS')return new Response(null,{status:204,headers:baseHeaders});
   if(request.method!=='POST')return reply(405,'CLOUD_GATEWAY_METHOD');
   if(request.headers.has('range')||request.headers.has('if-none-match')||request.headers.has('if-modified-since'))return reply(400,'CLOUD_GATEWAY_CONDITIONAL');
   const write=url.pathname.endsWith('/write'),h=request.headers;
   const token=h.get('x-cloud-token'),projectId=h.get('x-cloud-project'),path=h.get('x-cloud-path'),rawRevision=h.get('x-cloud-revision');
   if(!token||!/^[0-9a-f]{64}$/.test(token))return reply(403,'CLOUD_GATEWAY_DENIED');
   if(!uuid.test(projectId||'')||!path||path.length>1024||!path.startsWith(projectId+'/')||!/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/.test(path)||path.split('/').some(x=>x==='.'||x==='..'))return reply(400,'CLOUD_GATEWAY_PATH');
   if(write?rawRevision!==null:(!/^(0|[1-9][0-9]*)$/.test(rawRevision||'')||!Number.isSafeInteger(Number(rawRevision))))return reply(400,'CLOUD_GATEWAY_REVISION');
   const bytes=h.get('x-cloud-bytes');
   if(write&&(!positive(bytes)||Number(bytes)>maxBytes))return reply(413,'CLOUD_GATEWAY_SIZE');
   const authBody=JSON.stringify({_token:token,_project_id:projectId,_path:path,_write:write,_revision:write?null:Number(rawRevision)});
   const authorize=async()=>{
    const r=await transport(origin.origin+'/rest/v1/rpc/cloud_gateway_authorize_v1',{method:'POST',headers:{...serverHeaders,'Content-Type':'application/json'},body:authBody,redirect:'error',signal:request.signal});
    if(!r.ok){await r.body?.cancel();throw fault(502,'CLOUD_GATEWAY_AUTH_UNAVAILABLE');}
    if(await r.json()!==true)throw fault(403,'CLOUD_GATEWAY_DENIED');
   };
   await authorize();
   const encoded=path.split('/').map(encodeURIComponent).join('/');
   const target=origin.origin+'/storage/v1/object/'+(write?'':'authenticated/')+'cloud-originals-v1/'+encoded;
   const options={method:write?'POST':'GET',headers:{...serverHeaders},redirect:'error',signal:request.signal};
   if(write){
    options.headers['Content-Type']='application/octet-stream';options.headers['x-upsert']='false';options.headers['Cache-Control']='no-store';
    options.body=limited(request.body,Number(bytes),Number(bytes));options.duplex='half';
   }
   upstream=await transport(target,options);
   if(!upstream.ok)throw fault(upstream.status===409?409:502,'CLOUD_GATEWAY_STORAGE');
   // Recheck expiry/revision after the upstream request, before exposing bytes.
   // DB/Storage/stream are not one transaction; in-flight transfers are not
   // retroactively revoked. Failed uploads retain their immutable object.
   await authorize();
   if(write){await upstream.body?.cancel();return reply(200,'CLOUD_GATEWAY_UPLOADED');}
   const size=upstream.headers.get('content-length');
   if(size!==null&&(!positive(size)||Number(size)>maxBytes))throw fault(413,'CLOUD_GATEWAY_SIZE');
   return new Response(limited(upstream.body,maxBytes,size===null?undefined:Number(size)),{status:200,headers:{...baseHeaders,'Content-Type':'application/octet-stream','Content-Disposition':'attachment'}});
  }catch(error){
   try{await upstream?.body?.cancel();}catch(_){}
   return reply(error.status||502,error.code||'CLOUD_GATEWAY_UNAVAILABLE');
  }
 };
}
