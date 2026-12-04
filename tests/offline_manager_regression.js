'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const adapter = fs.readFileSync(path.join(root, 'offline/local-mrm.js'), 'utf8');
function storage() {
    const data = new Map();
    return { getItem: k => data.has(k) ? data.get(k) : null, setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k) };
}
function context(localStorage, offline = true) {
    const c = vm.createContext({ console, crypto, localStorage, sessionStorage: storage(), navigator: {},
        document: { addEventListener() {} }, DESI_OFFLINE: offline,
        supabase: { createClient() { throw new Error('Unexpected cloud client'); } },
        setTimeout, clearTimeout, Map, Set, URL, Blob });
    c.window = c;
    vm.runInContext(adapter, c); return c;
}
function appScript(file) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const scripts = [...source.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m => m[1]);
    for (const code of scripts) new vm.Script(code, { filename: file });
    return scripts.find(code => code.trim().startsWith("'use strict';"));
}
const plain = value => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(resolve => setImmediate(resolve));
function gateDocument() {
    const ui = { closed: false, submitHandler: null, error: { textContent: '' }, submit: {}, input: { value: 'test-password', focus() {}, select() {} } };
    const form = { addEventListener(event, handler) { if (event === 'submit') ui.submitHandler = handler; } };
    const nodes = { '[data-err]': ui.error, '[data-modal-ok]': ui.submit, '[name="pw"]': ui.input, form };
    const element = () => ({ appendChild() {}, addEventListener() {}, remove() { ui.closed = true; }, querySelector: selector => nodes[selector] });
    ui.document = { addEventListener() {}, getElementById: element, createElement: element };
    ui.send = async () => { assert.equal(typeof ui.submitHandler, 'function'); ui.submitHandler({ preventDefault() {} }); await flush(); };
    return ui;
}
async function verifyOnlineGateAndRouting(file) {
    const c = context(storage(), false), ui = gateDocument(), calls = [];
    let response = 'network-error';
    c.document = ui.document;
    c.console = { ...console, warn() {} };
    c.SUPABASE_URL = 'https://unit-test.invalid'; c.SUPABASE_ANON_KEY = 'test-anon';
    c.DesiLocalMrm = { rpc() { throw new Error('Online request reached the local backend'); } };
    c.supabase = { createClient(url, key, options) {
        assert.equal(url, c.SUPABASE_URL); assert.equal(key, 'test-anon'); assert.equal(options.auth.persistSession, false);
        return { async rpc(name, args) {
            calls.push([name, plain(args)]);
            if (response === 'network-error') throw new Error('offline network');
            if (name === 'verify_master_pw') return { data: response === 'valid', error: null };
            return { data: [{ id: 'cloud-row' }], error: null };
        } };
    } };
    vm.runInContext(appScript(file), c);
    assert.equal(vm.runInContext('SupabaseClient.configured()', c), true);
    if (file === 'mrm.html') assert.equal(vm.runInContext('SupabaseClient.libraryAvailable()', c), true);
    let unlocked = false;
    const gate = vm.runInContext('requireMasterUnlock()', c).then(result => { unlocked = result; });
    await ui.send();
    assert.equal(unlocked, false, file + ': a network failure must leave the real gate pending');
    assert.equal(ui.closed, false); assert.match(ui.error.textContent, /接続できません/);
    assert.equal(c.sessionStorage.getItem('desi:masterUnlocked'), null);
    assert.equal(c.sessionStorage.getItem('desi:masterPw'), null);
    assert.equal(c.DESI_OFFLINE, false, 'network errors must not change runtime mode');
    response = 'denied'; await ui.send();
    assert.equal(unlocked, false); assert.equal(ui.closed, false); assert.match(ui.error.textContent, /違います/);
    assert.equal(c.sessionStorage.getItem('desi:masterUnlocked'), null);
    response = 'valid'; await ui.send(); await gate;
    assert.equal(unlocked, true); assert.equal(ui.closed, true);
    assert.equal(JSON.parse(c.sessionStorage.getItem('desi:masterPw')).pw, 'test-password');
    assert.equal(await vm.runInContext('requireMasterUnlock()', c), true, 'online session keeps its established TTL behavior');
    assert.deepEqual(calls.slice(0, 3), Array(3).fill(['verify_master_pw', { _pw: 'test-password' }]));
    if (file === 'mrm.html') {
        const rows = await vm.runInContext('SupabaseClient.listMrmLibrary("real-master")', c);
        assert.equal(rows[0].id, 'cloud-row');
        assert.deepEqual(calls.at(-1), ['list_mrm_library', { _master_pw: 'real-master' }]);
        vm.runInContext('renderLibrary = () => {}; loadLibrary = async () => {}; var expServices = expEditorServices()', c);
        assert.deepEqual(Object.keys(vm.runInContext('expServices', c)).sort(), [
            'getDocument', 'getLibrary', 'getPassword', 'library', 'listDocuments', 'refreshLibrary', 'registerRows', 'saveDocument',
        ]);
        await vm.runInContext('expServices.refreshLibrary()', c);
        assert.equal(vm.runInContext('expServices.getLibrary()[0].id', c), 'cloud-row');
        await vm.runInContext('expServices.registerRows([{row_id:"channel-1"}])', c);
        assert.deepEqual(calls.at(-1), ['register_from_exp_batch', { _master_pw: 'test-password', _rows: [{row_id:'channel-1'}] }]);
        await vm.runInContext('expServices.saveDocument({name:"Method",payload:{version:1},id:"doc-1",expected_revision:2})', c);
        assert.deepEqual(calls.at(-1), ['save_mrm_exp_document', {
            _master_pw: 'test-password', _name: 'Method', _payload: {version:1}, _id: 'doc-1', _expected_revision: 2,
        }]);
        await vm.runInContext('expServices.listDocuments()', c);
        assert.deepEqual(calls.at(-1), ['list_mrm_exp_documents', { _master_pw: 'test-password' }]);
        await vm.runInContext('expServices.getDocument("doc-1")', c);
        assert.deepEqual(calls.at(-1), ['get_mrm_exp_document', { _master_pw: 'test-password', _id: 'doc-1' }]);
    } else {
        await vm.runInContext('SupabaseClient.listProjectsV2("real-master")', c);
        assert.deepEqual(calls.at(-1), ['list_projects_v2', { _master_pw: 'real-master' }]);
    }
    assert.equal(c.localStorage.getItem('desi:offlineMrm:v1'), null, 'online requests must not create an offline library');
    c.sessionStorage.setItem('desi:masterUnlocked', JSON.stringify({ expiresAt: Date.now() - 1 }));
    c.sessionStorage.setItem('desi:masterPw', JSON.stringify({ pw: 'expired', expiresAt: Date.now() - 1 }));
    assert.equal(vm.runInContext('isMasterUnlocked()', c), false);
    assert.equal(vm.runInContext(file === 'mrm.html' ? '_readCachedMasterPw()' : 'readCachedMasterPw()', c), '');

    const unconfigured = context(storage(), false);
    vm.runInContext(appScript(file), unconfigured);
    assert.deepEqual(plain(await vm.runInContext('tryServerUnlock("anything")', unconfigured)), { ok: false, transient: true });
    assert.equal(unconfigured.sessionStorage.getItem('desi:masterUnlocked'), null);
}
async function verifyMeasuredMemoStorage() {
    const ls = storage();
    const api = context(ls).DesiLocalMrm;
    const row = { _name: 'Memo fixture', _tags: ['first'], _polarity: '+', _check_level: 'std', _shelf: 'main',
        _precursor: 205.1, _product: 188.1, _ce: 12, _cv: 22, _note: '  標準品, lot A <literal>  ' };
    const first = await api.rpc('register_measured_compound', row);
    let saved = (await api.rpc('list_mrm_library'))[0];
    assert.equal(saved.note, '標準品, lot A <literal>');
    assert.equal(saved.transitions[0].note, undefined, 'compound memo does not become a transition note');
    await api.rpc('update_transition', { _id: first.transition_id, _precursor: 205.1, _product: 188.1,
        _ce: 12, _cv: 22, _role: '確認', _is_recommended: true, _intensity_note: 'keep intensity', _note: 'keep transition' });
    const repeated = await api.rpc('register_measured_compound', { ...row, _tags: ['second'], _shelf: 'archive', _note: ' 改訂メモ ' });
    assert.equal(repeated.compound_id, first.compound_id);
    assert.equal(repeated.transition_id, first.transition_id);
    saved = (await api.rpc('list_mrm_library'))[0];
    assert.equal(saved.note, '改訂メモ');
    assert.equal(saved.shelf, 'main');
    assert.deepEqual(plain(saved.tags), ['first', 'second']);
    assert.equal(saved.transitions.length, 1);
    assert.equal(saved.transitions[0].role, '確認');
    assert.equal(saved.transitions[0].is_recommended, true);
    assert.equal(saved.transitions[0].intensity_note, 'keep intensity');
    assert.equal(saved.transitions[0].note, 'keep transition');
    for (const note of [undefined, null, '', ' \t\n ']) {
        const args = { ...row, _note: note };
        if (note === undefined) delete args._note; // old caller, with no memo argument
        await api.rpc('register_measured_compound', args);
        assert.equal((await api.rpc('list_mrm_library'))[0].note, '改訂メモ', 'blank/omitted memo keeps the saved value');
    }
    await api.rpc('register_measured_compound', { ...row, _ce: 15, _note: '' });
    saved = (await context(ls).DesiLocalMrm.rpc('list_mrm_library'))[0];
    assert.equal(saved.note, '改訂メモ', 'memo survives a new page/session');
    assert.deepEqual(plain(saved.transitions.map(t => [t.precursor, t.product, t.ce, t.cv])),
        [[205.1, 188.1, 12, 22], [205.1, 188.1, 15, 22]], 'numeric fields stay in their original columns');
    const before = api.exportDocument();
    await assert.rejects(api.rpc('register_measured_compound', { ...row, _ce: 'bad numeric value', _note: 'must not persist' }), /MRM 数値/);
    assert.deepEqual(plain(api.exportDocument()), plain(before), 'failed numeric input cannot partially overwrite a memo');
    const blank = await api.rpc('register_measured_compound', { _name: 'Blank memo', _note: ' \t\n ' });
    assert.equal((await api.rpc('list_mrm_library')).find(c => c.id === blank.compound_id).note, null);
}
async function verifyMeasuredTransitionMemoStorage() {
    const ls = storage();
    const api = context(ls).DesiLocalMrm;
    const row = { _name: 'Transition Memo fixture', _tags: ['initial'], _polarity: '+', _shelf: 'main',
        _check_level: 'std', _precursor: 132.1, _product: 86.1, _ce: 11, _cv: 21 };
    const first = await api.rpc('register_measured_compound', { ...row, _note: 'existing compound memo', _transition_note: ' 条件Aのメモ ' });
    const second = await api.rpc('register_measured_compound', { ...row, _product: 43.1, _ce: 15, _transition_note: '条件Bのメモ' });
    assert.equal(first.compound_id, second.compound_id);
    assert.notEqual(first.transition_id, second.transition_id);
    let saved = (await api.rpc('list_mrm_library'))[0];
    const memoById = () => Object.fromEntries(saved.transitions.map(t => [t.id, t.note]));
    assert.equal(saved.note, 'existing compound memo');
    assert.deepEqual(memoById(), { [first.transition_id]: '条件Aのメモ', [second.transition_id]: '条件Bのメモ' });
    await api.rpc('update_transition', { _id: first.transition_id, _precursor: 132.1, _product: 86.1, _ce: 11, _cv: 21,
        _role: '確認', _is_recommended: true, _intensity_note: 'keep intensity', _note: 'edited separately' });
    const updated = await api.rpc('register_measured_compound', { ...row, _tags: ['added'], _shelf: 'archive', _transition_note: '条件Aの更新メモ' });
    assert.equal(updated.transition_id, first.transition_id);
    saved = (await api.rpc('list_mrm_library'))[0];
    assert.deepEqual(memoById(), { [first.transition_id]: '条件Aの更新メモ', [second.transition_id]: '条件Bのメモ' });
    const transitionA = saved.transitions.find(t => t.id === first.transition_id);
    assert.equal(transitionA.role, '確認'); assert.equal(transitionA.is_recommended, true);
    assert.equal(transitionA.intensity_note, 'keep intensity');
    assert.equal(saved.note, 'existing compound memo'); assert.equal(saved.shelf, 'main');
    assert.deepEqual(plain(saved.tags), ['initial', 'added']);
    for (const note of [undefined, null, '', ' \t\n ']) {
        const args = { ...row, _transition_note: note };
        if (note === undefined) delete args._transition_note;
        await api.rpc('register_measured_compound', args);
        saved = (await api.rpc('list_mrm_library'))[0];
        assert.deepEqual(memoById(), { [first.transition_id]: '条件Aの更新メモ', [second.transition_id]: '条件Bのメモ' });
    }
    await api.rpc('register_measured_compound', { ...row, _note: 'updated compound memo' });
    saved = (await context(ls).DesiLocalMrm.rpc('list_mrm_library'))[0];
    assert.equal(saved.note, 'updated compound memo', 'legacy _note remains a compound memo');
    assert.deepEqual(memoById(), { [first.transition_id]: '条件Aの更新メモ', [second.transition_id]: '条件Bのメモ' }, 'row Memos survive a fresh page/session');
    assert.deepEqual(plain(saved.transitions.map(t => [t.precursor, t.product, t.ce, t.cv])),
        [[132.1, 86.1, 11, 21], [132.1, 43.1, 15, 21]]);
    const before = api.exportDocument();
    for (const name of [row._name, 'Rejected no-value compound']) {
        await assert.rejects(api.rpc('register_measured_compound', { _name: name, _tags: ['must not add'],
            _note: 'must not overwrite', _transition_note: 'cannot attach to missing MRM' }), error => {
            assert.equal(error.code, '22023'); return /Transition Memo requires at least one MRM value/.test(error.message);
        });
        assert.deepEqual(plain(api.exportDocument()), plain(before), 'a row Memo without MRM values cannot partially write');
    }
    await assert.rejects(api.rpc('register_measured_compound', { ...row, _ce: 'bad number', _transition_note: 'must not overwrite' }), /MRM 数値/);
    assert.deepEqual(plain(api.exportDocument()), plain(before));
    const blank = await api.rpc('register_measured_compound', { _name: 'Name only', _transition_note: ' \t\n ', _note: 'name-only compound memo' });
    assert.equal(blank.transition_id, null);
    const nameOnly = (await api.rpc('list_mrm_library')).find(c => c.id === blank.compound_id);
    assert.equal(nameOnly.note, 'name-only compound memo'); assert.equal(nameOnly.transitions.length, 0);
}
// Callback-shaped IndexedDB fixture: records are actual manager project
// documents, with no usage-table or blob-store substitute for their metadata.
function projectDatabase(records, settings = {}) {
    const operations = [];
    const indexedDB = { open(name, version) {
        operations.push(['open', name, version]);
        assert.equal(name, 'desi-projects'); assert.equal(version, undefined, 'lookup must not upgrade the database');
        const request = {};
        setImmediate(() => {
            if (settings.openError) { request.error = new Error('project database denied'); request.onerror(); return; }
            if (settings.absent) {
                request.transaction = { abort() {
                    operations.push(['abort-create']); request.error = new Error('creation aborted');
                    setImmediate(() => request.onerror());
                } };
                request.onupgradeneeded(); return;
            }
            request.result = {
                close() { operations.push(['close']); },
                transaction(store, mode) {
                    operations.push(['transaction', store, mode]);
                    assert.equal(store, 'projects'); assert.equal(mode, 'readonly', 'lookup cannot write project state');
                    if (settings.missingStore) throw new Error('projects store is missing');
                    let stopped = false;
                    const tx = { abort() { stopped = true; tx.error ||= new Error('project read aborted'); tx.onabort(); },
                        objectStore(storeName) {
                            assert.equal(storeName, 'projects', 'lookup must never open blobs or recovery stores');
                            return { openCursor() {
                                operations.push(['cursor', storeName]);
                                const cursorRequest = {}; let index = 0;
                                const step = () => setImmediate(() => {
                                    if (stopped) return;
                                    if (settings.readError && index === 1) {
                                        stopped = true; tx.error = new Error('project cursor failed'); tx.onerror(); return;
                                    }
                                    const record = records[index++];
                                    cursorRequest.result = record === undefined ? null : { value: structuredClone(record), continue: step };
                                    cursorRequest.onsuccess();
                                    if (record === undefined) setImmediate(() => {
                                        if (settings.abortAtEnd) { tx.error = new Error('project transaction aborted'); tx.onabort(); }
                                        else tx.oncomplete();
                                    });
                                });
                                step(); return cursorRequest;
                            } };
                        } };
                    return tx;
                },
            };
            request.onsuccess();
        });
        return request;
    } };
    return { indexedDB, operations };
}
async function verifyMrmProjectLookup() {
    const ls = storage(), c = context(ls), api = c.DesiLocalMrm;
    const transition = (id, compoundId, values) => ({ id, compound_id: compoundId,
        precursor: 76.1, product: 30.1, ce: 6, cv: 26, usages: [], ...values });
    const document = { format: 'desi-offline-mrm', version: 1, sets: [], template: null, ignored: [], compounds: [
        { id: 'known', name: 'opt_Glycine', tags: [], polarity: '+', note: 'not a lookup key', transitions: [
            transition('condition-a', 'known', { note: 'Glycine2', usages: [{ id: 'stale-usage', sample_types: [],
                project_local_id: 'only-in-usage', project_name: 'Old usage without saved MRM' }] }),
            transition('condition-b', 'known', { ce: 3, cv: 15, note: 'Glycine1' }),
            transition('incomplete', 'known', { ce: 3, cv: null }),
        ] },
        { id: 'unknown', name: 'NEG_name_does_not_set_polarity', tags: [], polarity: null,
            transitions: [transition('unknown-a', 'unknown')] },
        { id: 'negative', name: 'POS_name_does_not_override_polarity', tags: [], polarity: ' negative ',
            transitions: [transition('negative-a', 'negative')] },
        { id: 'zero', name: 'Zero is a value', tags: [], polarity: '+', transitions: [
            transition('zero-a', 'zero', { precursor: 0, product: 1, ce: -6, cv: 26 }),
        ] },
        { id: 'empty', name: 'No registered condition', tags: [], transitions: [] },
    ] };
    await api.importDocument(document);
    const meta = (values = {}) => ({ name: 'Measured alias', precursor: 76.1, product: 30.1, ce: 6, cv: 26, polarity: '+', ...values });
    const entry = values => ({ kind: 'txt', blobId: 'do-not-load-image-bytes', compoundMeta: meta(values) });
    const invalid = [null, '', ' \t ', 'NaN', 'Infinity', '26 volts', '0x1a', true, [], {}, '1e999999', '1e-16384'];
    const malformedLayers = Object.fromEntries(invalid.map((cv, i) => ['MSI_invalid_' + i, entry({ cv })]));
    const records = [
        { id: 'mixed', displayName: 'A mixed evidence', shareInfo: { slug: 'stale-cloud-slug', is_public: true }, sections: [
            { id: 'first', msiSeries: {
                MSI_alias_a: entry({ name: 'Measured alias A', precursor: ' 7.610e1 ', product: '3.01e1', ce: '6.00', cv: ' +2.6e1 ', polarity: ' POS ', note: 'unrelated memo' }),
                MSI_alias_b: entry({ name: ' ', base: 'Measured alias B' }),
                MSI_unknown_same: entry({ name: 'Suppressed uncertainty', polarity: null }),
                MSI_unknown_other: entry({ name: 'Other condition', ce: 3, cv: 15, polarity: '?' }),
                MSI_known_opposite: entry({ name: 'Opposite condition', ce: 3, cv: 15, polarity: '-' }),
            } },
            { id: 'second', msiSeries: { MSI_duplicate: entry({ name: 'Measured alias A' }) } },
        ] },
        { id: 'same-name-wrong-mrm', displayName: 'B same name, different MRM', sections: [{ msiSeries: {
            MSI_wrong_precursor: entry({ name: 'opt_Glycine', precursor: 76.2 }),
            MSI_wrong_product: entry({ name: 'opt_Glycine', product: 30.2 }),
            MSI_wrong_ce: entry({ name: 'opt_Glycine', ce: 6.01 }),
            MSI_wrong_cv: entry({ name: 'opt_Glycine', cv: 26.01 }),
            MSI_near_decimal: entry({ name: 'opt_Glycine', precursor: '76.1000000000000001' }),
        } }] },
        { id: 'unknown-project', displayName: 'C unknown polarity', sections: [{ msiSeries: {
            MSI_POS_name_is_not_evidence: entry({ name: 'NEG_alias', polarity: null }),
            MSI_missing_polarity: entry({ name: null, base: 'Missing polarity', polarity: 'unsupported' }),
        } }] },
        { id: 'opposite', displayName: 'D opposite polarity', sections: [{ msiSeries: {
            MSI_opposite: entry({ name: 'Explicit negative', polarity: ' NEG ' }),
        } }] },
        { id: 'malformed', displayName: 'E incomplete metadata', sections: [{ msiSeries: {
            ...malformedLayers,
            MSI_split_mz: { compoundMeta: { precursor: 76.1, product: 30.1 } },
            MSI_split_energy: { compoundMeta: { ce: 6, cv: 26 } },
            MSI_bad_entry: null,
            MSI_bad_meta: { compoundMeta: [] },
            MSI_ratio: { kind: 'ratio', compoundMeta: { name: 'Derived layer without MRM' } },
            TIC: entry(), msi_lowercase: entry(),
        } }, { msiSeries: [] }, { msiSeries: 'invalid container' }, null] },
        { id: 'zero-project', displayName: 'F zero and signed decimals', sections: [{ msiSeries: {
            MSI_zero: entry({ name: '', base: '', precursor: '-0.00', product: '.1e1', ce: '-6.0', cv: '26.', polarity: 'positive' }),
        } }] },
    ];
    const database = projectDatabase(records); c.indexedDB = database.indexedDB;
    const lookup = args => api.rpc('search_projects_by_mrm_master', { _compound_id: 'known', ...args }).then(plain);
    const beforeLibrary = ls.getItem(api.storageKey), beforeProjects = structuredClone(records);
    ls.setItem = () => { throw new Error('lookup must not write localStorage'); };
    const skipped = invalid.length + 5;
    const result = await lookup();
    assert.equal(result.query_status, 'partial');
    assert.deepEqual(result.queried_transition_ids, ['condition-a', 'condition-b']);
    assert.deepEqual(result.incomplete_transition_ids, ['incomplete']);
    assert.equal(result.skipped_measured_layers, skipped, 'each identifiable incomplete MSI layer is counted once');
    assert.deepEqual(result.projects, [{ slug: 'mixed', display_name: 'A mixed evidence', is_public: false,
        compounds: ['Measured alias A', 'Measured alias B'], matched_transition_ids: ['condition-a'] }]);
    assert.deepEqual(result.unconfirmed_projects, [
        { slug: 'mixed', display_name: 'A mixed evidence', is_public: false, compounds: ['Other condition'], matched_transition_ids: ['condition-b'] },
        { slug: 'unknown-project', display_name: 'C unknown polarity', is_public: false, compounds: ['Missing polarity', 'NEG_alias'], matched_transition_ids: ['condition-a'] },
    ], 'confirmed evidence suppresses uncertainty only for the same project and transition');
    assert.ok(!JSON.stringify(result).includes('only-in-usage'), 'saved project metadata, not manually recorded usage, determines measured projects');
    assert.deepEqual(plain(await api.rpc('search_projects_by_compound_master', { _query: 'opt_Glycine' })), [
        { slug: 'only-in-usage', display_name: 'Old usage without saved MRM', is_public: false },
    ], 'legacy name lookup remains compatible');

    const exact = await lookup({ _transition_id: 'condition-a' });
    assert.equal(exact.query_status, 'complete'); assert.deepEqual(exact.queried_transition_ids, ['condition-a']);
    assert.deepEqual(exact.incomplete_transition_ids, []);
    assert.deepEqual(exact.projects, result.projects);
    assert.deepEqual(exact.unconfirmed_projects, [result.unconfirmed_projects[1]], 'one-row lookup must not borrow another row\'s matches');
    const incomplete = await lookup({ _transition_id: 'incomplete' });
    assert.equal(incomplete.query_status, 'incomplete'); assert.deepEqual(incomplete.queried_transition_ids, []);
    assert.deepEqual(incomplete.incomplete_transition_ids, ['incomplete']);
    assert.deepEqual(incomplete.projects, []); assert.deepEqual(incomplete.unconfirmed_projects, []);
    assert.equal(incomplete.skipped_measured_layers, skipped);
    const empty = await lookup({ _compound_id: 'empty' });
    assert.equal(empty.query_status, 'incomplete'); assert.deepEqual(empty.queried_transition_ids, []);
    assert.deepEqual(empty.incomplete_transition_ids, []); assert.equal(empty.skipped_measured_layers, skipped);

    const unknown = await lookup({ _compound_id: 'unknown' });
    assert.equal(unknown.query_status, 'complete', 'unknown polarity is distinct from missing MRM numbers');
    assert.deepEqual(unknown.projects, []);
    assert.deepEqual(unknown.unconfirmed_projects.map(project => project.slug), ['mixed', 'unknown-project', 'opposite']);
    assert.deepEqual(unknown.unconfirmed_projects[0].compounds, ['Measured alias A', 'Measured alias B', 'Suppressed uncertainty']);
    assert.ok(unknown.unconfirmed_projects.every(project => project.matched_transition_ids.join() === 'unknown-a'));
    const negative = await lookup({ _compound_id: 'negative' });
    assert.deepEqual(negative.projects.map(project => project.slug), ['opposite']);
    assert.deepEqual(negative.unconfirmed_projects.map(project => project.slug), ['mixed', 'unknown-project']);
    const zero = await lookup({ _compound_id: 'zero' });
    assert.deepEqual(zero.projects, [{ slug: 'zero-project', display_name: 'F zero and signed decimals', is_public: false,
        compounds: ['zero'], matched_transition_ids: ['zero-a'] }], 'zero, signs, decimals and exponents retain exact numeric meaning');
    const opensBeforePrivateFilter = database.operations.length;
    const privateExcluded = await lookup({ _include_private: false });
    assert.deepEqual(privateExcluded.projects, []); assert.deepEqual(privateExcluded.unconfirmed_projects, []);
    assert.equal(privateExcluded.skipped_measured_layers, 0); assert.equal(database.operations.length, opensBeforePrivateFilter);
    assert.deepEqual(await lookup({ _include_private: null }), result, 'null retains the default private-project scope');
    for (const args of [{ _compound_id: 'missing' }, { _transition_id: 'unknown-a' }, { _transition_id: 'missing' }]) {
        await assert.rejects(lookup(args), error => error.code === '22023');
    }
    assert.equal(ls.getItem(api.storageKey), beforeLibrary, 'lookup leaves MRM library and usages unchanged');
    assert.deepEqual(records, beforeProjects, 'lookup leaves saved project documents unchanged');
    assert.equal(database.operations.filter(operation => operation[0] === 'open').length,
        database.operations.filter(operation => operation[0] === 'close').length, 'each successful lookup closes its read connection');
    records[0].sections[0].msiSeries.MSI_unknown_other.compoundMeta.ce = 99;
    assert.deepEqual((await lookup()).unconfirmed_projects.map(project => project.slug), ['unknown-project'], 'lookup rereads current saved metadata');

    const absent = projectDatabase([], { absent: true }); c.indexedDB = absent.indexedDB;
    const noDatabase = await lookup({ _transition_id: 'condition-a' });
    assert.equal(noDatabase.query_status, 'complete'); assert.equal(noDatabase.skipped_measured_layers, 0);
    assert.deepEqual(noDatabase.projects, []); assert.deepEqual(noDatabase.unconfirmed_projects, []);
    assert.deepEqual(absent.operations, [['open', 'desi-projects', undefined], ['abort-create']], 'an absent database is not created');
    for (const [settings, message] of [[{ openError: true }, /database denied/], [{ missingStore: true }, /store is missing/],
        [{ readError: true }, /cursor failed/], [{ abortAtEnd: true }, /transaction aborted/]]) {
        const failed = projectDatabase(records, settings); c.indexedDB = failed.indexedDB;
        await assert.rejects(lookup(), message, 'storage failures cannot masquerade as a successful empty or partial result');
    }
    c.indexedDB = undefined;
    await assert.rejects(lookup(), /storage is unavailable/);
}
async function main() {
    // Relative assets support repository-subpath hosting as well as loopback.
    for (const file of ['index.html', 'mrm.html']) {
        const source = fs.readFileSync(path.join(root, file), 'utf8');
        const sources = [...source.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);
        const translationAssets = ['app-i18n.js', 'app-i18n-common.js', 'app-i18n-storage.js', file === 'index.html' ? 'app-i18n-manage.js' : 'app-i18n-mrm.js'];
        assert.deepEqual(sources.slice(0, file === 'index.html' ? 10 : 7).map(src => src.split(/[?#]/, 1)[0]), file === 'index.html'
            ? ['runtime-config.js', 'app-runtime.js', ...translationAssets, 'project-store-safety.js', 'project-navigation.js', 'viewer/msi-display-settings.js', 'offline/offline.js']
            : ['runtime-config.js', 'app-runtime.js', ...translationAssets, 'offline/offline.js']);
        assert.ok(sources.includes('vendor/supabase.min.js'));
        for (const src of sources) assert.ok(new URL(src, 'https://example.invalid/Share_Test/' + file).pathname.startsWith('/Share_Test/'), src + ' escapes the app subpath');
        assert.doesNotMatch(source, /window\.SUPABASE_(?:URL|ANON_KEY)\s*=/, 'runtime config must remain authoritative');
        await verifyOnlineGateAndRouting(file);
    }
    await verifyMeasuredMemoStorage();
    await verifyMeasuredTransitionMemoStorage();
    await verifyMrmProjectLookup();
    const ls = storage(); let c = context(ls); let api = c.DesiLocalMrm;
    assert.equal(context(storage(), false).DesiLocalMrm, undefined, 'offline adapter must never install in online mode');
    const rpc = (name, args) => api.rpc(name, args);
    const cid = await rpc('upsert_compound', { _name: 'Alanine', _tags: ['amino'], _shelf: 'archive', _check_level: 'lit' });
    const tid = await rpc('upsert_transition', { _compound_id: cid, _precursor: 90.1, _product: 44.1, _ce: 10, _cv: 20, _is_recommended: true });
    assert.equal(await rpc('upsert_transition', { _compound_id: cid, _precursor: '90.1', _product: 44.1, _ce: 10, _cv: 20 }), tid);
    await rpc('record_usage', { _transition_id: tid, _project_slug: 'old-cloud-slug', _project_local_id: 'local-project', _project_name: 'Sample 1', _sample_types: ['肝臓'] });
    await rpc('register_measured_compound', { _name: 'Alanine', _tags: ['new'], _shelf: 'main', _precursor: 90.1, _product: 44.1, _ce: 10, _cv: 20 });
    let rows = await rpc('list_mrm_library');
    assert.equal(rows[0].shelf, 'archive', 're-import must preserve existing shelf');
    assert.deepEqual(plain(rows[0].tags), ['amino', 'new']);
    assert.equal(rows[0].transitions[0].usages[0].project_slug, null, 'cloud routes are not retained for new usages');
    assert.equal(rows[0].transitions[0].usages[0].project_local_id, 'local-project');
    assert.equal((await rpc('search_projects_by_compound_master', { _query: 'Alanine' }))[0].slug, 'local-project');
    const batch = await rpc('register_from_result_batch', { _rows: [
        { name: 'Glycine', precursor: 76, product: 30, project_local_id: 'local-2', sample_types: ['脳'] },
        { name: 'Invalid row', precursor: 'not-a-number' },
        { name: 'Serine', precursor: 106, product: 60 },
    ] });
    assert.equal(batch.ok_count, 2); assert.equal(batch.failed, 1);
    assert.equal((await rpc('list_mrm_library')).some(x => x.name === 'Invalid row'), false, 'failed batch row must roll back');
    await rpc('update_compound', { _id: cid, _name: 'L-Alanine', _tags: ['edited'], _shelf: 'main', _check_level: 'std' });
    await rpc('update_transition', { _id: tid, _precursor: 90.1, _product: 44.2, _ce: 11, _cv: 21, _is_recommended: true });
    await rpc('set_exp_template', { _content: 'A local .exp template' });
    const sid = await rpc('upsert_mrm_set', { _name: 'Local Method', _items: [{ name: 'L-Alanine', transition_id: tid, precursor: 90.1, product: 44.2, ce: 11, cv: 21 }] });
    const backup = api.exportDocument();
    // A new page/session reads persisted values, independently of its in-memory objects.
    c = context(ls); api = c.DesiLocalMrm;
    rows = await rpc('list_mrm_library');
    assert.equal(rows[0].name, 'L-Alanine'); assert.equal(rows[0].transitions[0].product, 44.2);
    assert.equal(await rpc('get_exp_template'), 'A local .exp template');
    assert.equal((await rpc('list_mrm_sets'))[0].items[0].position, 1);
    const before = JSON.stringify(api.exportDocument());
    await assert.rejects(api.importDocument({ format: 'wrong' }));
    assert.equal(JSON.stringify(api.exportDocument()), before, 'invalid import must leave all persisted data intact');
    await rpc('delete_transition', { _id: tid }); assert.equal((await rpc('list_mrm_library'))[0].transitions.length, 0);
    await rpc('delete_compound', { _id: cid }); await rpc('delete_mrm_set', { _id: sid });
    assert.equal((await rpc('list_mrm_sets')).length, 0);
    await api.importDocument(backup); assert.equal((await rpc('list_mrm_library'))[0].transitions[0].usages.length, 1);
    const quota = ls.setItem; ls.setItem = () => { throw new Error('QuotaExceededError'); };
    await assert.rejects(rpc('delete_compound', { _id: cid }), /QuotaExceeded/);
    ls.setItem = quota; assert.equal((await rpc('list_mrm_library')).some(x => x.id === cid), true);

    const manager = context(storage());
    vm.runInContext(appScript('index.html'), manager);
    assert.equal(await vm.runInContext('requireMasterUnlock()', manager), true);
    vm.runInContext('markMasterUnlocked("offline-local"); saveCachedOwnerPw("offline-local")', manager);
    assert.equal(manager.sessionStorage.getItem('desi:masterUnlocked'), null);
    assert.equal(manager.sessionStorage.getItem('desi:masterPw'), null);
    assert.equal(manager.sessionStorage.getItem('desi:ownerPw'), null);
    assert.equal(vm.runInContext('SupabaseClient.configured()', manager), false);
    await vm.runInContext('loadWorkspaceTree()', manager);
    await vm.runInContext(`workspaceTree.children.push({type:'folder',id:'folder-1',name:'実験',children:[{type:'project',localId:'local-project'}]}); renderList = async () => {}; _persistTreeAndRender()`, manager);
    await vm.runInContext('workspaceTree = null; loadWorkspaceTree()', manager);
    assert.equal(vm.runInContext('workspaceTree.children[0].name', manager), '実験');
    await vm.runInContext('ProjectStorage.listSummaries = async () => [{id:"local-project",displayName:"Offline",shareInfo:{slug:"stale",url:"https://example.com"}}]; serverRowsCache=[{slug:"cloud-only"}]', manager);
    const localRows = await vm.runInContext('buildRows()', manager);
    assert.equal(localRows.length, 1); assert.equal(localRows[0].local.shareInfo, null);
    manager.TEST_ROW = localRows[0];
    const html = vm.runInContext('rowHtml(TEST_ROW)', manager);
    assert.match(html, /open-local/); assert.doesNotMatch(html, /change-pw|copy-url|open-server|open-share|refresh-share|delete-server/);
    const mrm = context(storage()); vm.runInContext(appScript('mrm.html'), mrm);
    assert.equal(await vm.runInContext('requireMasterUnlock()', mrm), true);
    assert.equal(vm.runInContext('SupabaseClient.configured()', mrm), false);
    assert.equal(vm.runInContext('SupabaseClient.libraryAvailable()', mrm), true);
    assert.equal((await vm.runInContext('SupabaseClient.listMrmLibrary("")', mrm)).length, 0);
    const localCompoundId = await mrm.DesiLocalMrm.rpc('upsert_compound', { _name: 'Offline lactate', _polarity: '-' });
    await mrm.DesiLocalMrm.rpc('upsert_transition', { _compound_id: localCompoundId, _precursor: 89, _product: 43, _ce: 11, _cv: 20 });
    vm.runInContext('var originalRenderLibrary = renderLibrary; renderLibrary = () => {}; var localExpServices = expEditorServices()', mrm);
    const localExpServices = vm.runInContext('localExpServices', mrm);
    assert.equal(localExpServices.getPassword(), 'offline-local');
    for (const key of ['registerRows', 'saveDocument', 'listDocuments', 'getDocument']) {
        assert.equal(localExpServices[key], undefined, 'offline .exp must not expose unsupported RPC: ' + key);
    }
    await localExpServices.refreshLibrary();
    const { libraryChoices } = await import('../mrm/exp-editor.mjs');
    const replacement = libraryChoices(localExpServices.getLibrary())[0];
    assert.equal(replacement.name, 'Offline lactate'); assert.equal(replacement.polarity, '-');
    assert.equal(replacement.precursor, 89); assert.equal(replacement.ce, 11);
    await mrm.DesiLocalMrm.rpc('upsert_compound', { _name: 'Later local row', _polarity: '+' });
    await localExpServices.refreshLibrary();
    assert.equal(localExpServices.getLibrary().length, 2, 'the editor reads the current persisted local library');
    assert.equal(mrm.sessionStorage.getItem('desi:masterPw'), null);
    // Restore the initial empty library for the existing empty-state regression below.
    await mrm.DesiLocalMrm.importDocument({format:'desi-offline-mrm',version:1,compounds:[],sets:[],template:null,ignored:[]});
    await localExpServices.refreshLibrary();
    vm.runInContext('renderLibrary = originalRenderLibrary', mrm);
    vm.runInContext('markMasterUnlocked(_readCachedMasterPw())', mrm);
    assert.equal(mrm.sessionStorage.getItem('desi:masterUnlocked'), null);
    assert.equal(mrm.sessionStorage.getItem('desi:masterPw'), null);
    const lib = { innerHTML: '' }; mrm.document.getElementById = () => lib;
    vm.runInContext('renderShelfTabs=()=>{}; renderFilterBar=()=>{}; renderSelectedPanel=()=>{}; currentShelf="archive"; renderLibrary()', mrm);
    assert.match(lib.innerHTML, /一括登録/); assert.doesNotMatch(lib.innerHTML, /実測棚卸し/);
    vm.runInContext('window.DesiLocalMrm = undefined', mrm);
    assert.equal(vm.runInContext('SupabaseClient.libraryAvailable()', mrm), false);
    await vm.runInContext('loadLibrary()', mrm);
    assert.match(lib.innerHTML, /ローカルMRMの部品/);
    console.log('online/offline manager + MRM regression tests: PASS');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
