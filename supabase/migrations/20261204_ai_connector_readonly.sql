-- Optional, additive migration. Apply only in an approved environment.
-- No existing project, section, ROI, MRM, token or storage rows are changed.
-- Prerequisites: schema.sql, share_locks.sql, publish_safety_v2.sql,
-- project_compound_search.sql. Configure a separate random >=32 character secret
-- and explicit public project slugs using SQL Editor AFTER this migration.
begin;
create table if not exists public.ai_connector_read_config (
  singleton boolean primary key default true check(singleton),
  secret_hash text not null,
  allowed_slugs text[] not null default '{}'
);
alter table public.ai_connector_read_config enable row level security;
revoke all on public.ai_connector_read_config from public, anon, authenticated;

create or replace function public._ai_connector_allowed(_read_pw text)
returns text[] language plpgsql stable security definer
set search_path = pg_catalog, public, extensions as $$
declare allowed text[];
begin
  if _read_pw is null or length(_read_pw)<32 then
    raise exception 'unauthorized' using errcode='28000';
  end if;
  select c.allowed_slugs into allowed from public.ai_connector_read_config c
    where c.singleton and c.secret_hash=encode(digest(_read_pw,'sha256'),'hex');
  if not found then raise exception 'unauthorized' using errcode='28000'; end if;
  return allowed;
end $$;
revoke all on function public._ai_connector_allowed(text) from public, anon, authenticated;

create or replace function public.ai_connector_projects_ro(_read_pw text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog, public, extensions as $$
declare allowed text[];
begin
  -- Authenticate even when the project table is empty.
  allowed:=public._ai_connector_allowed(_read_pw);
  return (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'slug',p.slug,
    'display_name',p.display_name,'is_public',p.is_public,'updated_at',p.updated_at)
    order by p.updated_at desc,p.slug),'[]'::jsonb)
  from public.projects p where p.is_public and p.slug=any(allowed));
end $$;

create or replace function public.ai_connector_project_ro(_read_pw text,_slug text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog, public, extensions as $$
declare allowed text[]; doc jsonb;
begin
  allowed:=public._ai_connector_allowed(_read_pw);
  select jsonb_build_object('is_public',p.is_public,'publish_revision',p.publish_revision,
    'updated_at',p.updated_at,'meta',jsonb_build_object('project_slug',p.slug,
    'display_name',p.display_name,'project_meta',p.meta),
    'sections',coalesce((select jsonb_agg(jsonb_build_object(
      'id',s.id,'ordinal',s.ordinal,'display_name',s.display_name,'meta',s.meta,
      'storage_paths',s.storage_paths,'ai_rois',coalesce((select jsonb_agg(
        jsonb_build_object('name',r.name,'color_key',r.color_key,'poly_msi',r.poly_msi)
        order by r.created_at,r.id) from public.rois r
        where r.project_id=p.id and r.section_id=s.id),'[]'::jsonb))
      order by s.ordinal,s.id) from public.sections s where s.project_id=p.id),'[]'::jsonb))
  into doc from public.projects p where p.is_public and p.slug=_slug and p.slug=any(allowed);
  if doc is null then raise exception 'project not available' using errcode='28000'; end if;
  return doc;
end $$;

create or replace function public.ai_connector_find_compound_ro(_read_pw text,_query text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog, public, extensions as $$
declare allowed text[];
begin
  allowed:=public._ai_connector_allowed(_read_pw);
  if _query is null or length(_query)>256 then raise exception 'invalid query' using errcode='22023'; end if;
  return coalesce((select jsonb_agg(x.item) from
    jsonb_array_elements(public._search_projects_by_compound_core(_query,false)) as x(item)
    where (x.item->>'slug')=any(allowed) and (x.item->>'is_public')='true'),'[]'::jsonb);
end $$;

revoke all on function public.ai_connector_projects_ro(text),
 public.ai_connector_project_ro(text,text),public.ai_connector_find_compound_ro(text,text)
 from public, anon, authenticated;
grant execute on function public.ai_connector_projects_ro(text),
 public.ai_connector_project_ro(text,text),public.ai_connector_find_compound_ro(text,text)
 to anon, authenticated;
commit;
