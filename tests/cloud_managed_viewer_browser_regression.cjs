'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright'),{createStagingApp}=require('../tools/staging-app.cjs');
const baseUrl='https://vpxctpsepiiztljgacgo.supabase.co',live=process.env.CLOUD_MANAGED_VIEWER_LIVE==='1';
if(live&&process.env.CLOUD_STAGING_CONFIRM!=='vpxctpsepiiztljgacgo')throw Error('Explicit isolated staging confirmation required');
const config=live?JSON.parse(fs.readFileSync(process.env.CLOUD_STAGING_CONFIG,'utf8')):{baseUrl,anonKey:'synthetic-public',masterPassword:'synthetic-ui-password'};
if(config.baseUrl!==baseUrl||!config.masterPassword)throw Error('Invalid staging config');
async function main(){
 const app=createStagingApp(config),origin=await app.listen(0);let browser;
 const projects=new Map(),assets=new Map(),receipts=new Map(),unexpected=[],errors=[];let loseSave=false,saves=0,projectId;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  await context.addInitScript(()=>{localStorage.setItem('desi:ui:lang','en');const open=IDBFactory.prototype.open;window.openedDatabases=[];IDBFactory.prototype.open=function(name,...rest){openedDatabases.push(name);if(name==='desi-projects')throw Error('ordinary project DB must not be opened');return open.call(this,name,...rest);};});
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===origin||url.origin===baseUrl||['blob:','data:'].includes(url.protocol))return route.continue();unexpected.push(url.origin+url.pathname);return route.abort();});
  await context.route(baseUrl+'/**',async route=>{
   const request=route.request(),url=new URL(request.url()),rpc=url.pathname.split('/').pop();
   const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
   if(!['create_cloud_project_v1','get_cloud_project_v1','list_cloud_projects_v1','request_cloud_read_session_v1','request_cloud_asset_session_v1','save_cloud_project_v1','recover_cloud_save_receipt_v1','read','write'].includes(rpc)){unexpected.push(rpc);return route.abort();}
   if(live){
    const headers={...request.headers()};delete headers.host;delete headers['content-length'];
    const response=await fetch(url,{method:request.method(),headers,body:request.postDataBuffer()||undefined,redirect:'error'});
    const body=Buffer.from(await response.arrayBuffer()),out=Object.fromEntries(response.headers);delete out['content-encoding'];delete out['content-length'];delete out['transfer-encoding'];
    if(rpc==='save_cloud_project_v1'&&response.ok){saves++;if(loseSave){loseSave=false;await route.abort('failed');return;}}
    await route.fulfill({status:response.status,headers:out,body});return;
   }
   if(url.pathname.includes('/functions/v1/')){
    const key=request.headers()['x-cloud-path'];if(rpc==='write'){if(assets.has(key))return json({},409);assets.set(key,request.postDataBuffer());return json({ok:true});}
    assert.ok(assets.has(key),'requested original exists');return route.fulfill({status:200,body:assets.get(key),contentType:'application/octet-stream'});
   }
   const a=JSON.parse(request.postData());if(a._master_pw!==config.masterPassword)return json({code:'28000'},401);
   const p=projects.get(a._id),requestId=a._request_id,stamp=new Date().toISOString();
   if(rpc==='create_cloud_project_v1'){if(p)return json({code:'PT409'},409);const next={protocol:1,id:a._id,display_name:a._display_name,revision:0,document:{},asset_paths:[],updated_at:stamp};projects.set(a._id,next);return json(next);}
   if(rpc==='get_cloud_project_v1')return p?json(p):json({code:'P0002'},404);
   if(rpc==='list_cloud_projects_v1')return json([...projects.values()]);
   if(rpc==='request_cloud_read_session_v1')return json({protocol:1,bucket:'cloud-originals-v1',project_id:a._id,revision:p.revision,token:'a'.repeat(64),expires_at:new Date(Date.now()+600000).toISOString()});
   if(rpc==='request_cloud_asset_session_v1')return json({protocol:1,bucket:'cloud-originals-v1',object_prefix:a._id+'/'+requestId+'/',token:'b'.repeat(64),expires_at:new Date(Date.now()+600000).toISOString()});
   if(rpc==='save_cloud_project_v1'){
    if(p.revision!==a._expected_revision)return json({code:'PT409'},409);saves++;
    const receipt={protocol:1,id:a._id,request_id:requestId,revision:p.revision+1,updated_at:stamp};receipts.set(requestId,receipt);
    projects.set(a._id,{...p,revision:receipt.revision,display_name:a._display_name,document:a._document,asset_paths:a._asset_paths,updated_at:stamp});
    if(loseSave){loseSave=false;await route.abort('failed');return;}return json(receipt);
   }
   if(rpc==='recover_cloud_save_receipt_v1')return json({protocol:1,id:a._id,request_id:requestId,exists:receipts.has(requestId),receipt:receipts.get(requestId)||null});
   throw Error('Unexpected RPC '+rpc);
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')console.error('viewer console:',m.text());});
  const workbenchIdle=async p=>{await p.waitForFunction(()=>!document.getElementById('status').textContent.includes('確認しています'),null,{timeout:300000});};
  const click=async(p,id)=>{await p.click(id);await workbenchIdle(p);assert.match(await p.locator('#status').textContent(),/操作が完了/);};
  await page.goto(origin+'/cloud-workbench.html');await page.fill('#password',config.masterPassword);await click(page,'#create');
  projectId=await page.inputValue('#workspaces');assert.equal(saves,1);assert.equal(await page.locator('#managed-viewer').isVisible(),true);
  const url=origin+'/viewer/cloud-editor.html?workspace='+projectId;
  const openViewer=async p=>{await p.goto(url);await p.fill('#cloud-viewer-password',config.masterPassword);await p.click('#cloud-viewer-open');await p.waitForFunction(()=>typeof App!=='undefined'&&App.project&&document.getElementById('cloud-managed-bar'));await p.waitForFunction(()=>App.panels.get('s')?.imageSources.MSI_A);};
  await openViewer(page);
  console.log('PASS managed ordinary viewer opened synthetic MSI');
  await page.evaluate(()=>{CloudManagedViewer.status('dirty');App._setSyncStatus('synced');});assert.equal(await page.locator('#cloud-draft-status').getAttribute('data-state'),'dirty','legacy sync state cannot confirm a managed save');
  const initial=await page.evaluate(()=>({project:structuredClone(App.project),sources:Object.keys(App.panels.get('s').imageSources),size:[App.panels.get('s').imageSources.MSI_A.naturalWidth,App.panels.get('s').imageSources.MSI_A.naturalHeight],dbs:openedDatabases}));
  assert.ok(initial.sources.includes('MSI_A'));assert.deepEqual(initial.size,[32,16]);assert.equal(initial.project.sections[0].msiSeries.MSI_A.rawMean,24);assert.equal(initial.project.sections[0].msiSeries.MSI_A.rawTrueMax,47);assert.ok(!initial.dbs.includes('desi-projects'));assert.equal(Object.hasOwn(initial.project,'storageRevision'),false);
  const stale=await context.newPage();stale.on('pageerror',e=>errors.push(e.message));await openViewer(stale);
  // A failed exact command must be retried before subsequent on-screen input.
  // Abort the real IndexedDB transaction, then remove only the injected fault.
  await page.evaluate(()=>{const add=IDBObjectStore.prototype.add;window.restoreDraftAdd=()=>{IDBObjectStore.prototype.add=add;};IDBObjectStore.prototype.add=function(...args){if(this.name==='draftHistory')throw new DOMException('synthetic quota','QuotaExceededError');return add.apply(this,args);};});
  await page.fill('#memo-free','First command before quota');await page.locator('#memo-free').dispatchEvent('input');await page.click('#cloud-draft-save');
  await page.waitForFunction(()=>document.getElementById('cloud-draft-status').dataset.state==='error');
  assert.equal(await page.inputValue('#memo-free'),'First command before quota');
  await page.evaluate(()=>restoreDraftAdd());
  await page.fill('#memo-free','Ordinary MSI viewer managed draft note');await page.locator('#memo-free').dispatchEvent('input');
  await page.fill('#project-name-input','SYNTHETIC managed MSI viewer');await page.locator('#project-name-input').dispatchEvent('change');
  await page.click('#cloud-draft-save');await page.waitForFunction(()=>!App._saveInflight);
  assert.notEqual(await page.locator('#cloud-draft-status').getAttribute('data-state'),'error',await page.locator('#cloud-draft-status').getAttribute('title'));
  assert.equal(await page.evaluate(()=>App.project.publishEditEpoch),undefined);
  assert.equal(await page.evaluate(()=>App.project.shareInfo),undefined);
  assert.equal(saves,1,'Ordinary edits are local draft writes, not implicit cloud sends');
  const retained=await page.evaluate(async()=>{const c=await CloudWorkbench.connectExisting({config:CLOUD_WORKBENCH_CONFIG,projectId:new URLSearchParams(location.search).get('workspace')});try{return await c.baseStore.readDraft(c.workspace.projectId);}finally{c.connection.close();}});
  assert.equal(retained.project.memo.freeNote,'Ordinary MSI viewer managed draft note');
  const notes=await page.evaluate(async()=>{const c=await CloudWorkbench.connectExisting({config:CLOUD_WORKBENCH_CONFIG,projectId:new URLSearchParams(location.search).get('workspace')});try{return await new Promise((resolve,reject)=>{const req=indexedDB.open('cloud-base-dev-workbench-'+c.workspace.projectId);req.onerror=()=>reject(req.error);req.onsuccess=()=>{const db=req.result;if(!db.objectStoreNames.contains('draftHistory')){db.close();reject(Error('Missing history'));return;}const tx=db.transaction('draftHistory'),read=tx.objectStore('draftHistory').getAll();read.onsuccess=()=>resolve(read.result.map(x=>x.document?.project?.memo?.freeNote));tx.oncomplete=()=>db.close();};});}finally{c.connection.close();}});
  assert.ok(notes.includes('First command before quota'),'the original failed command was preserved in immutable history before later edits');assert.equal(retained.project.displayName,'SYNTHETIC managed MSI viewer');
  await stale.fill('#memo-free','Uncommitted stale-view text');await stale.locator('#memo-free').dispatchEvent('input');await stale.click('#cloud-draft-save');
  await stale.waitForFunction(()=>document.getElementById('cloud-draft-status').dataset.state==='error');assert.equal(await stale.inputValue('#memo-free'),'Uncommitted stale-view text');
  await stale.close();
  for(const method of ['putBlob','deleteBlob','deleteProject','recordPublishReceipt'])assert.equal(await page.evaluate(async method=>{try{await ProjectStorage[method]({id:'forbidden'});return 'allowed';}catch(e){return e.code||e.message;}},method),'CLOUD_VIEWER_UNSUPPORTED');
  assert.equal(await page.locator('#btn-publish-share').isVisible(),false);assert.equal(await page.locator('#btn-add-parquet').isVisible(),false);
  assert.equal(await page.evaluate(async()=>{try{await _publishCore(App.project,{},'irrelevant');return 'allowed';}catch(e){return e.message;}}),'CLOUD_VIEWER_LEGACY_DISABLED');
  await openViewer(page);assert.equal(await page.inputValue('#memo-free'),'Ordinary MSI viewer managed draft note');
  assert.equal(await page.inputValue('#project-name-input'),'SYNTHETIC managed MSI viewer');
  // Hand off to the existing validated workflow, on the same staging origin.
  await page.click('#cloud-save-screen');await page.waitForURL(origin+'/cloud-workbench.html');await page.fill('#password',config.masterPassword);await click(page,'#reload');await page.selectOption('#workspaces',projectId);await click(page,'#open');
  assert.equal(await page.inputValue('#memo'),'Ordinary MSI viewer managed draft note');await click(page,'#save');assert.equal(saves,2);assert.equal(await page.locator('#next').isEnabled(),true);
  await click(page,'#next');await openViewer(page);assert.equal(await page.inputValue('#memo-free'),'Ordinary MSI viewer managed draft note');
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log(JSON.stringify({result:'passed',mode:live?'real-staging':'synthetic-transport',projectId,saves,checks:['actual normal MSI rendering','ordinary memo/name edits to managed draft','quota exact-command retry before newer edits','two-tab stale input retained','reload','original/legacy write denial','same-origin cloud save and next cycle','no ordinary project DB']},null,2));
 }finally{if(browser)await browser.close();await new Promise(r=>app.server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
