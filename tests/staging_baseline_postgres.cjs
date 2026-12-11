'use strict';
// Separate empty localhost database only. Never runs against Supabase.
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const url=new URL(process.env.DATABASE_URL||'postgres://localhost/invalid');
if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.pathname!=='/share_test_ci_baseline')throw Error('Disposable localhost baseline DB required');
function run(sql,okay=true){
 // ON_ERROR_STOP can exit at the first guard while a large stdin payload is
 // still being written, producing EPIPE instead of the SQL error under test.
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'share-test-baseline-sql-'));
 try{
  const file=path.join(directory,'input.sql');fs.writeFileSync(file,sql,{mode:0o600});
  const r=spawnSync('psql',['-X','-q','-t','-A','-v','ON_ERROR_STOP=1','-f',file,url.href],{encoding:'utf8',maxBuffer:4000000});
  if(r.error)throw r.error;if(okay)assert.equal(r.status,0,r.stderr);else assert.notEqual(r.status,0);
  return okay?r.stdout.trim():r.stderr;
 }finally{fs.rmSync(directory,{recursive:true});}
}
require('./staging_baseline_scenario.cjs')(run).then(()=>console.log('Staging baseline PostgreSQL: PASS')).catch(e=>{console.error(e);process.exitCode=1;});
