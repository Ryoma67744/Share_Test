'use strict';
// Real watcher, deterministic clock, synthetic auth and channel. No network.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../cloud-sync.js'), 'utf8');
const topic = 'desi-sync:120018ad-2b82-4c2a-8419-776815c0439f';
const settle = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
    let resolve;
    const promise = new Promise(done => {resolve = done;});
    return {promise, resolve};
}
function eventTarget() {
    const listeners = new Map();
    return {
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {listeners.get(type)?.delete(fn);},
        emit(type) {for (const fn of listeners.get(type) || []) fn({type});},
        size() {return [...listeners.values()].reduce((n, set) => n + set.size, 0);},
    };
}
function fixture(options = {}) {
    const timers = new Map(), document = {...eventTarget(), visibilityState: 'visible'};
    let now = 0, serial = 0;
    const state = {
        password: options.password ?? 'synthetic', credentialsRead: 0, clients: 0,
        calls: [], channels: [], removed: [], refreshes: [],
        lookup: () => ({data: topic}), apply: () => {},
    };
    const root = {
        ...eventTarget(), document, AbortController, navigator: {onLine: true},
        DESI_OFFLINE: !!options.offline, DESI_BUILD_CONFIG: {liveSync: options.enabled !== false},
        setTimeout(fn, ms) {timers.set(++serial, {fn, due: now + ms}); return serial;},
        clearTimeout(id) {timers.delete(id);},
    };
    async function advance(ms) {
        await settle();
        const end = now + ms;
        for (;;) {
            const next = [...timers].sort((a, b) => a[1].due - b[1].due)[0];
            if (!next || next[1].due > end) break;
            timers.delete(next[0]);
            now = next[1].due;
            next[1].fn();
            await settle();
        }
        now = end;
    }
    const api = {
        rpc(name, args) {
            return {abortSignal(signal) {
                state.calls.push({name, args: {...args}, signal});
                return state.lookup(signal);
            }};
        },
        channel(name, opts) {
            const ch = {
                name, opts,
                on(kind, filter, deliver) {Object.assign(this, {kind, filter, deliver}); return this;},
                subscribe(status) {this.status = status; return this;},
            };
            state.channels.push(ch);
            return ch;
        },
        removeChannel(ch) {state.removed.push(ch);},
    };
    vm.runInNewContext(source, root, {filename: 'cloud-sync.js'});
    function start(scope = 'catalog', interval) {
        return root.DesiSync.watch({
            client() {state.clients++; return api;},
            password() {state.credentialsRead++; return state.password;},
            scope, interval,
            refresh(...args) {state.refreshes.push(args); return state.apply();},
        });
    }
    return {root, document, timers, state, start, advance};
}

async function guards() {
    for (const options of [{offline: true}, {enabled: false}]) {
        const {start, advance, state, timers, root, document} = fixture(options);
        const watcher = start();
        watcher.wake(); await advance(60000); watcher.stop();
        assert.equal(state.clients + state.credentialsRead + state.refreshes.length, 0);
        assert.equal(root.size() + document.size() + timers.size, 0);
    }
    {
        const {start, advance, state, root} = fixture({password: ''});
        const watcher = start();
        root.emit('focus'); await advance(61000);
        assert.equal(state.clients + state.calls.length + state.channels.length + state.refreshes.length, 0);
        state.password = 'new session'; root.emit('focus'); await advance(200);
        assert.equal(state.channels.length, 1);
        assert.equal(state.calls[0].args._master_pw, 'new session');
        state.password = ''; state.channels[0].deliver({}); await advance(200);
        assert.equal(state.removed.length, 1);
        assert.equal(state.refreshes.length, 1, 'expiry prevents even a broadcast-triggered refresh');
        watcher.stop();
    }
    {
        const {start, advance, state, root} = fixture();
        const watcher = start('shared', 1000);
        await advance(1200);
        root.emit('pagehide'); await advance(4000);
        root.emit('pageshow'); await advance(200);
        assert.deepEqual(state.refreshes, [['timer'], ['return']]);
        assert.equal(state.clients + state.credentialsRead + state.calls.length, 0,
            'recipient checks must never access a master credential, client or channel');
        watcher.stop();
    }
}

async function credentialsRejected() {
    for (const stage of ['lookup', 'refresh']) {
        const {state, start, root, advance} = fixture();
        if (stage === 'lookup') state.lookup = () => ({error: {code: '28000'}});
        else state.apply = () => {throw Object.assign(new Error('fixture denied'), {code: '28P01'});};
        const watcher = start();
        await settle();
        watcher.wake();
        await advance(200);
        const reads = stage === 'lookup' ? 0 : 1;
        assert.equal(state.refreshes.length, reads);
        assert.equal(state.channels.length, state.removed.length, 'no active channel after denial');
        state.lookup = () => ({data: topic});
        state.apply = () => {};
        root.emit('focus');
        await advance(120000);
        assert.equal(state.refreshes.length, reads);
        assert.equal(state.calls.length, 1, 'do not loop with a rejected credential');
        state.password = 'new credential';
        watcher.wake();
        await advance(200);
        assert.equal(state.calls.length, 2);
        assert.equal(state.calls[1].args._master_pw, state.password);
        assert.equal(state.refreshes.length, reads + 1);
        watcher.stop();
    }
}

