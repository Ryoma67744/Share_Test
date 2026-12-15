-- Install once after alignment_contract_v2.sql, before deploying the new viewer.
-- One transaction. A normal publish never gets the replacement permission.
begin;
set local lock_timeout = '5s';
do $check$
begin
 if not exists (select 1 from pg_trigger where tgrelid='public.sections'::regclass
    and tgfoid='public._guard_spatial_section_v1()'::regprocedure and tgenabled='O')
    or to_regprocedure('public._publish_doc_write_before_alignment_v2(text,text,text,jsonb,text,text,jsonb,jsonb,boolean)') is null
    or to_regprocedure('public.publish_project_doc_v2(text,text,uuid,bigint,boolean,text,text,jsonb,text,text,jsonb,jsonb,boolean)') is null then
    raise exception 'confirmed_replace_prerequisites_missing';
 end if;
 if not exists (select 1 from pg_proc where oid='public._guard_spatial_section_v1()'::regprocedure
   and (md5(replace(prosrc,chr(13),''))='d40b88972e7f3933a29dc755e0a926a7'
        or position('share_publish_history.replacements' in prosrc)>0)) then
    raise exception 'unexpected_spatial_guard';
 end if;
end $check$;

create schema if not exists share_publish_history;
revoke all on schema share_publish_history from public,anon,authenticated;
-- Original immutable storage paths, no session tokens or project credentials.
create table if not exists share_publish_history.replacements (
 project_id uuid not null, slug text not null, request_id uuid not null,
 before_revision bigint not null, saved_at timestamptz not null default clock_timestamp(),
 snapshot jsonb not null, in_flight xid8, primary key(slug,request_id)
);
alter table share_publish_history.replacements enable row level security;
revoke all on share_publish_history.replacements from public,anon,authenticated;
create unique index if not exists single_active_replacement on share_publish_history.replacements(project_id)
 where in_flight is not null;

create or replace function public._guard_spatial_section_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog as $fn$
begin
 perform public._assert_spatial_registry_v1(new.meta);
 if tg_op='UPDATE' and not exists (
   select 1 from share_publish_history.replacements h
    where h.project_id=old.project_id and h.project_id=new.project_id
    and h.in_flight=pg_current_xact_id_if_assigned()
 ) then
   perform public._assert_spatial_registry_preserved_v1(old.meta,new.meta);
   perform public._assert_spatial_alignment_preserved_v1(old.meta,new.meta);
 end if;
 perform public._assert_spatial_alignment_v1(new.meta,new.meta);
 return new;
end $fn$;
revoke all on function public._guard_spatial_section_v1() from public,anon,authenticated;

create or replace function public.replace_project_doc_v1(
 _master_pw text,_publish_token text,_request_id uuid,_expected_revision bigint,_create_only boolean,
 _slug text,_display_name text,_meta jsonb,_viewer_pw text,_admin_pw text,
 _sections jsonb,_rois jsonb,_is_public boolean,_confirmed_revision bigint)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare
 p public.projects%rowtype; saved boolean; result jsonb; row_data record;
