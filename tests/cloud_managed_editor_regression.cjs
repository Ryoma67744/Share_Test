'use strict';
const assert=require('node:assert/strict'),{webcrypto,randomUUID}=require('node:crypto');
const Base=require('../viewer/cloud-base-store.js'),Editor=require('../viewer/cloud-managed-editor.js');
const {fixture,memoryBase}=require('./cloud_base_store_regression.cjs');
async function setup(){
 const f=await fixture({modernAlignment:true}),m=memoryBase(),baseStore=Base.create({enableDevelopment:true,indexedDB:m.indexedDB,dbName:'cloud-base-dev-editor',subtle:webcrypto.subtle});
 const args={...f.args,baseStore,snapshotId:randomUUID()};
 await baseStore.capture(args);const selected=await baseStore.select({...args,selectionId:randomUUID(),expectedSelection:null});
 const draft=await baseStore.beginDraft({...args,expectedSelection:selected.selection,draftId:randomUUID(),ownerId:randomUUID(),commandId:randomUUID()});
 const input={...args,expectedDraft:draft.draft};
 return {f,m,baseStore,input,draft,open:overrides=>Editor.open({...input,...overrides})};
}
async function main(){
 await assert.rejects(Editor.open(),/CLOUD_EDITOR_DISABLED/);
 {
  const x=await setup(),raw=structuredClone(x.m.rows),editor=await x.open(),first=await editor.readProject();
  assert.deepEqual(Object.keys(editor).sort(),['close','readOriginal','readProject','saveProject']);
  assert.equal(first.project.id,first.draft.draftId);assert.equal(Object.hasOwn(first.project,'storageRevision'),false);
  const p=structuredClone(first.project);p.memo.freeNote='Edited in ordinary project format';p.rois[0].polyMsi=[[0,0],[2,0],[2,2]];
  p.sections[0].meta.alignment.HE.bySource.x.landmarks.he=[[1,1],[2,1]];
  const commandId=randomUUID(),promise=editor.saveProject({expectedDraft:first.draft,project:p,commandId});p.memo.freeNote='Mutation after call';
  const saved=await promise;assert.equal(saved.state,'stored-managed-editor-draft');assert.equal(saved.cacheState,'revalidation-required');
  assert.equal(saved.project.memo.freeNote,'Edited in ordinary project format');assert.deepEqual(saved.project.rois[0].polyMsi,[[0,0],[2,0],[2,2]]);
  assert.deepEqual(saved.project.sections[0].meta.alignment.HE.bySource.x.landmarks.he,[[1,1],[2,1]]);
  assert.deepEqual(saved.project.meta.msiRatios,first.project.meta.msiRatios);assert.deepEqual(saved.draft.document.originalManifest,first.draft.document.originalManifest);
  assert.equal(saved.draft.generation,first.draft.generation+1);assert.equal(saved.draft.baseSelection.observedRevision,2);
  assert.deepEqual(await editor.saveProject({expectedDraft:first.draft,project:saved.project,commandId}),saved);assert.equal(x.m.draftHistory.size,2);
  for(const o of raw.values())for(const b of o.originals)assert.equal(await (await editor.readOriginal(b.id)).blob.text(),await b.blob.text());
  await assert.rejects(editor.readOriginal('outside-original'),/ORIGINAL_SCOPE/);
  assert.deepEqual(x.m.rows,raw);assert.equal(x.m.saveReservations.size,0);
  for(const mutate of [p=>{p.storageRevision=99;},p=>{p.publishEditEpoch=1;},p=>{p.shareInfo={slug:'legacy'};},p=>{p.sections[0].images.HE.blobId=p.sections[0].msiSeries.MSI_A.blobId;},p=>{delete p.sections[0].images.HE;},p=>{p.meta.masterPassword='secret';},p=>{p.meta.invalid=new Float32Array([1]);}]){
   const bad=structuredClone(saved.project);mutate(bad);await assert.rejects(editor.saveProject({expectedDraft:saved.draft,project:bad,commandId:randomUUID()}),/CLOUD_/);
  }
  assert.equal(x.m.draftHistory.size,2);assert.equal((await editor.readProject()).draft.id,commandId);
  await assert.rejects(editor.saveProject({project:first.project,expectedDraft:first.draft,commandId:randomUUID()}),/EDITOR_STALE/);assert.equal(x.m.draftHistory.size,2);
  await assert.rejects(editor.saveProject({project:saved.project,commandId:randomUUID()}),/EDITOR_INPUT/);
  editor.close();await assert.rejects(editor.readProject(),/CLOSED/);await assert.rejects(editor.readOriginal(raw.values().next().value.originals[0].id),/CLOSED/);
 }
 {
  const x=await setup(),expected=structuredClone(x.input.expectedDraft),promise=x.open({expectedDraft:expected});expected.ownerId=randomUUID();
  const a=await promise,b=await x.open(),pa=(await a.readProject()).project,pb=(await b.readProject()).project;
  pa.memo.freeNote='tab A';pb.memo.freeNote='tab B';
  const raced=await Promise.allSettled([a.saveProject({expectedDraft:x.draft.draft,project:pa,commandId:randomUUID()}),b.saveProject({expectedDraft:x.draft.draft,project:pb,commandId:randomUUID()})]);
  assert.equal(raced.filter(r=>r.status==='fulfilled').length,1);assert.match(raced.find(r=>r.status==='rejected').reason.code,/CLOUD_DRAFT_STALE|CLOUD_EDITOR_STALE/);
  assert.equal(x.m.draftHistory.size,2);await assert.rejects(x.open(),/STALE/);
 }
 {
  const x=await setup(),real=x.baseStore.updateDraft;let drop=true;
  const editor=await x.open({baseStore:{...x.baseStore,async updateDraft(args){const value=await real(args);if(drop){drop=false;throw Error('synthetic lost successful response');}return value;}}});
  const p=(await editor.readProject()).project;p.memo.freeNote='response lost';const commandId=randomUUID();
  await assert.rejects(editor.saveProject({expectedDraft:x.draft.draft,project:p,commandId}),/lost successful response/);assert.equal(x.m.draftHistory.size,2);
  const stored=structuredClone(x.m.draftHeads.get(x.input.projectId));
  await assert.rejects(editor.readProject(),/RECOVERY_REQUIRED/);
  await assert.rejects(editor.saveProject({expectedDraft:x.draft.draft,project:p,commandId:randomUUID()}),/RECOVERY_REQUIRED/);
  const changed=structuredClone(p);changed.memo.freeNote='different';await assert.rejects(editor.saveProject({expectedDraft:x.draft.draft,project:changed,commandId}),/RECOVERY_REQUIRED/);
  const recovered=await editor.saveProject({expectedDraft:x.draft.draft,project:p,commandId});assert.deepEqual(recovered.draft,stored);assert.equal(x.m.draftHistory.size,2);
  const restart=await x.open({expectedDraft:stored});assert.deepEqual((await restart.readProject()).project,recovered.project);
 }
 {
  const x=await setup(),editor=await x.open(),p=(await editor.readProject()).project,commandId=randomUUID();p.memo.freeNote='quota retry';
  x.m.failNextCommit=true;await assert.rejects(editor.saveProject({expectedDraft:x.draft.draft,project:p,commandId}),/quota/);assert.equal(x.m.draftHistory.size,1);
  await editor.saveProject({expectedDraft:x.draft.draft,project:p,commandId});assert.equal(x.m.draftHistory.size,2);
 }
 {
  const x=await setup(),editor=await x.open(),p=(await editor.readProject()).project,abort=new AbortController();p.memo.freeNote='committed cancellation';
  const commandId=randomUUID();x.m.afterCommit=()=>abort.abort();
  await assert.rejects(editor.saveProject({expectedDraft:x.draft.draft,project:p,commandId,signal:abort.signal}),/CANCELLED/);assert.equal(x.m.draftHistory.size,2);x.m.afterCommit=null;
  const recovered=await editor.saveProject({expectedDraft:x.draft.draft,project:p,commandId});assert.equal(recovered.draft.id,commandId);
 }
 {
  const x=await setup(),editor=await x.open(),p=(await editor.readProject()).project,commandId=randomUUID();p.memo.freeNote='pending isolation';
  const pending=editor.saveProject({expectedDraft:x.draft.draft,project:p,commandId});await assert.rejects(editor.saveProject({expectedDraft:x.draft.draft,project:p,commandId}),/BUSY/);await pending;
  const value=await x.baseStore.readDraft(x.input.projectId);await x.baseStore.reserveDraftSave({...x.input,ownerId:value.draft.ownerId,expectedDraft:value.draft,requestId:randomUUID()});
  await assert.rejects(editor.readProject(),/RESERVED/);await assert.rejects(x.open({expectedDraft:value.draft}),/RESERVED/);
  await assert.rejects(editor.saveProject({expectedDraft:value.draft,project:p,commandId:randomUUID()}),/DRAFT_RESERVED/);assert.equal(x.m.saveReservations.size,1);
 }
 for(const mode of ['revision','remote-corrupt','offline','local-corrupt','cancel']){
  const x=await setup();let overrides={};
  if(mode==='revision')x.f.c.remote.revision++;
  if(mode==='remote-corrupt')x.f.c.downloadHook=path=>new Blob(['x'.repeat(x.f.originals.get(path).size)]);
  if(mode==='offline')x.f.c.getHook=()=>{throw Error('synthetic offline');};
  if(mode==='local-corrupt'){const row=x.m.rows.values().next().value;row.originals[0].blob=new Blob(['x'.repeat(row.originals[0].blob.size)]);}
  if(mode==='cancel'){const abort=new AbortController();abort.abort();overrides.signal=abort.signal;}
  await assert.rejects(x.open(overrides));assert.equal(x.m.draftHistory.size,1);assert.equal(x.m.rows.size,1);
 }
 {
  const x=await setup();let changed=false;
  x.f.c.getHook=async()=>{if(!changed){changed=true;const document=structuredClone(x.draft.draft.document);document.project.memo.freeNote='changed during network read';await x.baseStore.updateDraft({projectId:x.input.projectId,ownerId:x.draft.draft.ownerId,commandId:randomUUID(),expectedDraft:x.draft.draft,document});}return structuredClone(x.f.c.remote);};
  await assert.rejects(x.open(),/EDITOR_STALE/);assert.equal(x.m.draftHistory.size,2);
 }
 {
  const x=await setup(),editor=await x.open(),p=(await editor.readProject()).project;p.memo.freeNote='retain committed edit on corruption';
  x.m.afterCommit=()=>{const row=x.m.rows.values().next().value;row.originals[0].blob=new Blob(['x'.repeat(row.originals[0].blob.size)]);};
  await assert.rejects(editor.saveProject({expectedDraft:x.draft.draft,project:p,commandId:randomUUID()}),/CLOUD_ORIGINAL_MISMATCH/);
  assert.equal(x.m.draftHistory.size,2);assert.equal(x.m.draftHeads.get(x.input.projectId).document.project.memo.freeNote,p.memo.freeNote);
 }
 {
  const x=await setup(),editor=await x.open(),p=(await editor.readProject()).project,real=x.baseStore.updateDraft;let once=true;
  const wrapped=await x.open({baseStore:{...x.baseStore,async updateDraft(args){const saved=await real(args);if(once){once=false;const document=structuredClone(saved.draft.document);document.project.memo.freeNote='another command after commit';await real({...args,commandId:randomUUID(),expectedDraft:saved.draft,document});}return saved;}}});
  p.memo.freeNote='historical command';const commandId=randomUUID();await assert.rejects(wrapped.saveProject({expectedDraft:x.draft.draft,project:p,commandId}),/EDITOR_STALE/);
  await assert.rejects(wrapped.saveProject({expectedDraft:x.draft.draft,project:p,commandId}),/EDITOR_STALE/);assert.equal(x.m.draftHistory.size,3);assert.equal(x.m.draftHeads.get(x.input.projectId).document.project.memo.freeNote,'another command after commit');
 }
 console.log('Managed editor: PASS (real Base draft CAS, viewer-format science, immutable originals, exact recovery, conflicts, quota, cancellation, fail-closed scope)');
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
