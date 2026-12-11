'use strict';
const assert=require('node:assert/strict'),http=require('node:http');
const {createWorkbench}=require('../tools/cloud-workbench.cjs');
async function main(){
 assert.throws(()=>createWorkbench({baseUrl:'https://pxlrlhtcvwkqnlryencs.supabase.co',anonKey:'x'}));
 const app=createWorkbench({baseUrl:'https://vpxctpsepiiztljgacgo.supabase.co',anonKey:'public-fixture',masterPassword:'NEVER-SERVED'}),url=await app.listen(0);
 try{
 const config=await (await fetch(url+'/cloud-workbench-config.js')).text();assert.ok(!config.includes('NEVER-SERVED'));assert.ok(config.includes('public-fixture'));
 const page=await fetch(url);assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.equal(page.headers.get('cache-control'),'no-store');
 for(const path of ['/runtime-config.js','/viewer/index.html','/cloud-workbench.html?x=1','/supabase/schema.sql'])assert.equal((await fetch(url+path)).status,404);
 assert.equal((await fetch(url,{method:'POST'})).status,405);assert.equal((await fetch(url,{headers:{Origin:'https://foreign.example'}})).status,403);
 const hostile=await new Promise((resolve,reject)=>{const r=http.get(url,{headers:{host:'evil.invalid'}},res=>{res.resume();resolve(res.statusCode);});r.on('error',reject);});assert.equal(hostile,403);
 console.log('Cloud workbench server: PASS (staging-only, no credentials, exact resource allowlist, loopback Host/Origin and method guards)');
 }finally{await new Promise(r=>app.server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
