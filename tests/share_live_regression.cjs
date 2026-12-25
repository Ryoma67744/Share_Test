'use strict';
// Execute recipient change checks with synthetic credentials and no network.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../viewer/share-live.js'), 'utf8');

class Node {
    constructor() { this.textContent = ""; this.style = {}; this.children = []; this.events = {}; this.isConnected = true; }
    appendChild(child) { this.children.push(child); }
    addEventListener(event, callback) { this.events[event] = callback; }
    setAttribute() {}
    remove() { this.isConnected = false; }
    cloneNode() { return new Node(); }
    contains() { return false; }
    querySelector() { return null; }
    replaceWith(node) { this.remove(); this.successor = node; }
}

async function main() {
    const body = new Node(), document = {body, documentElement:{}, createElement: () => new Node()};
    const watches = [];
    const DesiSync = {watch(options) {
        assert.equal(options.scope, 'shared');
        assert.equal(options.password(), null);
        const watcher = {refresh: options.refresh, stop() { this.stopped = true; }};
        watches.push(watcher);
        return watcher;
    }};
    const location = new URL('https://example.invalid/viewer/?unrelated=test#share=p&preview=1');
    const root = {URL, URLSearchParams, document, location, DesiSync};
    vm.createContext(root);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../app-i18n.js'), 'utf8'), root);
    vm.runInContext(source, root);
    const live = root.ShareLive;
    let revision = 2;
    const api = {getSharedRevision: async token => {
        assert.equal(token, 'recipient-token');
        return revision;
    }};
    const project = Object.freeze({__share: true, __shareRevision: 2});
    const app = {project, shareMode: {slug: 'p', token: 'recipient-token'}};
    const start = () => live.project(app, api, () => false);
    app.offline = true; start();
    app.offline = false; app._previewMode = true; start();
    app._previewMode = false; app.project = {__share: true}; start();
    assert.equal(watches.length, 0);
    app.project = project;
    start();
    const watch = watches.at(-1);
    for (const state of [null, -1, 1, 2, '3', NaN]) {
        revision = state;
        await watch.refresh();
    }
    assert.equal(body.children.length, 0);
    revision = 3;
    await watch.refresh();
    assert.equal(app.project, project);
    assert.equal(watch.stopped, true);
    const link = body.children[0].children[1];
    assert.equal(link.href, 'https://example.invalid/viewer/#share=p');
    assert.equal(link.target, '_blank');
    assert.equal(link.textContent, '最新版を新しいタブで開く');
    root.AppI18n.setLocale('en');
    assert.equal(link.textContent, 'Open the latest version in a new tab');
    assert.match(link.rel, /noopener/);
    start();
    const stale = watches.at(-1).refresh();
    app.project = {};
    await stale;
    assert.equal(body.children.length, 1, 'Ignore late results after switching views');
    app.project = project;
    api.getSharedRevision = async () => { throw {code:'28000'}; };
    start();
    await watches.at(-1).refresh();
    assert.ok(watches.at(-1).stopped, 'An expired session stops checks');

    location.hash = 'folder=F%26G';
    const host = new Node(); host.scrollTop = 45;
    const payload = {name:'group', index_doc:{children:[]}};
    let next = payload, renders = 0;
    const renderDoc = (value, target) => {
        assert.notEqual(target, host);
        if (value.name === 'broken') throw Error('mount error');
        renders++;
    };
    live.folder({host, payload, renderDoc, load:async () => next, api});
    const folder = watches.at(-1);
    await folder.refresh();
    next = {}; await folder.refresh();
    next = {...payload, name:'broken'};
    await assert.rejects(folder.refresh(), /mount error/);
    assert.equal(host.isConnected, true);
    assert.equal(renders, 0);
    next = {...payload, name:'new'};
    await folder.refresh();
    assert.equal(host.successor.scrollTop, 45);
    assert.equal(renders, 1);
    await folder.refresh();
    assert.equal(renders, 1, 'Unchanged folders do not redraw');
    next = {...payload, name:'changed again'};
    const inFlight = folder.refresh();
    host.successor.events.change();
    await inFlight;
    assert.equal(host.successor.isConnected, true);
    assert.equal(renders, 1, 'Preserve user interaction even during the request');
    assert.equal(body.children.at(-1).children[1].href, 'https://example.invalid/viewer/#folder=F%26G');
    assert.ok(folder.stopped);
    console.log('Recipient revision notices and protected folder refresh passed');
}
main().catch(error => {console.error(error); process.exitCode = 1;});
