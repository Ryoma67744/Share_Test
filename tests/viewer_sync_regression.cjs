'use strict';
// Real viewer timers, Broadcast listener and storage transaction; no network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Store = require('../project-store-safety.js');
const memoryIdb = require('./helpers/memory-idb.cjs');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('viewer/index.html');
const methods = ['queueSave','_doSave','_flushSave','_scheduleAutoPublish','autoPublishProject',
    '_cloudEditBlocked','_canAutoPull','_startCloudRevisionPoll','_stopCloudRevisionPoll','refreshFromShare'];
const source = methods.map(name => {
    const start = html.search(new RegExp('^    (?:async )?' + name + '\\(', 'm'));
    const end = html.indexOf('\n    },', start);
    assert.ok(start > 0 && end > start, name);
    return html.slice(start, end + 7);
}).join('\n');
const publishHelpers = html.slice(html.indexOf('function _publishContext('), html.indexOf('function _adoptPublishPatch('));
const flush = () => new Promise(resolve => setImmediate(resolve));
async function until(done) {
    for (let i = 0; i < 500; ++i) { if (done()) return; await flush(); }
    assert.fail('Asynchronous fixture did not settle');
}
function hold() {
    let release;
    const wait = new Promise(resolve => { release = resolve; });
    return {release, wait};
}

async function fixture(shared = true) {
    let now = 0, serial = 0;
    const timers = new Map(), events = new EventTarget(), mem = memoryIdb();
    const store = Store.create({transaction: mem.transaction, locks:null, uid:k=>k+(++serial),
        indexRowFor:p => ({id:p.id, storageRevision:p.storageRevision})});
    const project = {id:'here', displayName:'Before', sections:[{id:'old'}], rois:[], meta:{}};
    if (shared) project.shareInfo = {slug:'remote', serverRevision:1, isPublic:true};
    await store.putProject(project, {createOnly:true});
    const state = {version:1, reads:0, imports:0, publishes:[], pw:'fixture', channels:[], errors:[]};
    const document = Object.assign(new EventTarget(), {visibilityState:'visible', activeElement:{},
        querySelector:()=>state.modal, getElementById:()=>null});
    const api = {
        rpc: () => ({abortSignal:()=>({data:'desi-sync:11111111-1111-4111-8111-111111111111'})}),
        channel() {
            const ch = {
                on(type, filter, cb) { this.hint = cb; this.event = filter.event; return this; },
                subscribe(cb) { this.status = cb; return this; }
            };
            state.channels.push(ch);
            return ch;
        },
        removeChannel(ch) { ch.removed = true; }
    };
    const ctx = vm.createContext({
        AbortController, document, console:{warn:(...args)=>state.errors.push(args)},
        DESI_BUILD_CONFIG:{liveSync:true}, ProjectStorage:store, PublishSafety:require('../viewer/publish-safety.js'),
        addEventListener:events.addEventListener.bind(events), removeEventListener:events.removeEventListener.bind(events),
        setTimeout(fn,ms) {timers.set(++serial, {fn, at:now+ms});return serial;}, clearTimeout:id=>timers.delete(id),
        SupabaseClient:{
            _rawClient:()=>api, configured:()=>true,
            async getPublishStateV2() {
                state.reads++;
                const version = state.version;
                if (state.delayedRead) await state.delayedRead.wait;
                return {exists:true, server_revision:version};
            },
            unlockProjectMaster:async()=>({token:'fixture'}),
            fetchProjectDoc:async()=>({slug:'remote',publish_revision:state.version,sections:[{id:'new'}]})
        },
        _readCachedMasterPw:()=>state.pw,
        _publishCore:async (p,meta,pw,options)=>{
            if(state.preflight)await state.preflight.wait;
            options.assertBeforeStart?.();
            state.publishes.push({at:now,epoch:p.publishEditEpoch});
        },
        RoiMediaApp:{hasPending:()=>state.media}, SharePreview:{isOpen:()=>state.preview},
        showToast() {}, project,
        async download(slug, doc) {
            state.imports++;
            if (state.delayedDownload) await state.delayedDownload.wait;
            return {id:'from-server',displayName:'After',sections:doc.sections,shareInfo:{slug,serverRevision:doc.publish_revision}};
        }
    });
    ctx.window = ctx;
    for (const file of ['viewer/share-refresh.js','cloud-sync.js']) vm.runInContext(read(file),ctx);
    vm.runInContext(`Math.random=()=>0; const _publishContexts=new Map();
        ${publishHelpers}
        var App={project,_saveRevision:0,_savedRevision:0,_syncState:'synced',
            _setSyncStatus(s){this._syncState=s;}, _showSaveError(){this._syncState='error';},
            refreshShareInfoButton(){}, async openProject(){this._stopCloudRevisionPoll();},
            _buildLocalProjectFromDoc:download,
            ${source}
        };`, ctx);
    async function advance(ms) {
        const end = now + ms;
        await flush();
        for (;;) {
            const next = [...timers].sort((a,b)=>a[1].at-b[1].at)[0];
            if (!next || next[1].at>end) break;
            timers.delete(next[0]); now = next[1].at;
            next[1].fn(); await flush();
        }
        now = end;
    }
    return {app:ctx.App, advance, state, mem, store, document, events};
}

