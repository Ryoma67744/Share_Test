-- Apply once, after publish_safety_v2.sql, with Supabase Realtime installed.
-- No application rows are migrated. A lock timeout aborts the whole installation.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '20s';
do $$
begin
    if not (select relrowsecurity from pg_class where oid='realtime.messages'::regclass)
       or to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
        raise exception 'Realtime Broadcast with RLS is required';
    end if;
end $$;

-- This schema must not be added to PostgREST's exposed schemas.
create schema desi_sync;
revoke all on schema desi_sync from public, anon, authenticated;
grant usage on schema desi_sync to anon, authenticated;
create table desi_sync.channel (
    singleton boolean primary key default true check (singleton),
    topic text not null default ('desi-sync:' || gen_random_uuid()::text)
);
alter table desi_sync.channel enable row level security;
revoke all on desi_sync.channel from public, anon, authenticated;
insert into desi_sync.channel default values;

-- The app uses a master RPC, not a Supabase Auth identity. A random opaque
-- subscription capability is released only after verifying that credential.
-- It cannot read or update any application data.
create function desi_sync.authorize(_master_pw text) returns text
language plpgsql security definer set search_path = '' as $$
begin
    if public._verify_master_pw(_master_pw) is not true then
        raise exception 'unauthorized' using errcode='28000';
    end if;
    return (select topic from desi_sync.channel where singleton);
end $$;
create function public.desi_sync_topic_v1(_master_pw text) returns text
language sql security invoker set search_path = '' as $$
    select desi_sync.authorize(_master_pw);
$$;
create function desi_sync.allowed() returns boolean
language sql stable security definer set search_path = '' as $$
    select exists (select 1 from desi_sync.channel c where c.topic = realtime.topic());
$$;
-- Permit only private, read-only Broadcast on the exact authorized topic.
-- No INSERT policy, no publication of public.projects or any other app table.
create policy desi_sync_receive_v1 on realtime.messages for select to anon, authenticated
    using (extension = 'broadcast' and topic = (select realtime.topic())
           and (select desi_sync.allowed()));

-- Only return a revision; no document fetch, no token cleanup, no password.
create function desi_sync.read_revision(p_token text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare rev bigint;
begin
    select p.publish_revision into rev from public.projects p
      where p.id = public._project_from_token(p_token);
    if rev is null then raise exception 'invalid or expired token' using errcode='28000'; end if;
    return rev;
end $$;
create function public.desi_shared_revision_v1(p_token text) returns bigint
language sql security invoker set search_path = '' as $$
    select desi_sync.read_revision(p_token);
$$;
revoke all on all functions in schema desi_sync from public, anon, authenticated;
revoke all on function public.desi_sync_topic_v1(text), public.desi_shared_revision_v1(text) from public, anon, authenticated;
grant execute on function desi_sync.allowed(), desi_sync.authorize(text), desi_sync.read_revision(text),
    public.desi_sync_topic_v1(text), public.desi_shared_revision_v1(text) to anon, authenticated;

-- An invalidation is best effort. Clients still recheck the authenticated
-- reader on return, after a reconnect and periodically. Do not send NEW/OLD.
create function desi_sync.invalidate() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    category text := tg_argv[0];
    flag text := 'desi_sync.sent_' || category;
    previous_topic text := current_setting('realtime.topic',true);
    destination text;
begin
    if current_setting(flag,true) = 'yes' then return null; end if;
    select topic into strict destination from desi_sync.channel where singleton;
    perform realtime.send('{}'::jsonb,category,destination,true);
    perform set_config('realtime.topic',coalesce(previous_topic,''),true);
    perform set_config(flag,'yes',true);
    return null;
exception when others then
    raise warning 'Share_Test notification skipped (%)', sqlstate;
    return null;
end $$;
create function desi_sync.rotate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    update desi_sync.channel set topic=default where singleton;
    return null;
end $$;
revoke all on function desi_sync.invalidate(), desi_sync.rotate() from public, anon, authenticated;
create trigger desi_sync_rotate after insert or update or delete on public.master_credentials
    for each statement execute function desi_sync.rotate();
do $$
declare tbl text;
begin
    foreach tbl in array array['projects','workspace_tree','folder_shares',
        'mrm_compounds','mrm_transitions','mrm_usages','mrm_sets','mrm_set_items'] loop
        execute format('create trigger desi_sync_invalidate after insert or update or delete on public.%I
            for each statement execute function desi_sync.invalidate(%L)',
            tbl, case when left(tbl,4)='mrm_' then 'mrm' else 'catalog' end);
    end loop;
end $$;
notify pgrst, 'reload schema';
commit;
