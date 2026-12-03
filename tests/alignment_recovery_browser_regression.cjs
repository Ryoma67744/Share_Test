'use strict';
// Real viewer, DOM events, and IndexedDB. Cloud boundaries are synthetic and
// every request outside the isolated localhost origin is blocked.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const {renderOfflineConfig}=require('../offline/config.cjs');
const {fixture:recoveryFixture}=require('./alignment_recovery_regression.cjs');
const root=path.resolve(__dirname,'..');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=','base64');
async function main(){
 let online=false;const originalReads=[];
 const server=http.createServer(async(req,res)=>{try{
  const pathname=decodeURIComponent(new URL(req.url,'http://fixture').pathname);
  if(pathname==='/runtime-config.js'){
   res.setHeader('Content-Type','text/javascript');res.end(online?'window.DESI_BUILD_CONFIG='+JSON.stringify({mode:'online',cloud:{url:'http://'+req.headers.host,anonKey:'synthetic-only'}})+';':renderOfflineConfig());return;
  }
  if(pathname.startsWith('/synthetic-original/')){originalReads.push(pathname);res.setHeader('Content-Type','image/png');res.end(png);return;}
  const file=path.resolve(root,'.'+pathname+(pathname.endsWith('/')?'index.html':''));
  if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
  res.setHeader('Content-Type',({'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html; charset=utf-8','.css':'text/css'})[path.extname(file)]||'application/octet-stream');
  res.end(await fs.readFile(file));
 }catch{res.writeHead(404);res.end();}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  const context=await browser.newContext({viewport:{width:1920,height:1080}}),page=await context.newPage(),errors=[],external=[],dialogs=[];
  await context.route('**/*',route=>{
   if(route.request().url().startsWith(origin+'/')||/^(blob|data):/.test(route.request().url()))return route.continue();
   external.push(route.request().url());return route.abort();
  });
  page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',dialog=>{dialogs.push(dialog.message());return dialog.type()==='prompt'?dialog.dismiss():dialog.accept();});
  await page.goto(origin+'/viewer/?project=synthetic-alignment-seed');
  await page.waitForFunction(()=>typeof App!=='undefined'&&App.offline);
  const seed=await page.evaluate(async()=>{
   const id=await App.createNewProject('Synthetic alignment seed');
   sessionStorage.setItem('desi:masterUnlocked',JSON.stringify({expiresAt:Date.now()+3600000}));return id;
  });
  online=true;await page.goto(origin+'/viewer/?project='+encodeURIComponent(seed));
  await page.waitForFunction(()=>typeof App!=='undefined'&&!App.offline&&App.project);
  await page.evaluate(async encoded=>{
   const realSchedule=App._scheduleAutoPublish;
   App._scheduleAutoPublish=()=>{};App._refreshMasterCollabRois=async()=>{};App._startMasterCollabPoll=()=>{};
   window.alignmentFixture={realSchedule,cloudWrites:0};
   for(const name of ['requestPublishSessionV2','publishProjectDocV2','upsertShareAlignment','deleteShareAlignment'])
    SupabaseClient[name]=async()=>{alignmentFixture.cloudWrites++;throw new Error('Unexpected cloud write during alignment inspection');};
   Object.assign(SupabaseClient,{listShareOverlays:async()=>[],listShareAlignments:async()=>[],listShareImages:async()=>[]});
   const blobId='synthetic-alignment-image';
   await ProjectStorage.putBlob({id:blobId,blob:new Blob([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],{type:'image/png'}),mime:'image/png'});
   App.project.sections=[{id:'synthetic-master-section',ordinal:1,displayName:'Synthetic Se(-)',
    meta:{alignment:{HE_Stain:{byGroup:{'synthetic-group':{scope:'group',groupId:'synthetic-group',T_he_to_msi:[[1,0,3],[0,1,4],[0,0,1]]}}}},
     world_coords:{T_he_to_msi:[[1,0,3],[0,1,4],[0,0,1]],msi_um_per_px:{x:40,y:40}},alignmentSourceMode:'__all__'},
    images:{HE_Stain:{blobId,mime:'image/png',filename:'synthetic.png'},
     IF_Stain:{blobId,mime:'image/png',filename:'synthetic.png',__shareImage:'imported-shared-image'}},msiSeries:{},msiFiles:{}}];
   App.alignChoice='master';App.queueSave(60000);await App.rebuildSectionPanels();await App._flushSave();Toolbar.refreshAlignChoice();
  },png.toString('base64'));
  assert.equal(await page.locator('#tb-align-choice-group').isVisible(),false,'master view hides the share-only selector despite toolbar group styles');
  assert.equal(await page.locator('#tb-align-choice').isDisabled(),true);
  const master=await page.evaluate(async()=>{
   const section=App.project.sections[0],before={alignment:captureSectionAlignment(section),images:structuredClone(section.images)};
   const selector=document.getElementById('tb-align-choice');selector.value='shared';selector.dispatchEvent(new Event('change',{bubbles:true}));
   const choiceAfterEvent=App.alignChoice;
   App.alignChoice='shared';applyAlignChoiceToSections();const synced=await syncShareImageLayers();App.alignChoice='master';Toolbar.refreshAlignChoice();
   return {before,after:{alignment:captureSectionAlignment(section),images:structuredClone(section.images)},choiceAfterEvent,synced,
    stored:await ProjectStorage.getProject(App.project.id),blob:!!await ProjectStorage.getBlob('synthetic-alignment-image'),writes:alignmentFixture.cloudWrites};
  });
  assert.deepEqual(master.after,master.before,'synthetic change events and direct calls preserve local/master registrations and image entries');
  assert.equal(master.choiceAfterEvent,'master');assert.equal(master.synced,false);assert.equal(master.blob,true);assert.equal(master.writes,0);
  assert.deepEqual(master.stored.sections[0].meta.alignment,master.before.alignment.alignment);
  assert.deepEqual(master.stored.sections[0].images,master.before.images);
  // Missing hydration state must not mean "erase", while an explicitly empty
  // master payload is a legitimate restoration to an unaligned image.
  const shared=await page.evaluate(async()=>{
   const section=App.project.sections[0];delete section.images.IF_Stain.__shareImage;
   const original=captureSectionAlignment(section),copy=value=>structuredClone(value);
   const empty={id:'synthetic-empty-master',ordinal:2,displayName:'Empty master',meta:{...copy(section.meta),__alignMaster:{}},images:{},msiSeries:{},msiFiles:{}};
   const restored={id:'synthetic-captured-master',ordinal:3,displayName:'Captured master',meta:{...copy(section.meta),__alignMaster:copy(original)},images:{},msiSeries:{},msiFiles:{}};
   restored.meta.world_coords.T_he_to_msi=[[1,0,90],[0,1,90],[0,0,1]];
   App.project.sections.push(empty,restored);App.project.__share=true;App.shareMode={slug:'synthetic-shared',token:'synthetic-read',role:'viewer'};
   document.body.classList.add('share-mode');App.alignChoice='master';Toolbar.refreshAlignChoice();
   applyAlignChoiceToSections({quiet:true});await syncShareImageLayers();
   const masterResults={missing:captureSectionAlignment(section),empty:captureSectionAlignment(empty),restored:captureSectionAlignment(restored)};
   const payload=copy(original);payload.world_coords.T_he_to_msi=[[1,0,7],[0,1,8],[0,0,1]];
   _shareAlignBySection.set(section.id,{payload,version:1});App.alignChoice='shared';applyAlignChoiceToSections({quiet:true});await syncShareImageLayers();
   return {original,payload,masterResults,shared:captureSectionAlignment(section),writes:alignmentFixture.cloudWrites};
  });
  assert.equal(await page.locator('#tb-align-choice-group').isVisible(),true);assert.equal(await page.locator('#tb-align-choice').isEnabled(),true);
  assert.deepEqual(shared.masterResults.missing,shared.original,'missing master snapshot preserves the current registration');
  assert.deepEqual(shared.masterResults.restored,shared.original,'captured master snapshot is restored normally');
  assert.deepEqual(shared.masterResults.empty.alignment,{});assert.deepEqual(shared.masterResults.empty.world_coords,{});
  assert.deepEqual(shared.shared,shared.payload,'a saved shared registration still applies');assert.equal(shared.writes,0);
  await page.evaluate(()=>{
   App.shareMode=null;delete App.project.__share;App.project.sections=App.project.sections.slice(0,1);
   document.body.classList.remove('share-mode','share-admin');App.alignChoice='master';_shareAlignBySection.clear();Toolbar.refreshAlignChoice();
  });
  assert.equal(await page.locator('#tb-align-choice-group').isVisible(),false);assert.equal(await page.locator('#tb-align-choice').isDisabled(),true);
  // Start from the four-section damaged local copy and the two-section public
  // document. The old rejected commit remains immutable throughout recovery.
  await page.evaluate(async({fixture,encoded})=>{
   await App.createNewProject('Synthetic four-section recovery');
   const project=App.project,id=project.id,storageRevision=project.storageRevision;
   Object.assign(project,fixture.project,{id,storageRevision});
   project.memo={...project.memo,freeNote:'Protected local memo and later Retake edits'};
   project.shareInfo.isPublic=true;
   project.shareInfo.url=location.origin+'/viewer/index.html#share=fixture';
   const f=window.recoveryFixture={doc:fixture.doc,id,revision:9,sessions:[],requests:[],uploads:[],states:[],reads:0,done:true,error:null};
   f.doc.meta.project_meta={memo:{freeNote:'Earlier public memo'}};
   sessionStorage.setItem('desi:masterPw',JSON.stringify({pw:'synthetic-only',expiresAt:Date.now()+3600000}));
   const pngBytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
   const workbook=XLSX.utils.book_new();
   XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([[0,0,5],[40,0,10],[80,0,15],[0,40,20],[40,40,25],[80,40,30]]),'Sheet1');
   const xlsxBytes=XLSX.write(workbook,{type:'array',bookType:'xlsx'}),blobIds=[];
   for(const section of project.sections){
    const image=section.images.HE_Stain;image.mime='image/png';image.filename='original.png';
    await ProjectStorage.putBlob({id:image.blobId,blob:new Blob([pngBytes],{type:image.mime}),mime:image.mime,filename:image.filename});
    project.shareInfo.blobPaths[image.blobId]={path:image.storagePath,mime:image.mime,size:pngBytes.length};blobIds.push(image.blobId);
    const entry=section.msiSeries.MSI_A,mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    await ProjectStorage.putBlob({id:entry.blobId,blob:new Blob([xlsxBytes],{type:mime}),mime,filename:'source.xlsx'});
    project.shareInfo.blobPaths[entry.blobId]={path:'fixture/publish-v2/'+entry.blobId,mime,size:xlsxBytes.byteLength};blobIds.push(entry.blobId);
   }
   for(const section of f.doc.sections){section.storage_paths.images.HE_Stain.mime='image/png';section.storage_paths.images.HE_Stain.filename='original.png';}
   delete project.sections[0].images.HE_Stain;
   Object.assign(SupabaseClient,{
    configured:()=>true,
    alignmentContractCapabilities:async()=>({version:2,renderContract:'msi-shared-display-v1',protectDowngrade:true}),
    spatialGroupCapabilities:async()=>({version:1,roiGeometry:'msi-group-v1',alignmentScope:'group',protectDowngrade:true}),
    unlockProjectMaster:async(slug,pw)=>{
     if(slug!=='fixture'||pw!=='synthetic-only')throw new Error('Unexpected synthetic master credentials');
     return {token:'synthetic-recovery-read',role:'viewer'};
    },
    fetchProjectDoc:async token=>{
     if(token!=='synthetic-recovery-read')throw new Error('Unexpected synthetic read token');
     f.reads++;return {...structuredClone(f.doc),publish_revision:f.revision};
    },
    listRois:async()=>[],headObject:async()=>true,
    publicUrl:(_bucket,path)=>location.origin+'/synthetic-original/'+path,
    getPublishStateV2:async(_pw,slug,id)=>{f.states.push({slug,id});return {protocol:2,exists:true,server_revision:f.revision,receipt:null};},
    requestPublishSessionV2:async(pw,job)=>{
     if(pw!=='synthetic-only'||job.slug!=='fixture'||job.create||job.baseServerRevision!==f.revision)
      throw Object.assign(new Error('publish_conflict'),{code:'PT409'});
     f.sessions.push(structuredClone(job));return {protocol:2,token:'synthetic-recovery-write',object_prefix:job.slug+'/publish-v2/'+job.jobId+'/'};
    },
    uploadBlob:async(_bucket,path,_blob,_mime,token)=>{
     if(token!=='synthetic-recovery-write')throw new Error('Unexpected synthetic write token');f.uploads.push(path);
    },
    publishProjectDocV2:async args=>{
     f.requests.push(structuredClone(args));
     if(args._request_id==='synthetic-rejected-job')throw new Error('The rejected snapshot must never be resent');
     if(args._expected_revision!==f.revision)throw Object.assign(new Error('publish_conflict'),{code:'PT409'});
     if(PublishSafety.missingPublishedAlignmentSections(f.doc,args._sections).length)
      throw Object.assign(new Error('spatial_alignment_downgrade'),{code:'0A000'});
     f.revision++;return {ok:true,protocol:2,slug:args._slug,request_id:args._request_id,server_revision:f.revision,committed_at:new Date().toISOString()};
    },
   });
   App.queueSave(60000);await App.rebuildSectionPanels();await App.whenForegroundIdle();await App._flushSave();
   project.shareInfo.pendingPublish={projectId:id,sourceSlug:'fixture',previousSlug:'fixture',slug:'fixture',jobId:'synthetic-rejected-job',
    create:false,baseServerRevision:9,publishedEditEpoch:project.publishEditEpoch,sourceStorageRevision:project.storageRevision,
    settings:{slug:'fixture',isPublic:true},uploadedPaths:[],blobPaths:structuredClone(project.shareInfo.blobPaths),
    commitArgs:{_slug:'fixture',_request_id:'synthetic-rejected-job',_expected_revision:9,_create_only:false,
     _sections:structuredClone(project.sections)},lastFailure:{kind:'server-validation-rejected',reason:'spatial_alignment_downgrade',code:'0A000',stage:'commit'}};
   await ProjectStorage.pinBlobs('synthetic-rejected-job',blobIds,{projectId:id});
   App.queueSave(60000);await App._flushSave();App.refreshShareInfoButton();
   f.pending=structuredClone(project.shareInfo.pendingPublish);
   const refresh=App.refreshFromShare.bind(App);
   App.refreshFromShare=async options=>{f.done=false;f.error=null;try{return await refresh(options);}catch(error){f.error=String(error.stack||error);throw error;}finally{f.done=true;}};
   f.snapshot=async()=>({project:await ProjectStorage.getProject(id),ids:(await ProjectStorage.listProjects()).map(p=>p.id),
    writes:f.requests.length,sessions:f.sessions.length,uploads:f.uploads.length,state:App._syncState,
    paused:_publishContext(App.project).paused,timer:_publishContext(App.project).timer,error:f.error});
  },{fixture:recoveryFixture(),encoded:png.toString('base64')});
  async function review(){await page.locator('#btn-publish-changes').click();await page.locator('[data-alignment-review]').waitFor({state:'visible'});}
  async function reviewDone(){await page.waitForFunction(()=>recoveryFixture.done);const result=await page.evaluate(()=>recoveryFixture.snapshot());assert.equal(result.error,null);return result;}
  const beforeStale=await page.evaluate(()=>recoveryFixture.snapshot());
  await review();assert.equal(await page.locator('[data-alignment-repair]').isEnabled(),true);
  const reviewRows=await page.locator('[data-alignment-review] tbody tr').allTextContents();
  assert.equal(reviewRows.length,2);assert.ok(reviewRows.every(row=>row.includes('HE_Stain')&&row.includes('欠落')));
  // A real edit while the review is open invalidates its exact local epoch.
  await page.evaluate(async()=>{App.project.memo.freeNote+=' / edit while reviewing';App.queueSave(60000);await App._flushSave();});
  await page.locator('[data-alignment-repair]').click();
  const stale=await reviewDone();assert.deepEqual(stale.ids.sort(),beforeStale.ids.sort());assert.equal(stale.writes,0);assert.equal(stale.sessions,0);
  assert.ok(stale.project.memo.freeNote.endsWith('/ edit while reviewing'));
  assert.deepEqual(stale.project.shareInfo.pendingPublish,beforeStale.project.shareInfo.pendingPublish);
  assert.equal(Object.keys(stale.project.sections[0].meta.alignment).length,0);

  const before=await page.evaluate(()=>recoveryFixture.snapshot());
  await review();await page.locator('[data-alignment-repair]').click();
  const repaired=await reviewDone();
  assert.equal(repaired.project.id,before.project.id);assert.equal(repaired.project.sections.length,4);
  assert.equal(repaired.project.publishEditEpoch,before.project.publishEditEpoch+1);
  assert.equal(repaired.project.shareInfo.serverRevision,9);
  assert.deepEqual(repaired.project.shareInfo.pendingPublish,before.project.shareInfo.pendingPublish,'repair preserves the immutable rejected commit and job ID');
  assert.deepEqual(repaired.project.rois,before.project.rois);assert.deepEqual(repaired.project.memo,before.project.memo);
  assert.equal(repaired.writes,0);assert.equal(repaired.sessions,0);assert.equal(repaired.uploads,0);
  assert.equal(repaired.state,'alignment-repaired');assert.equal(repaired.paused,true);assert.equal(repaired.timer,0);
  assert.equal(originalReads.length,1,'only the missing HE original is downloaded before the atomic local repair');
  const afterRepair=await page.evaluate(async()=>{
   await App.whenForegroundIdle();await App._flushSave();
   const f=recoveryFixture,project=await ProjectStorage.getProject(f.id),comparison=_alignmentRecoveryReview(project,f.doc);
   const backups=(await ProjectStorage.listProjects()).filter(p=>p.id!==f.id&&p.displayName.includes('位置合わせ復旧前'));
   return {project,plan:{current:comparison.plan.currentMissing.length,pending:comparison.plan.pendingMissing.length,blocked:comparison.plan.blocked},
    backup:await ProjectStorage.getProject(backups[0]?.id)};
  });
  assert.deepEqual(afterRepair.plan,{current:0,pending:2,blocked:[]});
  assert.deepEqual(afterRepair.backup.sections,before.project.sections);assert.deepEqual(afterRepair.backup.memo,before.project.memo);
  assert.equal(afterRepair.backup.shareInfo,undefined);
  for(let i=0;i<2;i++){
   assert.deepEqual(afterRepair.project.sections[i].meta.alignment,recoveryFixture().doc.sections[i].meta.alignment);
   assert.equal(afterRepair.project.sections[i].images.HE_Stain.alignmentImageReference,recoveryFixture().doc.sections[i].storage_paths.images.HE_Stain.alignmentImageReference);
  }
  for(let i=2;i<4;i++){
   assert.deepEqual(afterRepair.project.sections[i].meta.alignment,before.project.sections[i].meta.alignment);
   assert.deepEqual(afterRepair.project.sections[i].images,before.project.sections[i].images);
  }
  const guarded=await page.evaluate(async()=>{
   App._scheduleAutoPublish=alignmentFixture.realSchedule;
   App._scheduleAutoPublish();await App.autoPublishProject();
   await App.openProject(App.project.id);await App.whenForegroundIdle();await App._flushSave();
   App._scheduleAutoPublish();await App.autoPublishProject();return recoveryFixture.snapshot();
  });
  assert.equal(guarded.project.publishEditEpoch,repaired.project.publishEditEpoch,'reopening and derived saves do not advance the user-edit epoch');
  assert.equal(guarded.writes,0);assert.equal(guarded.sessions,0);assert.equal(guarded.state,'alignment-repaired');assert.equal(guarded.timer,0);
  assert.deepEqual(guarded.project.shareInfo.pendingPublish,before.project.shareInfo.pendingPublish);

  // The explicit current-content action compares again and requires a fresh
  // manual publish confirmation. It must not reuse the rejected request ID.
  await review();assert.equal(await page.locator('[data-alignment-repair]').count(),0);
  await page.locator('[data-alignment-publish]').click();
  await page.locator('[data-publish-overwrite]').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-publish-overwrite]').isEnabled(),true);
  await page.locator('[data-publish-overwrite]').click();
  await page.locator('#modal-host input[name="slug"]').waitFor({state:'visible'});
  assert.equal(await page.locator('#modal-host input[name="slug"]').inputValue(),'fixture');
  await page.locator('#modal-host [data-modal-ok]').click();
  await page.locator('#modal-host [data-share-url]').waitFor({state:'visible'});
  await page.locator('#modal-host [data-modal-cancel]').click();
  const published=await reviewDone(),request=await page.evaluate(()=>recoveryFixture.requests[0]);
  assert.equal(published.writes,1);assert.equal(published.sessions,1);assert.equal(request._expected_revision,9);
  assert.notEqual(request._request_id,'synthetic-rejected-job');assert.equal(request._sections.length,4);
  assert.equal(published.project.shareInfo.serverRevision,10);assert.equal(published.project.shareInfo.pendingPublish,undefined);
  assert.equal(published.project.shareInfo.alignmentRepairReview,undefined);assert.equal(published.project.__publishPending,undefined);
  assert.equal(published.paused,false);assert.equal(published.state,'synced');
  assert.equal(request._meta.memo.freeNote,before.project.memo.freeNote);
  // JSON publication represents both signed zero values as 0. Compare the
  // transport contract while the local assertions above retain exact records.
  for(let i=0;i<2;i++)assert.deepEqual(request._sections[i].meta.alignment,JSON.parse(JSON.stringify(recoveryFixture().doc.sections[i].meta.alignment)));
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Alignment recovery browser regression: PASS (master controls, shared snapshots, stale review, local backup and image recovery, paused retry, fresh manual publication)');
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
