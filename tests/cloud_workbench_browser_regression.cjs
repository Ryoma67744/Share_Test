'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright'),{createWorkbench}=require('../tools/cloud-workbench.cjs');
const baseUrl='https://vpxctpsepiiztljgacgo.supabase.co',live=process.env.CLOUD_WORKBENCH_LIVE==='1';
if(live&&process.env.CLOUD_STAGING_CONFIRM!=='vpxctpsepiiztljgacgo')throw Error('Explicit isolated staging confirmation required');
const config=live?JSON.parse(fs.readFileSync(process.env.CLOUD_STAGING_CONFIG,'utf8')):{baseUrl,anonKey:'synthetic-public',masterPassword:'synthetic-ui-password'};
if(config.baseUrl!==baseUrl||!config.masterPassword)throw Error('Invalid staging config');
async function main(){
 const app=createWorkbench(config),origin=await app.listen(0);let browser;
 const projects=new Map(),assets=new Map(),receipts=new Map();let loseSave=false,saves=0,projectId;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  const context=await browser.newContext();
  await context.route(baseUrl+'/**',async route=>{
   const request=route.request(),url=new URL(request.url()),rpc=url.pathname.split('/').pop();
   const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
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
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);
  const idle=async p=>{await p.waitForFunction(()=>!document.getElementById('status').textContent.includes('確認しています'),null,{timeout:300000});};
  const success=async p=>{await idle(p);assert.match(await p.locator('#status').textContent(),/操作が完了/);};
  const click=async(p,selector,okay=true)=>{await p.click(selector);if(okay)await success(p);else await idle(p);};
  await page.fill('#password',config.masterPassword);await click(page,'#create');projectId=await page.inputValue('#workspaces');assert.equal(saves,1);
  const stale=await context.newPage();await stale.goto(origin);await stale.fill('#password',config.masterPassword);await click(stale,'#reload');await click(stale,'#open');
  await page.fill('#name','SYNTHETIC UI edit');await page.fill('#memo','Annotation retained across restart');await click(page,'#local');assert.equal(saves,1);
  await stale.fill('#memo','Unsaved stale tab annotation');await click(stale,'#local',false);assert.match(await stale.locator('#status').textContent(),/確定できません/);assert.equal(await stale.inputValue('#memo'),'Unsaved stale tab annotation');await stale.close();
  await page.reload();assert.equal(await page.inputValue('#password'),'');await page.fill('#password',config.masterPassword);await click(page,'#reload');await click(page,'#open');assert.equal(await page.inputValue('#memo'),'Annotation retained across restart');
  loseSave=true;await click(page,'#save',false);assert.match(await page.locator('#status').textContent(),/確定できません/);assert.equal(saves,2);assert.equal(await page.inputValue('#memo'),'Annotation retained across restart');
  await click(page,'#open');assert.equal(await page.locator('#local').isDisabled(),true);await click(page,'#recover');assert.equal(saves,2);assert.equal(await page.locator('#next').isEnabled(),true);
  console.log('PASS workbench initial/create/edit/reload/lost-response/recovery');
  await click(page,'#next');await page.fill('#memo','Second managed cycle');await click(page,'#save');assert.equal(saves,3);assert.equal(await page.locator('#next').isEnabled(),true);
  const other=await context.newPage();await other.goto(origin);await other.fill('#password',config.masterPassword);await click(other,'#reload');await click(other,'#open');assert.match(await other.locator('#science').textContent(),/Second managed cycle/);await click(other,'#recover');assert.equal(saves,3);
  const stored=await page.evaluate(async()=>{const all=[];for(const info of await indexedDB.databases()){if(!info.name.startsWith('cloud-'))continue;const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(info.name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});for(const name of db.objectStoreNames){const t=db.transaction(name),rows=await new Promise((resolve,reject)=>{const r=t.objectStore(name).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});all.push(rows);}db.close();}return JSON.stringify(all);});assert.ok(!stored.includes(config.masterPassword));
  await page.click('#disconnect');assert.equal(await page.inputValue('#password'),'');assert.equal(await page.locator('#editor').isVisible(),false);
  const independent=await browser.newContext(),fresh=await independent.newPage();await fresh.goto(origin);await fresh.fill('#password',config.masterPassword);await click(fresh,'#reload');assert.equal(await fresh.locator('#workspaces option').count(),0);await independent.close();
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({result:'passed',mode:live?'real-staging':'synthetic-transport',projectId,saves,checks:['initial save and frozen origin','draft restart','lost response no resend','two update cycles','second tab historical recovery','credential exclusion','no independent-PC write admission']},null,2));
 }finally{if(browser)await browser.close();await new Promise(r=>app.server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