begin
 if public._verify_master_pw(_master_pw) is not true then raise exception 'unauthorized' using errcode='28000'; end if;
 if _confirmed_revision is null or _confirmed_revision is distinct from _expected_revision
   or _expected_revision<0 or _create_only is distinct from false
   or _request_id is null or _slug is null or _slug !~ '^[A-Za-z0-9_-]+$'
   or _meta->>'spatialWriteProtocol' is distinct from '1'
   or _meta->>'alignmentWriteProtocol' is distinct from '2'
   or jsonb_typeof(_sections) is distinct from 'array' or jsonb_typeof(_rois) is distinct from 'array'
 then raise exception 'invalid_replace_confirmation' using errcode='22023'; end if;
 -- Same serialization order as the ordinary publisher. Replays go through its
 -- hash check, never opening another replacement window or creating a backup.
 perform pg_advisory_xact_lock(hashtextextended('publish-v2:'||_slug,0));
 select exists(select 1 from public.publish_receipts where slug=_slug and request_id=_request_id) into saved;
 if saved then
   if not exists(select 1 from share_publish_history.replacements h where h.slug=_slug
     and h.request_id=_request_id and h.before_revision=_expected_revision and h.in_flight is null)
     then raise exception 'request_mode_mismatch' using errcode='22023'; end if;
 else
   if not exists(select 1 from public.publish_sessions t where t.token=_publish_token and t.slug=_slug
      and t.protocol=2 and t.request_id=_request_id and t.expires_at>now()
      and t.base_revision=_expected_revision and t.create_only=false)
      then raise exception 'publish_session_expired_or_invalid' using errcode='28000'; end if;
   select * into p from public.projects where slug=_slug for update;
   if not found or p.publish_revision<>_expected_revision then
     raise exception 'publish_conflict: compare again' using errcode='PT409';
   end if;
   perform 1 from public.sections where project_id=p.id order by id for update;
   perform 1 from public.rois where project_id=p.id order by id for update;
   perform 1 from public.share_alignments where project_id=p.id order by section_id for update;
   perform 1 from public.share_images where project_id=p.id order by id for update;
   -- Never cascade-delete collaborator annotations on an omitted section.
   if exists(select 1 from public.sections s where s.project_id=p.id
      and not exists(select 1 from jsonb_array_elements(_sections) x where x->>'id'=s.meta->>'client_id')
      and (exists(select 1 from public.rois r where r.section_id=s.id and r.created_by='viewer')
        or exists(select 1 from public.share_alignments a where a.section_id=s.id)
        or exists(select 1 from public.share_images i where i.section_id=s.id))) then
     raise exception 'replace_collaborator_dependency' using errcode='22023';
   end if;
   insert into share_publish_history.replacements(project_id,slug,request_id,before_revision,snapshot,in_flight)
    values(p.id,p.slug,_request_id,p.publish_revision,jsonb_build_object(
     'project',to_jsonb(p),
     'sections',coalesce((select jsonb_agg(to_jsonb(s) order by ordinal) from public.sections s where s.project_id=p.id),'[]'),
     'rois',coalesce((select jsonb_agg(to_jsonb(r)) from public.rois r where r.project_id=p.id),'[]'),
     'share_alignments',coalesce((select jsonb_agg(to_jsonb(a)) from public.share_alignments a where a.project_id=p.id),'[]'),
     'share_images',coalesce((select jsonb_agg(to_jsonb(i)) from public.share_images i where i.project_id=p.id),'[]')
    ),pg_current_xact_id());
   -- The v2 writer recreates master ROIs. An explicit replacement may also
   -- change their scope. Its insert triggers still validate the new geometry.
   delete from public.rois where project_id=p.id and created_by<>'viewer';
   -- Clear only viewer-controlled optional fields that v2 otherwise retains.
   update public.projects set meta=meta-array['colormap','msiDisplay','msiRatios'] where id=p.id;
 end if;
 result:=public.publish_project_doc_v2(_master_pw,_publish_token,_request_id,_expected_revision,
    false,_slug,_display_name,_meta,_viewer_pw,_admin_pw,_sections,_rois,_is_public);
 if not saved then
   update share_publish_history.replacements set in_flight=null where slug=_slug and request_id=_request_id;
   -- A surviving section keeps its UUID. A referenced coordinate frame must
   -- remain valid for collaborators or the entire replacement rolls back.
   for row_data in select r.poly_msi,s.id,s.meta from public.rois r join public.sections s on s.id=r.section_id
        where r.project_id=p.id and r.created_by='viewer' loop
     perform public._assert_spatial_roi_v1(row_data.poly_msi,row_data.id,row_data.meta);
   end loop;
   for row_data in select a.payload,s.meta from public.share_alignments a join public.sections s on s.id=a.section_id
        where a.project_id=p.id loop
     perform public._assert_spatial_alignment_v1(row_data.payload,row_data.meta);
   end loop;
 end if;
 return result;
end $fn$;
revoke all on function public.replace_project_doc_v1(text,text,uuid,bigint,boolean,text,text,jsonb,text,text,jsonb,jsonb,boolean,bigint) from public;
grant execute on function public.replace_project_doc_v1(text,text,uuid,bigint,boolean,text,text,jsonb,text,text,jsonb,jsonb,boolean,bigint) to anon,authenticated;
notify pgrst,'reload schema';
commit;
