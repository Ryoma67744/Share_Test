'use strict';
// Separate empty localhost database only. Never runs against Supabase.
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const url=new URL(process.env.DATABASE_URL||'postgres://localhost/invalid');
if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.pathname!=='/share_test_ci_baseline')throw Error('Disposable localhost baseline DB required');
function run(sql,okay=true){const r=spawnSync('psql',['-X','-q','-t','-A','-v','ON_ERROR_STOP=1',url.href],{input:sql,encoding:'utf8',maxBuffer:4000000});if(r.error)throw r.error;if(okay)assert.equal(r.status,0,r.stderr);else assert.notEqual(r.status,0);return okay?r.stdout.trim():r.stderr;}
require('./staging_baseline_scenario.cjs')(run).then(()=>console.log('Staging baseline PostgreSQL: PASS')).catch(e=>{console.error(e);process.exitCode=1;});
