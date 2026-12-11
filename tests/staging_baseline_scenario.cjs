'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {build,manifest}=require('../tools/staging-baseline.cjs');
module.exports=async function scenario(run){
const read=f=>fs.readFileSync(path.join(__dirname,'../supabase',f),'utf8');
assert.equal((await run("select count(*) from pg_tables where schemaname='public'")),'0');
await run(`do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
end $$;
create schema extensions;create extension pgcrypto with schema extensions;
create schema storage;create table storage.buckets(id text primary key,name text,public boolean);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,unique(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema storage to anon,authenticated;grant select,insert,update,delete on storage.objects to anon,authenticated;
${read('share_locks.sql').slice(read('share_locks.sql').indexOf('create table if not exists public.master_credentials'),read('share_locks.sql').indexOf('-- Public-callable wrapper'))}
select public.set_master_password('synthetic-baseline-password');`);
await run(read('cloud_private_v1.sql'));await run(read('cloud_storage_gateway_v1.sql'));
await run(`insert into public.cloud_projects_v1(id,display_name) values('11111111-1111-4111-8111-111111111111','SYNTHETIC preserved');
insert into storage.objects(bucket_id,name) values('cloud-originals-v1','11111111-1111-4111-8111-111111111111/original');`);
const baseline=build({projectRef:manifest.projectRef});
// An error after all DDL must roll back the installation and retain old state.
assert.match((await run(baseline.replace("notify pgrst,'reload schema';",()=>"do $$ begin raise exception 'synthetic_install_failure'; end $$;"),false)),/synthetic_install_failure/);
assert.equal((await run("select to_regclass('public.projects') is null")),'t');
await run(baseline);
assert.equal((await run("select count(*) from public.cloud_projects_v1")),'1');assert.equal((await run("select count(*) from storage.objects")),'1');
assert.equal((await run("select public._verify_master_pw('synthetic-baseline-password')")),'t');
assert.equal((await run("select public._verify_master_pw('wrong-password')")),'f');
assert.equal((await run("select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity")),'0');
assert.equal((await run("select count(*) from public.projects")),'0');
assert.equal((await run("select count(*) from public.mrm_compounds")),'0');
assert.equal((await run("select proconfig=ARRAY['search_path=pg_catalog'] from pg_proc where oid='public._mrm_array_union(text[],text[])'::regprocedure")),'t');
assert.equal((await run("select public._mrm_array_union(ARRAY['a','a'],ARRAY['b']) @> ARRAY['a','b']")),'t');
assert.equal((await run("select has_function_privilege('anon','public.cloud_gateway_authorize_v1(text,uuid,text,boolean,bigint)','execute')")),'f');
assert.equal((await run("begin;set local role anon;select count(*) from storage.objects where bucket_id='cloud-originals-v1';rollback;")),'0');
assert.match((await run(baseline,false)),/staging_baseline_requires_cloud_only_schema/);
assert.equal((await run("select count(*) from public.cloud_projects_v1")),'1');
};
