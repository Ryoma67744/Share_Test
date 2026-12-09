'use strict';
const assert = require('node:assert/strict');
const Store = require('../project-store-safety.js');
const memoryIdb = require('./helpers/memory-idb.cjs');
const fs = require('node:fs'), vm = require('node:vm');
function setup(locks = null) {
 const memory=memoryIdb();let sequence=0;
 const make=()=>Store.create({transaction:memory.transaction,locks,uid:p=>p+'-'+(++sequence),indexRowFor:p=>({id:p.id,storageRevision:p.storageRevision,displayName:p.displayName})});
 return {memory,a:make(),b:make(),make};
}
const project=(id='p')=>({id,displayName:'Initial',sections:[{id:'s',msiFiles:{raw:{blobId:'original'}}}],rois:[],meta:{roiMedia:{items:[{blobId:'photo'}]}}});
function lockManager() {
 const held=new Map();
 return {held,request(name,settings,callback) {
  if(typeof settings==='function'){callback=settings;settings={};}
  if(held.has(name))return Promise.resolve(callback(null));
  const token={name};held.set(name,token);
  return Promise.resolve().then(()=>callback(token)).finally(()=>{if(held.get(name)===token)held.delete(name);});
 }};
}
async function recoveryPreferences() {
 assert.equal(Store.VERSION,7);
 const upgradeNames=new Set(['projects','blobs']);
 Store.upgrade({objectStoreNames:{contains:name=>upgradeNames.has(name)},createObjectStore(name){upgradeNames.add(name);}});
 assert.ok(upgradeNames.has('preferences'),'v4/v5 upgrade adds a separate preferences store');
 const {memory,a,b,make}=setup(lockManager());
 assert.equal(await a.getRecoveryEnabled(),true);assert.equal(memory.stores.preferences.size,0,'default ON does not alter project records');
 const p=project();await a.putProject(p,{createOnly:true});
 const active=await a.getProject(p.id,{activate:true}),stale=await b.getProject(p.id,{activate:true});
 active.displayName='Saved';await a.putProject(active);
 const ownPin=()=>[...memory.stores.blob_pins.values()].find(row=>row.project?.displayName==='Saved'||row.id==='edit:writer-1');
 assert.equal(ownPin().savedRevision,active.storageRevision);
 assert.equal(ownPin().project.storageRevision,active.storageRevision,'session snapshot uses the committed revision');
 stale.displayName='Existing recovery';await assert.rejects(()=>b.putProject(stale),e=>e.recovered===true);
 const drafts=structuredClone([...memory.stores.project_recovery]);
 const otherPin=structuredClone([...memory.stores.blob_pins.values()].find(row=>row.project?.displayName==='Existing recovery'));
 memory.failNextCommit=true;
 await assert.rejects(()=>a.setRecoveryEnabled(false),{name:'QuotaExceededError'});
 assert.equal(await b.getRecoveryEnabled(),true);assert.ok(ownPin().project,'failed settings commit restores the active snapshot too');
 assert.equal(await a.setRecoveryEnabled(false),false);
 assert.equal(await b.getRecoveryEnabled(),false);assert.equal(await make().getRecoveryEnabled(),false,'new tabs see the same setting');
 assert.equal(ownPin().project,undefined);assert.equal(ownPin().recoveryDisabled,true);
 assert.deepEqual(memory.stores.blob_pins.get(otherPin.id),otherPin,'OFF does not remove another session snapshot');
 assert.deepEqual([...memory.stores.project_recovery],drafts,'OFF does not delete old conflict drafts');
 await assert.rejects(()=>a.setRecoveryEnabled('false'),TypeError);
 stale.displayName='OFF conflict';stale.sections.push({id:'new',images:{HE:{blobId:'unsaved-original'}}});
 await assert.rejects(()=>b.putProject(stale),e=>e.code==='LOCAL_PROJECT_CONFLICT'&&e.recovered===false&&/OFF/.test(e.message));
 assert.equal((await b.getProject(p.id)).displayName,'Saved','OFF still rejects stale writes');
 assert.deepEqual([...memory.stores.project_recovery],drafts,'OFF conflict neither creates nor replaces recovery');
 assert.equal(memory.stores.blob_pins.get(otherPin.id).project,undefined);
 await a.putBlob({id:'new-off-original',blob:new Blob(['unchanged bytes'])});
 assert.ok(ownPin().blobIds.includes('new-off-original'),'snapshot-free sessions pin new originals');
 assert.equal(await b.deleteBlob('new-off-original'),false);
 memory.failNextCommit=true;
 await assert.rejects(()=>a.putBlob({id:'failed-original',blob:new Blob(['failed'])}),{name:'QuotaExceededError'});
 assert.equal(memory.stores.blobs.has('failed-original'),false);assert.ok(!ownPin().blobIds.includes('failed-original'));
 memory.failNextCommit=true;await assert.rejects(()=>a.setRecoveryEnabled(true),{name:'QuotaExceededError'});
 assert.equal(await b.getRecoveryEnabled(),false,'failed ON update does not change the global preference');
 await b.setRecoveryEnabled(true);stale.displayName='ON again';
 await assert.rejects(()=>b.putProject(stale),e=>e.recovered===true);
 assert.equal(memory.stores.project_recovery.values().next().value.project.displayName,'ON again');
 const fresh=await a.getProject(p.id,{activate:true});fresh.displayName='Saved again';await a.putProject(fresh);
 assert.ok(ownPin().project);assert.equal(ownPin().recoveryDisabled,undefined);
 assert.equal((await a.getProject(p.id)).recoveryEnabled,undefined,'preferences never become exportable project metadata');
 await a.releaseProject();await b.releaseProject();
}
async function inactiveSessionCleanup() {
 const locks=lockManager(),{memory,a,b}=setup(locks);
 const p=project();await a.putProject(p,{createOnly:true});
 for(const id of ['original','photo','unused','draft-ref','job-ref','archive-ref'])memory.stores.blobs.set(id,{id,blob:new Blob([id])});
 await a.setRecoveryEnabled(false);await a.getProject(p.id,{activate:true});
 for(const id of ['created','draft-protected','job-protected','archive-protected'])await a.putBlob({id,blob:new Blob([id])});
 const pin=[...memory.stores.blob_pins.values()].find(row=>row.kind==='editing-session');
 memory.stores.project_recovery.set('old-draft',{id:'old-draft',projectId:'old',project:{id:'old',sections:[{images:{HE:{blobId:'draft-protected'}}}]}});
 await b.pinBlobs('job',['job-protected']);await b.putArchiveJob({id:'archive',ownedBlobIds:['archive-protected']});
 await b.listRecoveries();assert.ok(memory.stores.blob_pins.has(pin.id),'a live OFF session must retain all original pins');
 locks.held.delete('desi-project-edit:'+pin.id); // Model the realm ending, not a TTL.
 await b.listRecoveries();assert.equal(memory.stores.blob_pins.has(pin.id),false);
 assert.equal(memory.stores.blobs.has('created'),false,'only inactive, unreferenced held originals are reclaimed');
 for(const id of ['original','photo','draft-protected','job-protected','archive-protected','unused'])assert.ok(memory.stores.blobs.has(id),id+' remains referenced or was never owned by this session');
 const unknown={id:'edit:unknown',kind:'editing-session',liveness:'unknown',recoveryDisabled:true,blobIds:['unknown-original']};
 memory.stores.blob_pins.set(unknown.id,unknown);memory.stores.blobs.set('unknown-original',{id:'unknown-original',blob:new Blob(['unknown'])});
 await b.listRecoveries();assert.ok(memory.stores.blob_pins.has(unknown.id));assert.ok(memory.stores.blobs.has('unknown-original'),'unknown liveness is never timed out');
 // A normal saved session has a committed revision marker; older snapshots
 // with matching revision alone do not prove that the unsaved edit is duplicate.
 await b.setRecoveryEnabled(true);const c=Store.create({transaction:memory.transaction,locks,uid:p=>p+'-third',indexRowFor:p=>({id:p.id})});
 const saved=await c.getProject(p.id,{activate:true});saved.displayName='Final';
 const oldRevision=saved.storageRevision;saved.storageRevision=999;
 await c.putProject(saved,{expectedRevision:oldRevision});
 const savedPin=memory.stores.blob_pins.get('edit:writer-third');assert.equal(savedPin.savedRevision,oldRevision+1);assert.equal(savedPin.project.storageRevision,oldRevision+1);
 locks.held.delete('desi-project-edit:'+savedPin.id);assert.ok(!(await b.listRecoveries()).some(row=>row.id===savedPin.id));
 assert.equal(memory.stores.blob_pins.has(savedPin.id),false,'normally saved snapshot is not another recovery draft');
 const legacy={...structuredClone(savedPin),id:'edit:legacy'};delete legacy.savedRevision;delete legacy.liveness;
 memory.stores.blob_pins.set(legacy.id,legacy);
 const extra={...structuredClone(savedPin),id:'edit:extra',blobIds:[...savedPin.blobIds,'unfinished']};memory.stores.blob_pins.set(extra.id,extra);
 memory.stores.blobs.set('unfinished',{id:'unfinished',blob:new Blob(['new original'])});
 const recoverable=await b.listRecoveries();assert.ok(recoverable.some(row=>row.id===legacy.id));assert.ok(recoverable.some(row=>row.id===extra.id));
 assert.ok(memory.stores.blobs.has('unfinished'),'same-revision snapshot with extra originals is retained');
 // The explicit owner release follows the same proven-inactive cleanup path.
 const d=Store.create({transaction:memory.transaction,locks,uid:p=>p+'-fourth',indexRowFor:p=>({id:p.id})});
 await d.setRecoveryEnabled(false);await d.getProject(p.id,{activate:true});await d.putBlob({id:'release-extra',blob:new Blob(['extra'])});
 await d.releaseProject();await b.listRecoveries();assert.equal(memory.stores.blobs.has('release-extra'),false);
}
async function definitivePublishRejections() {
 const {memory,a,b}=setup();
 const p=project('rejected');p.publishEditEpoch=6;p.__publishPending=true;
 p.shareInfo={slug:'brain',serverRevision:8,pendingPublish:{jobId:'original-job',slug:'brain',baseServerRevision:8,
  publishedEditEpoch:5,args:{sections:[{id:'frozen-old-intent'}]},blobPaths:{original:{path:'unchanged'}}}};
 await a.putProject(p,{createOnly:true});
 const newer=await b.getProject(p.id);newer.rois.push({id:'late-roi',vertices:[[1.25,2.5]]});newer.displayName='Newer local edit';await b.putProject(newer);
 const expected={jobId:'original-job',slug:'brain',baseServerRevision:8};
 const failure={kind:'server-validation-rejected',reason:'spatial_alignment_downgrade',code:'0A000',stage:'commit',
  adminPassword:'do not copy',message:'raw request token',details:{secret:'do not copy'}};
 const before=await a.getProject(p.id),result=await a.recordPublishRejection(p.id,expected,failure);
 assert.equal(result.applied,true);assert.equal(result.previousStorageRevision,before.storageRevision);
 const recorded=await a.getProject(p.id),normalized=structuredClone(recorded);
 const observed=normalized.shareInfo.pendingPublish.lastFailure.observedAt;
 assert.ok(Number.isFinite(Date.parse(observed)));
 assert.deepEqual(normalized.shareInfo.pendingPublish.lastFailure,{kind:'server-validation-rejected',reason:'spatial_alignment_downgrade',code:'0A000',stage:'commit',observedAt:observed});
 delete normalized.shareInfo.pendingPublish.lastFailure;normalized.storageRevision=before.storageRevision;normalized.updatedAt=before.updatedAt;
 assert.deepEqual(normalized,before,'a rejection patches only the matching durable intent, retaining late edits and epoch');
 for(const mismatch of [{jobId:'later-job'},{slug:'another-share'},{baseServerRevision:9}]) {
  assert.equal((await a.recordPublishRejection(p.id,{...expected,...mismatch},failure)).applied,false);
  assert.deepEqual(await a.getProject(p.id),recorded);
 }
 for(const invalid of [{kind:'network-uncertain'},{reason:'authentication_failed'},{code:'42501'},{stage:'upload'}]) {
  await assert.rejects(()=>a.recordPublishRejection(p.id,expected,{...failure,...invalid}),/Invalid publish rejection/);
 }
 memory.failNextCommit=true;
 await assert.rejects(()=>a.recordPublishRejection(p.id,expected,failure),{name:'QuotaExceededError'});
 assert.deepEqual(await a.getProject(p.id),recorded,'quota rollback does not manufacture a durable rejection');
 await b.patchProject(p.id,current=>{current.shareInfo.pendingPublish={...current.shareInfo.pendingPublish,jobId:'replacement-job'};});
 assert.equal((await a.recordPublishRejection(p.id,expected,failure)).applied,false,'a late response cannot label a newer job rejected');
 await a.deleteProject(p.id);
 assert.equal((await a.recordPublishRejection(p.id,expected,failure)).reason,'deleted');
}
function alignmentProject() {
 const p=project('alignment-repair');
 p.displayName='All four sections';p.publishEditEpoch=7;p.__publishPending=true;
 p.shareInfo={slug:'four-sections',serverRevision:12,adminPassword:'existing secret',pendingPublish:{jobId:'frozen-job',slug:'four-sections',baseServerRevision:12,args:{sections:[{id:'older-snapshot'}]}}};
 p.__share={slug:'four-sections'};p.pendingPublish={legacy:true};p.meta.pendingPublish={legacy:true};
 p.sections=[0,1,2,3].map(index=>({id:'section-'+index,displayName:'Section '+index,
  images:{TIC:{blobId:'legacy-derived-'+index,filename:'TIC backdrop'}},
  msiFiles:{raw:{blobId:'source-'+index}},msiSeries:{compound:{blobId:'source-'+index,sourceFileId:'raw',col_x:'X',col_y:'Y'}},
  meta:{memo:{text:'Memo '+index},spatialGroups:{version:1,groups:[{id:'group-'+index}]},
   alignment:index?{}:{HE_Stain:{editCounter:2,byGroup:{kept:{T_he_to_msi:[[1,0,2],[0,1,3],[0,0,1]]}}}},
   world_coords:{origin:[index,2],physicalPitch:40}}}));
 p.rois=[{id:'local-roi',sectionId:'section-3',vertices:[[1,2],[3,4],[5,6]],meta:{label:'Retake local ROI'}}];
 return p;
}
function alignmentCandidate(p, addImage=false) {
 const candidate=structuredClone(p),section=candidate.sections[0];
 section.meta.alignment.HE_Stain.editCounter=4;
 section.meta.alignment.HE_Stain.byGroup.restored={T_he_to_msi:[[0.00123,0.0004,8.125],[-0.0002,0.0015,-3.25],[0,0,1]],groupId:'group-0',scope:'group'};
 section.meta.alignmentHeKey='HE_Stain';section.meta.alignmentFrameVersion='msi-alignment-frame-v2';
 section.meta.world_coords.T_he_to_msi=structuredClone(section.meta.alignment.HE_Stain.byGroup.restored.T_he_to_msi);
 if(addImage)section.images.HE_Stain={blobId:'downloaded-he',alignmentImageReference:'cloud:immutable-he',filename:'HE.tif'};
 return candidate;
}
async function alignmentRepairTransactions() {
 const {memory,a,b}=setup(lockManager()),p=alignmentProject();await a.putProject(p,{createOnly:true});
 for(let i=0;i<4;i++)await a.putBlob({id:'source-'+i,blob:new Blob(['original source '+i])});
 await a.putBlob({id:'photo',blob:new Blob(['original ROI photo'])});
 // Legacy derived-image placeholders may be absent. Exact alignment recovery
 // must not replace them or block because unrelated cached bytes are missing.
 await a.setRecoveryEnabled(false);
 const original=await a.getProject(p.id,{activate:true}),candidate=alignmentCandidate(original,true);
 const lease=await a.beginBlobLease({kind:'cloud-import',projectId:p.id});
 await a.putBlob({id:'downloaded-he',blob:new Blob(['immutable HE bytes'])},{lease});
 await a.pinBlobs('other-active-job',['source-3'],{kind:'zip-export'});
 const otherPin=structuredClone(memory.stores.blob_pins.get('other-active-job'));
 const baseline={expectedRevision:original.storageRevision,expectedEditEpoch:7,expectedSlug:'four-sections',sourceRevision:12,blobLease:lease};
 const snapshot=()=>structuredClone({projects:[...memory.stores.projects],index:[...memory.stores.project_index],pins:[...memory.stores.blob_pins],recovery:[...memory.stores.project_recovery]});
 const before=snapshot(),input=structuredClone(candidate);
 memory.failNextCommit=true;
 await assert.rejects(()=>a.repairProjectAlignment(p.id,candidate,baseline),{name:'QuotaExceededError'});
 assert.deepEqual(snapshot(),before,'quota rolls back backup, repair, indexes, pins and lease closure together');
 assert.deepEqual(candidate,input,'failed repair does not advance the caller token');
 let guardChecks=0;
 await assert.rejects(()=>a.repairProjectAlignment(p.id,candidate,{...baseline,assertCurrent(){if(++guardChecks===4)throw new Error('preview changed');}}),/preview changed/);
 assert.deepEqual(snapshot(),before,'a final preview guard aborts every staged write and keeps the lease usable');
 await assert.rejects(()=>a.repairProjectAlignment(p.id,candidate,{...baseline,assertCurrent:async()=>{}}),/synchronous/);
 for(const mutate of [
  value=>{value.sections[3].meta.memo.text='overwritten';},value=>{value.rois=[];},value=>{value.sections.reverse();},
  value=>{value.sections[0].msiSeries.compound.col_x='different';},value=>{value.sections[0].images.TIC.blobId='replaced';},
  value=>{delete value.sections[0].images.TIC;},value=>{value.shareInfo.serverRevision=13;},
  value=>{value.shareInfo.pendingPublish.args.sections=[];},value=>{value.sections[0].meta.spatialGroups.groups=[];},
  value=>{value.sections[0].meta.alignment.HE_Stain.byGroup.kept.T_he_to_msi[0][2]=100;},
  value=>{value.sections[0].meta.alignment.HE_Stain.editCounter=1;},value=>{value.sections[0].meta.world_coords.physicalPitch=20;}
 ]) {
  const bad=structuredClone(candidate);mutate(bad);
  await assert.rejects(()=>a.repairProjectAlignment(p.id,bad,baseline),/Invalid alignment repair/);
  assert.deepEqual(snapshot(),before,'prohibited field changes never create a backup or replace local data');
 }
 for(const setting of [{expectedRevision:99},{expectedEditEpoch:8},{expectedSlug:'wrong'}]) {
  await assert.rejects(()=>a.repairProjectAlignment(p.id,candidate,{...baseline,...setting}),{code:'LOCAL_PROJECT_CONFLICT'});
  assert.deepEqual(snapshot(),before);
 }
 await assert.rejects(()=>a.repairProjectAlignment(p.id,candidate,{...baseline,blobLease:undefined}),/blob lease/);
 await assert.rejects(()=>b.repairProjectAlignment(p.id,candidate,baseline),{code:'BLOB_LEASE_OWNER'});
 const missing=structuredClone(candidate);missing.sections[0].images.HE_Stain.blobId='not-pinned';
 await assert.rejects(()=>a.repairProjectAlignment(p.id,missing,baseline),{code:'BLOB_LEASE_OWNER'});
 const heRecord=memory.stores.blobs.get('downloaded-he');memory.stores.blobs.delete('downloaded-he');
 await assert.rejects(()=>a.repairProjectAlignment(p.id,candidate,baseline),/original is missing/);
 assert.deepEqual(snapshot(),before,'missing HE bytes do not close the valid lease or create a partial backup');
 memory.stores.blobs.set('downloaded-he',heRecord);
 for(const settings of [{kind:'share-view',projectId:p.id},{kind:'cloud-import',projectId:'another-project'}]) {
  const wrongLease=await a.beginBlobLease(settings);await a.pinBlobLease(wrongLease,['downloaded-he']);
  await assert.rejects(()=>a.repairProjectAlignment(p.id,candidate,{...baseline,blobLease:wrongLease}),/cloud-import blob lease/);
  await a.finishBlobLease(wrongLease);assert.deepEqual(snapshot(),before);
 }
 const repaired=await a.repairProjectAlignment(p.id,candidate,baseline);
 assert.equal(repaired.previousStorageRevision,original.storageRevision);assert.equal(repaired.storageRevision,original.storageRevision+1);
 const current=await a.getProject(p.id);assert.deepEqual(current,repaired.project);
 assert.equal(current.publishEditEpoch,8);assert.equal(current.__publishPending,true);
 const reviewedShare=structuredClone(current.shareInfo);delete reviewedShare.alignmentRepairReview;
 assert.deepEqual(reviewedShare,original.shareInfo,'repair retains the old immutable request and actual server revision');
 assert.deepEqual(current.shareInfo.alignmentRepairReview,{sourceRevision:12,repairedAt:current.updatedAt,repairedEditEpoch:8});
 assert.deepEqual(current.sections.slice(1),original.sections.slice(1));assert.deepEqual(current.rois,original.rois);
 assert.deepEqual(candidate,input,'a successful repair also leaves the preview snapshot untouched');
 const backup=repaired.backupProject;assert.notEqual(backup.id,p.id);assert.equal(backup.sections.length,4);
 for(const key of ['shareInfo','__share','__publishPending','publishEditEpoch','pendingPublish'])assert.equal(backup[key],undefined,'backup is detached: '+key);
 assert.equal(backup.meta.pendingPublish,undefined);assert.deepEqual(backup.sections,original.sections);assert.deepEqual(backup.rois,original.rois);
 assert.ok(memory.stores.project_index.has(backup.id));assert.equal(memory.stores.project_index.get(p.id).storageRevision,current.storageRevision);
 assert.equal(memory.stores.blob_pins.has(lease.id),false);assert.deepEqual(memory.stores.blob_pins.get('other-active-job'),otherPin);
 const session=[...memory.stores.blob_pins.values()].find(row=>row.kind==='editing-session');
 assert.ok(session.blobIds.includes('downloaded-he'));assert.equal(session.recoveryDisabled,true);
 assert.equal(memory.stores.project_recovery.size,0,'explicit independent backup does not depend on automatic recovery');
 assert.equal(await memory.stores.blobs.get('downloaded-he').blob.text(),'immutable HE bytes');
 await a.deleteProject(p.id);assert.equal(await b.deleteBlob('source-0'),false,'the detached backup protects the originals');
 assert.equal(await memory.stores.blobs.get('source-0').blob.text(),'original source 0');
 // A stale or deleted project cannot be revived from a repair preview.
 const staleCandidate=alignmentCandidate(backup);staleCandidate.id=backup.id;
 const staleSettings={expectedRevision:backup.storageRevision,expectedEditEpoch:0,expectedSlug:'four-sections',sourceRevision:12};
 await assert.rejects(()=>a.repairProjectAlignment(backup.id,staleCandidate,staleSettings),{code:'LOCAL_PROJECT_CONFLICT'});
 await assert.rejects(()=>a.repairProjectAlignment(p.id,candidate,{...baseline,blobLease:undefined}),{code:'LOCAL_PROJECT_CONFLICT'});
 // An alignment-only repair needs no load lease, and a live editing snapshot
 // records the committed revision when recovery is enabled.
 const q=alignmentProject();q.id='alignment-only';delete q.shareInfo.pendingPublish;delete q.pendingPublish;delete q.__publishPending;
 await a.putProject(q,{createOnly:true});await a.setRecoveryEnabled(true);
 const qRead=await a.getProject(q.id,{activate:true});
 const qResult=await a.repairProjectAlignment(q.id,alignmentCandidate(qRead),{expectedRevision:qRead.storageRevision,expectedEditEpoch:7,expectedSlug:'four-sections',sourceRevision:12});
 const qSession=[...memory.stores.blob_pins.values()].find(row=>row.kind==='editing-session'&&row.projectId===q.id);
 assert.equal(qSession.savedRevision,qResult.storageRevision);assert.deepEqual(qSession.project,qResult.project);
 assert.equal(qResult.project.shareInfo.alignmentRepairReview.repairedEditEpoch,8,'repair without an old pending request still waits for explicit review');
 await a.recordPublishReceipt(q.id,{slug:'four-sections',baseServerRevision:12,serverRevision:13,publishedEditEpoch:7,jobId:'pre-repair'});
 assert.equal((await a.getProject(q.id)).shareInfo.alignmentRepairReview.repairedEditEpoch,8,'late pre-repair receipt cannot dismiss the review gate');
 await a.recordPublishReceipt(q.id,{slug:'four-sections',baseServerRevision:13,serverRevision:14,publishedEditEpoch:8,jobId:'reviewed-repair'});
 assert.equal((await a.getProject(q.id)).shareInfo.alignmentRepairReview,undefined,'receipt containing the repair clears its review gate');
 const racing=alignmentProject();racing.id='racing-repair';await a.putProject(racing,{createOnly:true});
 const racingRead=await a.getProject(racing.id),racingCandidate=alignmentCandidate(racingRead);
 const update=b.patchProject(racing.id,value=>{value.sections[3].meta.memo.text='Saved by another tab';value.publishEditEpoch++;});
 const interrupted=a.repairProjectAlignment(racing.id,racingCandidate,{expectedRevision:racingRead.storageRevision,expectedEditEpoch:7,expectedSlug:'four-sections',sourceRevision:12});
 await update;await assert.rejects(()=>interrupted,{code:'LOCAL_PROJECT_CONFLICT'});
 assert.equal((await a.getProject(racing.id)).sections[3].meta.memo.text,'Saved by another tab');
 const latest=await a.getProject(racing.id),frozenCandidate=alignmentCandidate(latest);
 const freeze=a.repairProjectAlignment(racing.id,frozenCandidate,{expectedRevision:latest.storageRevision,expectedEditEpoch:8,expectedSlug:'four-sections',sourceRevision:12});
 frozenCandidate.sections[3].meta.memo.text='Unsaved after clicking repair';
 assert.equal((await freeze).project.sections[3].meta.memo.text,'Saved by another tab','candidate is frozen before waiting for a transaction');
}
async function recoveryModuleStoreContract() {
 const Recovery=require('../viewer/alignment-recovery.js'),{fixture}=require('./alignment_recovery_regression.cjs');
 for(const missingImage of [false,true]) {
  const {memory,a}=setup(),{project:p,doc}=fixture();
  if(missingImage)delete p.sections[0].images.HE_Stain;
  await a.putProject(p,{createOnly:true});const stored=await a.getProject(p.id),editor=structuredClone(stored);
  editor.updatedAt='2026-01-01T00:00:00Z';
  editor.rois.push({id:'collaborator-overlay',_collab:true,polysBySection:{'retake-positive':[[8,9],[9,10],[10,9]]}});
  const plan=Recovery.plan(editor,doc);
  assert.equal(plan.canApply,true);let lease;const resolvedImages=new Map();
  if(plan.requiredImages.length)lease=await a.beginBlobLease({kind:'cloud-import',projectId:p.id});
  for(const required of plan.requiredImages) {
   const blobId='recovered-image-'+required.sectionId;
   await a.putBlob({id:blobId,blob:new Blob(['HE image original'])},{lease});
   resolvedImages.set(required.key,{blobId,alignmentImageReference:required.identity,
    storagePath:required.ref.storagePath||required.ref.path,mime:required.ref.mime,filename:required.ref.filename});
  }
  const candidate=Recovery.apply(editor,plan,{resolvedImages});
  const result=await a.repairProjectAlignment(p.id,candidate,{expectedRevision:stored.storageRevision,
   expectedEditEpoch:stored.publishEditEpoch,expectedSlug:plan.slug,sourceRevision:plan.sourceRevision,blobLease:lease});
  assert.deepEqual(result.project.sections[0].meta.world_coords.T_he_to_msi,doc.sections[0].meta.world_coords.T_he_to_msi);
  assert.deepEqual(result.project.sections[0].meta.alignment,doc.sections[0].meta.alignment);
  assert.deepEqual(result.project.sections.slice(2),stored.sections.slice(2),'actual module candidate keeps both local retakes');
  assert.deepEqual(result.backupProject.sections,stored.sections);assert.deepEqual(result.project.rois,stored.rois);
  assert.deepEqual(result.backupProject.rois,stored.rois,'detached backup contains the durable owned ROI set');
  assert.ok(candidate.rois.some(row=>row._collab),'normalization does not delete the active editor overlay');
  assert.ok(Object.prototype.hasOwnProperty.call(result.project.meta,'untouched'),'undefined metadata survives the module-to-store boundary');
  assert.equal(memory.stores.projects.size,2);
 }
}
async function main(){
 await recoveryPreferences();await inactiveSessionCleanup();await definitivePublishRejections();await alignmentRepairTransactions();await recoveryModuleStoreContract();
 const {memory,a,b,make}=setup();
 // Legacy records acquire a read token without silently writing a new baseline.
 memory.stores.projects.set('p',project());
 const one=await a.getProject('p'),two=await b.getProject('p');
 assert.equal(one.storageRevision,0);assert.equal(memory.stores.projects.get('p').storageRevision,undefined);
 one.displayName='Saved in A';two.displayName='Unsaved B';two.sections.push({id:'negative',msiSeries:{N:{blobId:'b-only'}}});
 await a.putProject(one);assert.equal(one.storageRevision,1);
 await assert.rejects(()=>b.putProject(two),e=>e.code==='LOCAL_PROJECT_CONFLICT'&&e.recovered);
 assert.equal(two.storageRevision,0);assert.equal((await b.getProject('p')).displayName,'Saved in A');
 assert.equal(memory.stores.project_index.get('p').displayName,'Saved in A');
 const reloaded=make(),recoveries=await reloaded.listRecoveries();assert.equal(recoveries.length,1);
 assert.equal(await a.deleteBlob('b-only'),false,'recovery original protected even after a reload');
 const recovered=await reloaded.restoreRecovery(recoveries[0].id);assert.notEqual(recovered.id,'p');assert.equal(recovered.sections.length,2);
 assert.equal(await a.deleteBlob('b-only'),false,'restored project now owns the original');
 assert.equal((await a.listRecoveries()).length,0);
 // Deletion cannot revive under an old tab's full-project save.
 const stale=await a.getProject('p');await a.deleteProject('p',{expectedRevision:1});
 await assert.rejects(()=>a.putProject(stale),{code:'LOCAL_PROJECT_CONFLICT'});assert.equal(await a.getProject('p'),null);
 // Missing tokens never steal the current version. New projects require createOnly.
 const current=project('new');await a.putProject(current,{createOnly:true});
 const unknown=structuredClone(current);delete unknown.storageRevision;
 await assert.rejects(()=>a.putProject(unknown),{code:'LOCAL_PROJECT_CONFLICT'});
 const collision=project('new');await a.putProject(collision,{createOnly:true});assert.notEqual(collision.id,'new');
 // Commit failures are never successes and never advance caller read tokens.
 const pending=await a.getProject('new');pending.displayName='lost if quota';memory.failNextCommit=true;
 await assert.rejects(()=>a.putProject(pending),{name:'QuotaExceededError'});
 assert.equal(pending.storageRevision,1);assert.equal((await a.getProject('new')).displayName,'Initial');
 // Snapshot contents cannot change while a queued transaction waits to start.
 const delayed=await a.getProject('new');delayed.displayName='snapshot';const saving=a.putProject(delayed);delayed.displayName='next edit';await saving;
 assert.equal((await a.getProject('new')).displayName,'snapshot');await a.putProject(delayed);assert.equal((await a.getProject('new')).displayName,'next edit');
 // Source IDs never change bytes. A filename patch retains the binary identity.
 await a.putBlob({id:'immutable',blob:new Blob(['first']),filename:'one'});
 await assert.rejects(()=>a.putBlob({id:'immutable',blob:new Blob(['other'])}),{code:'BLOB_ID_EXISTS'});
 await a.renameBlob('immutable','two');assert.equal(await memory.stores.blobs.get('immutable').blob.text(),'first');
 assert.equal(memory.stores.blobs.get('immutable').filename,'two');
 // An import's pre-write journal is not ownership proof if another writer
 // won a same-ID creation race. Cleanup must check the stored owner too.
 await a.putBlob({id:'collision-winner',blob:new Blob(['other writer']),archiveOwnerId:'job-A'});
 assert.equal(await a.deleteBlob('collision-winner',{ownerId:'job-B'}),false);
 assert.equal(await memory.stores.blobs.get('collision-winner').blob.text(),'other writer');
 assert.equal(await a.deleteBlob('collision-winner',{ownerId:'job-A'}),true);
 // Jobs and staging journals survive GC; cleanup lists intentionally do not pin.
 await a.pinBlobs('export',['pinned'],{kind:'zip-export'});await a.pinBlobs('export',['second']);
 await a.putArchiveJob({id:'import',ownedBlobIds:['staged'],cleanupBlobIds:['old']});
 for(const id of ['pinned','second','staged','old','orphan'])memory.stores.blobs.set(id,{id,blob:new Blob([id])});
 await a.pruneShareOrphans();for(const id of ['pinned','second','staged'])assert.ok(memory.stores.blobs.has(id));
 assert.ok(memory.stores.blobs.has('old'));assert.ok(memory.stores.blobs.has('orphan'),'unleased legacy originals have unknown liveness');
 await a.releaseBlobPins('export');await a.putArchiveJob({id:'import',ownedBlobIds:[],cleanupBlobIds:['staged']});
 assert.equal(await a.deleteBlob('staged'),true);assert.equal(await a.deleteBlob('pinned'),true);await a.deleteArchiveJob('import');
 assert.deepEqual(await a.getArchiveJobs(),[]);
 // A late network receipt only changes publish bookkeeping on the latest edit.
 const p=project('receipt');p.shareInfo={slug:'shared',serverRevision:4,pendingPublish:{jobId:'job'}};p.publishEditEpoch=5;p.__publishPending=true;
 await a.putProject(p,{createOnly:true});const edit=await b.getProject(p.id);edit.displayName='Newer ROI/edit';edit.publishEditEpoch=6;edit.rois.push({id:'later'});await b.putProject(edit);
 const receipt={slug:'shared',serverRevision:5,baseServerRevision:4,publishedEditEpoch:5,jobId:'job',publishedAt:'2026-11-04T00:00:00Z',uploadedPaths:['immutable/path'],blobPaths:{original:{path:'immutable/path',size:4}},viewerPassword:'private'};
 const applied=await a.recordPublishReceipt(p.id,receipt);assert.equal(applied.applied,true);assert.equal(applied.previousStorageRevision,2);
 const after=await a.getProject(p.id);assert.equal(after.displayName,'Newer ROI/edit');assert.equal(after.rois[0].id,'later');assert.equal(after.__publishPending,true);
 assert.equal(after.shareInfo.pendingPublish,undefined);assert.equal(after.shareInfo.viewerPassword,'private');assert.deepEqual(after.shareInfo.blobPaths,receipt.blobPaths);
 assert.equal((await a.recordPublishReceipt(p.id,receipt)).applied,false);assert.equal((await a.recordPublishReceipt(p.id,{...receipt,slug:'other',serverRevision:6,baseServerRevision:5})).applied,false);
 await assert.rejects(()=>a.recordPublishReceipt(p.id,{...receipt,serverRevision:8}),/Invalid publish receipt/);
 for(const base of [null,'',false,'0'])await assert.rejects(()=>a.recordPublishReceipt(p.id,{...receipt,baseServerRevision:base,serverRevision:1}),/Invalid publish receipt/);
 await a.recordPublishReceipt(p.id,{...receipt,serverRevision:6,baseServerRevision:5,publishedEditEpoch:6});assert.equal((await a.getProject(p.id)).__publishPending,undefined);
 await assert.rejects(()=>a.putProject(p),{code:'LOCAL_PROJECT_CONFLICT'});
 const draft=(await a.listRecoveries()).find(r=>r.projectId===p.id);const independent=await a.restoreRecovery(draft.id);assert.equal(independent.shareInfo,undefined);
 await a.deleteProject(p.id);assert.equal((await a.recordPublishReceipt(p.id,{...receipt,serverRevision:7,baseServerRevision:6})).applied,false);
 // Changing a published slug needs the exact durable create intent, not merely a newer receipt.
 const relink=project('relink');relink.shareInfo={slug:'old',serverRevision:8,viewerPassword:'old-secret',uploadedPaths:['old/path'],pendingPublish:{jobId:'create-new',slug:'new-slug',previousSlug:'old',baseServerRevision:0,create:true}};
 await a.putProject(relink,{createOnly:true});const firstReceipt={slug:'new-slug',serverRevision:1,baseServerRevision:0,jobId:'create-new',publishedEditEpoch:0,url:'new-url'};
 assert.equal((await a.recordPublishReceipt(relink.id,{...firstReceipt,jobId:'obsolete-job'})).applied,false);
 assert.equal((await a.recordPublishReceipt(relink.id,firstReceipt)).applied,true);
 const relinked=await a.getProject(relink.id);assert.equal(relinked.shareInfo.slug,'new-slug');assert.equal(relinked.shareInfo.viewerPassword,undefined);assert.equal(relinked.shareInfo.uploadedPaths,undefined);
 const first=project('first-publish');await a.putProject(first,{createOnly:true});assert.equal((await a.recordPublishReceipt(first.id,firstReceipt)).applied,false,'late receipts cannot implicitly select a share target');
 await a.patchProject(first.id,p=>{p.shareInfo={pendingPublish:{jobId:'create-new',slug:'new-slug',previousSlug:null,baseServerRevision:0,create:true}};});
 const editedDuringFirst=await a.getProject(first.id);editedDuringFirst.publishEditEpoch=1;editedDuringFirst.displayName='Edited during first upload';
 assert.equal(editedDuringFirst.__publishPending,undefined,'first publication has not assigned a share slug yet');
 await a.putProject(editedDuringFirst);
 assert.equal((await a.recordPublishReceipt(first.id,firstReceipt)).applied,true);
 const firstAfterReceipt=await a.getProject(first.id);
 assert.equal(firstAfterReceipt.displayName,'Edited during first upload');
 assert.equal(firstAfterReceipt.__publishPending,true,'first receipt must mark later edits pending even when no dirty flag existed');
 // Strict CAS applies to delete too; narrow updates cannot overwrite an entire stale object.
 const latest=await a.getProject('new');await a.patchProject('new',p=>{p.displayName='Rename';});
 await assert.rejects(()=>a.deleteProject('new',{expectedRevision:latest.storageRevision}),{code:'LOCAL_PROJECT_CONFLICT'});
 await assert.rejects(()=>a.patchProject('new',async p=>{}),/synchronous/);assert.equal((await a.getProject('new')).displayName,'Rename');
 // The actual manager rename advances the scientific edit epoch, so a late
 // receipt cannot mark a newer local name as published.
 const managerHtml=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const renameStart=managerHtml.indexOf('await ProjectStorage.patchProject(localId, current => {');
 const renameEnd=managerHtml.indexOf('                    });',renameStart)+23;
 const renamed=project('rename-pending');renamed.shareInfo={slug:'name-share',serverRevision:1};renamed.publishEditEpoch=1;
 await a.putProject(renamed,{createOnly:true});
 await vm.runInNewContext('(async()=>{'+managerHtml.slice(renameStart,renameEnd)+'})()', {ProjectStorage:a,localId:renamed.id,cur:renamed.displayName,name:'Updated name'});
 const nameReceipt={slug:'name-share',baseServerRevision:1,serverRevision:2,publishedEditEpoch:1,jobId:'old-name'};
 await a.recordPublishReceipt(renamed.id,nameReceipt);
 assert.equal((await a.getProject(renamed.id)).__publishPending,true);
 assert.equal((await a.getProject(renamed.id)).publishEditEpoch,2);
 // Production manager list keeps every local ID, never adopts a same-name slug.
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const start=html.indexOf('async function buildRows()'),end=html.indexOf('\nfunction rowHtml',start);
 const context=vm.createContext({window:{},Map,Set,ProjectStorage:{listSummaries:async()=>[
  {id:'pos',displayName:'Same',shareInfo:{slug:'same'}},{id:'both',displayName:'Same',shareInfo:{slug:'same'}},{id:'unlinked',displayName:'Same'}]},serverRowsCache:[{slug:'same',display_name:'Same'}]});
 vm.runInContext(html.slice(start,end),context);const rows=await context.buildRows();assert.equal(rows.length,3);assert.equal(rows.find(r=>r.local.id==='unlinked').kind,'local-only');
 console.log('Project store safety regression: PASS (CAS, atomic alignment recovery and review marker, definitive rejection identity, recovery preference/rollback, inactive pins, immutable originals, receipts and lists)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
