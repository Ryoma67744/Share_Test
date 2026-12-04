import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

// Actual RPC SQL, isolated PostgreSQL engine, synthetic measurement metadata.
// No production connection or application credentials are used.
const db = new PGlite({ extensions: { pgcrypto } });
const sqlFile = name => readFile(new URL(`../supabase/${name}`, import.meta.url), 'utf8');
const scalar = async (sql, params = []) => (await db.query(sql, params)).rows[0].value;
const slugs = rows => rows.map(row => row.slug).sort();
const expectCode = async (action, code) => {
    await assert.rejects(action, error => { assert.equal(error.code, code); return true; });
    checks++;
};
let checks = 0;
try {
    await db.exec(`create role anon; create role authenticated; create schema extensions;
        create extension pgcrypto with schema extensions;
        -- Deliberately return NULL for NULL input to test fail-closed auth.
        create function public._verify_master_pw(text) returns boolean language sql as $$ select $1 = 'test-master' $$;
        create table public.projects(id uuid primary key, slug text unique, display_name text, is_public boolean);
        create table public.sections(id uuid primary key, project_id uuid, storage_paths jsonb);`);
    await db.exec(await sqlFile('mrm_library.sql'));
    await db.exec(await sqlFile('project_compound_search.sql'));
    await db.exec("select public.set_mrm_read_password('test-reader')");
    const addCompound = (name, polarity) => scalar(
        "select public.upsert_compound('test-master',$1,array['fixture'],$2,'compound Memo is irrelevant') as value", [name, polarity]);
    const addTransition = (cid, precursor, product, ce, cv) => scalar(
        "select public.upsert_transition('test-master',$1,$2,$3,$4,$5,_note=>'transition Memo is irrelevant') as value", [cid, precursor, product, ce, cv]);
    const addSection = (pid, series) => db.query('insert into public.sections values($1,$2,$3::jsonb)',
        [randomUUID(), pid, JSON.stringify({ msiSeries: series })]);
    const addProject = async (slug, series, isPublic = true) => {
        const pid = randomUUID();
        await db.query('insert into public.projects values($1,$2,$3,$4)', [pid, slug, slug, isPublic]);
        await addSection(pid, series);
        return pid;
    };
    const a = { name: 'Glycine', precursor: 76.1, product: 30.2, ce: 3, cv: 15, polarity: '+' };
    const b = { ...a, ce: 4, cv: 18 };
    const layer = meta => ({ compoundMeta: meta });
    const cid = await addCompound('Glycine library name', ' + ');
    const ta = await addTransition(cid, 76.1, 30.2, 3, 15);
    const tb = await addTransition(cid, 76.1, 30.2, 4, 18);
    const incomplete = await addTransition(cid, 76.1, 30.2, null, 15);
    await addProject('alias', { MSI_unrelated_name: layer({ ...a, name: 'Entirely different alias', note: 'different Memo' }) });
    await addProject('same-name-wrong-mrm', { MSI_Glycine: layer({ ...a, ce: 99 }) });

    const legacyDefinitions = () => scalar(`select jsonb_object_agg(proname,pg_get_functiondef(oid)) as value from pg_proc
        where pronamespace='public'::regnamespace and proname in
        ('_search_projects_by_compound_core','search_projects_by_compound','search_projects_by_compound_master')`);
    const legacyMaster = () => scalar("select public.search_projects_by_compound_master('test-master','Glycine') as value");
    const legacyReader = () => scalar("select public.search_projects_by_compound('test-reader','Glycine') as value");
    const definitionsBefore = await legacyDefinitions();
    const masterBefore = await legacyMaster(), readerBefore = await legacyReader();
    const migration = await sqlFile('project_mrm_search.sql');
    await db.exec(migration);
    await db.exec(migration);
    assert.deepEqual(await legacyDefinitions(), definitionsBefore);
    assert.deepEqual(await legacyMaster(), masterBefore);
    assert.deepEqual(await legacyReader(), readerBefore, 'adding MRM search does not change connector name search'); checks++;

    const search = (target = cid, transition = null, includePrivate = true, password = 'test-master') => scalar(
        'select public.search_projects_by_mrm_master($1,$2,$3,$4) as value', [password, target, transition, includePrivate]);
    let result = await search(cid, ta);
    assert.equal(result.query_status, 'complete');
    assert.deepEqual(slugs(result.projects), ['alias'], 'an alias with equal MRM matches; the same name with different MRM does not');
    assert.deepEqual(result.projects[0].compounds, ['Entirely different alias']);
    assert.deepEqual(result.projects[0].matched_transition_ids, [ta]); checks++;

    await addProject('numeric-strings', { MSI_strings: layer({ ...a, name: 'Strings',
        precursor: ' +7.610e1 ', product: '.302E2', ce: '3.000', cv: '1.5e1', polarity: ' PoS ' }) });
    await addProject('condition-b', { MSI_b: layer({ ...b, name: 'Another B alias', polarity: 'POSITIVE' }) });
    await addProject('opposite', { MSI_a: layer({ ...a, polarity: ' NeGative ' }) });
    await addProject('wrong-precursor', { MSI_a: layer({ ...a, precursor: 76.2 }) });
    await addProject('wrong-product', { MSI_a: layer({ ...a, product: 30.3 }) });
    await addProject('wrong-cv', { MSI_a: layer({ ...a, cv: 16 }) });
    await addProject('mixed-ce-cv', { MSI_a: layer({ ...a, ce: 4, cv: 15 }) });
    await addProject('near-decimal', { MSI_a: layer({ ...a, precursor: '76.1000000000000001' }) });
    const noPolarity = { ...a, name: 'POS_Glycine has no recorded polarity' }; delete noPolarity.polarity;
    await addProject('unknown-polarity', { MSI_POS_Glycine: layer(noPolarity) });
    await addProject('unrecognised-polarity', { MSI_NEG_Glycine: layer({ ...a, polarity: '?' }) });
    const mixed = await addProject('mixed-buckets', {
        MSI_a: layer({ ...a, name: 'Confirmed A' }),
        MSI_b: layer({ ...b, name: 'Unconfirmed B', polarity: null }),
        MSI_a_unknown: layer({ ...noPolarity, name: 'A already confirmed' }),
    });
    await addSection(mixed, { MSI_a_again: layer({ ...a, name: 'Confirmed A' }) });
    const duplicates = await addProject('deduplicated', {
        MSI_one: layer({ ...a, name: 'Alias one' }), MSI_two: layer({ ...a, name: 'Alias two' }),
    });
    await addSection(duplicates, { MSI_three: layer({ ...a, name: 'Alias one' }) });
    const fallback = { ...a }; delete fallback.name;
    await addProject('missing-name', { MSI_layer_label: layer(fallback) });
    await addProject('private-confirmed', { MSI_a: layer(a) }, false);
    await addProject('private-unconfirmed', { MSI_a: layer(noPolarity) }, false);
    result = await search(cid, ta);
    assert.deepEqual(slugs(result.projects), ['alias', 'deduplicated', 'missing-name', 'mixed-buckets', 'numeric-strings', 'private-confirmed']);
    assert.deepEqual(slugs(result.unconfirmed_projects), ['private-unconfirmed', 'unknown-polarity', 'unrecognised-polarity']);
    assert.deepEqual(result.projects.find(p => p.slug === 'deduplicated').compounds, ['Alias one', 'Alias two']);
    assert.deepEqual(result.projects.find(p => p.slug === 'deduplicated').matched_transition_ids, [ta]);
    assert.deepEqual(result.projects.find(p => p.slug === 'missing-name').compounds, ['layer_label']); checks++;
    result = await search(cid, tb);
    assert.deepEqual(slugs(result.projects), ['condition-b']);
    assert.deepEqual(slugs(result.unconfirmed_projects), ['mixed-buckets']);
    assert.deepEqual(result.unconfirmed_projects[0].matched_transition_ids, [tb]); checks++;
    result = await search();
    assert.equal(result.query_status, 'partial');
    assert.deepEqual([...result.queried_transition_ids].sort(), [ta, tb].sort());
    assert.deepEqual(result.incomplete_transition_ids, [incomplete]);
    assert.deepEqual(result.projects.find(p => p.slug === 'mixed-buckets').matched_transition_ids, [ta]);
    assert.deepEqual(result.unconfirmed_projects.find(p => p.slug === 'mixed-buckets').matched_transition_ids, [tb]); checks++;
    const incompleteResult = await search(cid, incomplete);
    assert.equal(incompleteResult.query_status, 'incomplete');
    assert.deepEqual(incompleteResult.queried_transition_ids, []);
    assert.deepEqual(incompleteResult.incomplete_transition_ids, [incomplete]);
    assert.deepEqual(incompleteResult.projects, []); assert.deepEqual(incompleteResult.unconfirmed_projects, []); checks++;

    // Numeric comparison has no binary-float tolerance or name/polarity fallback.
    for (const value of [76.1, '76.100', ' +7.61e1 ', '.761e2', '761e-1']) {
        assert.equal(await scalar('select public._mrm_search_numeric($1::jsonb)=76.1 as value', [JSON.stringify(value)]), true); checks++;
    }
    assert.equal(await scalar('select public._mrm_search_numeric($1::jsonb)=76.1 as value', ['"76.1000000000000001"']), false); checks++;
    // Online and offline must agree on surrounding whitespace. In particular,
    // NBSP/BOM copied with a number or polarity must not change its match bucket.
    const trimCodePoints = [
        0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x00a0, 0x1680,
        0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007,
        0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff,
    ];
    for (const codePoint of trimCodePoints) {
        const space = String.fromCodePoint(codePoint);
        const numeric = space + '+7.61e1' + space, polarity = space + 'pOs' + space;
        assert.equal(numeric.trim(), '+7.61e1');
        assert.equal(await scalar('select public._mrm_search_numeric($1::jsonb)=76.1 as value', [JSON.stringify(numeric)]), true);
        assert.equal(await scalar('select public._mrm_search_polarity($1) as value', [polarity]), '+'); checks++;
    }
    for (const codePoint of [0x0085, 0x180e, 0x200b, 0x200c, 0x200d, 0x2060]) {
        const character = String.fromCodePoint(codePoint);
        const numeric = character + '76.1' + character, polarity = character + '+' + character;
        assert.equal(numeric.trim(), numeric, 'zero-width and other non-trim characters remain significant');
        assert.equal(await scalar('select public._mrm_search_numeric($1::jsonb) is null as value', [JSON.stringify(numeric)]), true);
        assert.equal(await scalar('select public._mrm_search_polarity($1) as value', [polarity]), null); checks++;
    }
    assert.equal(await scalar('select public._mrm_search_numeric($1::jsonb) is null as value', [JSON.stringify('7\u00a06.1')]), true);
    assert.equal(await scalar('select public._mrm_search_polarity($1) as value', ['po\ufeffs']), null, 'trim removes boundary whitespace only'); checks++;
    const invalidValues = [null, '', ' \t\n ', true, false, {}, [], 'NaN', 'Infinity', '-Infinity', '76.1abc', '1e999999999'];
    const malformedLayers = {};
    for (const [index, value] of invalidValues.entries()) {
        assert.equal(await scalar('select public._mrm_search_numeric($1::jsonb) is null as value', [JSON.stringify(value)]), true);
        malformedLayers[`MSI_invalid_${index}`] = layer({ ...a, precursor: value }); checks++;
    }
    Object.assign(malformedLayers, {
        MSI_no_meta: {}, MSI_null_meta: { compoundMeta: null }, MSI_null_layer: null,
        MSI_array_layer: [], MSI_scalar_layer: 3,
        HE_ignore: layer({ ...a, precursor: null }),
    });
    const malformed = await addProject('malformed', malformedLayers);
    for (const container of [null, [], 42, 'not an object']) await addSection(malformed, container);
    await db.query('insert into public.sections values($1,$2,null)', [randomUUID(), malformed]);
    await addProject('split-fields', {
        MSI_masses: layer({ name: a.name, precursor: a.precursor, product: a.product, polarity: '+' }),
        MSI_voltages: layer({ name: a.name, ce: a.ce, cv: a.cv, polarity: '+' }),
    });
    await addProject('private-incomplete', { MSI_bad: layer({ ...a, cv: null }) }, false);
    const publicSkipped = invalidValues.length + 5 + 2;
    result = await search(cid, ta);
    assert.equal(result.skipped_measured_layers, publicSkipped + 1);
    assert.equal(result.projects.some(p => ['malformed', 'split-fields', 'near-decimal', 'mixed-ce-cv'].includes(p.slug)), false); checks++;
    const publicOnly = await search(cid, ta, false);
    assert.equal(publicOnly.skipped_measured_layers, publicSkipped, 'private filtering also scopes invalid-layer diagnostics');
    assert.equal([...publicOnly.projects, ...publicOnly.unconfirmed_projects].some(p => !p.is_public), false); checks++;
    assert.deepEqual(await scalar('select public.search_projects_by_mrm_master($1,$2) as value', ['test-master', cid]), await search(), 'default parameters keep all registered conditions and private projects'); checks++;

    const unknownCid = await addCompound('Unknown library polarity', null);
    const unknownTid = await addTransition(unknownCid, 76.1, 30.2, 3, 15);
    result = await search(unknownCid, unknownTid);
    assert.equal(result.query_status, 'complete', 'all-four numeric eligibility is independent of polarity');
    assert.deepEqual(result.projects, []);
    assert.equal(result.unconfirmed_projects.some(p => p.slug === 'opposite'), true);
    assert.equal(result.unconfirmed_projects.some(p => p.slug === 'alias'), true); checks++;
    const negativeCid = await addCompound('Negative library polarity', ' nEg ');
    const negativeTid = await addTransition(negativeCid, 76.1, 30.2, 3, 15);
    result = await search(negativeCid, negativeTid);
    assert.deepEqual(slugs(result.projects), ['opposite']);
    assert.equal(result.unconfirmed_projects.some(p => p.slug === 'unknown-polarity'), true); checks++;
    const noTransitionsCid = await addCompound('No transitions', '+');
    result = await search(noTransitionsCid);
    assert.equal(result.query_status, 'incomplete'); assert.deepEqual(result.queried_transition_ids, []);
    assert.deepEqual(result.incomplete_transition_ids, []); assert.deepEqual(result.projects, []); checks++;
    const specialCid = await addCompound('Nonfinite library values', '+');
    const specialTids = [];
    for (const special of ['NaN', 'Infinity', '-Infinity']) specialTids.push(await addTransition(specialCid, special, 30.2, 3, 15));
    result = await search(specialCid);
    assert.equal(result.query_status, 'incomplete');
    assert.deepEqual([...result.incomplete_transition_ids].sort(), specialTids.sort()); checks++;
    const noHitCid = await addCompound('Complete with no matches', '+');
    await addTransition(noHitCid, 999, 888, 77, 66);
    result = await search(noHitCid);
    assert.equal(result.query_status, 'complete'); assert.deepEqual(result.projects, []); assert.deepEqual(result.unconfirmed_projects, []); checks++;

    const whitespaceCid = await addCompound('Whitespace contract', '\u00a0+\ufeff');
    const whitespaceTid = await addTransition(whitespaceCid, 177.125, 88.5, 6, 26);
    const whitespaceMeta = { name: 'Whitespace alias', precursor: 177.125, product: 88.5, ce: 6, cv: 26, polarity: '+' };
    await addProject('whitespace-confirmed', { MSI_alias: layer({ ...whitespaceMeta,
        precursor: '\u00a0177.125\ufeff', product: '\ufeff88.5\u00a0',
        ce: '\u00a06\ufeff', cv: '\ufeff26\u00a0', polarity: '\u00a0pOs\ufeff' }) });
    await addProject('zero-width-number', { MSI_alias: layer({ ...whitespaceMeta, precursor: '\u200b177.125\u200b' }) });
    await addProject('zero-width-polarity', { MSI_alias: layer({ ...whitespaceMeta, polarity: '\u200b+\u200b' }) });
    result = await search(whitespaceCid, whitespaceTid);
    assert.deepEqual(slugs(result.projects), ['whitespace-confirmed']);
    assert.deepEqual(slugs(result.unconfirmed_projects), ['zero-width-polarity']);
    assert.equal(result.skipped_measured_layers, publicSkipped + 2, 'a zero-width numeric wrapper remains an invalid measured layer'); checks++;

    const snapshot = () => scalar(`select jsonb_build_object(
        'compounds',(select jsonb_agg(to_jsonb(c) order by id) from public.mrm_compounds c),
        'transitions',(select jsonb_agg(to_jsonb(t) order by id) from public.mrm_transitions t),
        'projects',(select jsonb_agg(to_jsonb(p) order by id) from public.projects p),
        'sections',(select jsonb_agg(to_jsonb(s) order by id) from public.sections s)) as value`);
    const beforePermissions = await snapshot();
    const expectedAuthorized = await search(cid, ta, false);
    await db.exec('set role anon');
    for (const pw of ['wrong', null, '']) {
        await expectCode(search(randomUUID(), randomUUID(), true, pw), '28000');
    }
    await expectCode(search(null), '22023');
    await expectCode(search(randomUUID()), '22023');
    await expectCode(search(cid, unknownTid), '22023');
    await expectCode(search(cid, randomUUID()), '22023');
    await expectCode(scalar('select public._search_projects_by_mrm_core($1,$2,true) as value', [cid, ta]), '42501');
    await expectCode(scalar("select public._mrm_search_numeric('1'::jsonb) as value"), '42501');
    await expectCode(scalar("select public._mrm_search_polarity('+') as value"), '42501');
    assert.deepEqual(await search(cid, ta, false), expectedAuthorized); checks++;
    await db.exec('reset role');
    await db.exec('set role authenticated');
    assert.deepEqual(await search(cid, ta, false), expectedAuthorized); checks++;
    await expectCode(scalar('select public._search_projects_by_mrm_core($1,$2,true) as value', [cid, ta]), '42501');
    await db.exec('reset role');
    assert.deepEqual(await snapshot(), beforePermissions, 'searches and rejected calls never modify application data'); checks++;
    assert.deepEqual(await scalar('select public._search_projects_by_mrm_core($1,$2,false) as value', [cid, ta]), expectedAuthorized, 'administrator validation core uses the same query'); checks++;
    await db.exec(migration);
    assert.deepEqual(await snapshot(), beforePermissions, 'reapplying RPC SQL does not backfill or mutate metadata');
    assert.deepEqual(await legacyDefinitions(), definitionsBefore); checks++;
    console.log(`Project MRM lookup database: ${checks} PostgreSQL checks passed (PGlite)`);
} finally {
    await db.close();
}
