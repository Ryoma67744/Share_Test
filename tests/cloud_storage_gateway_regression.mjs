import assert from 'node:assert/strict';
import {createGateway} from '../supabase/functions/cloud-originals-v1/gateway.mjs';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const path=a+'/'+b+'/original.bin',token='a'.repeat(64),serviceKey='synthetic-server-only';
const headers={Authorization:'Bearer synthetic-public',apikey:'synthetic-public','x-cloud-token':token,'x-cloud-project':a,'x-cloud-path':path,'x-cloud-revision':'1'};
const request=(extra={},operation='read',body)=>new Request('https://example.invalid/functions/v1/cloud-originals-v1/'+operation,{method:'POST',headers:{...headers,...extra},body});
const calls=[];let allowed=true,auths=0,storage=0,lateDeny=false,storageReply=()=>new Response('original',{headers:{ETag:'upstream-only','Content-Length':'8','Cache-Control':'public,max-age=3600','Set-Cookie':'never-forward'}});
const gateway=createGateway({baseUrl:'https://example.invalid',serviceKey,fetch:async(url,options)=>{
 calls.push({url,options});assert.equal(options.headers.apikey,serviceKey);assert.equal(options.headers.Authorization,'Bearer '+serviceKey);assert.equal(options.redirect,'error');
 assert.equal(options.headers['x-cloud-token'],undefined);
 if(url.endsWith('/rpc/cloud_gateway_authorize_v1')){auths++;const body=JSON.parse(options.body);assert.equal(body._token,token);assert.equal(body._project_id,a);assert.equal(body._path,path);return Response.json(allowed&&!(lateDeny&&auths%2===0));}
 storage++;assert.equal(url,'https://example.invalid/storage/v1/object/authenticated/cloud-originals-v1/'+path);return storageReply();
}});
let response=await gateway(request());assert.equal(response.status,200);assert.equal(await response.text(),'original');assert.equal(auths,2);
for(const key of ['etag','set-cookie','location'])assert.equal(response.headers.get(key),null);
assert.match(response.headers.get('cache-control'),/no-store/);assert.equal(response.headers.get('cdn-cache-control'),'no-store');
// A warmed upstream response is never reached again without fresh authorization.
allowed=false;response=await gateway(request());assert.equal(response.status,403);assert.equal(storage,1);assert.doesNotMatch(await response.text(),/original|synthetic-server/);
allowed=true;lateDeny=true;auths=0;response=await gateway(request());assert.equal(response.status,403);lateDeny=false;
for(const patch of [{'x-cloud-token':''},{'x-cloud-token':'invalid'},{'x-cloud-project':b},{'x-cloud-path':a+'/../escape'},{'x-cloud-path':a+'/%2f/escape'},{'x-cloud-path':'https://attacker.invalid'},{'x-cloud-revision':'9007199254740992'},{range:'bytes=0-1'},{'if-none-match':'old'}]){
 const before=calls.length;response=await gateway(request(patch));assert.ok(response.status>=400);assert.equal(calls.length,before);
}
const before=calls.length;
assert.equal((await gateway(new Request('https://example.invalid/functions/v1/cloud-originals-v1/read'))).status,405);
assert.equal((await gateway(new Request('https://example.invalid/functions/v1/cloud-originals-v1/read?token=bad',{method:'POST'}))).status,404);
assert.equal((await gateway(new Request('https://example.invalid/functions/v1/cloud-originals-v1/read',{method:'OPTIONS'}))).status,204);assert.equal(calls.length,before);
const unavailable=createGateway({baseUrl:'https://example.invalid',serviceKey,fetch:async()=>new Response('private upstream diagnostic',{status:500})});
response=await unavailable(request());assert.equal(response.status,502);assert.doesNotMatch(await response.text(),/private upstream/);
const forged=createGateway({baseUrl:'https://example.invalid',serviceKey,fetch:async()=>Response.json({allowed:true})});assert.equal((await forged(request())).status,403);
storageReply=()=>new Response('original',{headers:{'Content-Length':String(256*1024*1024+1)}});assert.equal((await gateway(request())).status,413);
let cancelled=false;
const overflow=createGateway({baseUrl:'https://example.invalid',serviceKey,maxBytes:2,fetch:async url=>url.includes('/rpc/')?Response.json(true):new Response(new ReadableStream({start(c){c.enqueue(new Uint8Array(3));},cancel(){cancelled=true;}}))});
response=await overflow(request());await assert.rejects(response.arrayBuffer(),/CLOUD_GATEWAY_SIZE/);assert.equal(cancelled,true);
const truncated=createGateway({baseUrl:'https://example.invalid',serviceKey,fetch:async url=>url.includes('/rpc/')?Response.json(true):new Response('x',{headers:{'Content-Length':'2'}})});
response=await truncated(request());await assert.rejects(response.arrayBuffer(),/CLOUD_GATEWAY_SIZE/);
let uploaded=0;
const upload=createGateway({baseUrl:'https://example.invalid',serviceKey,maxBytes:8,fetch:async(url,o)=>{
 if(url.includes('/rpc/')){assert.equal(JSON.parse(o.body)._write,true);assert.equal(JSON.parse(o.body)._revision,null);return Response.json(true);}
 assert.equal(url,'https://example.invalid/storage/v1/object/cloud-originals-v1/'+path);assert.equal(o.method,'POST');assert.equal(o.headers['x-upsert'],'false');assert.equal(o.headers['Content-Type'],'application/octet-stream');
 const bytes=await new Response(o.body).arrayBuffer();uploaded++;assert.equal(bytes.byteLength,8);return Response.json({key:'internal-only'});
}});
function write(bytes='8',body='original'){const h={...headers,'x-cloud-bytes':bytes};delete h['x-cloud-revision'];return new Request('https://example.invalid/functions/v1/cloud-originals-v1/write',{method:'POST',headers:h,body});}
response=await upload(write());assert.equal(response.status,200);assert.equal(uploaded,1);assert.doesNotMatch(await response.text(),/internal-only/);
assert.equal((await upload(write('9'))).status,413);assert.equal(uploaded,1);
assert.equal((await upload(write('7'))).status,413);assert.equal(uploaded,1);
assert.equal((await upload(write('8','x'))).status,400);assert.equal(uploaded,1);
const ac=new AbortController();ac.abort();
const cancelledGateway=createGateway({baseUrl:'https://example.invalid',serviceKey,fetch:async(_url,o)=>{o.signal.throwIfAborted();throw Error('must not run');}});
assert.equal((await cancelledGateway(new Request(request(),{signal:ac.signal}))).status,502);
console.log('Cloud Storage gateway: PASS (fresh auth before cached bytes, second guard, private server credentials, strict routing, no-store responses, bounded streaming, immutable uploads)');
