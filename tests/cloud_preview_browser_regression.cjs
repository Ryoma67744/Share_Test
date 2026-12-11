'use strict';
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const {createPreview}=require('../tools/cloud-preview.cjs');
const integrity=require('../viewer/cloud-integrity.js'),doc=require('../viewer/cloud-document.js');
const baseUrl='https://vpxctpsepiiztljgacgo.supabase.co',id='11111111-1111-4111-8111-111111111111',other='33333333-3333-4333-8333-333333333333';
async function fixture(projectId,name){
 const source={id:'fixture-local',displayName:name,storageRevision:1,sections:[{id:'s',images:{HE:{blobId:'he'}},meta:{pixelSizeUm:25}}],rois:[],memo:{freeNote:'synthetic science retained'}};
 const blob=new Blob(['synthetic original']),references=[{label:'s/images/HE',blobId:'he'}];
 const manifest=await integrity.buildManifest({projectId,requestId:'22222222-2222-4222-8222-222222222222',references,readBlob:async()=>({id:'he',blob})});
 const serialized=doc.serialize({project:source,manifest,projectId,expectedStorageRevision:1,referenceBindings:references});
 return {protocol:1,id:projectId,revision:1,display_name:name,document:serialized.document,asset_paths:serialized.assetPaths,updated_at:'2026-12-11T00:00:00Z'};
}
async function main(){
 const remote=await fixture(id,'<img src=x onerror=alert(1)> synthetic'),second=await fixture(other,'Second synthetic');
 const preview=createPreview({baseUrl,anonKey:'synthetic-public',masterPassword:'server-must-not-serve'}),origin=await preview.listen();let browser;
 let mode='',reads=0,held=null,requests=[];
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  const context=await browser.newContext(),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   window.persistedWrites=0;
   const forbidden=()=>{window.persistedWrites++;throw Error('Unexpected local persistence');};
   IDBFactory.prototype.open=forbidden;IDBFactory.prototype.deleteDatabase=forbidden;
   Storage.prototype.setItem=forbidden;Storage.prototype.removeItem=forbidden;Storage.prototype.clear=forbidden;
  });
  await context.route(baseUrl+'/**',async route=>{
   const req=route.request(),url=new URL(req.url());requests.push({url:url.pathname,method:req.method()});
   const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
   if(url.pathname==='/functions/v1/cloud-originals-v1/read'){
    if(mode==='hold'){held=route;return;}
    if(mode==='offline'){await route.abort('internetdisconnected');return;}
    await route.fulfill({status:200,body:mode==='corrupt'?'xxxxxxxxxxxxxxxxxx':'synthetic original',contentType:'application/octet-stream'});return;
   }
   const args=JSON.parse(req.postData());
   if(args._master_pw!=='fixture-password')return json({message:'server-must-not-serve token-private'},401);
   if(url.pathname.endsWith('/list_cloud_projects_v1'))return json(mode==='invalid-list'?[{id:'not-uuid'}]:[remote,second,{id:'44444444-4444-4444-8444-444444444444',display_name:'Unfinished',revision:0}].map(x=>({id:x.id,display_name:x.display_name,revision:x.revision,updated_at:x.updated_at})));
   if(url.pathname.endsWith('/get_cloud_project_v1')){reads++;const value=structuredClone(args._id===other?second:remote);if(mode==='changed'&&reads%2===0)value.revision++;return json(value);}
   if(url.pathname.endsWith('/request_cloud_read_session_v1'))return json({protocol:1,bucket:'cloud-originals-v1',project_id:args._id,revision:1,token:'a'.repeat(64),expires_at:new Date(Date.now()+600000).toISOString()});
   throw Error('Forbidden remote operation '+url.pathname);
  });
  const waitHeld=async()=>{const until=Date.now()+5000;while(!held&&Date.now()<until)await new Promise(r=>setTimeout(r,10));assert.ok(held,'Read route must be reached');};
  const status=text=>page.waitForFunction(t=>document.getElementById('status').textContent.includes(t),text);
  const connect=async()=>{await page.fill('#password','fixture-password');await page.click('#list');await status('プロジェクトを選ぶ');};
  const open=async()=>{await page.locator('#projects button').first().click();};
  await page.goto(origin);await connect();assert.equal(await page.locator('#projects button').count(),3);assert.equal(await page.locator('#projects button').nth(2).isDisabled(),true);
  assert.equal(await page.locator('#projects img').count(),0);
  await open();await status('検証が完了');assert.equal(await page.locator('#result').isVisible(),true);assert.match(await page.locator('#document').textContent(),/synthetic science retained/);assert.equal(await page.locator('#result img').count(),0);
  assert.match(await page.locator('#summary').textContent(),/18/);assert.equal(reads,2);
  for(const bad of ['corrupt','changed','offline']){mode=bad;reads=0;await open();await status('取得・検証できません');assert.equal(await page.locator('#result').isVisible(),false);assert.equal(await page.locator('#document').textContent(),'');}
  mode='hold';await open();await page.waitForFunction(()=>!document.getElementById('cancel').disabled);
  await waitHeld();await page.click('#cancel');await status('中止');
  const late=held;held=null;await late.fulfill({status:200,body:'synthetic original'}).catch(()=>{});assert.equal(await page.locator('#result').isVisible(),false);
  // A response from the first selection cannot replace the second selection.
  mode='hold';await open();await waitHeld();const first=held;held=null;mode='';
  await page.locator('#projects button').nth(1).click();await status('検証が完了');await first.fulfill({status:200,body:'synthetic original'}).catch(()=>{});
  assert.equal(await page.locator('#project-name').textContent(),'Second synthetic');
  await page.evaluate(()=>dispatchEvent(new Event('offline')));await status('オフライン');assert.equal(await page.locator('#result').isVisible(),false);assert.equal(await page.locator('#projects button').count(),0);
  await connect();await open();await status('検証が完了');await page.fill('#password','wrong');assert.equal(await page.locator('#result').isVisible(),false);await page.click('#list');await status('一覧を取得できません');assert.ok(!(await page.locator('body').textContent()).includes('token-private'));
  mode='invalid-list';await page.fill('#password','fixture-password');await page.click('#list');await status('一覧を取得できません');assert.equal(await page.locator('#projects button').count(),0);
  mode='';await connect();await open();await status('検証が完了');await page.click('#disconnect');assert.equal(await page.inputValue('#password'),'');assert.equal(await page.locator('#result').isVisible(),false);
  assert.equal(await page.evaluate(()=>persistedWrites),0);assert.deepEqual(errors,[]);
  assert.ok(requests.every(x=>x.method==='POST'&&['/rest/v1/rpc/list_cloud_projects_v1','/rest/v1/rpc/get_cloud_project_v1','/rest/v1/rpc/request_cloud_read_session_v1','/functions/v1/cloud-originals-v1/read'].includes(x.url)));
  await page.reload();assert.equal(await page.inputValue('#password'),'');assert.equal(await page.locator('#projects button').count(),0);
  // A new browser context needs no originating DB or stored authority.
  const independent=await browser.newContext(),newPage=await independent.newPage();await newPage.goto(origin);assert.equal(await newPage.inputValue('#password'),'');await independent.close();
  const disabled=await page.evaluate(()=>{try{CloudPreview.readClient({enableDevelopment:true,baseUrl:'https://pxlrlhtcvwkqnlryencs.supabase.co',anonKey:'x'});return false;}catch(e){return e.code==='PREVIEW_DISABLED';}});assert.equal(disabled,true);
  const gated=await browser.newContext();
  await gated.route(origin+'/cloud-preview-config.js',route=>route.fulfill({contentType:'text/javascript',body:'globalThis.CLOUD_PREVIEW_CONFIG={enableDevelopment:false};'}));
  const gatedPage=await gated.newPage();await gatedPage.goto(origin);assert.equal(await gatedPage.locator('#list').isDisabled(),true);assert.match(await gatedPage.locator('#status').textContent(),/専用の検証環境/);await gated.close();
  console.log('Cloud preview browser: PASS (actual read client and integrity/science, UI controls, corrupt/stale/offline rejection, cancellation and selection races, no persistence/writes, safe text, no credentials after disconnect/reload)');
 }finally{if(browser)await browser.close();await new Promise(r=>preview.server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
