import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';

const db=new PGlite({extensions:{pgcrypto}});
const sql=name=>readFile(new URL('../supabase/'+name+'.sql',import.meta.url),'utf8');
const one=async(q,p=[])=>(await db.query(q,p)).rows[0]?.v;
const slug='synthetic',pw='test-master';
const meta={spatialWriteProtocol:1,alignmentWriteProtocol:2};
const section=(both=true)=>({id:'sec',displayName:'Test section',meta:{
 spatialGroups:{version:1,nextId:3,groups:(both?['n','p']:['n']).map(id=>({id,frameKey:id,frameVersion:1,members:[]}))},
 alignment:both?{HE:{byGroup:{p:{scope:'group',groupId:'p',groupFrameKey:'p',groupFrameVersion:1}}}}:{}
},storagePaths:{images:{},msiFiles:{},msiSeries:{}}});
const request=async rev=>{
 const id=randomUUID();
 const ticket=await one('select public.request_publish_session_v2($1,$2,$3,$4,$5) v',[pw,slug,id,rev,rev===0]);
 return {id,token:ticket.token,rev};
};
const commit=(job,sections,replace=false,opts={})=>{
 const args=[opts.password??pw,opts.token??job.token,job.id,job.rev,job.rev===0,slug,'Fixture',
   JSON.stringify(meta),null,null,JSON.stringify(sections),JSON.stringify(opts.rois||[]),true];
 if(replace)args.push(opts.confirm??job.rev);
 return one('select public.'+(replace?'replace_project_doc_v1':'publish_project_doc_v2')+
   '('+args.map((_,i)=>'$'+(i+1)).join(',')+') v',args);
};
const state=()=>one(`select jsonb_build_array((select jsonb_agg(to_jsonb(p)) from projects p),
 (select jsonb_agg(to_jsonb(s)) from sections s),(select jsonb_agg(to_jsonb(r)) from rois r),
 (select count(*) from publish_receipts),(select count(*) from share_publish_history.replacements)) v`);
const unchanged=async(fn,re)=>{const s=await state();await assert.rejects(fn,re);assert.deepEqual(await state(),s);};
try{
 await db.exec(`create role anon;create role authenticated;create schema extensions;create extension pgcrypto with schema extensions;
 create schema storage;create table storage.buckets(id text primary key,name text,public boolean);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,unique(bucket_id,name));
 alter table storage.objects enable row level security;grant usage on schema storage to anon,authenticated;
 grant select,insert,update,delete on storage.objects to anon,authenticated;`);
 for(const name of ['schema','share_locks','publish_safety_v2','spatial_groups_v1','section_ordinal_hotfix','alignment_contract_v2'])await db.exec(await sql(name));
 await db.exec("create or replace function public._verify_master_pw(_pw text) returns boolean language sql security definer as $$select _pw='test-master'$$");
 const initial=await request(0);await commit(initial,[section()]);
 const before=await one("select jsonb_agg(to_jsonb(s)) v from sections s");
 const migration=await sql('confirmed_replace_v1');
 await db.exec(migration);await db.exec(migration);
 assert.deepEqual((await state())[1],before);
 assert.equal(await one("select has_table_privilege('anon','share_publish_history.replacements','SELECT') v"),false);
 const first=await request(1),stale=await request(1),next=[section(false)];
 await unchanged(()=>commit(first,next),/spatial_contract_downgrade/);
 await unchanged(()=>commit(first,next,true,{confirm:2}),/invalid_replace_confirmation/);
 await unchanged(()=>commit(first,next,true,{token:'invalid'}),/publish_session_expired_or_invalid/);
 await unchanged(()=>commit(first,next,true,{password:'wrong'}),/unauthorized/);
 const broken=section(false);broken.storagePaths.images.HE={path:'synthetic/missing'};
 await unchanged(()=>commit(first,[broken],true),/source_missing/);
 const invalid=section(false);invalid.meta.alignment=section().meta.alignment;
 await unchanged(()=>commit(first,[invalid],true),/invalid_spatial_alignment/);
 const sid=await one('select id v from sections');
 await db.exec(`insert into rois(project_id,section_id,color_key,poly_msi,created_by)
 select project_id,id,'Blue','{"version":"msi-roi-polygon-v1","vertices":[],"geometry":{"version":"msi-group-v1","scope":"group","sectionId":"sec","groupId":"p","frameKey":"p","frameVersion":1}}','viewer' from sections`);
 await unchanged(()=>commit(first,[],true),/replace_collaborator_dependency/);
 await unchanged(()=>commit(first,next,true),/invalid_spatial_roi/);
 await db.exec("delete from rois;insert into rois(project_id,section_id,color_key,poly_msi,created_by) select project_id,id,'Blue','[]','viewer' from sections");
 const receipt=await commit(first,next,true);
 assert.equal(receipt.server_revision,2);
 assert.deepEqual(await commit(first,next,true),receipt);
 assert.equal(await one('select id v from sections'),sid);
 assert.equal(await one('select count(*)::int v from rois'),1);
 assert.equal(await one("select count(*)::int v from share_publish_history.replacements where in_flight is null and snapshot#>>'{sections,0,meta,spatialGroups,groups,1,id}'='p'"),1);
 await unchanged(()=>commit(first,[section()],true),/request_reused/);
 await unchanged(()=>commit(stale,next,true),/publish_conflict/);
 await unchanged(()=>db.exec("update sections set meta='{}'"),/spatial_contract_downgrade/);
 const last=await request(2);
 await commit(last,[section()]);
 await unchanged(()=>commit(last,[section()],true),/request_mode_mismatch/);
 assert.equal(await one("select jsonb_array_length(meta#>'{spatialGroups,groups}') v from sections"),2);
 console.log('Confirmed replace: PASS (migration, auth, replay, CAS, backup, rollback, collaborators, normal guards)');
}finally{await db.close();}
