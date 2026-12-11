'use strict';
// Opt-in live test. Never part of CI discovery; only the reviewed, data-free
// PR295 branch is allowed. Credentials are read from a private external file.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {randomUUID}=require('node:crypto'),{chromium}=require('playwright');
const stagingRef='vpxctpsepiiztljgacgo',root=path.resolve(__dirname,'..');
if(process.env.CLOUD_STAGING_CONFIRM!==stagingRef)throw Error('Explicit isolated staging confirmation required');
const config=JSON.parse(fs.readFileSync(process.env.CLOUD_STAGING_CONFIG,'utf8'));
if(config.baseUrl!==`https://${stagingRef}.supabase.co`||!config.anonKey||!config.masterPassword)throw Error('Invalid isolated staging config');
const names=['project-store-safety.js',...['project-archive','msi-ratio-model','cloud-migration-preview','cloud-integrity','cloud-document','cloud-scientific-restore','cloud-save-preflight','cloud-pending-journal','cloud-pending-recovery','cloud-authority','cloud-pending-resolution','cloud-latest-candidate','cloud-base-store','cloud-update-provenance','cloud-update-journal','cloud-update-binding','cloud-update-workflow','cloud-private-client','cloud-initial-save'].map(n=>'viewer/'+n+'.js')];
const sources=new Map(names.map(n=>['/'+n,fs.readFileSync(path.join(root,n))]));
const html='<!doctype html><meta charset="utf-8"><title>Isolated live cloud validation</title>'+names.map(n=>'<script src="/'+n+'"></script>').join('');
const server=http.createServer((req,res)=>{if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end(html);}else if(sources.has(req.url)){res.setHeader('Content-Type','application/javascript');res.end(sources.get(req.url));}else{res.statusCode=404;res.end();}});
async function main(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 const report={projectRef:stagingRef,startedAt:new Date().toISOString(),checks:[],requests:[]};
 try{
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
  const context=await browser.newContext();
  // The executor's proxy transports actual HTTPS requests. No synthetic server
  // responses or privileged/service-role keys are used. Bodies stay unchanged.
  await context.route(config.baseUrl+'/**',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin!==config.baseUrl)throw Error('Unexpected live destination');
   const headers={...request.headers()};delete headers.host;delete headers['content-length'];
   try{
    const response=await fetch(url,{method:request.method(),headers,body:request.postDataBuffer()||undefined,redirect:'error'});
    const out=Object.fromEntries(response.headers);delete out['content-encoding'];delete out['content-length'];delete out['transfer-encoding'];
    await route.fulfill({status:response.status,headers:out,body:Buffer.from(await response.arrayBuffer())});
   }catch(error){await route.abort('failed');throw Error('Staging transport failed: '+(error.code||error.name));}
  });
  const page=await context.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
  const runId=randomUUID();
  await page.evaluate(({config,runId})=>{
   const connection=ProjectStoreSafety.createDatabaseConnection({name:'live-staging-projects-'+runId,version:ProjectStoreSafety.VERSION,writerProtocol:ProjectStoreSafety.WRITER_PROTOCOL});
   const transaction=async(names,mode)=>(await connection.open()).transaction(names,mode);
   window.dev=ProjectStoreSafety.create({transaction,uid:p=>p+'_'+crypto.randomUUID(),indexRowFor:p=>({id:p.id,displayName:p.displayName,storageRevision:p.storageRevision}),enableCloudAdoptionDevelopment:true,enableCloudWriteFenceDevelopment:true,enableCloudAuthorityDevelopment:true});
   window.journal=CloudPendingJournal.create({dbName:'live-staging-initial-'+runId,enableCloudInitialSaveDevelopment:true,enableCloudResolutionDevelopment:true});
   window.baseStore=CloudBaseStore.create({dbName:'cloud-base-dev-live-'+runId,enableDevelopment:true});
   window.updateJournal=CloudUpdateJournal.create({dbName:'cloud-update-dev-live-'+runId,enableDevelopment:true});
   window.pw=config.masterPassword;
   window.client=CloudPrivateClient.create({baseUrl:config.baseUrl,anonKey:config.anonKey,fetch:window.fetch.bind(window),rpc:async(name,args,{signal}={})=>{
    const response=await fetch(config.baseUrl+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:config.anonKey,Authorization:'Bearer '+config.anonKey,'Content-Type':'application/json'},body:JSON.stringify(args),signal,redirect:'error'});
    const result=await response.json();if(!response.ok)throw Object.assign(Error(result.message||'RPC failed'),{code:result.code,status:response.status});return result;
   }});
   window.common={enableDevelopment:true,storage:dev,initialJournal:journal,journal,baseStore,updateJournal,client,masterPassword:pw};
  },{config,runId});
  const initial=await page.evaluate(async()=>{
   let denied=false;try{await client.listProjects('deliberately-wrong');}catch(e){denied=e.code==='28000';}if(!denied)throw Error('Wrong password accepted');
   window.projectId=crypto.randomUUID();window.localId='live-synthetic-'+projectId;
   const blobId=localId+'-original';await dev.putBlob({id:blobId,filename:'synthetic-original.bin',blob:new Blob(['synthetic isolated live original'])});
   const project=await dev.putProject({id:localId,displayName:'SYNTHETIC PR295 '+projectId,sections:[{id:'s',images:{HE:{blobId}},meta:{pixelSizeUm:25}}],rois:[]},{createOnly:true});
   await client.createProject(pw,projectId,project.displayName);
   const realUpload=client.upload;
   client.upload=async(...args)=>{
    const result=await realUpload(...args);
    let duplicateDenied=false;
    try{const duplicate=args.slice();duplicate[4]=new Blob(['synthetic overwrite must never replace the original']);await realUpload(...duplicate);}
    catch(e){duplicateDenied=['CLOUD_UPLOAD_HTTP_409','CLOUD_UPLOAD_HTTP_502'].includes(e.code);}
    if(!duplicateDenied)throw Error('Existing original was not protected against overwrite');
    client.upload=realUpload;return result;
   };
   const args={...common,projectId,localId,expectedStorageRevision:project.storageRevision,requestId:crypto.randomUUID()};
   const initial=await CloudInitialSave.submitInitial(args);
   await CloudPendingRecovery.recordPendingBaseline(args);await CloudPendingRecovery.recordVerifiedWriteFence(args);await CloudAuthority.adoptVerifiedAuthority(args);await CloudPendingResolution.resolveVerifiedPending(args);
   window.initialHistory=await journal.read(projectId);window.baseline=await dev.readCloudAuthority(localId);
   const snapshotId=crypto.randomUUID(),selectionId=crypto.randomUUID();await baseStore.capture({...common,projectId,snapshotId});
   const selected=await baseStore.select({...common,projectId,snapshotId,selectionId,expectedSelection:null});
   window.ownerId=crypto.randomUUID();await baseStore.beginDraft({...common,projectId,ownerId,draftId:crypto.randomUUID(),commandId:crypto.randomUUID(),expectedSelection:selected.selection});
   return {projectId,requestId:initial.requestId,revision:initial.revision,originalPath:initialHistory.input.assetPaths[0]};
  });
  report.projectId=initial.projectId;report.requests.push({requestId:initial.requestId,revision:1});report.checks.push('initial upload/save/read/hash/authority resolution');console.log('PASS initial live upload, verification and authority');
  let completed;
  for(let cycle=0;cycle<2;cycle++){
   const prepared=await page.evaluate(async cycle=>{
    if(cycle)await CloudUpdateBinding.beginNextWorkingCopy({...common,expectedProvenance:window.previousProof,snapshotId:crypto.randomUUID(),selectionId:crypto.randomUUID(),draftId:crypto.randomUUID(),ownerId,commandId:crypto.randomUUID()});
    const current=await baseStore.readDraft(projectId),document=structuredClone(current.draft.document);document.project.displayName+=' update '+cycle;
    const edited=await baseStore.updateDraft({projectId,ownerId,commandId:crypto.randomUUID(),expectedDraft:current.draft,document});
    const requestId=crypto.randomUUID();await baseStore.reserveDraftSave({...common,projectId,ownerId,requestId,expectedDraft:edited.draft});
    window.proof=await CloudUpdateProvenance.prepare({enableDevelopment:true,baseStore,projectId,initialHistory});
    return {requestId};
   },cycle);
   const sent=await page.evaluate(async cycle=>{
    const args={...common,expectedProvenance:proof,attemptId:crypto.randomUUID()};
    if(cycle===0){
     const real=client.saveProject;client.saveProject=async(...args)=>{await real(...args);throw Error('synthetic lost live response');};
     let lost=false;try{await CloudUpdateBinding.sendReserved(args);}catch(e){lost=e.message==='synthetic lost live response';}finally{client.saveProject=real;}
     if(!lost)throw Error('Lost-response fixture did not commit');
     let refused=false;try{await CloudUpdateBinding.sendReserved(args);}catch(e){refused=e.code==='CLOUD_BINDING_ATTEMPT_REQUIRES_RECOVERY';}if(!refused)throw Error('Ambiguous send was retried');
     return CloudUpdateBinding.recoverReservedReceipt(args);
    }
    return CloudUpdateWorkflow.runReservedUpdate({...args,mode:'send'});
   },cycle);
   assert.ok(sent.row.receiptEvidence);report.requests.push({requestId:prepared.requestId,revision:sent.row.receiptEvidence.receipt.revision});
   completed=await page.evaluate(async()=>{
    const args={...common,expectedProvenance:proof};
    const workflow=await CloudUpdateWorkflow.runReservedUpdate({...args,mode:'recover'});
    if(workflow.state!=='completed-reserved-update-workflow')throw Error('Workflow did not complete');
    window.previousProof=proof;
    const result=await CloudUpdateBinding.recoverCompletedRequest(args);
    if(JSON.stringify(await dev.readCloudAuthority(localId))!==JSON.stringify(baseline)||JSON.stringify(await journal.read(projectId))!==JSON.stringify(initialHistory))throw Error('Frozen initial history changed');
    return {state:result.state,revision:result.history.adoption.selection.observedRevision};
   });
   assert.equal(completed.state,'recovered-completed-update-history');console.log('PASS live update cycle '+(cycle+1)+' at revision '+completed.revision);
  }
  report.checks.push('integrated explicit send and same-request recovery workflow','immutable duplicate upload refusal followed by exact original hash verification','two update cycles with original-path reuse','send response loss and receipt-only recovery','adoption/claim/reservation closure','frozen origin history and baseline');
  const negative=await page.evaluate(async({config,originalPath})=>{
   const headers={apikey:config.anonKey,Authorization:'Bearer '+config.anonKey};
   const direct=await fetch(config.baseUrl+'/rest/v1/cloud_projects_v1?select=id',{headers});
   const missingToken=await fetch(config.baseUrl+'/storage/v1/object/authenticated/cloud-originals-v1/'+originalPath,{headers});
   const read=await client.readSession(pw,projectId,3);
   // Warm the exact gateway route repeatedly, then remove/change its capability.
   for(let i=0;i<2;i++)if(await (await client.download(projectId,read,originalPath)).text()!=='synthetic isolated live original')throw Error('Gateway original changed');
   const gatewayHeaders={...headers,'x-cloud-project':projectId,'x-cloud-path':originalPath,'x-cloud-revision':'3','x-cloud-token':read.token};
   const gateway=async patch=>{
    const response=await fetch(config.baseUrl+'/functions/v1/cloud-originals-v1/read',{method:'POST',headers:{...gatewayHeaders,...patch}});
    return {status:response.status,cache:response.headers.get('cache-control'),body:await response.text()};
   };
   const missing=await gateway({'x-cloud-token':''}),wrong=await gateway({'x-cloud-token':'f'.repeat(64)}),staleRead=await gateway({'x-cloud-revision':'2'}),foreign=await gateway({'x-cloud-path':crypto.randomUUID()+'/unlisted.bin'});
   const directWithToken=await fetch(config.baseUrl+'/storage/v1/object/authenticated/cloud-originals-v1/'+originalPath,{headers:{...headers,'x-cloud-token':read.token}});
   const writeHeaders={...headers,'x-cloud-project':projectId,'x-cloud-path':originalPath,'x-cloud-token':read.token,'x-cloud-bytes':'1'};
   const readCannotWrite=await fetch(config.baseUrl+'/functions/v1/cloud-originals-v1/write',{method:'POST',headers:writeHeaders,body:'x'});
   const requestId=crypto.randomUUID(),session=await client.uploadSession(pw,projectId,requestId,3),old=await client.getProject(pw,projectId);
   const payload={projectId,requestId,expectedRevision:2,session,displayName:old.display_name,document:old.document,assetPaths:old.asset_paths};
   let stale=false;try{await client.saveProject(pw,payload);}catch(e){stale=e.code==='PT409';}
   return {direct:direct.status,missingToken:missingToken.status,stale,revision:(await client.getProject(pw,projectId)).revision,missing,wrong,staleRead,foreign,directWithToken:directWithToken.status,readCannotWrite:readCannotWrite.status};
  },{config,originalPath:initial.originalPath});
  assert.ok([401,403].includes(negative.direct));assert.ok([400,401,403,404].includes(negative.missingToken),'Missing-capability Storage read must be denied; observed HTTP '+negative.missingToken);assert.equal(negative.stale,true);assert.equal(negative.revision,3);
  for(const name of ['missing','wrong','staleRead','foreign']){assert.ok([400,403].includes(negative[name].status),name+' gateway denial');assert.match(negative[name].cache,/no-store/);assert.ok(!negative[name].body.includes('synthetic isolated live original'));}
  assert.ok([400,401,403,404].includes(negative.directWithToken));assert.equal(negative.readCannotWrite,403);
  report.checks.push('warmed gateway denial for missing/wrong capability, foreign path and stale revision','direct Storage denial even with valid capability','read-only capability cannot upload');
  report.checks.push('direct table denial','private original denial without capability','stale server CAS refusal');report.completedAt=new Date().toISOString();report.result='passed';
  console.log(JSON.stringify(report,null,2));
  if(process.env.CLOUD_STAGING_REPORT)fs.writeFileSync(process.env.CLOUD_STAGING_REPORT,JSON.stringify(report,null,2)+'\n');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(error=>{console.error(error.code||error.name,error.message);process.exitCode=1;});
