'use strict';
// Exercise the page's real RPC wrappers and notification callback in memory.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'mrm.html'), 'utf8');
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(m => m[1].includes('async function init()'))[1];
const fixture = [{id: 'a', name: 'A', transitions: [{id: 't', precursor: 10, product: 5, ce: 11, cv: 20}]}];
const snapshot = rows => JSON.parse(JSON.stringify(rows));

async function main() {
    let rows = snapshot(fixture), sets = [], hasModal = false, password = 'fixture';
    let renders = 0, release, block, error;
    const calls = [];
    const client = {rpc(name, args) {
        assert.equal(args._master_pw, 'fixture');
        assert.ok(['list_mrm_library', 'list_mrm_sets'].includes(name), 'background sync is read-only');
        calls.push(name);
        const data = name === 'list_mrm_library' ? rows : sets;
        const result = {data: snapshot(data), error: name === 'list_mrm_sets' ? error : null};
        const promise = block ? block.then(() => result) : Promise.resolve(result);
        promise.abortSignal = signal => { assert.equal(signal.aborted, false); return promise; };
        return promise;
    }};
    const document = {visibilityState: 'visible', addEventListener() {}, getElementById() {return null;},
        querySelector: () => hasModal ? {} : null, querySelectorAll: () => []};
    const ctx = vm.createContext({
        window: {SUPABASE_URL: 'https://fixture.invalid', SUPABASE_ANON_KEY: 'fixture', scrollTo() {}},
        document, console, AbortController, setTimeout, clearTimeout,
        supabase: {createClient() { return client; }},
        sessionStorage: {getItem() {return JSON.stringify({pw: password, expiresAt: Date.now() + 60000});}},
        onRender() {renders++;}, fixture: snapshot(fixture),
    });
    const run = source => vm.runInContext(source, ctx);
    run(script);
    run("renderLibrary = onRender; library = fixture; selectedTransitions.add('t'); searchText = 'A';");
    const refresh = () => run('refreshMrmFromServer()');
    const delay = () => {block = new Promise(resolve => {release = resolve;});};
    const resume = () => {block = null; release();};

    await refresh();
    assert.equal(renders, 0, 'unchanged snapshots leave the DOM intact');
    hasModal = true;
    assert.equal(await refresh(), false);
    hasModal = false;
    document.activeElement = {matches: () => true};
    assert.equal(await refresh(), false);
    document.activeElement = null;
    document.visibilityState = 'hidden';
    assert.equal(await refresh(), false);
    document.visibilityState = 'visible';
    ctx.window.DESI_OFFLINE = true;
    await refresh();
    ctx.window.DESI_OFFLINE = false;
    assert.equal(calls.length, 2, 'no reads during interaction, in hidden tabs or offline');

    rows.push({id: 'b', name: 'B'});
    sets.push({id: 's', name: 'fixture set'});
    delay();
    let pending = refresh();
    hasModal = true;
    resume();
    assert.equal(await pending, false, 'a modal opened during the read takes precedence');
    hasModal = false;
    assert.equal(renders, 0);
    await refresh();
    assert.equal(renders, 1);
    assert.equal(run('library.length'), 2);
    assert.equal(run("selectedTransitions.has('t')"), true);
    assert.equal(run('searchText'), 'A');
    assert.equal(run('mrmSets[0].id'), 's');

    rows[0].transitions[0].ce = 99;
    await refresh();
    assert.equal(run('collectSelectedRows()[0].ce'), 11, 'a selected method cannot silently change');
    rows.shift();
    await refresh();
    assert.equal(run('collectSelectedRows().length'), 1, 'a remote deletion cannot remove an active channel');
    run('selectedTransitions.clear()');
    delay();
    pending = refresh();
    const foreground = run('SupabaseClient.listMrmLibrary("fixture")');
    assert.equal(await refresh(), false, 'foreground request still in progress');
    resume();
    await foreground;
    assert.equal(await pending, false, 'stale responses are discarded');
    assert.equal(renders, 1);
    delay();
    pending = refresh();
    password = '';
    resume();
    await pending;
    assert.equal(renders, 1);
    password = 'fixture';
    error = new Error('fixture unavailable');
    await assert.rejects(refresh(), /fixture unavailable/);
    assert.equal(run('library.length'), 2);
    assert.equal(run('mrmSets.length'), 1);
    error = null;
    await refresh();
    assert.equal(run('library.length'), 1);
    assert.equal(run('library[0].id'), 'b');
    assert.equal(renders, 2);
    console.log('MRM background sync regression: PASS');
}
main().catch(error => {console.error(error); process.exitCode = 1;});
