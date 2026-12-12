'use strict';
// One-time completion of the approved cloud-only staging branch. No deploy API.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),manifest=require('../supabase/staging-baseline.json');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const protectedState=`jsonb_build_object(
 'master',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.master_credentials t),
 'projects',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.cloud_projects_v1 t),
 'sessions',(select coalesce(jsonb_agg(to_jsonb(t) order by token_hash),'[]') from public.cloud_asset_sessions_v1 t),
 'receipts',(select coalesce(jsonb_agg(to_jsonb(t) order by project_id,request_id),'[]') from public.cloud_save_receipts_v1 t),
 'objects',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from storage.objects t),
 'bucket',(select to_jsonb(t) from storage.buckets t where id='cloud-originals-v1'),
 'policies',(select coalesce(jsonb_agg(to_jsonb(t) order by policyname),'[]') from pg_policies t where schemaname='storage' and policyname like 'cloud v1%'),
 'functions',(select coalesce(jsonb_agg(jsonb_build_object('definition',pg_get_functiondef(p.oid),'acl',p.proacl) order by p.oid),'[]') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (p.proname like 'cloud_%' or p.proname like '%_cloud_%'))
)`;
function build({projectRef}={}){
 if(projectRef!==manifest.projectRef||manifest.protocol!==1)throw Error('Explicit reviewed staging project required');
 const parts=manifest.files.map(entry=>{
  if(!/^supabase\/[a-z0-9_/]+\.sql$/.test(entry.path)||entry.path.includes('..')||entry.path.includes('seed_')||entry.path.includes('cloud_private'))throw Error('Unreviewed baseline source');
  const bytes=fs.readFileSync(path.join(root,entry.path));if(hash(bytes)!==entry.sha256)throw Error('Baseline source changed: '+entry.path);
  // These reviewed files contain only top-level BEGIN;/COMMIT; lines. Remove
  // those wrappers so the outer transaction owns the complete installation.
  return '-- Source: '+entry.path+' SHA256 '+entry.sha256+'\n'+bytes.toString('utf8').replace(/^(?:begin|commit);[ \t]*\r?$/gmi,'');
 });
 return `-- Reviewed target: ${projectRef}; source ${manifest.sourceCommit}
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
select pg_advisory_xact_lock(hashtextextended('share-test-staging-baseline-v1',0));
do $guard$ begin
 if (select array_agg(tablename::text order by tablename) from pg_tables where schemaname='public') is distinct from array['cloud_asset_sessions_v1','cloud_projects_v1','cloud_save_receipts_v1','master_credentials']::text[]
 then raise exception 'staging_baseline_requires_cloud_only_schema'; end if;
 if exists(select 1 from storage.buckets where id<>'cloud-originals-v1') or not exists(select 1 from storage.buckets where id='cloud-originals-v1' and public is false)
 then raise exception 'staging_baseline_requires_private_cloud_bucket_only'; end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and policyname='cloud v1 read guard' and permissive='RESTRICTIVE' and qual like '%cloud-originals-v1%')
 or to_regprocedure('public.cloud_gateway_authorize_v1(text,uuid,text,boolean,bigint)') is null
 then raise exception 'staging_baseline_requires_gateway_remediation'; end if;
end $guard$;
lock table public.master_credentials,public.cloud_projects_v1,public.cloud_asset_sessions_v1,public.cloud_save_receipts_v1,storage.objects,storage.buckets in share mode;
create temporary table staging_baseline_preserved on commit drop as select md5((${protectedState})::text) as fingerprint;
${parts.join('\n')}
-- The internal pure array helper resolves only PostgreSQL builtins.
alter function public._mrm_array_union(text[],text[]) set search_path=pg_catalog;
-- No seed, password initialization, cloud SQL replay, object cleanup or reset.
do $verify$ begin
 if (select fingerprint from staging_baseline_preserved) is distinct from md5((${protectedState})::text)
 then raise exception 'staging_baseline_protected_state_changed'; end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity)
 then raise exception 'staging_baseline_rls_required'; end if;
 if has_function_privilege('anon','public.set_master_password(text)','execute') or has_function_privilege('anon','public.set_project_password(text,text,text)','execute')
 or has_function_privilege('anon','public.cloud_gateway_authorize_v1(text,uuid,text,boolean,bigint)','execute')
 then raise exception 'staging_baseline_admin_function_exposed'; end if;
end $verify$;
notify pgrst,'reload schema';
commit;
`;
}
module.exports={build,manifest};
if(require.main===module){try{const args=process.argv.slice(2);if(args.length!==2||args[0]!=='--out')throw Error('Use --out /path/to/reviewed.sql');const sql=build({projectRef:process.env.CLOUD_STAGING_CONFIRM});fs.writeFileSync(args[1],sql,{flag:'wx',mode:0o600});console.log('Staging SQL prepared; no database was changed. SHA256 '+hash(sql));}catch(e){console.error(e.message);process.exitCode=1;}}
