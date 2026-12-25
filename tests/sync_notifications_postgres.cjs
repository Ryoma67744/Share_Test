'use strict';
// Called only from the host- and name-guarded disposable Postgres CI suite.
// Emulate the database side of Supabase Broadcast; no WebSocket or remote data.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
module.exports = async function verifySync(query, session, pw) {
    await query(`create schema realtime;
        create table realtime.messages(topic text, event text, extension text, payload jsonb, private boolean);
        alter table realtime.messages enable row level security;
        grant usage on schema realtime to anon,authenticated;
        grant select,insert on realtime.messages to anon,authenticated;
        create function realtime.topic() returns text language sql stable as $$
            select nullif(current_setting('realtime.topic',true),'');
        $$;
        create function realtime.send(payload jsonb,event text,topic text,private boolean) returns void
        language sql as $$ insert into realtime.messages values ($3,$2,'broadcast',$1,$4); $$;
        create table public.mrm_compounds(id int);
        create table public.mrm_transitions(id int);
        create table public.mrm_usages(id int);
        create table public.mrm_sets(id int);
        create table public.mrm_set_items(id int);
        insert into public.session_tokens(token,project_id,role,expires_at)
            select 'live',id,'viewer',now()+interval '1 hour' from public.projects where slug='race';
        insert into public.session_tokens(token,project_id,role,expires_at)
            select 'expired',id,'viewer',now()-interval '1 hour' from public.projects where slug='race';`);
    const before = await query('select jsonb_agg(to_jsonb(p) order by p.id) from public.projects p;');
    await query(fs.readFileSync(path.join(__dirname,'../supabase/sync_notifications_v1.sql'),'utf8'));
    assert.equal(await query('select jsonb_agg(to_jsonb(p) order by p.id) from public.projects p;'), before);
    const topic = await query(`set role anon; select public.desi_sync_topic_v1('${pw}');`);
    assert.match(topic,/^desi-sync:[0-9a-f-]{36}$/);
    assert.equal(await query("set role anon; select public.desi_shared_revision_v1('live');"),'3');
    for (const text of ["select public.desi_sync_topic_v1('wrong')", "select public.desi_sync_topic_v1(null)",
            "select public.desi_shared_revision_v1('expired')", "select public.desi_shared_revision_v1('invalid')",
            'select * from desi_sync.channel', "insert into realtime.messages values ('fake','catalog','broadcast','{}',true)"]) {
        const r = await session('negative-privilege').finish('set role anon; '+text+';');
        assert.notEqual(r.code,0); assert.match(r.stderr,/28000|42501/);
    }
    await query('begin; insert into public.mrm_sets values(1); rollback;');
    assert.equal(await query('select count(*) from realtime.messages;'),'0');
    await query(`begin;
        insert into public.mrm_compounds values (1),(2);
        insert into public.mrm_transitions values (1);
        update public.projects set display_name=display_name where slug='race';
        update public.workspace_tree set tree=tree;
        commit;`);
    assert.equal(await query("select string_agg(event,',' order by event) from realtime.messages where private and payload='{}'::jsonb;"),'catalog,mrm');
    const count = t => query(`set role anon; set realtime.topic='${t}'; select count(*) from realtime.messages;`);
    assert.equal(await count('other'),'0');
    assert.equal(await count(topic),'2');
    await query("update public.master_credentials set updated_at=now();");
    assert.equal(await count(topic),'0');
    await query(`create or replace function realtime.send(payload jsonb,event text,topic text,private boolean)
        returns void language plpgsql as $$ begin raise exception 'simulated channel outage'; end $$;
        insert into public.mrm_compounds values (3);`);
    assert.equal(await query('select count(*) from public.mrm_compounds;'),'3');
    console.log('PostgreSQL private invalidation, token expiry, original rows, rollback and failed transport: PASS');
};
