-- Stage 2A: isolated, master-only cloud persistence. Apply only to a reviewed
-- test database first. No existing projects, share settings or atlas objects
-- are modified. The legacy viewer cannot yet use this protocol.
-- SECURITY: This historical baseline alone is not safe for client use with
-- shared-anon CDN caching. Apply cloud_storage_gateway_v1.sql and deploy the
-- cloud-originals-v1 Edge gateway before enabling any cloud client. See
-- docs/CLOUD_FIRST_STAGING.md; existing CDN entries also require invalidation.
begin;
create table if not exists public.cloud_projects_v1 (
 id uuid primary key,
 display_name text not null check(length(btrim(display_name)) between 1 and 300),
 revision bigint not null default 0 check(revision>=0),
 document jsonb not null default '{}'::jsonb check(jsonb_typeof(document)='object'),
 asset_paths text[] not null default array[]::text[],
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.cloud_asset_sessions_v1 (
 token_hash text primary key,
 project_id uuid not null references public.cloud_projects_v1(id),
 request_id uuid not null,
 base_revision bigint not null,
 read_only boolean not null default false,
 expires_at timestamptz not null
);
create table if not exists public.cloud_save_receipts_v1 (
 project_id uuid not null references public.cloud_projects_v1(id),
 request_id uuid not null,
 request_hash text not null,
 receipt jsonb not null,
 primary key(project_id,request_id)
);
alter table public.cloud_projects_v1 enable row level security;
alter table public.cloud_asset_sessions_v1 add column if not exists read_only boolean not null default false;
alter table public.cloud_asset_sessions_v1 enable row level security;
alter table public.cloud_save_receipts_v1 enable row level security;
revoke all on public.cloud_projects_v1,public.cloud_asset_sessions_v1,public.cloud_save_receipts_v1 from public,anon,authenticated;

-- Do not silently convert a pre-existing public bucket or collide with
-- the legacy atlases bucket. An unexpected configuration fails closed.
insert into storage.buckets(id,name,public)
 values('cloud-originals-v1','cloud-originals-v1',false)
 on conflict(id) do nothing;
do $$ begin
 if not exists(select 1 from storage.buckets where id='cloud-originals-v1' and name='cloud-originals-v1' and public is false)
 then raise exception 'cloud_private_bucket_required'; end if;
end $$;

create or replace function public._cloud_require_master_v1(_master_pw text)
returns void language plpgsql security definer set search_path=public,extensions as $$
begin
 if public._verify_master_pw(_master_pw) is not true then
   raise exception 'unauthorized' using errcode='28000';
 end if;
end $$;
revoke all on function public._cloud_require_master_v1(text) from public,anon,authenticated;

create or replace function public.create_cloud_project_v1(_master_pw text,_id uuid,_display_name text)
returns jsonb language plpgsql security definer set search_path=public,extensions as $$
declare p public.cloud_projects_v1%rowtype;
begin
 perform public._cloud_require_master_v1(_master_pw);
 if _id is null or _display_name is null or length(btrim(_display_name)) not between 1 and 300
 then raise exception 'invalid_cloud_project' using errcode='22023'; end if;
 insert into public.cloud_projects_v1(id,display_name)
 values(_id,btrim(_display_name)) on conflict(id) do nothing returning * into p;
 if not found then raise exception 'cloud_project_exists' using errcode='PT409'; end if;
 return jsonb_build_object('protocol',1,'id',p.id,'revision',p.revision,'display_name',p.display_name);
end $$;

create or replace function public.list_cloud_projects_v1(_master_pw text)
returns jsonb language plpgsql security definer set search_path=public,extensions as $$
begin
 perform public._cloud_require_master_v1(_master_pw);
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,
 'revision',revision,'updated_at',updated_at) order by updated_at desc,id) from public.cloud_projects_v1),'[]'::jsonb);
end $$;

create or replace function public.get_cloud_project_v1(_master_pw text,_id uuid)
returns jsonb language plpgsql security definer set search_path=public,extensions as $$
declare p public.cloud_projects_v1%rowtype;
begin
 perform public._cloud_require_master_v1(_master_pw);
 select * into p from public.cloud_projects_v1 where id=_id;
 if not found then raise exception 'cloud_project_not_found' using errcode='P0002'; end if;
 return to_jsonb(p)||jsonb_build_object('protocol',1);
