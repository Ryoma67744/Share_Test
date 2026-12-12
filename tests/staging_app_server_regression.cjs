'use strict';
const assert=require('node:assert/strict'),http=require('node:http');
const {createStagingApp}=require('../tools/staging-app.cjs');
async function main(){
 assert.throws(()=>createStagingApp({baseUrl:'https://pxlrlhtcvwkqnlryencs.supabase.co',anonKey:'x'}));
 const app=createStagingApp({baseUrl:'https://vpxctpsepiiztljgacgo.supabase.co',anonKey:'public-fixture',masterPassword:'NEVER-SERVED'}),url=await app.listen(0);
 try{
  const config=await(await fetch(url+'/runtime-config.js')).text();assert.ok(!config.includes('NEVER-SERVED'));assert.ok(!config.includes('pxlrlhtcvwkqnlryencs'));assert.ok(config.includes('public-fixture'));
  for(const file of ['/','/viewer/index.html?project=synthetic','/mrm.html','/vendor/supabase.min.js']){const r=await fetch(url+file);assert.equal(r.status,200,file);assert.equal(r.headers.get('cache-control'),'no-store');assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);}
  for(const file of ['/supabase/schema.sql','/tools/staging-app.cjs','/connector/.env'])assert.equal((await fetch(url+file)).status,404,file);
  const managed=await(await fetch(url+'/viewer/cloud-editor.html?workspace=synthetic')).text();assert.match(managed,/CLOUD_MANAGED_ROUTE/);assert.match(managed,/cloud-managed-viewer.js/);assert.ok(!managed.includes('NEVER-SERVED'));
  assert.match(await(await fetch(url+'/cloud-workbench.html')).text(),/id="managed-viewer"/);
  const normal=await(await fetch(url+'/viewer/index.html')).text();assert.ok(!normal.includes('src="/viewer/cloud-managed-viewer.js"'),'Ordinary route is not opted in');
  const development=await(await fetch(url+'/cloud-workbench-config.js')).text();assert.ok(!development.includes('NEVER-SERVED'));assert.match(development,/vpxctpsepiiztljgacgo/);
  assert.equal(await new Promise((resolve,reject)=>{const r=http.get(url,{path:'/%2e%2e/runtime-config.js'},res=>{res.resume();resolve(res.statusCode);});r.on('error',reject);}),404,'Raw encoded traversal is not a resource');
  assert.equal((await fetch(url,{method:'POST'})).status,405);assert.equal((await fetch(url,{headers:{Origin:'https://foreign.example'}})).status,403);
  assert.equal(await new Promise((resolve,reject)=>{const r=http.get(url,{headers:{host:'evil.invalid'}},res=>{res.resume();resolve(res.statusCode);});r.on('error',reject);}),403);
  console.log('Staging application server: PASS (fixed staging, build allowlist, secret exclusion, origin/method guards)');
 }finally{await new Promise(r=>app.server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