async function publication() {
    const {app,advance,state,mem} = await fixture();
    app.queueSave(0); await app._flushSave();
    await advance(850);
    app.queueSave();
    await advance(399);
    assert.equal(state.publishes.length, 0, 'older timer cannot send an edit awaiting local save');
    await advance(1); await until(()=>!app._saveInflight);
    assert.equal(mem.stores.projects.get('here').publishEditEpoch, 2);
    await advance(999); assert.equal(state.publishes.length, 0);
    await advance(1);
    assert.deepEqual(state.publishes,[{at:2250,epoch:2}]);
    const queued = await fixture();
    queued.state.preflight=hold();
    queued.app.queueSave(0); await queued.app._flushSave(); await queued.advance(1000);
    queued.app.queueSave(); queued.state.preflight.release(); await queued.advance(0);
    assert.equal(queued.state.publishes.length,0,'an edit during capability checks cancels the scheduled snapshot');
    await queued.advance(400); await until(()=>!queued.app._saveInflight);
    await queued.advance(1000);
    assert.deepEqual(queued.state.publishes,[{at:2400,epoch:2}]);
    const failed = await fixture();
    failed.app.queueSave(0); await failed.app._flushSave();
    failed.mem.failNextCommit = true;
    failed.app.queueSave(0); assert.equal(await failed.app._flushSave(), false);
    await failed.advance(3000);
    assert.equal(failed.state.publishes.length, 0);
    const changed = await fixture();
    changed.app.queueSave(0); await changed.app._flushSave();
    changed.app.project.shareInfo.slug = 'different';
    await changed.advance(1000);
    assert.equal(changed.state.publishes.length,0,'a stale timer has no authority to publish to a different target');
    const local = await fixture(false);
    local.app.queueSave(0); await local.app._flushSave(); local.app._startCloudRevisionPoll();
    await local.advance(60000);
    assert.equal(local.app._syncState,'local-only');
    assert.equal(local.state.channels.length + local.state.publishes.length + local.state.reads,0);
}

