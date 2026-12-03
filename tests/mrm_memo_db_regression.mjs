import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

// Execute the actual storage RPCs against an isolated PostgreSQL engine.
// No production connection or application password is used.
const db = new PGlite({ extensions: { pgcrypto } });
const sqlFile = name => readFile(new URL(`../supabase/${name}`, import.meta.url), 'utf8');
const scalar = async (sql, params = []) => (await db.query(sql, params)).rows[0].value;
const oldSignature = 'public.register_measured_compound(text,text,text[],text,numeric,numeric,numeric,numeric,text,text)';
const newSignature = 'public.register_measured_compound(text,text,text[],text,numeric,numeric,numeric,numeric,text,text,text)';
let checks = 0;
try {
    await db.exec(`create role anon; create role authenticated; create schema extensions;
        create extension pgcrypto with schema extensions;
        create function public._verify_master_pw(text) returns boolean language sql
            as $$ select coalesce($1 = 'test-master', false) $$;
        create table public.projects(id uuid primary key, slug text, display_name text);
        create table public.sections(id uuid primary key, project_id uuid, storage_paths jsonb);`);
    await db.exec(await sqlFile('mrm_library.sql'));
    // Model an installed pre-Memo RPC. The upgrade must remove this signature,
    // not leave overlapping defaults that make API calls ambiguous.
    await db.exec(`create function public.register_measured_compound(
        _master_pw text, _name text, _tags text[] default '{}', _polarity text default null,
        _precursor numeric default null, _product numeric default null, _ce numeric default null,
        _cv numeric default null, _check_level text default null, _shelf text default 'archive'
    ) returns jsonb language sql as $$ select '{"legacy":true}'::jsonb $$;`);
    const getLibrary = () => scalar("select public.list_mrm_library('test-master') as value");
    await scalar("select public.upsert_compound('test-master','Existing compound',_note => 'keep on migration') as value");
    const beforeUpgrade = await getLibrary();
    const migration = await sqlFile('mrm_reconcile.sql');
    await db.exec(migration);
    assert.deepEqual(await getLibrary(), beforeUpgrade, 'upgrading the RPC leaves existing compounds untouched'); checks++;
    assert.equal(await scalar('select to_regprocedure($1)::text as value', [oldSignature]), null);
    assert.equal(await scalar("select count(*)::int as value from pg_proc where pronamespace='public'::regnamespace and proname='register_measured_compound'"), 1);
    const signature = (await db.query("select pronargs, pronargdefaults from pg_proc where oid=to_regprocedure($1)", [newSignature])).rows[0];
    assert.equal(signature.pronargs, 11); assert.equal(signature.pronargdefaults, 9); checks++;
    await db.exec(migration);
    assert.deepEqual(await getLibrary(), beforeUpgrade, 'reapplying the storage SQL is idempotent'); checks++;

    const register = (note, overrides = {}, password = 'test-master') => {
        const row = { name: 'Memo fixture', tags: ['first'], polarity: '+', precursor: 205.1,
            product: 188.1, ce: 12, cv: 22, level: 'std', shelf: 'main', ...overrides };
        return scalar('select public.register_measured_compound($1,$2,$3::text[],$4,$5,$6,$7,$8,$9,$10,$11) as value',
            [password, row.name, row.tags, row.polarity, row.precursor, row.product, row.ce, row.cv, row.level, row.shelf, note]);
    };
    const memo = "標準品, lot A's <literal>\n別の行";
    const first = await register(`  ${memo}  `);
    const find = async () => (await getLibrary()).find(c => c.id === first.compound_id);
    let compound = await find();
    assert.equal(compound.note, memo);
    assert.equal(compound.transitions[0].note, null, 'compound memo does not become a transition note'); checks++;
    await db.query("update public.mrm_transitions set role='確認', is_recommended=true, intensity_note='keep intensity', note='keep transition' where id=$1", [first.transition_id]);
    const next = await register(' 改訂メモ ', { tags: ['second'], shelf: 'archive', polarity: '-' });
    assert.equal(next.compound_id, first.compound_id); assert.equal(next.transition_id, first.transition_id);
    compound = await find();
    assert.equal(compound.note, '改訂メモ');
    assert.deepEqual(compound.tags.sort(), ['first', 'second']);
    assert.equal(compound.polarity, '+'); assert.equal(compound.shelf, 'main'); assert.equal(compound.check_level, 'std');
    assert.equal(compound.transitions.length, 1);
    assert.equal(compound.transitions[0].role, '確認'); assert.equal(compound.transitions[0].is_recommended, true);
    assert.equal(compound.transitions[0].intensity_note, 'keep intensity'); assert.equal(compound.transitions[0].note, 'keep transition'); checks++;
    for (const blank of [null, '', ' \t\n ']) {
        await register(blank);
        assert.equal((await find()).note, '改訂メモ', 'blank or null Memo must preserve the saved note'); checks++;
    }
    const oldCall = await scalar("select public.register_measured_compound('test-master','Memo fixture',array['legacy'],'+',205.1,188.1,12,22,'std','archive') as value");
    assert.equal(oldCall.compound_id, first.compound_id); assert.equal(oldCall.transition_id, first.transition_id);
    assert.equal((await find()).note, '改訂メモ', 'the former positional signature uses the default null Memo'); checks++;
    const namedCall = await scalar("select public.register_measured_compound(_master_pw=>'test-master',_name=>'Memo fixture',_note=>'named-argument memo') as value");
    assert.equal(namedCall.compound_id, first.compound_id);
    assert.equal(namedCall.transition_id, null);
    assert.equal((await find()).note, 'named-argument memo', 'API-style named parameters target the one new signature'); checks++;
    await register(null, { ce: 15 });
    compound = await find();
    assert.equal(compound.note, 'named-argument memo');
    assert.deepEqual(compound.transitions.map(t => [t.precursor, t.product, t.ce, t.cv]).sort((a,b) => a[2]-b[2]),
        [[205.1, 188.1, 12, 22], [205.1, 188.1, 15, 22]]);
    assert.equal(await scalar('select count(*)::int as value from public.mrm_usages'), 0, 'bulk memo import creates no usage history'); checks++;
    for (const [index, blank] of [null, '', ' \t\n '].entries()) {
        const result = await register(blank, { name: `Blank memo ${index}` });
        assert.equal((await getLibrary()).find(c => c.id === result.compound_id).note, null); checks++;
    }
    await scalar("select public.register_measured_compound('test-master','Old minimal caller') as value");
    assert.equal((await getLibrary()).find(c => c.name === 'Old minimal caller').note, null); checks++;

    // The master-password gate and explicit client-role grants still apply to
    // Memo writes. Rejecting authorization must leave all data unchanged.
    assert.equal(await scalar("select has_function_privilege('anon',$1,'EXECUTE') as value", [newSignature]), true);
    assert.equal(await scalar("select has_function_privilege('authenticated',$1,'EXECUTE') as value", [newSignature]), true);
    const beforeDenied = await getLibrary();
    await db.exec('set role anon');
    for (const badPassword of ['wrong', null]) {
        await assert.rejects(register('must not overwrite', {}, badPassword), error => {
            assert.equal(error.code, '28000'); return /unauthorized/.test(error.message);
        }); checks++;
    }
    await assert.rejects(register('must not create', { name: 'Denied new compound' }, 'wrong'), /unauthorized/); checks++;
    await assert.rejects(db.query('select * from public.mrm_compounds'), /permission denied/); checks++;
    assert.deepEqual(await getLibrary(), beforeDenied);
    await register('authorized client memo');
    assert.equal((await find()).note, 'authorized client memo'); checks++;
    await db.exec('reset role');
    const beforeRepeat = await getLibrary();
    await db.exec(migration);
    assert.deepEqual(await getLibrary(), beforeRepeat, 'later reruns do not rewrite saved memos'); checks++;
    console.log(`MRM Memo database: ${checks} PostgreSQL checks passed (PGlite)`);
} finally {
    await db.close();
}