end $$;

-- Master-issued capability scoped to one project and one immutable upload
-- request. Only its hash is stored. Never put a token into a public URL.
create or replace function public.request_cloud_asset_session_v1(
 _master_pw text,_id uuid,_request_id uuid,_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path=public,extensions as $$
declare p public.cloud_projects_v1%rowtype; t text; exp timestamptz;
begin
 perform public._cloud_require_master_v1(_master_pw);
 if _id is null or _request_id is null or _expected_revision is null or _expected_revision<0
 then raise exception 'invalid_cloud_request' using errcode='22023'; end if;
 select * into p from public.cloud_projects_v1 where id=_id for update;
 if not found or p.revision<>_expected_revision
 then raise exception 'cloud_revision_conflict' using errcode='PT409'; end if;
 if exists(select 1 from public.cloud_save_receipts_v1 where project_id=_id and request_id=_request_id)
 then raise exception 'cloud_request_already_committed' using errcode='PT409'; end if;
 t:=encode(gen_random_bytes(32),'hex'); exp:=now()+interval '1 hour';
 insert into public.cloud_asset_sessions_v1(token_hash,project_id,request_id,base_revision,expires_at)
 values(encode(digest(t,'sha256'),'hex'),_id,_request_id,_expected_revision,exp);
 return jsonb_build_object('protocol',1,'token',t,'expires_at',exp,'bucket','cloud-originals-v1',
 'object_prefix',_id::text||'/'||_request_id::text||'/');
end $$;

-- A read capability cannot authorize uploads or commits, and can read
-- only originals in the currently committed manifest.
create or replace function public.request_cloud_read_session_v1(_master_pw text,_id uuid)
returns jsonb language plpgsql security definer set search_path=public,extensions as $$
declare p public.cloud_projects_v1%rowtype; t text; exp timestamptz;
begin
 perform public._cloud_require_master_v1(_master_pw);
 select * into p from public.cloud_projects_v1 where id=_id;
 if not found then raise exception 'cloud_project_not_found' using errcode='P0002'; end if;
 t:=encode(gen_random_bytes(32),'hex'); exp:=now()+interval '15 minutes';
 insert into public.cloud_asset_sessions_v1(token_hash,project_id,request_id,base_revision,read_only,expires_at)
 values(encode(digest(t,'sha256'),'hex'),_id,gen_random_uuid(),p.revision,true,exp);
 return jsonb_build_object('protocol',1,'token',t,'expires_at',exp,'bucket','cloud-originals-v1',
 'revision',p.revision,'project_id',p.id);
end $$;
revoke all on function public.request_cloud_read_session_v1(text,uuid) from public,anon,authenticated;
grant execute on function public.request_cloud_read_session_v1(text,uuid) to anon,authenticated;

create or replace function public._cloud_asset_allowed_v1(_token text,_path text,_write boolean)
returns boolean language sql security definer set search_path=public,extensions as $$
 select coalesce(_token ~ '^[0-9a-f]{64}$' and _path is not null and _path !~ '(^|/)\.\.?(/|$)' and exists(
  select 1 from public.cloud_asset_sessions_v1 s
  join public.cloud_projects_v1 p on p.id=s.project_id
  where s.token_hash=encode(digest(_token,'sha256'),'hex') and s.expires_at>now()
  and left(_path,length(s.project_id::text)+1)=s.project_id::text||'/'
  and ((not _write and (not s.read_only or _path=any(p.asset_paths))) or (_write and not s.read_only and
    p.revision=s.base_revision and
    left(_path,length(s.project_id::text||'/'||s.request_id::text||'/'))=s.project_id::text||'/'||s.request_id::text||'/'
    and length(_path)>length(s.project_id::text||'/'||s.request_id::text||'/')
    and _path ~ '^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)+$'
    and not exists(select 1 from public.cloud_save_receipts_v1 r where r.project_id=s.project_id and r.request_id=s.request_id)
  ))
 ),false);
$$;
revoke all on function public._cloud_asset_allowed_v1(text,text,boolean) from public;
grant execute on function public._cloud_asset_allowed_v1(text,text,boolean) to anon,authenticated;

-- Both permissive and restrictive policies: unrelated permissive policies
-- cannot accidentally grant access to this new private bucket.
drop policy if exists "cloud v1 read" on storage.objects;
create policy "cloud v1 read" on storage.objects for select to anon,authenticated
 using(bucket_id='cloud-originals-v1' and public._cloud_asset_allowed_v1(
 nullif(current_setting('request.headers',true),'')::jsonb->>'x-cloud-token',name,false));
drop policy if exists "cloud v1 read guard" on storage.objects;
create policy "cloud v1 read guard" on storage.objects as restrictive for select to anon,authenticated
 using(bucket_id<>'cloud-originals-v1' or public._cloud_asset_allowed_v1(
 nullif(current_setting('request.headers',true),'')::jsonb->>'x-cloud-token',name,false));
drop policy if exists "cloud v1 insert" on storage.objects;
create policy "cloud v1 insert" on storage.objects for insert to anon,authenticated
 with check(bucket_id='cloud-originals-v1' and public._cloud_asset_allowed_v1(
 nullif(current_setting('request.headers',true),'')::jsonb->>'x-cloud-token',name,true));
drop policy if exists "cloud v1 insert guard" on storage.objects;
create policy "cloud v1 insert guard" on storage.objects as restrictive for insert to anon,authenticated
 with check(bucket_id<>'cloud-originals-v1' or public._cloud_asset_allowed_v1(
 nullif(current_setting('request.headers',true),'')::jsonb->>'x-cloud-token',name,true));
drop policy if exists "cloud v1 immutable update" on storage.objects;
create policy "cloud v1 immutable update" on storage.objects as restrictive for update to anon,authenticated
 using(bucket_id<>'cloud-originals-v1') with check(bucket_id<>'cloud-originals-v1');
drop policy if exists "cloud v1 immutable delete" on storage.objects;
create policy "cloud v1 immutable delete" on storage.objects as restrictive for delete to anon,authenticated
 using(bucket_id<>'cloud-originals-v1');

-- CAS and idempotent receipt; the manifest is the only authorized list
-- of project asset references. A future client must validate its own
-- document schema against this manifest before hydration.
create or replace function public.save_cloud_project_v1(
 _master_pw text,_token text,_id uuid,_request_id uuid,_expected_revision bigint,
 _display_name text,_document jsonb,_asset_paths text[])
returns jsonb language plpgsql security definer set search_path=public,extensions as $$
declare p public.cloud_projects_v1%rowtype; old public.cloud_save_receipts_v1%rowtype;
 h text; receipt jsonb; path text; prefix text;
begin
 perform public._cloud_require_master_v1(_master_pw);
 if _id is null or _request_id is null or _expected_revision is null or _expected_revision<0
 or _display_name is null or length(btrim(_display_name)) not between 1 and 300
 or jsonb_typeof(_document) is distinct from 'object' or _asset_paths is null
 or array_position(_asset_paths,null) is not null
 or cardinality(_asset_paths)<>(select count(distinct a) from unnest(_asset_paths) a)
 then raise exception 'invalid_cloud_document' using errcode='22023'; end if;
 h:=encode(digest(jsonb_build_array(_expected_revision,btrim(_display_name),_document,_asset_paths)::text,'sha256'),'hex');
 select * into p from public.cloud_projects_v1 where id=_id for update;
 if not found then raise exception 'cloud_project_not_found' using errcode='P0002'; end if;
 select * into old from public.cloud_save_receipts_v1 where project_id=_id and request_id=_request_id;
 if found then
  if old.request_hash<>h then raise exception 'cloud_request_reused' using errcode='22023'; end if;
  return old.receipt;
 end if;
 if p.revision<>_expected_revision then raise exception 'cloud_revision_conflict' using errcode='PT409'; end if;
 if not exists(select 1 from public.cloud_asset_sessions_v1 s where s.token_hash=encode(digest(_token,'sha256'),'hex')
 and s.project_id=_id and s.request_id=_request_id and s.base_revision=_expected_revision and not s.read_only and s.expires_at>now())
 then raise exception 'cloud_session_invalid' using errcode='28000'; end if;
 prefix:=_id::text||'/'||_request_id::text||'/';
 foreach path in array _asset_paths loop
  if left(path,length(_id::text)+1)<>_id::text||'/' or path !~ '^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)+$'
  or path ~ '(^|/)\.\.?(/|$)' or (not(path=any(p.asset_paths)) and left(path,length(prefix))<>prefix)
  or not exists(select 1 from storage.objects o where o.bucket_id='cloud-originals-v1' and o.name=path)
  then raise exception 'cloud_asset_missing_or_wrong_request' using errcode='22023'; end if;
 end loop;
 update public.cloud_projects_v1 set display_name=btrim(_display_name),document=_document,asset_paths=_asset_paths,
 revision=revision+1,updated_at=now() where id=_id returning * into p;
 receipt:=jsonb_build_object('protocol',1,'id',p.id,'request_id',_request_id,'revision',p.revision,'updated_at',p.updated_at);
 insert into public.cloud_save_receipts_v1 values(_id,_request_id,h,receipt);
 return receipt;
end $$;

-- Read-only recovery after an ambiguous save response. The same exact
-- request payload is required, and no expired upload token is needed.
-- Absence is only a point-in-time observation, not permission to resave
-- under another request ID.
create or replace function public.recover_cloud_save_receipt_v1(
 _master_pw text,_id uuid,_request_id uuid,_expected_revision bigint,
 _display_name text,_document jsonb,_asset_paths text[])
returns jsonb language plpgsql security definer set search_path=public,extensions as $receipt$
declare old public.cloud_save_receipts_v1%rowtype; h text;
begin
 perform public._cloud_require_master_v1(_master_pw);
 if _id is null or _request_id is null or _expected_revision is null or _expected_revision<0
 or _display_name is null or length(btrim(_display_name)) not between 1 and 300
 or jsonb_typeof(_document) is distinct from 'object' or _asset_paths is null
 or array_position(_asset_paths,null) is not null
 or cardinality(_asset_paths)<>(select count(distinct a) from unnest(_asset_paths) a)
 then raise exception 'invalid_cloud_document' using errcode='22023'; end if;
 if not exists(select 1 from public.cloud_projects_v1 where id=_id)
 then raise exception 'cloud_project_not_found' using errcode='P0002'; end if;
 h:=encode(digest(jsonb_build_array(_expected_revision,btrim(_display_name),_document,_asset_paths)::text,'sha256'),'hex');
 select * into old from public.cloud_save_receipts_v1 where project_id=_id and request_id=_request_id;
 if not found then return jsonb_build_object('protocol',1,'id',_id,'request_id',_request_id,'exists',false); end if;
 if old.request_hash is distinct from h then raise exception 'cloud_request_reused' using errcode='22023'; end if;
 return jsonb_build_object('protocol',1,'id',_id,'request_id',_request_id,'exists',true,'receipt',old.receipt);
end $receipt$;
revoke all on function public.recover_cloud_save_receipt_v1(text,uuid,uuid,bigint,text,jsonb,text[]) from public,anon,authenticated;
grant execute on function public.recover_cloud_save_receipt_v1(text,uuid,uuid,bigint,text,jsonb,text[]) to anon,authenticated;

revoke all on function public.create_cloud_project_v1(text,uuid,text),public.list_cloud_projects_v1(text),
 public.get_cloud_project_v1(text,uuid),public.request_cloud_asset_session_v1(text,uuid,uuid,bigint),
 public.save_cloud_project_v1(text,text,uuid,uuid,bigint,text,jsonb,text[]) from public,anon,authenticated;
grant execute on function public.create_cloud_project_v1(text,uuid,text),public.list_cloud_projects_v1(text),
 public.get_cloud_project_v1(text,uuid),public.request_cloud_asset_session_v1(text,uuid,uuid,bigint),
 public.save_cloud_project_v1(text,text,uuid,uuid,bigint,text,jsonb,text[]) to anon,authenticated;
commit;
