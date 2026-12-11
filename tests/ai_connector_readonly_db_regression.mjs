import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
const db=new PGlite({extensions:{pgcrypto}});
const sqlFile=name=>readFile(new URL('../supabase/'+name,import.meta.url),'utf8');
const scalar=async(sql,params=[]) => (await db.query(sql,params)).rows[0].value;
const key='fixture-only-0123456789abcdef-0123456789';
const wrong='incorrect-only-0123456789abcdef-0123456789';
const list=secret=>scalar('select public.ai_connector_projects_ro($1) as value',[secret]);
const project=(secret,slug)=>scalar('select public.ai_connector_project_ro($1,$2) as value',[secret,slug]);
const reverse=(secret,q)=>scalar('select public.ai_connector_find_compound_ro($1,$2) as value',[secret,q]);
const snapshot=()=>scalar('select jsonb_build_array((select jsonb_agg(p order by id) from projects p),(select jsonb_agg(s order by id) from sections s),(select jsonb_agg(r order by id) from rois r),(select jsonb_agg(t order by token) from session_tokens t)) as value');
try {
  // Minimal isolated schema; execute real migration and reverse lookup SQL.
  await db.exec(`
    create role anon; create role authenticated; create schema extensions;
    create extension pgcrypto with schema extensions;
    create table projects(id uuid primary key,slug text unique,display_name text,is_public boolean,updated_at timestamptz default now(),publish_revision bigint default 1,meta jsonb default '{}');
    create table sections(id uuid primary key,project_id uuid references projects(id),ordinal int,display_name text,meta jsonb default '{}',storage_paths jsonb default '{}');
    create table rois(id uuid primary key,project_id uuid references projects(id),section_id uuid references sections(id),name text,color_key text,poly_msi jsonb,created_at timestamptz default now());
    create table session_tokens(token text primary key,project_id uuid);
    alter table projects enable row level security;
    alter table sections enable row level security;
    alter table rois enable row level security;
    alter table session_tokens enable row level security;
    create function public._verify_mrm_read_pw(text) returns boolean language sql as $$select false$$;
    create function public._verify_master_pw(text) returns boolean language sql as $$select false$$;
  `);
  await db.exec(await sqlFile('project_compound_search.sql'));
  const migration=await sqlFile('migrations/20261204_ai_connector_readonly.sql');
  await db.exec(migration);
  await assert.rejects(list(key),/unauthorized/);
  await db.query("insert into public.ai_connector_read_config values(true,encode(extensions.digest($1,'sha256'),'hex'),array['allowed','private'])",[key]);
  assert.deepEqual(await list(key),[]);
  await assert.rejects(list(wrong),/unauthorized/);
  await db.exec(`
    insert into projects(id,slug,display_name,is_public) values
      ('00000000-0000-0000-0000-000000000001','allowed','Allowed',true),
      ('00000000-0000-0000-0000-000000000002','outside','Outside',true),
      ('00000000-0000-0000-0000-000000000003','private','Private',false);
    insert into sections(id,project_id,ordinal,display_name,storage_paths)
      select gen_random_uuid(),id,1,'Slice','{"msiSeries":{"MSI_GSH":{"compoundMeta":{"name":"GSH"}}}}' from projects;
    insert into rois(id,project_id,section_id,name,color_key,poly_msi)
      select gen_random_uuid(),project_id,id,'ROI','red','[[0,0],[1,0],[1,1]]' from sections;
    insert into session_tokens values('existing-token','00000000-0000-0000-0000-000000000001');
  `);
  const before=await snapshot();
  await db.exec(migration);
  assert.deepEqual(await snapshot(),before,'reapplying migration must preserve all original rows');
  await db.exec('set role anon');
  for (const secret of [null,'short',wrong]) {
    await assert.rejects(list(secret),/unauthorized/);
    await assert.rejects(project(secret,'allowed'),/unauthorized/);
    await assert.rejects(reverse(secret,'GSH'),/unauthorized/);
  }
  assert.deepEqual((await list(key)).map(x=>x.slug),['allowed']);
  const d=await project(key,'allowed');
  assert.equal(d.publish_revision,1);
  assert.equal(d.sections[0].ai_rois[0].name,'ROI');
  assert.equal(d.token,undefined);
  assert.deepEqual((await reverse(key,'GSH')).map(x=>x.slug),['allowed']);
  for(const slug of ['outside','private','nonexistent']) await assert.rejects(project(key,slug),/project not available/);
  await assert.rejects(scalar('select public._ai_connector_allowed($1) as value',[key]),/permission denied/);
  await assert.rejects(db.query('select * from public.ai_connector_read_config'),/permission denied/);
  await assert.rejects(db.query('delete from public.sections'),/permission denied/);
  await db.exec('reset role');
  assert.deepEqual(await snapshot(),before,'read calls cannot change projects, slices, ROIs or tokens');
  await db.exec("update public.projects set is_public=false where slug='allowed'");
  assert.deepEqual(await list(key),[]);
  await assert.rejects(project(key,'allowed'),/project not available/);
  assert.deepEqual(await reverse(key,'GSH'),[]);
  console.log('AI connector DB regression: PASS (auth, scope, revocation, migration idempotence, unchanged rows)');
} finally {await db.close();}
