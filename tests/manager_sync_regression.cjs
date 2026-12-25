'use strict';
// Run the real dashboard script, rendering and paging code against read-only fakes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const source = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
    .map(m => m[1]).find(s => s.trim().startsWith("'use strict';"));
assert.match(source, /scope:\s*'catalog',\s*refresh:\s*refreshManagerCatalogue/);

async function main() {
    let draws = 0, rendered = '', modal = false, pw = 'fixture', rejectPage = false;
    const calls = [], list = {querySelectorAll: () => [], set innerHTML(s) { draws++; rendered = s; }};
    const nodes = {list, 'proj-search': {value:''}, 'btn-refresh-server': {disabled:false}};
    const document = {visibilityState:'visible', addEventListener() {}, getElementById: id => nodes[id],
        querySelector: () => modal ? {} : null};
    const local = [{id:'local', displayName:'My unpublished edits', publishPending:true, shareInfo:{slug:'first'}},
        {id:'draft', displayName:'Local only', publishPending:false}];
    const catalogue = [{slug:'first', display_name:'Server name', memo:null},
        {slug:'second', display_name:'New project', memo:{freeNote:'Server memo'}}];
    let tree = {version:1, children:[{type:'folder', name:'Original', id:'f', children:[
        {type:'project', localId:'local'}, {type:'project', slug:'second'}]}]};
    const client = {rpc(name, args, options) {
        calls.push(name);
        assert.equal(args._master_pw, 'fixture');
        assert.ok(['get_workspace_tree','list_projects_v2'].includes(name), 'background refresh never writes');
        if (name === 'get_workspace_tree') return {abortSignal: () => ({data:structuredClone(tree)})};
        assert.equal(options.count, 'exact');
        const page = {order: () => ({range: from => ({abortSignal: signal => {
            assert.ok(!signal.aborted);
            if (rejectPage && from) return {error:new Error('partial catalogue')};
            return {data:structuredClone(catalogue.slice(from, from + 1)), count:catalogue.length};
        }})})};
        return {select(columns) {
            assert.equal(columns, 'slug,display_name,created_at,updated_at,memo:meta->memo');
            return page;
        }};
    }};
    const ctx = vm.createContext({console, document, setTimeout, clearTimeout, AbortController,
        requestAnimationFrame: fn => fn(), scrollTo() {}, ProjectNavigation:{shareUrl: s=>s},
        SUPABASE_URL:'https://example.invalid', SUPABASE_ANON_KEY:'anon-fixture',
        supabase:{createClient: () => client}, getPw:()=>pw, summaries:()=>structuredClone(local)});
    ctx.window = ctx;
    const run = code => vm.runInContext(code, ctx);
    run(source);
    run(`readCachedMasterPw=getPw; ProjectStorage.listSummaries=summaries;
        workspaceTree=_emptyTree(); _openFolders.add('f');`);
    const refresh = () => run('refreshManagerCatalogue()');
    await refresh();
    assert.match(rendered, /New project/);
    assert.match(rendered, /Server memo/);
    assert.equal(run('serverRowsCache[1].meta.memo.freeNote'), 'Server memo');
    assert.equal(run('serverRowsCache[0].meta.memo'), null);
    assert.match(rendered, /My unpublished edits/);
    assert.match(rendered, /Local only/);
    assert.doesNotMatch(rendered, /Server name/);
    assert.equal(run('workspaceTree.children[0].children[0].slug'), undefined, 'never auto-heal on a read');
    assert.equal(run('serverRowsCache.length'), 2);
    await refresh();
    assert.equal(draws, 1, 'unchanged rows and tree keep the DOM');
    tree.children[0].name = 'New folder';
    await refresh();
    assert.match(rendered, /New folder/);
    assert.ok(run("_openFolders.has('f')"));
    assert.equal(draws, 2, 'folder-only updates must render');

    const n = calls.length;
    modal = true; assert.equal(await refresh(), false); modal = false;
    run('_treeDirty=true'); assert.equal(await refresh(), false); run('_treeDirty=false');
    nodes['btn-refresh-server'].disabled = true; assert.equal(await refresh(), false);
    nodes['btn-refresh-server'].disabled = false;
    pw = ''; await refresh(); pw = 'fixture';
    ctx.DESI_OFFLINE = true; await refresh(); ctx.DESI_OFFLINE = false;
    assert.equal(calls.length, n, 'no reads when blocked, offline or signed out');

    const delayed = refresh();
    run("workspaceTree.children[0].name='Local edit'");
    assert.equal(await delayed, false);
    assert.equal(run('workspaceTree.children[0].name'), 'Local edit');
    const obsolete = refresh();
    run("serverRowsCache=[{slug:'newer'}]");
    assert.equal(await obsolete, false);
    assert.equal(run('serverRowsCache[0].slug'), 'newer');
    rejectPage = true;
    await assert.rejects(refresh(), /partial catalogue/);
    assert.equal(run('workspaceTree.children[0].name'), 'Local edit');
    assert.equal(run('serverRowsCache[0].slug'), 'newer');
    rejectPage = false;
    run('ProjectStorage.listSummaries = () => new Promise(resolve => {window.finishRead=resolve;})');
    const pending = refresh();
    await new Promise(resolve => setImmediate(resolve));
    modal = true;
    ctx.finishRead([]);
    assert.equal(await pending, false);
    assert.equal(draws, 2);
    assert.equal(run('serverRowsCache[0].slug'), 'newer');
    console.log('Manager cross-PC refresh regression: PASS');
}
main().catch(error => {console.error(error); process.exitCode=1;});
