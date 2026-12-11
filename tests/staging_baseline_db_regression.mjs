import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import scenario from './staging_baseline_scenario.cjs';
// The same full-schema scenario also runs against PostgreSQL 17 in CI.
const db=new PGlite({extensions:{pgcrypto}});
try{
 await scenario(async(sql,okay=true)=>{
  let result;
  try{result=await db.exec(sql);}catch(e){if(okay)throw e;await db.exec('rollback;');return e.message;}
  assert.ok(okay,'Expected SQL to fail');
  return result.flatMap(x=>x.rows.map(row=>Object.values(row).map(v=>v===true?'t':v===false?'f':v==null?'':String(v)).join('|'))).join('\n').trim();
 });
 console.log('Staging baseline PGlite: PASS (real bcrypt, full replay, atomic rollback, cloud/original retention, RLS, repeat refusal)');
}finally{await db.close();}
