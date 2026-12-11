'use strict';
// Explicit staging-only UI validation, using existing synthetic fixtures. No
// create/upload/save or research data. Not discovered by ordinary CI tests.
const assert=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
const {createPreview}=require('../tools/cloud-preview.cjs');
const ref='vpxctpsepiiztljgacgo';
if(process.env.CLOUD_STAGING_CONFIRM!==ref)throw Error('Explicit staging confirmation required');
const config=JSON.parse(fs.readFileSync(process.env.CLOUD_STAGING_CONFIG,'utf8')),projectId=process.env.CLOUD_STAGING_PROJECT_ID;
if(config.baseUrl!==`https://${ref}.supabase.co`||!config.masterPassword||!/^[0-9a-f-]{36}$/.test(projectId||''))throw Error('Staging configuration and synthetic project required');
async function main(){
 const preview=createPreview(config),origin=await preview.listen(),report={projectRef:ref,projectId,startedAt:new Date().toISOString(),checks:[]};let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  const observed=[];
  for(let device=0;device<2;device++){
   const context=await browser.newContext();
   await context.route(config.baseUrl+'/**',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(!['/rest/v1/rpc/list_cloud_projects_v1','/rest/v1/rpc/get_cloud_project_v1','/rest/v1/rpc/request_cloud_read_session_v1','/functions/v1/cloud-originals-v1/read'].includes(url.pathname)||req.method()!=='POST')throw Error('Write/non-read route refused');
    const headers={...req.headers()};delete headers.host;delete headers['content-length'];
    const response=await fetch(url,{method:'POST',headers,body:req.postDataBuffer(),redirect:'error'}),body=Buffer.from(await response.arrayBuffer());
    if(url.pathname.endsWith('/list_cloud_projects_v1')&&response.ok){const rows=JSON.parse(body);if(!rows.some(x=>x.id===projectId&&x.display_name.startsWith('SYNTHETIC PR295 ')))throw Error('Only an existing synthetic staging project may be opened');}
    const out=Object.fromEntries(response.headers);delete out['content-length'];delete out['content-encoding'];delete out['transfer-encoding'];
    await route.fulfill({status:response.status,headers:out,body});
   });
   const page=await context.newPage();await page.goto(origin);
   await page.fill('#password',config.masterPassword);await page.click('#list');
   await page.waitForFunction(()=>document.getElementById('status').textContent.includes('プロジェクトを選ぶ'));
   await page.locator('#projects button').filter({hasText:projectId}).click();
   await page.waitForFunction(()=>document.getElementById('status').textContent.includes('検証が完了'),null,{timeout:60000});
   const result=await page.evaluate(()=>({name:document.getElementById('project-name').textContent,summary:document.getElementById('summary').textContent,project:JSON.parse(document.getElementById('document').textContent)}));
   delete result.project.id;for(const section of result.project.sections||[])for(const value of Object.values(section.images||{}))if(value?.blobId)value.blobId='detached-original';
   observed.push(result);
   await page.click('#disconnect');assert.equal(await page.inputValue('#password'),'');assert.equal(await page.locator('#result').isVisible(),false);
   await context.close();
  }
  assert.deepEqual(observed[0],observed[1]);report.checks.push('two independent browser contexts use actual list/open UI','remote document/original bytes/scientific round-trip verified before rendering','identical scientific display without originating PC journals or authority','no write routes, no local adoption','disconnect clears displayed data and password');report.result='passed';report.completedAt=new Date().toISOString();
  if(process.env.CLOUD_STAGING_REPORT)fs.writeFileSync(process.env.CLOUD_STAGING_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
 }finally{if(browser)await browser.close();await new Promise(r=>preview.server.close(r));}
}
main().catch(e=>{console.error(e.code||e.name,'Staging UI validation failed');process.exitCode=1;});