async function subscribeAndSerialize() {
    const {state, start, advance, root, document, timers} = fixture();
    const watcher = start('mrm');
    await settle();
    const ch = state.channels[0];
    assert.equal(state.calls.length, 1);
    assert.equal(state.calls[0].name, 'desi_sync_topic_v1');
    assert.deepEqual(state.calls[0].args, {_master_pw: 'synthetic'});
    assert.equal(ch.name, topic);
    assert.equal(ch.opts.config.private, true);
    assert.equal(ch.kind, 'broadcast');
    assert.deepEqual({...ch.filter}, {event: 'mrm'});
    ch.status('SUBSCRIBED');
    await advance(150);
    assert.deepEqual(state.refreshes, [['connected']], 'join reconciles missed writes');
    const gate = deferred();
    state.apply = () => gate.promise;
    const untrusted = {event: 'mrm', payload: {row: 'never use', revision: 12345}};
    ch.deliver(untrusted); await advance(100); ch.deliver(untrusted); await advance(50);
    assert.deepEqual(state.refreshes[1], ['broadcast'], 'notification only, no server-supplied content');
    for (let i = 0; i < 50; i++) {ch.deliver(untrusted); root.emit('focus');}
    await advance(60000);
    assert.equal(state.refreshes.length, 2, 'no second refresh while a read is in flight');
    gate.resolve(); await advance(200);
    assert.deepEqual(state.refreshes, [['connected'], ['broadcast'], ['queued']]);
    await advance(20200);
    assert.deepEqual(state.refreshes.at(-1), ['timer'], 'lost events are repaired by polling');
    ch.deliver(untrusted);
    watcher.stop(); watcher.stop();
    ch.status('CLOSED'); ch.deliver(untrusted); root.emit('online'); watcher.wake();
    await advance(700000);
    assert.equal(state.refreshes.length, 4);
    assert.deepEqual(state.removed, [ch]);
    assert.equal(state.calls.length, 1);
    assert.equal(root.size() + document.size() + timers.size, 0, 'stop removes all work');
}

async function lifecycle() {
    const {start, state, advance, document, root} = fixture();
    state.lookup = () => ({data:'not-a-channel'});
    const watcher = start('catalog', 0);
    await advance(4999);
    assert.equal(state.calls.length, 1);
    assert.equal(state.channels.length, 0);
    state.lookup = () => ({data: topic});
    await advance(1);
    const first = state.channels[0];
    assert.equal(first.filter.event, 'catalog');
    first.status('SUBSCRIBED'); await advance(200);
    first.status('CHANNEL_ERROR');
    await advance(4999);
    assert.equal(state.channels.length, 1);
    await advance(1);
    assert.equal(state.channels.length, 2);
    first.deliver({}); first.status('CLOSED');
    await advance(200);
    assert.equal(state.refreshes.length, 1, 'ignore old channel deliveries after reconnect');
    state.channels[1].status('SUBSCRIBED');
    document.visibilityState = 'hidden'; document.emit('visibilitychange');
    root.emit('focus'); await advance(610000);
    assert.equal(state.refreshes.length, 1, 'hide clears pending deliveries and renewal');
    assert.equal(state.calls.length, 3);
    document.visibilityState = 'visible'; document.emit('visibilitychange');
    await advance(200);
    assert.equal(state.channels.length, 3);
    root.navigator.onLine = false; root.emit('offline');
    root.emit('focus'); await advance(10000);
    assert.equal(state.refreshes.length, 2);
    root.navigator.onLine = true; root.emit('online'); await advance(200);
    assert.equal(state.channels.length, 4);
    assert.equal(state.refreshes.length, 3);
    await advance(600000);
    assert.equal(state.channels.length, 5, 'renewal rechecks credentials');
    assert.equal(state.refreshes.length, 3, 'interval 0 leaves polling to the viewer');
    watcher.stop();
    assert.deepEqual(state.removed, state.channels);
}

async function staleJoinsAndFailures() {
    {
        const {state, start, advance} = fixture();
        state.lookup = signal => new Promise((resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted')), {once:true});
        });
        const watcher = start();
        await advance(10000);
        assert.ok(state.calls[0].signal.aborted, 'bound a stalled topic RPC');
        state.lookup = () => ({data:topic});
        await advance(5000);
        assert.equal(state.channels.length, 1);
        watcher.stop();
    }
    for (const stop of [false, true]) {
        const {state, start, advance} = fixture(), gate = deferred();
        state.lookup = () => gate.promise;
        const watcher = start();
        if (stop) watcher.stop();
        else state.password = 'replaced';
        gate.resolve({data:topic}); await advance(200);
        assert.equal(state.channels.length, 0, 'discard late topic for stopped or superseded session');
        if (stop) assert.ok(state.calls[0].signal.aborted);
        watcher.stop();
    }
    {
        const {state, start, advance} = fixture();
        const watcher = start('catalog', 10000);
        state.apply = () => false;
        watcher.wake(); await advance(150);
        state.apply = () => {throw new Error('synthetic timeout');};
        await advance(2149);
        assert.equal(state.refreshes.length, 1, 'blocked edit waits before retry');
        await advance(1);
        assert.equal(state.refreshes.length, 2);
        await advance(20149);
        assert.equal(state.refreshes.length, 2, 'failed read backs off');
        state.apply = () => {};
        await advance(1);
        assert.equal(state.refreshes.length, 3);
        await advance(10150);
        assert.equal(state.refreshes.length, 4, 'normal interval resumes after success');
        watcher.stop();
    }
}

(async () => {
    await guards();
    await credentialsRejected();
    await subscribeAndSerialize();
    await lifecycle();
    await staleJoinsAndFailures();
    console.log('Private sync invalidations, guarded reads and lifecycle: PASS');
})().catch(error => {console.error(error); process.exitCode = 1;});