async function notifications() {
    const {app,state,advance,mem} = await fixture();
    app._startCloudRevisionPoll(); await advance(999);
    assert.equal(state.reads,0);
    await advance(1); assert.equal(state.reads,1);
    await advance(15000); assert.equal(state.reads,2,'polling survives missing broadcasts');
    const ch=state.channels[0]; assert.equal(ch.event,'catalog');
    state.delayedRead = hold();
    ch.hint({server_revision:99}); ch.hint({});
    await advance(150); assert.equal(state.reads,3);
    state.version=2;
    ch.hint({}); await advance(150);
    assert.equal(state.reads,3,'no concurrent requests');
    state.delayedRead.release(); await advance(99);
    assert.equal(state.imports,0,'never trust the notification payload');
    await advance(1); assert.equal(state.reads,4,'recheck when a newer event coincides with an older read');
    await until(()=>!app._shareRefreshOperation);
    assert.equal(state.imports,1);
    assert.equal(mem.stores.projects.get('here').shareInfo.serverRevision,2);
    assert.equal(mem.stores.projects.size,2);
    const copy=[...mem.stores.projects.values()].find(p=>p.id!=='here');
    assert.equal(copy.sections[0].id,'old'); assert.equal(copy.shareInfo,undefined);
    assert.equal(ch.removed,true);
    ch.hint({}); await advance(30000);
    assert.equal(state.reads,4,'late messages after close are ignored');
    assert.deepEqual(state.errors,[]);
}

async function protection() {
    const {app,state,document,advance,mem}=await fixture();
    const p=app.project;
    for (const [obj,key,value] of [[p,'__publishPending',true],[p,'pendingPublish',{}],
        [p.shareInfo,'pendingPublish',{}],[p.shareInfo,'alignmentRepairReview',{}],
        [p.shareInfo,'integrationReview',{}],[p.shareInfo,'serverRevision',null],
        [app,'_publishDirty',true],[app,'saveTimer',1],[app,'_saveInflight',{}],
        [app,'drawing',{mode:'roi'}],[state,'modal',{}],[state,'media',true],[state,'preview',true]]) {
        const old=obj[key]; obj[key]=value;
        assert.equal(app._canAutoPull(p),false,key); obj[key]=old;
    }
    document.visibilityState='hidden';
    app._startCloudRevisionPoll(); await advance(16000);
    assert.equal(state.reads,0); assert.equal(state.channels.length,0);
    document.visibilityState='visible'; document.activeElement={tagName:'INPUT'};
    document.dispatchEvent(new Event('visibilitychange')); await advance(150);
    assert.equal(state.reads,0);
    document.activeElement={}; await advance(2000);
    assert.equal(state.reads,1,'retry when input focus ends');
    state.version=2;
    state.delayedDownload=hold(); state.channels[0].hint({});
    await advance(150); await until(()=>state.imports===1);
    state.media=true; state.delayedDownload.release();
    await until(()=>!app._shareRefreshOperation);
    assert.equal(mem.stores.projects.size,1); assert.equal(mem.stores.projects.get('here').displayName,'Before');
    assert.equal(mem.stores.blob_pins.size,0,'interrupted import releases its lease');
    assert.equal(app._syncState,'cloud-unknown');
    assert.equal(state.publishes.length,0); assert.deepEqual(state.errors,[]);
    app._stopCloudRevisionPoll();
}

async function staleImport() {
    const {app,state,store,advance,mem}=await fixture();
    state.delayedDownload=hold(); state.version=2;
    app._startCloudRevisionPoll(); await advance(1000);
    await until(()=>state.imports===1);
    await store.patchProject('here', p=>{p.displayName='Unsynced other tab';p.__publishPending=true;});
    state.delayedDownload.release();
    await until(()=>!app._cloudRevisionPoll?.busy);
    assert.equal(mem.stores.projects.size,1);
    assert.equal(mem.stores.projects.get('here').displayName,'Unsynced other tab');
    assert.equal(mem.stores.projects.get('here').__publishPending,true);
    assert.equal(mem.stores.blob_pins.size,0);
    assert.equal(state.errors[0]?.[1]?.code,'LOCAL_PROJECT_CONFLICT');
    app._stopCloudRevisionPoll();
}

(async()=>{await notifications();await protection();await publication();await staleImport();
    console.log('Viewer synchronization regression: PASS');
})().catch(error=>{console.error(error);process.exitCode=1;});
