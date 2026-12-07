'use strict';
const assert=require('node:assert/strict');
const {create,pathFor}=require('../viewer/cloud-private-client.js');
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',req='33333333-3333-4333-8333-333333333333';
const original=a+'/'+req+'/section.bin',other=b+'/'+req+'/section.bin';
const expires_at=new Date(Date.now()+60000).toISOString(),token='a'.repeat(64);
const read={protocol:1,bucket:'cloud-originals-v1',project_id:a,revision:2,token,expires_at};
const write={protocol:1,bucket:'cloud-originals-v1',object_prefix:a+'/'+req+'/',token,expires_at};
const requests=[],calls=[];
const options={baseUrl:'https://example.invalid',anonKey:'test-anon',
 rpc:async(name,args,opts)=>{calls.push({name,args,opts});return name==='request_cloud_read_session_v1'?read:name==='request_cloud_asset_session_v1'?write:{revision:3};},
 fetch:async(url,opts)=>{requests.push({url,opts});return {ok:true,blob:async()=>new Blob(['test'])};}};
async function main(){
 const c=create(options);
 await c.createProject('master',a,'Private');
 assert.equal(calls.at(-1).name,'create_cloud_project_v1');
 assert.equal(calls.at(-1).args._id,a);
 await c.listProjects('master');await c.getProject('master',a);
 await assert.rejects(c.readSession('master',a,1),/CLOUD_WRONG_SESSION_SCOPE/);
 const rs=await c.readSession('master',a,2);
 assert.equal(await (await c.download(a,rs,original)).text(),'test');
 assert.match(requests.at(-1).url,/\/storage\/v1\/object\/authenticated\/cloud-originals-v1\//);
 assert.equal(requests.at(-1).opts.headers['x-cloud-token'],token);
 assert.ok(!requests.at(-1).url.includes(token));
 assert.equal(requests.at(-1).opts.redirect,'error');
 await assert.rejects(c.download(a,rs,other),/CLOUD_INVALID_ASSET_PATH/);
 await assert.rejects(c.download(a,write,original),/CLOUD_/);
 const ws=await c.uploadSession('master',a,req,2);
 await c.upload(a,req,ws,original,new Blob(['original']));
 assert.equal(requests.at(-1).opts.headers['x-upsert'],'false');
 assert.ok(!requests.at(-1).url.includes('/public/'));
 await assert.rejects(c.upload(a,req,rs,original,new Blob()),/CLOUD_WRONG_SESSION_SCOPE/);
 await assert.rejects(c.upload(a,req,ws,other,new Blob()),/CLOUD_INVALID_ASSET_PATH/);
 await assert.rejects(c.upload(a,req,ws,a+'/other/original.bin',new Blob()),/CLOUD_WRONG_SESSION_SCOPE/);
 assert.throws(()=>pathFor(a,a+'/../x'),/CLOUD_INVALID_ASSET_PATH/);
 assert.throws(()=>pathFor(a,a+'/%2e%2e/x'),/CLOUD_INVALID_ASSET_PATH/);
 const input={projectId:a,requestId:req,expectedRevision:2,session:ws,displayName:'Private',document:{sections:[]},assetPaths:[original]};
 await c.saveProject('master',input);
 assert.equal(calls.at(-1).args._request_id,req);
 assert.equal(calls.at(-1).args._expected_revision,2);
 assert.throws(()=>c.saveProject('master',{...input,assetPaths:[other]}),/CLOUD_INVALID_ASSET_PATH/);
 await assert.rejects(create({...options,offline:true}).listProjects('master'),/CLOUD_OFFLINE/);
 await assert.rejects(c.listProjects(''),/CLOUD_AUTH_REQUIRED/);
 assert.throws(()=>create({...options,baseUrl:'http://example.invalid'}),/CLOUD_INVALID_URL/);
 const failing=create({...options,fetch:async()=>({ok:false,status:403})});
 await assert.rejects(failing.download(a,rs,original),/CLOUD_DOWNLOAD_HTTP_403/);
 console.log('Cloud private client: PASS (private transport, project/request isolation, fail-closed auth, offline, CAS arguments)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
