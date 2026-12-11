-- Mandatory supplement to cloud_private_v1.sql before any client use.
-- Stage 6F: close direct public Storage access; authorize each Edge transfer.
-- Review cached legacy URLs separately: a SQL policy cannot purge a CDN.
begin;
do $$ begin
 if not exists(select 1 from storage.buckets where id='cloud-originals-v1' and public is false)
 then raise exception 'cloud_private_bucket_required'; end if;
end $$;

drop policy if exists "cloud v1 read" on storage.objects;
drop policy if exists "cloud v1 insert" on storage.objects;
drop policy if exists "cloud v1 read guard" on storage.objects;
create policy "cloud v1 read guard" on storage.objects as restrictive for select to anon,authenticated
 using(bucket_id<>'cloud-originals-v1');
drop policy if exists "cloud v1 insert guard" on storage.objects;
create policy "cloud v1 insert guard" on storage.objects as restrictive for insert to anon,authenticated
 with check(bucket_id<>'cloud-originals-v1');
-- Existing immutable update/delete guards and every other bucket stay intact.
revoke all on function public._cloud_asset_allowed_v1(text,text,boolean) from public,anon,authenticated;

-- Privileged only because session/project tables are RPC-only. Public clients
-- cannot invoke this function. The Edge server never forwards client auth to it.
create or replace function public.cloud_gateway_authorize_v1(
 _token text,_project_id uuid,_path text,_write boolean,_revision bigint)
returns boolean language sql security definer set search_path=pg_catalog,public,extensions as $$
 select coalesce(_token ~ '^[0-9a-f]{64}$' and _write is not null
 and length(_path) between 1 and 1024
 and _path ~ '^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)+$'
 and _path !~ '(^|/)\.\.?(/|$)'
 and exists(
  select 1 from public.cloud_asset_sessions_v1 s
  join public.cloud_projects_v1 p on p.id=s.project_id
  where s.token_hash=encode(digest(_token,'sha256'),'hex')
  and s.project_id=_project_id and s.expires_at>now()
  and left(_path,length(_project_id::text)+1)=_project_id::text||'/'
  and s.base_revision=p.revision
  and (
   (not _write and s.read_only and _revision=p.revision and _path=any(p.asset_paths))
   or (_write and not s.read_only and _revision is null
    and left(_path,length(s.project_id::text||'/'||s.request_id::text||'/'))=s.project_id::text||'/'||s.request_id::text||'/'
    and length(_path)>length(s.project_id::text||'/'||s.request_id::text||'/')
    and not exists(select 1 from public.cloud_save_receipts_v1 r where r.project_id=s.project_id and r.request_id=s.request_id))
  )
 ),false);
$$;
revoke all on function public.cloud_gateway_authorize_v1(text,uuid,text,boolean,bigint) from public,anon,authenticated;
grant execute on function public.cloud_gateway_authorize_v1(text,uuid,text,boolean,bigint) to service_role;
commit;
