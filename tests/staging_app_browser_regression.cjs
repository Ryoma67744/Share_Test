'use strict';
// Existing manager/MRM/viewer on the staging-only server. Live mode writes one
// clearly synthetic MRM record; it never publishes a project or deletes data.
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {chromium}=require('playwright'),{createStagingApp}=require('../tools/staging-app.cjs');
const baseUrl='https://vpxctpsepiiztljgacgo.supabase.co',live=process.env.CLOUD_STAGING_APP_LIVE==='1';
if(live&&process.env.CLOUD_STAGING_CONFIRM!=='vpxctpsepiiztljgacgo')throw Error('Explicit isolated staging confirmation required');
const config=live?JSON.parse(fs.readFileSync(process.env.CLOUD_STAGING_CONFIG,'utf8')):{baseUrl,anonKey:'synthetic-public',masterPassword:'synthetic-ui-password'};
if(config.baseUrl!==baseUrl||!config.masterPassword)throw Error('Invalid staging config');
async function main(){
 const app=createStagingApp(config),origin=await app.listen(0);let browser;
 const calls=[],unexpected=[],failures=[],library=[],name='SYNTHETIC-STAGING-UI-'+crypto.randomUUID();
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  await context.addInitScript(()=>localStorage.setItem('desi:ui:lang','en'));
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin===origin||['data:','blob:'].includes(url.protocol))return route.continue();
   if(url.origin!==baseUrl){unexpected.push(url.origin+url.pathname);return route.abort();}
   const rpc=url.pathname.split('/').pop();calls.push(rpc);
   const allowed=['verify_master_pw','get_workspace_tree','list_projects','list_projects_v2','list_mrm_library','list_mrm_sets','upsert_compound'];
   if(!allowed.includes(rpc)){unexpected.push(rpc);return route.abort();}
   const args=JSON.parse(request.postData()||'{}');
   if(rpc==='upsert_compound')assert.equal(args._name,name,'Only this synthetic record can be written');
   if(live){
    const headers={...request.headers()};delete headers.host;delete headers['content-length'];
    const response=await fetch(url,{method:request.method(),headers,body:request.postDataBuffer()||undefined,redirect:'error'});
    const body=Buffer.from(await response.arrayBuffer()),out=Object.fromEntries(response.headers);delete out['content-encoding'];delete out['content-length'];delete out['transfer-encoding'];
    if(!response.ok)failures.push({rpc,status:response.status});
    return route.fulfill({status:response.status,headers:out,body});
   }
   let value=[];
   if(rpc==='verify_master_pw')value=Object.values(args).includes(config.masterPassword);
   if(rpc==='get_workspace_tree')value={version:1,children:[]};
   if(rpc==='upsert_compound'){const row={id:crypto.randomUUID(),name:args._name,note:args._note,tags:[],shelf:args._shelf,check_level:'unchecked',transitions:[]};library.push(row);value=row.id;}
   if(rpc==='list_mrm_library')value=library;
   return route.fulfill({contentType:'application/json',body:JSON.stringify(value)});
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.locator('#modal-host [name="pw"]').fill('synthetic-wrong-password');await page.locator('#modal-host [data-modal-ok]').click();
  await page.waitForFunction(()=>document.querySelector('#modal-host [data-err]').textContent==='Incorrect password.');
  assert.equal(await page.evaluate(()=>DESI_OFFLINE),false);
  await page.locator('#modal-host [name="pw"]').fill(config.masterPassword);await page.locator('#modal-host [data-modal-ok]').click();
  await page.waitForFunction(()=>document.querySelector('#modal-host').children.length===0&&typeof _lastListRows!=='undefined');
  assert.equal(await page.evaluate(()=>DESI_BUILD_CONFIG.cloud.url),baseUrl);
  await page.goto(origin+'/mrm.html');await page.waitForFunction(()=>typeof library!=='undefined'&&document.getElementById('btn-add-compound'));
  await page.locator('#btn-add-compound').click();await page.locator('#modal-host [name="name"]').fill(name);await page.locator('#modal-host [name="note"]').fill('Synthetic staging smoke test; no research data.');
  await page.locator('#modal-host [name="shelf"]').selectOption('archive');await page.locator('#modal-host [data-modal-ok]').click();
  await page.waitForFunction(name=>typeof library!=='undefined'&&library.some(x=>x.name===name),name);
  await page.reload();await page.waitForFunction(name=>typeof library!=='undefined'&&library.some(x=>x.name===name),name);
  assert.equal(await page.evaluate(name=>library.find(x=>x.name===name).note,name),'Synthetic staging smoke test; no research data.');
  await page.goto(origin);await page.locator('#btn-new').click();
  await page.locator('#modal-host [name="name"]').fill(name+'-local');await page.locator('#modal-host [name="experiment_date"]').fill('2026-12-11');
  await page.locator('#modal-host [name="sample_types"]').fill('SYNTHETIC');await page.locator('#modal-host [name="free_note"]').fill('Synthetic local-only compatibility');await page.locator('#modal-host [data-modal-ok]').click();
  await page.waitForFunction(name=>typeof App!=='undefined'&&App.project?.displayName===name+'-local',name);
  await page.reload();await page.waitForFunction(name=>typeof App!=='undefined'&&App.project?.displayName===name+'-local',name);
  assert.equal(await page.evaluate(()=>App.project.memo.freeNote),'Synthetic local-only compatibility');
  assert.equal(await page.evaluate(()=>!!App.project.shareInfo?.slug),false);
  assert.equal(await page.evaluate(()=>DESI_BUILD_CONFIG.cloud.url),baseUrl);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(failures,[]);
  assert.equal(calls.filter(x=>x==='upsert_compound').length,1);assert.ok(calls.includes('get_workspace_tree')&&calls.includes('list_mrm_library'));
  console.log(JSON.stringify({result:'passed',mode:live?'real-staging':'synthetic-transport',checks:['real manager password gate','ordinary catalog and MRM connection','synthetic MRM UI save/reload','local-only project UI create/viewer/reload','no production network','no cloud-edit integration claim'],syntheticName:name},null,2));
 }finally{if(browser)await browser.close();await new Promise(r=>app.server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
