'use strict';
// Two independent Chromium storage profiles. Real catalog RPC serialization and
// IndexedDB. Only the server and delivery of the Broadcast event are synthetic.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
module.exports=async function verifyProfiles(browser, origin, root) {
    const contexts=[], unexpected=[], errors=[], rows=[];
    const topic='desi-sync:aaaaaaaa-1111-4444-8888-aaaaaaaaaaaa';
    const vendor=fs.readFileSync(path.join(root,'vendor/supabase.min.js'),'utf8');
    const adapter=`
    ;(() => {
        const sdk=window.supabase;
        window.supabase={...sdk,createClient(...args) {
            const client=sdk.createClient(...args);
            client.channel=(name,options)=>{
                if (!options.config.private || name!==${JSON.stringify(topic)}) throw Error('bad channel');
                return {
                    on(kind,filter,handler) {
                        if (kind!=='broadcast' || filter.event!=='catalog') throw Error('bad listener');
                        window.testHint=handler;
                        return this;
                    },
                    subscribe(status) { status('SUBSCRIBED'); return this; }
                };
            };
            client.removeChannel=async()=>{delete window.testHint;};
            return client;
        }};
    })();`;
    async function manager() {
        const c=await browser.newContext();
        contexts.push(c);
        const page=await c.newPage();
        page.setDefaultTimeout(12000);
        page.on('pageerror',e=>errors.push(e.message));
        await c.addInitScript(()=>{
            const expiresAt=Date.now()+600000;
            sessionStorage.setItem('desi:masterUnlocked',JSON.stringify({expiresAt}));
            sessionStorage.setItem('desi:masterPw',JSON.stringify({expiresAt,pw:'fixture-only'}));
            window.ProjectNavigation={resumeMasterDestination:()=>false,shareUrl:slug=>'#share='+slug};
        });
        await c.route('**/*',async route=>{
            const req=route.request(),url=new URL(req.url());
            if(url.origin!==origin) {unexpected.push(url.origin);return route.abort();}
            if(url.pathname.endsWith('/runtime-config.js'))return route.fulfill({contentType:'text/javascript',
                body:'window.DESI_BUILD_CONFIG='+JSON.stringify({mode:'online',liveSync:true,cloud:{url:origin,anonKey:'fixture-key'}})+';'});
            if(url.pathname.endsWith('/vendor/supabase.min.js'))return route.fulfill({contentType:'text/javascript',body:vendor+adapter});
            if(!url.pathname.startsWith('/rest/v1/rpc/'))return route.continue();
            const name=url.pathname.split('/').pop();
            if(req.postDataJSON()?._master_pw!=='fixture-only')unexpected.push('missing master gate');
            const headers={};
            let result;
            if(name==='desi_sync_topic_v1')result=topic;
            else if(name==='get_workspace_tree')result={version:1,children:[]};
            else if(name==='list_projects_v2'){
                result=rows;
                if(url.searchParams.has('select'))headers['Content-Range']=rows.length?'0-0/1':'*/0';
            }else {unexpected.push(name);return route.abort();}
            return route.fulfill({contentType:'application/json',headers,body:JSON.stringify(result)});
        });
        await page.goto(origin+'/Share_Test/index.html');
        await page.waitForFunction(()=>typeof window.testHint==='function'&&Array.isArray(serverRowsCache));
        return page;
    }
    try {
        const a=await manager(),b=await manager();
        const saveDraft=async(page,id)=>page.evaluate(async key=>{
            await ProjectStorage.putProject({id:key,displayName:'Device-specific draft',sections:[],
                __publishPending:true,shareInfo:{slug:'prior-'+key,serverRevision:1}},{createOnly:true});
            await renderList();
            return ProjectStorage.getProject(key);
        },id);
        const beforeA=await saveDraft(a,'A'),beforeB=await saveDraft(b,'B');
        await b.evaluate(()=>{openModal('<input value="draft in progress"><button data-modal-cancel>Close test</button>');});
        rows.push({slug:'new-published',display_name:'Published remotely',memo:{freeNote:'verified response'}});
        await b.evaluate(()=>window.testHint({payload:{slug:'untrusted'}}));
        await b.waitForTimeout(400);
        assert.equal(await b.locator('#modal-host input').inputValue(),'draft in progress');
        assert.equal(await b.locator('[data-slug="new-published"]').count(),0);
        await b.locator('#modal-host [data-modal-cancel]').click();
        await b.evaluate(()=>window.testHint({payload:{slug:'untrusted'}}));
        await b.locator('[data-slug="new-published"]').waitFor();
        assert.match(await b.locator('[data-slug="new-published"]').textContent(),/verified response/);
        assert.equal(await b.locator('[data-slug="untrusted"],[data-local-id="A"]').count(),0);
        assert.deepEqual(await b.evaluate(()=>ProjectStorage.getProject('B')),beforeB);
        assert.deepEqual(await a.evaluate(()=>ProjectStorage.getProject('A')),beforeA);
        assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
        console.log('Independent browser profiles and protected unpublished drafts: PASS');
    } finally {for(const context of contexts)await context.close();}
};
