'use strict';
const assert=require('node:assert/strict'),http=require('node:http');
const {createPreview}=require('../tools/cloud-preview.cjs');
const baseUrl='https://vpxctpsepiiztljgacgo.supabase.co';
async function main(){
 assert.throws(()=>createPreview({baseUrl:'https://pxlrlhtcvwkqnlryencs.supabase.co',anonKey:'public'}));
 assert.throws(()=>createPreview({baseUrl,anonKey:''}));
 const {server,listen}=createPreview({baseUrl,anonKey:'public',masterPassword:'must-not-serve',serviceRoleKey:'never-serve'}),origin=await listen();
 const request=(url,headers={},method='GET')=>new Promise((resolve,reject)=>{const req=http.request(origin+url,{method,headers},res=>{let body='';res.on('data',x=>body+=x);res.on('end',()=>resolve({status:res.statusCode,body,headers:res.headers}));});req.on('error',reject);req.end();});
 try{
  const page=await request('/');assert.equal(page.status,200);assert.match(page.body,/閲覧専用/);assert.match(page.headers['content-security-policy'],/frame-ancestors 'none'/);
  const config=await request('/cloud-preview-config.js');assert.equal(config.status,200);assert.ok(!config.body.includes('must-not-serve'));assert.ok(!config.body.includes('never-serve'));assert.equal(config.headers['cache-control'],'no-store');
  for(const url of ['/runtime-config.js','/../runtime-config.js','/project-store-safety.js','/cloud-update-binding.js','/cloud-preview-config.js?leak=1','/supabase/cloud_private_v1.sql'])assert.equal((await request(url)).status,404);
  assert.equal((await request('/',{host:'attacker.example'})).status,403);
  assert.equal((await request('/',{origin:'https://attacker.example'})).status,403);
  assert.equal((await request('/',{'sec-fetch-site':'cross-site'})).status,403);
  assert.equal((await request('/',{},'POST')).status,405);
  assert.equal((await request('/',{},'HEAD')).body,'');
  console.log('Cloud preview server: PASS (staging only, exact resources, no credentials, loopback host/origin guards, no writes)');
 }finally{await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
