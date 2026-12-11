'use strict';
const assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const {buildManifest}=require('../viewer/cloud-integrity.js'),{serialize}=require('../viewer/cloud-document.js');
const ratio=require('../viewer/msi-ratio-model.js');
const Base=require('../viewer/cloud-base-store.js');
const projectId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222',oldRequestId='33333333-3333-4333-8333-333333333333';
const at='2026-12-09T00:00:00Z';
async function fixture({modernAlignment=false}={}){
 const numerator={blobId:'msi',sourceFileId:'stable-source',kind:'parquet',colIdx:1,name:'A'},denominator={...numerator,colIdx:2,name:'B'};
 const binding={numerator:ratio.makeInputRef(numerator,'MSI_A'),denominator:ratio.makeInputRef(denominator,'MSI_B'),coordinateConfirmed:true};
 const project={id:'old-local',storageRevision:7,displayName:'Synthetic latest',createdAt:at,updatedAt:at,
  meta:{msiRatios:{schemaVersion:1,definitions:[{id:'ratio',name:'A/B',revision:2,operation:'divide',calculationVersion:'msi-ratio-v1',numeratorPolicy:'nonnegative',invalidPolicy:'exclude',denominatorMin:0,bindings:{s:binding}}]},roiMedia:{items:[{id:'p',blobId:'photo',filename:'photo.png',caption:'ROI context'}]}},
  anatomyPalette:{roi:'#123456'},sections:[{id:'s',ordinal:1,meta:{alignment:{HE:{bySource:{x:{T_he_to_msi:[1,0,0,1,2,3]}}}}},images:{HE:{blobId:'he',filename:'he.png'}},msiSeries:{MSI_A:numerator,MSI_B:denominator},msiFiles:{f:{blobId:'msi',kind:'parquet'}}}],
  rois:[{id:'r',sectionId:'s',colorKey:'roi',polyMsi:[[0,0],[1,0],[1,1]]}],roiHidden:{r:false},memo:{freeNote:'scientific fixture'},overlays:[]};
 if(modernAlignment)project.sections[0].meta.alignment.HE.bySource.x={alignmentContractVersion:2,renderContract:'msi-shared-display-v1',alignment_raster_basis:'legacy-msi-pixel-edges-v1',T_he_to_msi:[[1,0,2],[0,1,3],[0,0,1]],scope:'source',frame:{version:'msi-alignment-frame-v2',key:'frame-A',coordinateKey:'raw-grid-A',confirmed:true},imageIdentity:'synthetic-image',landmarks:{he:[[0,0],[2,0]],msi:[[0,0],[2,0]]}};
 const references=[{label:'s/images/HE',blobId:'he'},{label:'s/msiSeries/MSI_A',blobId:'msi'},{label:'s/msiSeries/MSI_B',blobId:'msi'},{label:'s/msiFiles/f',blobId:'msi'},{label:'roiMedia/p',blobId:'photo'}];
 const blobs=new Map([['he',new Blob(['image original'])],['msi',new Blob(['msi original longer bytes'])],['photo',new Blob(['roi photograph'])]]);
 const manifest=await buildManifest({projectId,requestId,references,readBlob:async id=>({id,blob:blobs.get(id)}),subtle:webcrypto.subtle});
 // A later save may retain immutable originals uploaded by an earlier request.
 const retained=manifest.entries.find(e=>e.label==='s/images/HE').path,older=retained.replace(requestId,oldRequestId);
 manifest.assets.find(a=>a.path===retained).path=older;
 for(const e of manifest.entries)if(e.path===retained)e.path=older;
 const saved=serialize({project,projectId,manifest,referenceBindings:references,expectedStorageRevision:7});
 const originals=new Map();for(const ref of references)originals.set(manifest.entries.find(e=>e.label===ref.label).path,blobs.get(ref.blobId));
 const c={remote:{protocol:1,id:projectId,revision:2,display_name:project.displayName,document:saved.document,asset_paths:saved.assetPaths,updated_at:at},
  session:{protocol:1,bucket:'cloud-originals-v1',project_id:projectId,revision:2,token:'a'.repeat(64),expires_at:new Date(Date.now()+3600000).toISOString()},
  reads:0,sessions:0,downloads:[],getHook:null,sessionHook:null,downloadHook:null};
 const client={
  async getProject(pw,id,options){assert.equal(pw,'fixture-password');assert.equal(id,projectId);c.reads++;return c.getHook?c.getHook(c.reads,options):structuredClone(c.remote);},
  async readSession(pw,id,revision,options){assert.equal(pw,'fixture-password');assert.equal(id,projectId);assert.equal(revision,c.remote.revision);c.sessions++;return c.sessionHook?c.sessionHook(options):structuredClone(c.session);},
  async download(id,session,path,options){
   assert.equal(id,projectId);assert.equal(session.project_id,projectId);assert.equal(session.revision,c.remote.revision);assert.equal(session.token,'a'.repeat(64));
   assert.equal(options.expectedBytes,manifest.assets.find(a=>a.path===path).bytes);assert.equal(options.maxBytes,256*1024*1024);
   c.downloads.push(path);return c.downloadHook?c.downloadHook(path,options):originals.get(path);
  },
  saveProject(){throw Error('unexpected save');},upload(){throw Error('unexpected upload');},uploadSession(){throw Error('unexpected upload session');},
  createProject(){throw Error('unexpected remote create');},recoverReceipt(){throw Error('latest read must not recover an old receipt');}
 };
 return {project,manifest,saved,originals,c,client,args:{enableDevelopment:true,client,masterPassword:'fixture-password',projectId,candidateId:'detached-latest',subtle:webcrypto.subtle}};
}
function refsOf(p){
 const refs=[];for(const s of p.sections)for(const field of ['images','msiSeries','msiFiles'])for(const [key,entry] of Object.entries(s[field]||{}))refs.push({label:s.id+'/'+field+'/'+key,blobId:entry.blobId});
 for(const item of p.meta?.roiMedia?.items||[])refs.push({label:'roiMedia/'+item.id,blobId:item.blobId});return refs;
}
function memoryBase(){
 const rows=new Map(),heads=new Map(),history=new Map(),draftHeads=new Map(),draftHistory=new Map(),saveReservations=new Map(),reservationTerminations=new Map(),resultClosures=new Map(),resultAdoptions=new Map(),requestHeads=new Map(),operations=[],stores={snapshots:rows,selectionHeads:heads,selectionHistory:history,draftHeads,draftHistory,saveReservations,reservationTerminations,resultClosures,resultAdoptions,requestHeads};let tail=Promise.resolve();
 const control={rows,heads,history,draftHeads,draftHistory,saveReservations,reservationTerminations,resultClosures,resultAdoptions,requestHeads,operations,failNextCommit:false,beforeTransaction:null,afterCommit:null};
 const db={close(){},transaction(name,mode){
  const names=Array.isArray(name)?name:[name];for(const n of names)assert.ok(stores[n]);
  let release,done=false,count=0,drafts;
  const previous=tail;tail=new Promise(r=>{release=r;});
  const ready=previous.then(()=>{control.beforeTransaction?.(names,mode);drafts=Object.fromEntries(names.map(n=>[n,new Map([...stores[n]].map(([k,v])=>[k,structuredClone(v)]))]));});
  const tx={error:null,abort(){if(done)return;done=true;tx.onabort?.();release();},objectStore(store){
   assert.ok(names.includes(store));
   function issue(op,value){
    const req={};count++;
    ready.then(()=>setImmediate(()=>{
     if(done)return;
     try{
      const draft=drafts[store];operations.push({op,mode,store});
      if(op==='get')req.result=structuredClone(draft.get(value));
      else if(op==='getAll')req.result=structuredClone([...draft.values()]);
      else if(op==='byProject')req.result=structuredClone([...draft.values()].filter(r=>r.projectId===value));
      else if(op==='byProjectOne')req.result=structuredClone([...draft.values()].find(r=>r.projectId===value));
      else {
       assert.equal(mode,'readwrite');const key=['selectionHeads','draftHeads','requestHeads'].includes(store)?value.projectId:value.id;
       if(op==='add'&&draft.has(key))throw Error('ConstraintError');
       if(store==='saveReservations'&&[...draft.values()].some(r=>r.id!==value.id&&r.draftId===value.draftId))throw Error('ConstraintError');
       draft.set(key,structuredClone(value));
      }
      req.onsuccess?.();
     }catch(e){req.error=tx.error=e;req.onerror?.();tx.abort();}
     count--;
     if(!count&&!done)setImmediate(()=>{
      if(done||count)return;
      if(mode==='readwrite'&&control.failNextCommit){control.failNextCommit=false;tx.error=Object.assign(Error('quota'),{name:'QuotaExceededError'});tx.abort();return;}
      done=true;if(mode==='readwrite'){for(const n of names){stores[n].clear();for(const [k,v] of drafts[n])stores[n].set(k,structuredClone(v));}control.afterCommit?.();}
      tx.oncomplete?.();release();
     });
    }));return req;
   }
   return {get:id=>issue('get',id),getAll:()=>issue('getAll'),put:r=>issue('put',r),add:r=>issue('add',r),index:n=>{assert.equal(n,'byProject');return {getAll:id=>issue('byProject',id),get:id=>issue('byProjectOne',id)};}};
  }};return tx;
 }};
 control.indexedDB={open(name,version){assert.match(name,/^cloud-base-dev-/);assert.equal(version,9);const req={};setImmediate(()=>{req.result=db;req.onsuccess?.();});return req;}};
 return control;
}
const snapshotId='44444444-4444-4444-8444-444444444444',secondId='55555555-5555-4555-8555-555555555555';
async function main(){
 const memory=memoryBase(),make=extra=>Base.create({indexedDB:memory.indexedDB,dbName:'cloud-base-dev-unit',enableDevelopment:true,subtle:webcrypto.subtle,...extra});
 assert.throws(()=>Base.create({indexedDB:memory.indexedDB,dbName:'cloud-base-dev-unit'}),/CLOUD_BASE_DISABLED/);
 for(const dbName of ['desi-projects','cloud-update-dev-unit','fixture-resolution-journal','cloud-base-dev-'])assert.throws(()=>make({dbName}),/CLOUD_BASE_INPUT/);
 const store=make();assert.deepEqual(Object.keys(store).sort(),['adoptReservedResult','beginDraft','beginNextDraft','capture','captureExpected','read','readActiveSaveReservation','readDraft','readRequestHistory','readReservationTermination','readResultAdoption','readResultClosure','readSaveReservation','readSelection','recordResultClosure','reserveDraftSave','revalidate','select','terminateSaveReservation','updateDraft'],'no authority adoption, send or delete');
 let f=await fixture(),before=structuredClone(f.c.remote);
 const args={snapshotId,projectId,client:f.client,masterPassword:'fixture-password'};
 const concurrent=await Promise.allSettled([store.capture(args),make().capture(args)]);
 assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);assert.equal(concurrent.find(x=>x.status==='rejected').reason.code,'CLOUD_BASE_EXISTS');
 assert.equal(memory.rows.size,1);const saved=structuredClone(memory.rows.get(snapshotId));
 const result=concurrent.find(x=>x.status==='fulfilled').value;
 assert.equal(result.state,'stored-cloud-base');assert.equal(result.cacheState,'revalidation-required');assert.equal(result.snapshotId,snapshotId);assert.equal(result.projectId,projectId);assert.equal(result.observedRevision,2);
 assert.equal(result.project.id,snapshotId);assert.ok(!Object.hasOwn(result.project,'storageRevision'));assert.equal(result.assetCount,3);
 assert.deepEqual(result.project.meta.msiRatios,f.project.meta.msiRatios);assert.deepEqual(result.project.sections[0].meta,f.project.sections[0].meta);assert.deepEqual(result.project.rois,f.project.rois);
 const again=serialize({project:{...result.project,storageRevision:0},projectId,manifest:f.manifest,referenceBindings:refsOf(result.project),expectedStorageRevision:0});assert.deepEqual(again.document,f.saved.document);
 for(const r of result.originals)assert.equal(await r.blob.text(),await f.originals.get(r.path).text());
 assert.deepEqual(f.c.remote,before);
 {
 const exactArgs={...args,expectedSnapshot:structuredClone(f.c.remote)};
 const exactResult=await store.captureExpected(exactArgs);assert.equal(exactResult.state,'stored-expected-cloud-base');assert.equal(exactResult.cacheState,'revalidation-required');
 assert.deepEqual(await make().captureExpected(exactArgs),exactResult);assert.deepEqual(memory.rows.get(snapshotId),saved);
 const wrong={expectedSnapshot:structuredClone(exactArgs.expectedSnapshot)};wrong.expectedSnapshot.revision=3;
 await assert.rejects(store.captureExpected({...exactArgs,expectedSnapshot:wrong.expectedSnapshot}),/EXPECTED_MISMATCH/);
 const newId='abababab-abab-4bab-8bab-abababababab';
 const frozen=structuredClone(f.c.remote),pending=store.captureExpected({...args,snapshotId:newId,expectedSnapshot:frozen});frozen.revision=99;
 assert.equal((await pending).observedRevision,2);const retained=structuredClone(memory.rows.get(newId));
 f.c.getHook=()=>({...structuredClone(f.c.remote),revision:3});
 await assert.rejects(store.captureExpected({...exactArgs,snapshotId:newId}),/EXPECTED_MISMATCH/);f.c.getHook=null;
 assert.deepEqual(memory.rows.get(newId),retained);
 memory.rows.delete(newId); // synthetic fixture cleanup, no runtime deletion API
 }
 {
 const m=memoryBase(),b=Base.create({indexedDB:m.indexedDB,dbName:'cloud-base-dev-exact',enableDevelopment:true,subtle:webcrypto.subtle});
 const input={...args,expectedSnapshot:structuredClone(f.c.remote)};
 const changed=structuredClone(input.expectedSnapshot);changed.document.project.memo.freeNote='same revision different science';
 await assert.rejects(b.captureExpected({...input,expectedSnapshot:changed}),/EXPECTED_MISMATCH/);assert.equal(m.rows.size,0,'different result rejected before add');
 m.failNextCommit=true;await assert.rejects(b.captureExpected(input),{name:'QuotaExceededError'});assert.equal(m.rows.size,0);
 const abort=new AbortController();m.afterCommit=()=>abort.abort();
 await assert.rejects(b.captureExpected({...input,signal:abort.signal}),/CLOUD_BASE_CANCELLED/);m.afterCommit=null;
 const committed=structuredClone(m.rows.get(snapshotId));assert.ok(committed,'commit followed by cancellation retains snapshot');
 assert.equal((await b.captureExpected(input)).observedRevision,2);assert.deepEqual(m.rows.get(snapshotId),committed);
 const originalGet=f.client.getProject;f.client.getProject=async()=>{throw Error('synthetic offline');};
 await assert.rejects(b.captureExpected(input),/synthetic offline/);f.client.getProject=originalGet;assert.deepEqual(m.rows.get(snapshotId),committed);
 m.rows.get(snapshotId).originals[0].blob=new Blob(['x'.repeat(committed.originals[0].blob.size)]);
 await assert.rejects(b.captureExpected(input),/CLOUD_BASE_CORRUPT|CLOUD_ORIGINAL_MISMATCH/);
 assert.equal(m.rows.size,1,'failed retry does not delete corrupt evidence');
 }
 {
 const m=memoryBase(),b=Base.create({indexedDB:m.indexedDB,dbName:'cloud-base-dev-exact-postcommit',enableDevelopment:true,subtle:webcrypto.subtle});
 const input={...args,expectedSnapshot:structuredClone(f.c.remote)};
 m.afterCommit=()=>{f.c.getHook=()=>({...structuredClone(f.c.remote),revision:3});};
 await assert.rejects(b.captureExpected(input),/EXPECTED_MISMATCH/);m.afterCommit=null;f.c.getHook=null;
 assert.equal(m.rows.size,1,'remote advance after add leaves unresolved snapshot');
 assert.equal(m.rows.get(snapshotId).snapshot.revision,2);
 assert.equal((await b.captureExpected(input)).observedRevision,2);
 }
 const networkBefore=f.c.reads;const reread=await make().read(snapshotId);assert.deepEqual(reread,result);assert.equal(f.c.reads,networkBefore,'read revalidates locally, without claiming current remote freshness');
 result.project.memo.freeNote='caller edit';result.originals[0].blob=new Blob(['caller edit']);assert.deepEqual(await store.read(snapshotId),reread);
 await assert.rejects(store.capture(args),/CLOUD_BASE_EXISTS/);assert.deepEqual(memory.rows.get(snapshotId),saved);
 assert.equal(await store.read(secondId),null);
 // A second revision is a separate historical snapshot, never a replacement.
 f.c.remote.revision=3;f.c.session.revision=3;const second=await store.capture({...args,snapshotId:secondId});assert.equal(second.observedRevision,3);assert.equal((await store.read(snapshotId)).observedRevision,2);assert.equal(memory.rows.size,2);
 assert.deepEqual(memory.rows.get(snapshotId),saved);
 for(const secret of ['fixture-password','a'.repeat(64)])assert.ok(!JSON.stringify([...memory.rows.values()]).includes(secret));
 // Commit failure must leave both metadata and all original blobs absent.
 const quotaMemory=memoryBase(),quota=Base.create({indexedDB:quotaMemory.indexedDB,dbName:'cloud-base-dev-quota',enableDevelopment:true,subtle:webcrypto.subtle});quotaMemory.failNextCommit=true;
 await assert.rejects(quota.capture(args),{name:'QuotaExceededError'});assert.equal(quotaMemory.rows.size,0);
 const badId='not-a-uuid';await assert.rejects(store.read(badId),/CLOUD_BASE_INPUT/);await assert.rejects(store.capture({...args,snapshotId:badId}),/CLOUD_BASE_INPUT/);
 const abort=new AbortController();abort.abort();await assert.rejects(store.read(snapshotId,{signal:abort.signal}),/CLOUD_BASE_CANCELLED/);await assert.rejects(store.capture({...args,snapshotId:secondId,signal:abort.signal}),/CLOUD_BASE_CANCELLED/);
 // Limits are enforced before persistence and on reads with stricter budgets.
 const count=memory.rows.size;await assert.rejects(make({maxTotalBytes:1}).capture({...args,snapshotId:'66666666-6666-4666-8666-666666666666'}),/CLOUD_(BASE|LATEST)_SIZE_LIMIT/);assert.equal(memory.rows.size,count);
 await assert.rejects(make({maxBytes:1}).read(snapshotId),/CLOUD_BASE_SIZE_LIMIT/);
 // Network, revision races, and original corruption never produce a row.
 for(const mode of ['offline','race','corrupt']){
  const isolated=memoryBase(),target=Base.create({indexedDB:isolated.indexedDB,dbName:'cloud-base-dev-failure',enableDevelopment:true,subtle:webcrypto.subtle}),g=await fixture();
  if(mode==='offline')g.c.getHook=()=>{throw Error('synthetic offline');};
  if(mode==='race')g.c.getHook=n=>{const r=structuredClone(g.c.remote);if(n===2)r.document.project.memo.freeNote='remote edit';return r;};
  if(mode==='corrupt')g.c.downloadHook=path=>new Blob([new Uint8Array(g.originals.get(path).size)]);
  await assert.rejects(target.capture({snapshotId,projectId,client:g.client,masterPassword:'fixture-password'}));assert.equal(isolated.rows.size,0);
 }
 // A client can reuse and later mutate its response object. Capturing the
 // reviewed snapshot must isolate it before the next asynchronous callback.
 const mutableMemory=memoryBase(),mutableStore=Base.create({indexedDB:mutableMemory.indexedDB,dbName:'cloud-base-dev-mutable',enableDevelopment:true,subtle:webcrypto.subtle}),mutableFixture=await fixture();
 const sharedRemote=structuredClone(mutableFixture.c.remote);mutableFixture.c.getHook=n=>n===1?sharedRemote:structuredClone(mutableFixture.c.remote);
 mutableFixture.c.sessionHook=()=>{sharedRemote.document.project.memo.freeNote='mutated outside';return structuredClone(mutableFixture.c.session);};
 const frozen=await mutableStore.capture({snapshotId,projectId,client:mutableFixture.client,masterPassword:'fixture-password'});
 assert.equal(frozen.project.memo.freeNote,'scientific fixture');assert.equal((await mutableStore.read(snapshotId)).project.memo.freeNote,'scientific fixture');
 // Stored corruption must not be disguised as a verified historical base.
 const alteredSnapshot=structuredClone(saved);alteredSnapshot.snapshot.document.project.memo.freeNote='valid shape, changed science';memory.rows.set(snapshotId,alteredSnapshot);
 await assert.rejects(store.read(snapshotId),{code:'CLOUD_BASE_DIGEST'});
 for(const change of [r=>{r.snapshot.token='synthetic';},r=>{r.originals[0].path='not-manifest';},r=>{r.originals.pop();},r=>{r.originals[0].id='unbound-original';}]){const broken=structuredClone(saved);change(broken);memory.rows.set(snapshotId,broken);await assert.rejects(store.read(snapshotId),{code:'CLOUD_BASE_CORRUPT'});}

 const corrupt=structuredClone(saved);corrupt.originals[0].blob=new Blob([new Uint8Array(corrupt.originals[0].blob.size)]);memory.rows.set(snapshotId,corrupt);
 await assert.rejects(store.read(snapshotId),/CLOUD_(ORIGINAL|BASE|RESTORE)_/);
 memory.rows.set(snapshotId,{...saved,unexpected:'not-reviewed'});await assert.rejects(store.read(snapshotId),/CLOUD_BASE_CORRUPT/);
 memory.rows.set(snapshotId,structuredClone(saved));
 assert.deepEqual(await make().read(snapshotId),reread);
 // Revalidation must verify both local and current remote bytes without writes.
 const fresh=await fixture(),revalidateArgs={snapshotId,client:fresh.client,masterPassword:'fixture-password'};
 const writeCount=()=>memory.operations.filter(o=>o.mode==='readwrite').length;
 const writesBefore=writeCount(),proof=await store.revalidate(revalidateArgs);
 assert.equal(proof.state,'cloud-base-revalidated');assert.equal(proof.cacheState,'revalidation-required');assert.equal(proof.snapshotSha256,saved.snapshotSha256);
 assert.equal(fresh.c.downloads.length,3);assert.equal(fresh.c.reads,2);assert.equal(writeCount(),writesBefore);assert.deepEqual(memory.rows.get(snapshotId),saved);
 for(const mutate of [r=>{r.revision++;},r=>{r.document.project.memo.freeNote='changed';},r=>{r.updated_at='2026-12-11T00:00:00Z';}]){
  const g=await fixture();mutate(g.c.remote);await assert.rejects(store.revalidate({...revalidateArgs,client:g.client}),/CLOUD_BASE_REMOTE_CHANGED/);assert.equal(g.c.downloads.length,0);
 }
 for(const boundary of ['final-remote','remote-bytes','offline','local-row','local-bytes']){
  const g=await fixture();
  if(boundary==='final-remote')g.c.getHook=n=>{const value=structuredClone(g.c.remote);if(n===2)value.revision++;return value;};
  if(boundary==='remote-bytes')g.c.downloadHook=path=>new Blob([new Uint8Array(g.originals.get(path).size)]);
  if(boundary==='offline')g.c.getHook=()=>{throw Error('synthetic offline');};
  if(boundary==='local-row'||boundary==='local-bytes')g.c.getHook=n=>{if(n===2){const changed=structuredClone(saved);if(boundary==='local-row')changed.createdAt='2026-12-08T00:00:00Z';else changed.originals[0].blob=new Blob([new Uint8Array(changed.originals[0].blob.size)]);memory.rows.set(snapshotId,changed);}return structuredClone(g.c.remote);};
  await assert.rejects(store.revalidate({...revalidateArgs,client:g.client}),/CLOUD_|synthetic offline/);memory.rows.set(snapshotId,structuredClone(saved));
 }
 const missing=await fixture();await assert.rejects(store.revalidate({...revalidateArgs,snapshotId:'99999999-9999-4999-8999-999999999999',client:missing.client}),/CLOUD_BASE_MISSING/);assert.equal(missing.c.reads,0);
 await assert.rejects(store.revalidate({...revalidateArgs,signal:abort.signal}),/CLOUD_BASE_CANCELLED/);
 assert.equal(writeCount(),writesBefore);assert.deepEqual(memory.rows.get(snapshotId),saved);
 {
 // Selection history and head form one atomic CAS; no save permission is issued.
 const sm=memoryBase(),sb=Base.create({indexedDB:sm.indexedDB,dbName:'cloud-base-dev-selections',enableDevelopment:true,subtle:webcrypto.subtle});
 const sf=await fixture();await sb.capture({snapshotId,projectId,client:sf.client,masterPassword:'fixture-password'});
 const original=structuredClone(sm.rows.get(snapshotId));
 const ids=Array.from({length:12},(_,i)=>(60+i).toString().repeat(4)+'-6666-4666-8666-666666666666');
 const params={snapshotId,projectId,client:sf.client,masterPassword:'fixture-password',expectedSelection:null};
 assert.equal(await sb.readSelection(projectId),null);
 const racers=await Promise.allSettled(ids.slice(0,2).map(selectionId=>sb.select({...params,selectionId})));
 assert.equal(racers.filter(r=>r.status==='fulfilled').length,1);assert.equal(racers.find(r=>r.status==='rejected').reason.code,'CLOUD_BASE_SELECTION_STALE');
 const first=racers.find(r=>r.status==='fulfilled').value;
 assert.equal(first.state,'recorded-cloud-base-selection');assert.equal(first.cacheState,'revalidation-required');assert.equal(first.selection.generation,1);
 assert.equal(sm.history.size,1);assert.deepEqual(await sb.readSelection(projectId),first);assert.deepEqual(sm.rows.get(snapshotId),original);
 const noNetwork={getProject(){throw Error('unexpected network');},readSession(){throw Error('unexpected network');},download(){throw Error('unexpected network');}};
 assert.deepEqual(await sb.select({...params,selectionId:first.selection.id,client:noNetwork}),first,'lost response can be recovered offline');
 await assert.rejects(sb.select({...params,selectionId:first.selection.id,snapshotId:secondId,client:noNetwork}),/CLOUD_BASE_SELECTION_REPLAY/);
 await assert.rejects(sb.select({...params,selectionId:ids[2],expectedSelection:{...first.selection,selectedAt:at},client:noNetwork}),/CLOUD_BASE_SELECTION_STALE/);
 // Both readers start at the same historical generation; one advances it.
 const second=await sb.select({...params,selectionId:ids[2],expectedSelection:first.selection});
 assert.equal(second.selection.generation,2);assert.equal(second.selection.previousSelectionId,first.selection.id);assert.match(second.selection.previousSelectionSha256,/^[a-f0-9]{64}$/);
 assert.equal(sm.history.size,2);assert.deepEqual(sm.history.get(first.selection.id),first.selection);
 assert.deepEqual(await sb.select({...params,selectionId:first.selection.id,client:noNetwork}),first);
 assert.deepEqual(await sb.readSelection(projectId),second,'old replay must not roll back the head');
 await assert.rejects(sb.select({...params,selectionId:ids[2],expectedSelection:null,client:noNetwork}),/CLOUD_BASE_SELECTION_REPLAY/);
 await assert.rejects(sb.select({...params,selectionId:ids[3],expectedSelection:first.selection,client:noNetwork}),/CLOUD_BASE_SELECTION_STALE/);
 // Cross-cloud and mutable caller inputs cannot redirect the selection.
 const otherProject='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 await assert.rejects(sb.select({...params,projectId:otherProject,selectionId:ids[3],client:noNetwork}),/CLOUD_BASE_SELECTION_INPUT/);
 await assert.rejects(sb.select({...params,projectId:otherProject,selectionId:first.selection.id,client:noNetwork}),/CLOUD_BASE_SELECTION_REPLAY/);
 const mutable=structuredClone(second.selection),changing=sb.select({...params,selectionId:ids[3],expectedSelection:mutable});mutable.generation=900;
 const third=await changing;assert.equal(third.selection.generation,3);
 // Quota/abort leaves both head and append-only history unchanged.
 sm.failNextCommit=true;await assert.rejects(sb.select({...params,selectionId:ids[4],expectedSelection:third.selection}),/quota/);
 assert.equal(sm.history.size,3);assert.deepEqual(await sb.readSelection(projectId),third);
 const abortAfterCommit=new AbortController();sm.afterCommit=()=>abortAfterCommit.abort();
 await assert.rejects(sb.select({...params,selectionId:ids[4],expectedSelection:third.selection,signal:abortAfterCommit.signal}),/CLOUD_BASE_CANCELLED/);sm.afterCommit=null;
 const fourth=await sb.select({...params,selectionId:ids[4],expectedSelection:third.selection,client:noNetwork});
 assert.equal(fourth.selection.generation,4);assert.deepEqual(await sb.readSelection(projectId),fourth);assert.equal(sm.history.size,4);
 // Refuse remote advancement, same-revision modifications and bad originals.
 for(const change of ['revision','document','blob']){
  const bad=await fixture();if(change==='revision')bad.c.remote.revision++;if(change==='document')bad.c.remote.document.project.memo.freeNote='changed';if(change==='blob')bad.c.downloadHook=p=>new Blob([new Uint8Array(bad.originals.get(p).size)]);
  await assert.rejects(sb.select({...params,selectionId:ids[5],expectedSelection:fourth.selection,client:bad.client}),/CLOUD_BASE_REMOTE_CHANGED|CLOUD_ORIGINAL_MISMATCH/);
  assert.deepEqual(await sb.readSelection(projectId),fourth);assert.equal(sm.history.size,4);
 }
 // An arbitrary writer changing metadata before CAS is refused atomically.
 sm.beforeTransaction=(names,mode)=>{if(mode==='readwrite'&&names.includes('selectionHeads')){sm.beforeTransaction=null;sm.rows.get(snapshotId).createdAt=at;}};
 await assert.rejects(sb.select({...params,selectionId:ids[5],expectedSelection:fourth.selection}),/CLOUD_BASE_LOCAL_CHANGED/);
 sm.rows.set(snapshotId,structuredClone(original));assert.deepEqual(await sb.readSelection(projectId),fourth);assert.equal(sm.history.size,4);
 // Same-size direct Blob substitution is caught after commit; the history is
 // retained as an ambiguous observation and cannot grant edit/send permission.
 sm.beforeTransaction=(names,mode)=>{if(mode==='readwrite'&&names.includes('selectionHeads')){sm.beforeTransaction=null;const o=sm.rows.get(snapshotId).originals[0];o.blob=new Blob([new Uint8Array(o.blob.size)]);}};
 await assert.rejects(sb.select({...params,selectionId:ids[5],expectedSelection:fourth.selection}),/CLOUD_ORIGINAL_MISMATCH/);
 assert.equal(sm.history.size,5);assert.equal(sm.heads.get(projectId).generation,5);
 await assert.rejects(sb.readSelection(projectId),/CLOUD_ORIGINAL_MISMATCH/);
 sm.rows.set(snapshotId,structuredClone(original));const fifth=await sb.select({...params,selectionId:ids[5],expectedSelection:fourth.selection,client:noNetwork});assert.equal(fifth.selection.generation,5);
 // Corrupt or missing head/history must not be silently recreated.
 const retainedHead=structuredClone(sm.heads.get(projectId)),historyBefore=structuredClone([...sm.history]);sm.heads.delete(projectId);
 await assert.rejects(sb.readSelection(projectId),/CLOUD_BASE_SELECTION_CORRUPT/);
 await assert.rejects(sb.select({...params,selectionId:ids[6],client:noNetwork}),/CLOUD_BASE_SELECTION_CORRUPT/);
 assert.equal(sm.heads.size,0);assert.deepEqual([...sm.history],historyBefore);
 sm.heads.set(projectId,structuredClone(first.selection));await assert.rejects(sb.readSelection(projectId),/CLOUD_BASE_SELECTION_CORRUPT/);
 sm.heads.set(projectId,retainedHead);
 const historical=structuredClone(sm.history.get(fifth.selection.id));sm.history.delete(fifth.selection.id);
 await assert.rejects(sb.readSelection(projectId),/CLOUD_BASE_SELECTION_CORRUPT/);sm.history.set(historical.id,structuredClone(historical));
 sm.history.get(historical.id).selectedAt=at;await assert.rejects(sb.readSelection(projectId),/CLOUD_BASE_SELECTION_CORRUPT/);sm.history.set(historical.id,structuredClone(historical));
 await assert.rejects(sb.select({...params,selectionId:ids[6],expectedSelection:{...fifth.selection,generation:Number.MAX_SAFE_INTEGER}}),/CLOUD_BASE_SELECTION_INPUT/);
 await assert.rejects(sb.select({...params,selectionId:ids[6],expectedSelection:undefined}),/CLOUD_BASE_SELECTION_INPUT/);
 assert.deepEqual(await sb.readSelection(projectId),fifth);assert.deepEqual(sm.rows.get(snapshotId),original);
 }
 {
 // Development working copies preserve the original base and all edit versions.
 const m=memoryBase(),b=Base.create({indexedDB:m.indexedDB,dbName:'cloud-base-dev-drafts',enableDevelopment:true,subtle:webcrypto.subtle}),f=await fixture();
 const ids=Array.from({length:24},(_,i)=>(80+i).toString(16).padStart(8,'0')+'-6666-4666-8666-666666666666');
 const remote={client:f.client,masterPassword:'fixture-password'};
 await b.capture({projectId,snapshotId,...remote});const snapshot=structuredClone(m.rows.get(snapshotId));
 const selected=(await b.select({projectId,snapshotId,selectionId:ids[0],expectedSelection:null,...remote})).selection;
 assert.equal(await b.readDraft(projectId),null);
 const attempts=ids.slice(1,3).map((commandId,i)=>({projectId,draftId:ids[3+i],ownerId:ids[5+i],commandId,expectedSelection:selected,...remote}));
 f.c.remote.revision=3;await assert.rejects(b.beginDraft(attempts[0]),/CLOUD_BASE_REMOTE_CHANGED/);f.c.remote.revision=2;
 assert.equal(m.draftHeads.size,0);assert.equal(m.draftHistory.size,0);
 m.failNextCommit=true;await assert.rejects(b.beginDraft(attempts[0]),/quota/);assert.equal(m.draftHeads.size,0);assert.equal(m.draftHistory.size,0);assert.deepEqual(m.rows.get(snapshotId),snapshot);
 const race=await Promise.allSettled(attempts.map(a=>b.beginDraft(a)));assert.equal(race.filter(r=>r.status==='fulfilled').length,1);assert.equal(race.find(r=>r.status==='rejected').reason.code,'CLOUD_DRAFT_BUSY');
 const first=race.find(r=>r.status==='fulfilled').value,begin=attempts.find(a=>a.commandId===first.draft.id),ownerId=first.draft.ownerId;
 assert.equal(first.state,'stored-working-draft');assert.equal(first.cacheState,'revalidation-required');assert.equal(first.draft.generation,1);assert.equal(first.project.id,begin.draftId);assert.equal(first.project.storageRevision,undefined);
 assert.deepEqual(first.draft.document,snapshot.snapshot.document);assert.deepEqual(first.project.rois,f.project.rois);assert.deepEqual(first.project.meta.msiRatios,f.project.meta.msiRatios);
 assert.deepEqual(await b.readDraft(projectId),first);assert.deepEqual(m.rows.get(snapshotId),snapshot);assert.equal(m.draftHistory.size,1);
 const offline={getProject(){throw Error('unexpected network');},readSession(){throw Error('unexpected network');},download(){throw Error('unexpected network');}};
 assert.deepEqual(await b.beginDraft({...begin,client:offline}),first);
 await assert.rejects(b.beginDraft({...begin,ownerId:ids[7],client:offline}),/CLOUD_DRAFT_REPLAY/);
 await assert.rejects(b.select({projectId,snapshotId,selectionId:ids[7],expectedSelection:selected,client:offline}),/CLOUD_DRAFT_BUSY/);
 assert.equal((await b.select({projectId,snapshotId,selectionId:ids[0],expectedSelection:null,client:offline})).selection.id,selected.id,'historical selection replay still works');
 const edited=structuredClone(first.draft.document);edited.project.memo.freeNote='edited draft';edited.project.meta.msiRatios.definitions[0].name='edited ratio';edited.project.rois[0].polyMsi[0]=[2,3];
 const input={projectId,ownerId,expectedDraft:first.draft,document:edited};
 const edits=await Promise.allSettled(ids.slice(8,10).map(commandId=>b.updateDraft({...input,commandId})));
 assert.equal(edits.filter(r=>r.status==='fulfilled').length,1);assert.equal(edits.find(r=>r.status==='rejected').reason.code,'CLOUD_DRAFT_STALE');
 const second=edits.find(r=>r.status==='fulfilled').value;assert.equal(second.draft.generation,2);assert.equal(second.project.memo.freeNote,'edited draft');assert.equal(second.project.meta.msiRatios.definitions[0].name,'edited ratio');assert.deepEqual(second.project.rois[0].polyMsi[0],[2,3]);
 assert.deepEqual(second.draft.document.originalManifest,snapshot.snapshot.document.originalManifest);assert.deepEqual(m.rows.get(snapshotId),snapshot);assert.deepEqual(m.draftHistory.get(first.draft.id),first.draft);
 assert.deepEqual(await b.updateDraft({...input,commandId:second.draft.id}),second);
 const nextDocument=structuredClone(second.draft.document);nextDocument.project.memo.freeNote='third draft';
 const third=await b.updateDraft({projectId,ownerId,commandId:ids[10],expectedDraft:second.draft,document:nextDocument});
 assert.deepEqual(await b.updateDraft({...input,commandId:second.draft.id}),second);assert.deepEqual(await b.beginDraft({...begin,client:offline}),first);assert.deepEqual(await b.readDraft(projectId),third,'historical retry does not roll back edited draft');
 await assert.rejects(b.updateDraft({...input,commandId:second.draft.id,document:nextDocument}),/CLOUD_DRAFT_REPLAY/);
 await assert.rejects(b.updateDraft({...input,commandId:ids[11]}),/CLOUD_DRAFT_STALE/);
 await assert.rejects(b.updateDraft({projectId,ownerId:ids[7],commandId:ids[11],expectedDraft:third.draft,document:nextDocument}),/CLOUD_DRAFT_BUSY/);
 const badManifest=structuredClone(nextDocument);badManifest.originalManifest.requestId=ids[15];
 await assert.rejects(b.updateDraft({projectId,ownerId,commandId:ids[11],expectedDraft:third.draft,document:badManifest}),/CLOUD_DRAFT_BASE/);
 const badScience=structuredClone(nextDocument);badScience.project.sections[0].meta.alignment={bySource:{x:{T_he_to_msi:[1,0,0,1,0,0]}}};
 await assert.rejects(b.updateDraft({projectId,ownerId,commandId:ids[11],expectedDraft:third.draft,document:badScience}),/CLOUD_SCIENCE_ALIGNMENT_INVALID/);
 const badRefs=structuredClone(nextDocument);delete badRefs.project.sections[0].images.HE;
 await assert.rejects(b.updateDraft({projectId,ownerId,commandId:ids[11],expectedDraft:third.draft,document:badRefs}),/CLOUD_DOCUMENT_REFERENCE/);
 const unsafe=structuredClone(nextDocument);unsafe.project.masterPassword='synthetic-secret';await assert.rejects(b.updateDraft({projectId,ownerId,commandId:ids[11],expectedDraft:third.draft,document:unsafe}),/CLOUD_DOCUMENT_/);
 assert.equal(m.draftHistory.size,3);assert.deepEqual(await b.readDraft(projectId),third);
 // Frozen input prevents an intervening caller mutation from changing payload.
 const mutableDoc=structuredClone(nextDocument),mutableExpected=structuredClone(third.draft);
 const nextPromise=b.updateDraft({projectId,ownerId,commandId:ids[11],expectedDraft:mutableExpected,document:mutableDoc});mutableDoc.project.memo.freeNote='caller mutated';mutableExpected.generation=100;
 const fourth=await nextPromise;assert.equal(fourth.draft.generation,4);assert.equal(fourth.project.memo.freeNote,'third draft');
 m.failNextCommit=true;await assert.rejects(b.updateDraft({projectId,ownerId,commandId:ids[12],expectedDraft:fourth.draft,document:nextDocument}),/quota/);assert.equal(m.draftHistory.size,4);assert.deepEqual(await b.readDraft(projectId),fourth);
 const abort=new AbortController();m.afterCommit=()=>abort.abort();const lost={projectId,ownerId,commandId:ids[12],expectedDraft:fourth.draft,document:nextDocument};
 await assert.rejects(b.updateDraft({...lost,signal:abort.signal}),/CLOUD_BASE_CANCELLED/);m.afterCommit=null;
 const fifth=await b.updateDraft(lost);assert.equal(fifth.draft.generation,5);assert.deepEqual(await b.readDraft(projectId),fifth);
 const oldHead=structuredClone(m.draftHeads.get(projectId)),history=structuredClone([...m.draftHistory]);m.draftHeads.delete(projectId);
 await assert.rejects(b.readDraft(projectId),/CLOUD_DRAFT_CORRUPT/);await assert.rejects(b.beginDraft({...begin,commandId:ids[13],client:offline}),/CLOUD_DRAFT_CORRUPT/);assert.deepEqual([...m.draftHistory],history);
 m.draftHeads.set(projectId,first.draft);await assert.rejects(b.readDraft(projectId),/CLOUD_DRAFT_CORRUPT/);m.draftHeads.set(projectId,oldHead);
 m.draftHistory.get(fifth.draft.id).document.project.memo.freeNote='corrupt history';await assert.rejects(b.readDraft(projectId),/CLOUD_DRAFT_CORRUPT/);m.draftHistory.set(fifth.draft.id,structuredClone(fifth.draft));
 const originalBlob=m.rows.get(snapshotId).originals[0].blob;m.rows.get(snapshotId).originals[0].blob=new Blob([new Uint8Array(originalBlob.size)]);
 await assert.rejects(b.readDraft(projectId),/CLOUD_ORIGINAL_MISMATCH/);m.rows.set(snapshotId,structuredClone(snapshot));
 await assert.rejects(b.updateDraft({projectId,ownerId,commandId:ids[13],expectedDraft:{...fifth.draft,generation:Number.MAX_SAFE_INTEGER},document:nextDocument}),/CLOUD_DRAFT_INPUT/);
 assert.deepEqual(await b.readDraft(projectId),fifth);assert.deepEqual(m.rows.get(snapshotId),snapshot);assert.deepEqual(m.heads.get(projectId),selected);
 }
 {
 // Creation and base replacement share the same atomic boundary.
 const m=memoryBase(),b=Base.create({indexedDB:m.indexedDB,dbName:'cloud-base-dev-draft-vs-selection',enableDevelopment:true,subtle:webcrypto.subtle}),f=await fixture(),remote={client:f.client,masterPassword:'fixture-password'};
 const selectionId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',nextSelectionId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',draftId='cccccccc-cccc-4ccc-8ccc-cccccccccccc',ownerId='dddddddd-dddd-4ddd-8ddd-dddddddddddd',commandId='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 await b.capture({projectId,snapshotId,...remote});const old=(await b.select({projectId,snapshotId,selectionId,expectedSelection:null,...remote})).selection;
 const race=await Promise.allSettled([b.beginDraft({projectId,draftId,ownerId,commandId,expectedSelection:old,...remote}),b.select({projectId,snapshotId,selectionId:nextSelectionId,expectedSelection:old,...remote})]);
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1);assert.match(race.find(r=>r.status==='rejected').reason.code,/CLOUD_DRAFT_(BUSY|STALE)/);
 const draft=await b.readDraft(projectId),selection=await b.readSelection(projectId);
 if(draft){assert.deepEqual(draft.draft.baseSelection,old);assert.deepEqual(selection.selection,old);}else assert.equal(selection.selection.id,nextSelectionId);
 }
 {
 // Reserve exactly one immutable draft generation for a future cloud save.
 // No journal, send, adoption or claim-release permission is created here.
 const ids=Array.from({length:32},(_,i)=>(160+i).toString(16).padStart(8,'0')+'-7777-4777-8777-777777777777');
 const offline={getProject(){throw Error('unexpected reservation network');},readSession(){throw Error('unexpected reservation network');},download(){throw Error('unexpected reservation network');}};
 async function setup(){
  const m=memoryBase(),b=Base.create({indexedDB:m.indexedDB,dbName:'cloud-base-dev-reservations',enableDevelopment:true,subtle:webcrypto.subtle}),f=await fixture(),remote={client:f.client,masterPassword:'fixture-password'};
  await b.capture({projectId,snapshotId,...remote});
  const selection=(await b.select({projectId,snapshotId,selectionId:ids[0],expectedSelection:null,...remote})).selection;
  const begin={projectId,draftId:ids[1],ownerId:ids[2],commandId:ids[3],expectedSelection:selection,...remote},first=await b.beginDraft(begin);
  const document=structuredClone(first.draft.document);document.project.memo.freeNote='reserved scientific draft';document.project.meta.msiRatios.definitions[0].name='reserved A/B';document.project.rois[0].polyMsi[0]=[8,9];
  const update={projectId,ownerId:ids[2],commandId:ids[4],expectedDraft:first.draft,document},second=await b.updateDraft(update);
  const args={projectId,ownerId:ids[2],requestId:ids[5],expectedDraft:second.draft,...remote};
  return {m,b,f,remote,selection,begin,first,update,second,args};
 }
 const x=await setup(),{m,b,f,args}=x,snapshot=structuredClone(m.rows.get(snapshotId)),draftHistory=structuredClone([...m.draftHistory]);
 assert.equal(await b.readSaveReservation(projectId),null);
 await assert.rejects(b.reserveDraftSave({...args,requestId:x.second.draft.document.originalManifest.requestId}),/CLOUD_SAVE_RESERVATION_INPUT/);
 await assert.rejects(b.readSaveReservation('invalid-id'),/CLOUD_SAVE_RESERVATION_INPUT/);
 const reads=f.c.reads,downloads=f.c.downloads.length;
 const reserved=await b.reserveDraftSave(args),r=reserved.reservation;
 assert.equal(reserved.state,'reserved-draft-save');assert.equal(reserved.cacheState,'revalidation-required');assert.equal(r.state,'reserved');
 assert.equal(r.id,args.requestId);assert.equal(r.projectId,projectId);assert.equal(r.draftId,x.second.draft.draftId);assert.deepEqual(r.draft,x.second.draft);
 assert.match(r.draftSha256,/^[a-f0-9]{64}$/);assert.match(r.payloadSha256,/^[a-f0-9]{64}$/);
 assert.equal(f.c.reads-reads,2);assert.equal(f.c.downloads.length-downloads,3,'every original is freshly verified before reservation');
 assert.deepEqual(Object.keys(r.payload).sort(),['assetPaths','displayName','document','expectedRevision','projectId','requestId']);
 assert.equal(r.payload.expectedRevision,2);assert.equal(r.payload.requestId,args.requestId);assert.equal(r.payload.projectId,projectId);
 assert.equal(r.payload.displayName,x.second.draft.document.project.displayName);
 const expectedDoc=structuredClone(x.second.draft.document);expectedDoc.originalManifest.requestId=args.requestId;
 assert.deepEqual(r.payload.document,expectedDoc);assert.deepEqual(r.payload.assetPaths,snapshot.snapshot.asset_paths);
 assert.deepEqual(r.payload.document.originalManifest.assets,x.second.draft.document.originalManifest.assets,'retagging a request never rewrites original storage paths');
 assert.deepEqual(r.payload.document.project,x.second.draft.document.project,'scientific edits are preserved exactly');
 assert.deepEqual(m.rows.get(snapshotId),snapshot);assert.deepEqual([...m.draftHistory],draftHistory);assert.deepEqual(m.heads.get(projectId),x.selection);
 assert.equal(m.saveReservations.size,1);assert.deepEqual(await b.readDraft(projectId),x.second);
 for(const secret of ['fixture-password','a'.repeat(64)])assert.ok(!JSON.stringify(r).includes(secret));
 // Historical identity adapter uses the real verified base store, never a
 // draft generation masquerading as the frozen original storage revision.
 const Provenance=require('../viewer/cloud-update-provenance.js');
 const {pendingDigest}=require('../viewer/cloud-save-preflight.js');
 const initialInput={projectId,requestId,expectedRevision:0,localId:'origin-local',expectedStorageRevision:40,displayName:snapshot.snapshot.display_name,document:structuredClone(snapshot.snapshot.document),assetPaths:snapshot.snapshot.asset_paths};
 initialInput.document.originalManifest.requestId=requestId;
 const initialHash=await pendingDigest(initialInput,{subtle:webcrypto.subtle});
 const marker={id:'cloud-adoption-v1:'+projectId,protocol:1,kind:'cloud-adoption-development',localId:'origin-local',projectId,requestId,remoteRevision:1,expectedStorageRevision:40,payloadSha256:initialHash,adoptedStorageRevision:41,committedAt:at};
 const fence={id:'cloud-write-fence-v1:origin-local',protocol:1,kind:'cloud-write-fence-development',marker,createdAt:at};
 const authority={id:'cloud-authority-v1:origin-local',protocol:1,kind:'cloud-authority-development',authority:'cloud',projectId,localId:'origin-local',requestId,verifiedRevision:1,payloadSha256:initialHash,localStorageRevision:41,marker,fence,receipt:{protocol:1,id:projectId,request_id:requestId,revision:1,updated_at:at},dbVersion:7,writerProtocol:1,cachePolicy:'revalidate-before-use',committedAt:at};
 const initialHistory={protocol:1,projectId,state:'resolved',createdAt:at,input:initialInput,resolution:{protocol:1,kind:'cloud-authority-resolution-development',authority,observedRevision:1,cacheState:'verified-at-observation',resolvedAt:at}};
 const provenanceArgs={enableDevelopment:true,projectId,baseStore:b,initialHistory,subtle:webcrypto.subtle};
 const ops=m.operations.length,cloudReads=f.c.reads,historyCopy=structuredClone(initialHistory);
 const proof=await Provenance.prepare(provenanceArgs);
 assert.equal(proof.state,'prepared-historical-update-provenance');assert.equal(proof.cacheState,'revalidation-required');
 assert.deepEqual(proof.binding.origin,{localId:'origin-local',initialRequestId:requestId,frozenStorageRevision:41});
 assert.equal(proof.binding.workingCopy.generation,2);assert.equal(proof.binding.workingCopy.draftId,r.draftId);assert.equal(proof.binding.workingCopy.cloudRevision,2);
 assert.deepEqual(proof.binding.reservation,r);assert.deepEqual(proof.binding.initialHistory,historyCopy);assert.match(proof.bindingSha256,/^[a-f0-9]{64}$/);
 assert.ok(m.operations.slice(ops).every(op=>op.mode==='readonly'));assert.equal(f.c.reads,cloudReads);
 assert.deepEqual(await Provenance.prepare(provenanceArgs),proof,'no new timestamp or nondeterministic identity on replay');
 const mutable=structuredClone(initialHistory),inflight=Provenance.prepare({...provenanceArgs,initialHistory:mutable});mutable.input.document.project.memo.freeNote='caller mutation';assert.deepEqual(await inflight,proof);
 await assert.rejects(Provenance.prepare({...provenanceArgs,enableDevelopment:false}),/DISABLED/);
 await assert.rejects(Provenance.prepare({...provenanceArgs,projectId:ids[20]}),/SCOPE/);
 const badHistory=structuredClone(initialHistory);badHistory.input.document.project.memo.freeNote='history corruption';await assert.rejects(Provenance.prepare({...provenanceArgs,initialHistory:badHistory}),/DIGEST/);
 const future=structuredClone(initialHistory);future.resolution.observedRevision=3;future.resolution.cacheState='refresh-required';await assert.rejects(Provenance.prepare({...provenanceArgs,initialHistory:future}),/SCOPE/);
 const aborted=new AbortController();aborted.abort();await assert.rejects(Provenance.prepare({...provenanceArgs,signal:aborted.signal}),/CANCELLED/);
 await assert.rejects(Provenance.prepare({...provenanceArgs,baseStore:{readSaveReservation:async()=>null}}),/MISSING/);
 let provenanceReads=0;await assert.rejects(Provenance.prepare({...provenanceArgs,baseStore:{readSaveReservation:async(...args)=>{const value=await b.readSaveReservation(...args);if(++provenanceReads===2)value.reservation.createdAt='2026-12-10T00:00:00Z';return value;}}}),/CHANGED/);
 const keptBlob=m.rows.get(snapshotId).originals[0].blob;m.rows.get(snapshotId).originals[0].blob=new Blob([new Uint8Array(keptBlob.size)]);
 await assert.rejects(Provenance.prepare(provenanceArgs),/CLOUD_ORIGINAL_MISMATCH/);m.rows.get(snapshotId).originals[0].blob=keptBlob;
 assert.deepEqual(initialHistory,historyCopy);assert.deepEqual([...m.draftHistory],draftHistory);assert.deepEqual(m.saveReservations.get(r.id),r);
 const networkAfter=f.c.reads;
 const restarted=Base.create({indexedDB:m.indexedDB,dbName:'cloud-base-dev-reservations',enableDevelopment:true,subtle:webcrypto.subtle});
 assert.deepEqual(await restarted.readSaveReservation(projectId),reserved);assert.deepEqual(await restarted.reserveDraftSave({...args,client:offline}),reserved);assert.equal(f.c.reads,networkAfter);
 assert.deepEqual(await b.beginDraft({...x.begin,client:offline}),x.first);assert.deepEqual(await b.updateDraft(x.update),x.second,'historical edit retry remains read-only');
 const newEdit={...x.update,commandId:ids[6],expectedDraft:x.second.draft};
 await assert.rejects(b.updateDraft(newEdit),/CLOUD_DRAFT_RESERVED/);
 await assert.rejects(b.reserveDraftSave({...args,requestId:ids[7],client:offline}),/CLOUD_DRAFT_RESERVED/);
 const altered=structuredClone(args.expectedDraft);altered.document.project.memo.freeNote='changed same request';
 await assert.rejects(b.reserveDraftSave({...args,expectedDraft:altered,client:offline}),/CLOUD_SAVE_RESERVATION_REPLAY/);
 await assert.rejects(b.reserveDraftSave({...args,ownerId:ids[7],client:offline}),/CLOUD_DRAFT_BUSY/);
 const row=structuredClone(m.saveReservations.get(r.id));reserved.reservation.payload.document.project.memo.freeNote='caller changed return';
 assert.deepEqual((await b.readSaveReservation(projectId)).reservation,row,'returned evidence is detached');
 assert.deepEqual(m.rows.get(snapshotId),snapshot);assert.deepEqual([...m.draftHistory],draftHistory);
 // The project reference and reservation commit together and remain separate
 // from immutable history. A missing/altered pointer is never auto-repaired.
 const savedHead={projectId,requestId:row.id,selectionGeneration:row.draft.baseSelection.generation};
 assert.deepEqual(m.requestHeads.get(projectId),savedHead);
 for(const changedHead of [null,{...savedHead,requestId:ids[15]},{...savedHead,selectionGeneration:savedHead.selectionGeneration+1},{...savedHead,projectId:ids[15]},{...savedHead,extra:true}]){
  if(changedHead)m.requestHeads.set(projectId,changedHead);else m.requestHeads.delete(projectId);
  await assert.rejects(b.readSaveReservation(projectId),/CLOUD_REQUEST_HEAD_CORRUPT/);
  await assert.rejects(b.reserveDraftSave({...args,client:offline}),/CLOUD_REQUEST_HEAD_CORRUPT/);
  assert.deepEqual((await b.readRequestHistory(projectId,row.id)).reservation,row,'history is readable without trusting a current reference');
  assert.deepEqual(m.requestHeads.get(projectId),changedHead||undefined,'reads do not repair a missing reference');
 }
 m.requestHeads.set(projectId,savedHead);
 const duplicate={...structuredClone(row),id:ids[15],draftId:ids[15]};m.saveReservations.set(duplicate.id,duplicate);
 await assert.rejects(b.readActiveSaveReservation(projectId),/CLOUD_REQUEST_CATALOG_CORRUPT/);
 m.saveReservations.delete(duplicate.id);
 m.saveReservations.delete(row.id);await assert.rejects(b.readDraft(projectId),/CLOUD_REQUEST_HEAD_CORRUPT/);m.saveReservations.set(row.id,structuredClone(row));
 assert.deepEqual((await b.readSaveReservation(projectId)).reservation,row);
 // Persisted corruption or original substitution must fail read verification.
 for(const mutate of [v=>{v.payload.document.project.memo.freeNote='corrupt payload';},v=>{v.payload.expectedRevision++;},v=>{v.draftSha256='0'.repeat(64);},v=>{v.payloadSha256='0'.repeat(64);},v=>{v.draftId=ids[15];},v=>{v.unreviewed=true;}]){
  const bad=structuredClone(row);mutate(bad);m.saveReservations.set(row.id,bad);
  await assert.rejects(b.readSaveReservation(projectId),/CLOUD_SAVE_RESERVATION_(CORRUPT|DIGEST)/);
 }
 m.saveReservations.set(row.id,structuredClone(row));
 const blob=m.rows.get(snapshotId).originals[0];blob.blob=new Blob([new Uint8Array(blob.blob.size)]);
 await assert.rejects(b.readSaveReservation(projectId),/CLOUD_ORIGINAL_MISMATCH/);assert.equal(m.saveReservations.size,1);m.rows.set(snapshotId,structuredClone(snapshot));
 assert.deepEqual((await b.readSaveReservation(projectId)).reservation,row);
 // New requests never use stale caller, stale cloud, or failed original checks.
 for(const boundary of ['stale-draft','remote-revision','remote-same-revision','remote-blob','offline','quota','cancel']){
  const y=await setup(),savedRows=structuredClone([...y.m.rows]),savedDrafts=structuredClone([...y.m.draftHistory]);let input=y.args;
  if(boundary==='stale-draft')input={...input,expectedDraft:y.first.draft};
  if(boundary==='remote-revision')y.f.c.remote.revision++;
  if(boundary==='remote-same-revision')y.f.c.remote.document.project.memo.freeNote='changed remotely';
  if(boundary==='remote-blob')y.f.c.downloadHook=p=>new Blob([new Uint8Array(y.f.originals.get(p).size)]);
  if(boundary==='offline')input={...input,client:offline};
  if(boundary==='quota')y.m.failNextCommit=true;
  if(boundary==='cancel'){const a=new AbortController();a.abort();input={...input,signal:a.signal};}
  await assert.rejects(y.b.reserveDraftSave(input),/CLOUD_DRAFT_STALE|CLOUD_BASE_REMOTE_CHANGED|CLOUD_ORIGINAL_MISMATCH|unexpected reservation network|quota|CLOUD_BASE_CANCELLED/);
  assert.equal(y.m.saveReservations.size,0);assert.equal(y.m.requestHeads.size,0);assert.deepEqual([...y.m.rows],savedRows);assert.deepEqual([...y.m.draftHistory],savedDrafts);
 }
 // Caller mutation during asynchronous verification cannot change the frozen save.
 const y=await setup(),expected=structuredClone(y.args.expectedDraft),pending=y.b.reserveDraftSave({...y.args,expectedDraft:expected});
 expected.document.project.memo.freeNote='mutated after call';expected.generation=300;
 const frozen=await pending;assert.deepEqual(frozen.reservation.draft,y.second.draft);assert.equal(frozen.reservation.payload.document.project.memo.freeNote,'reserved scientific draft');
 // Competing request IDs and an edit race share the same transaction boundary.
 for(const mode of ['different-request','same-request','edit']){
  const z=await setup();const other=mode==='edit'?z.b.updateDraft({...z.update,commandId:ids[8],expectedDraft:z.second.draft}):z.b.reserveDraftSave({...z.args,requestId:mode==='same-request'?z.args.requestId:ids[8]});
  const outcomes=await Promise.allSettled([z.b.reserveDraftSave(z.args),other]);
  if(mode==='same-request'){assert.equal(outcomes.filter(o=>o.status==='fulfilled').length,2);assert.deepEqual(outcomes[0].value,outcomes[1].value);}
  else {assert.equal(outcomes.filter(o=>o.status==='fulfilled').length,1);assert.match(outcomes.find(o=>o.status==='rejected').reason.code,/CLOUD_DRAFT_(RESERVED|STALE)/);}
  if(z.m.saveReservations.size){assert.equal(z.m.saveReservations.size,1);assert.equal(z.m.requestHeads.size,1);assert.equal(z.m.requestHeads.get(projectId).requestId,[...z.m.saveReservations.values()][0].id);assert.equal(z.m.draftHeads.get(projectId).generation,2);assert.deepEqual([...z.m.saveReservations.values()][0].draft,z.second.draft);}
  else {assert.equal(mode,'edit');assert.equal(z.m.draftHeads.get(projectId).generation,3);}
 }
 // Force an edit after reservation's initial read but before its final CAS.
 const duringRemote=await setup();let editedDuringRemote=false;
 duringRemote.f.c.getHook=async()=>{
  if(!editedDuringRemote){editedDuringRemote=true;await duringRemote.b.updateDraft({...duringRemote.update,commandId:ids[11],expectedDraft:duringRemote.second.draft});}
  return structuredClone(duringRemote.f.c.remote);
 };
 await assert.rejects(duringRemote.b.reserveDraftSave(duringRemote.args),/CLOUD_DRAFT_STALE/);
 assert.equal(duringRemote.m.saveReservations.size,0);assert.equal(duringRemote.m.draftHeads.get(projectId).generation,3);
 // Conversely, a reservation that commits during edit verification must stop
 // that already-started edit in the final transaction, not just on entry.
 const duringEdit=await setup();let checkedDocuments=0,releaseEdit,enteredEdit;
 const editPaused=new Promise(r=>{enteredEdit=r;}),editGate=new Promise(r=>{releaseEdit=r;});
 const guardedSubtle={async digest(algorithm,data){
  if(new TextDecoder().decode(data).startsWith('cloud-working-document-v1\n')&&++checkedDocuments===3){enteredEdit();await editGate;}
  return webcrypto.subtle.digest(algorithm,data);
 }};
 const editor=Base.create({indexedDB:duringEdit.m.indexedDB,dbName:'cloud-base-dev-reservations',enableDevelopment:true,subtle:guardedSubtle});
 const editing=editor.updateDraft({...duringEdit.update,commandId:ids[12],expectedDraft:duringEdit.second.draft});
 await editPaused;await duringEdit.b.reserveDraftSave(duringEdit.args);releaseEdit();
 await assert.rejects(editing,/CLOUD_DRAFT_RESERVED/);assert.equal(duringEdit.m.draftHeads.get(projectId).generation,2);assert.equal(duringEdit.m.draftHistory.size,2);
 // Snapshot metadata altered between verification and CAS never gains a row.
 const metadataRace=await setup();metadataRace.m.beforeTransaction=(names,mode)=>{
  if(mode==='readwrite'&&names.includes('saveReservations')){metadataRace.m.beforeTransaction=null;metadataRace.m.rows.get(snapshotId).createdAt=at;}
 };
 await assert.rejects(metadataRace.b.reserveDraftSave(metadataRace.args),/CLOUD_BASE_LOCAL_CHANGED/);assert.equal(metadataRace.m.saveReservations.size,0);
 // Lost response is recoverable with the identical request even while offline.
 const lost=await setup(),a=new AbortController();lost.m.afterCommit=()=>a.abort();
 await assert.rejects(lost.b.reserveDraftSave({...lost.args,signal:a.signal}),/CLOUD_BASE_CANCELLED/);lost.m.afterCommit=null;
 assert.equal(lost.m.saveReservations.size,1);assert.equal(lost.m.requestHeads.size,1);const retained=structuredClone([...lost.m.saveReservations.values()][0]);
 assert.deepEqual((await lost.b.reserveDraftSave({...lost.args,client:offline})).reservation,retained);assert.equal(lost.m.saveReservations.size,1);
 await assert.rejects(lost.b.reserveDraftSave({...lost.args,requestId:ids[9],client:offline}),/CLOUD_DRAFT_RESERVED/);
 // A direct same-size Blob change during CAS is detected after commit. Keep the
 // unresolved reservation and block new editing; never pretend it was rolled back.
 const changed=await setup(),original=structuredClone(changed.m.rows.get(snapshotId));
 changed.m.beforeTransaction=(names,mode)=>{if(mode==='readwrite'&&names.includes('saveReservations')){changed.m.beforeTransaction=null;const o=changed.m.rows.get(snapshotId).originals[0];o.blob=new Blob([new Uint8Array(o.blob.size)]);}};
 await assert.rejects(changed.b.reserveDraftSave(changed.args),/CLOUD_ORIGINAL_MISMATCH/);assert.equal(changed.m.saveReservations.size,1);
 await assert.rejects(changed.b.updateDraft({...changed.update,commandId:ids[10],expectedDraft:changed.second.draft}),/CLOUD_DRAFT_RESERVED/);
 changed.m.rows.set(snapshotId,original);assert.equal((await changed.b.reserveDraftSave({...changed.args,client:offline})).reservation.id,changed.args.requestId);
 }
 // Atomic adoption closes work but preserves every original/history/reservation.
 {
 const ids=Array.from({length:5},(_,i)=>`aaaaaaaa-aaaa-4aaa-8aaa-${String(i+1).padStart(12,'0')}`);
 async function setup(){
  const m=memoryBase(),f=await fixture(),b=Base.create({indexedDB:m.indexedDB,dbName:'cloud-base-dev-adoption',enableDevelopment:true,subtle:webcrypto.subtle});
  const net={client:f.client,masterPassword:'fixture-password'};
  await b.capture({...net,projectId,snapshotId});
  const selection=(await b.select({...net,projectId,snapshotId,selectionId:ids[0],expectedSelection:null})).selection;
  const draft=(await b.beginDraft({...net,projectId,draftId:ids[1],ownerId:ids[2],commandId:ids[3],expectedSelection:selection})).draft;
  const reservation=(await b.reserveDraftSave({...net,projectId,ownerId:ids[2],requestId:ids[4],expectedDraft:draft})).reservation;
  f.c.remote={...f.c.remote,revision:3,document:structuredClone(reservation.payload.document)};f.c.session.revision=3;
  await b.captureExpected({...net,snapshotId:ids[4],expectedSnapshot:f.c.remote});
  return {m,f,b,selection,draft,reservation,args:{...net,expectedReservation:reservation,expectedSnapshot:structuredClone(f.c.remote),proposalSha256:'a'.repeat(64)}};
 }
 // A reserved request has verifiable history even before result adoption.
 const pendingHistory=await setup();
 const pendingRecord=await pendingHistory.b.readRequestHistory(projectId,ids[4]);
 assert.deepEqual(pendingRecord,{state:'verified-cloud-request-history',cacheState:'revalidation-required',projectId,requestId:ids[4],reservation:pendingHistory.reservation,adoption:null,closure:null,termination:null});
 assert.equal(await pendingHistory.b.readRequestHistory(projectId,secondId),null);
 await assert.rejects(pendingHistory.b.readRequestHistory(secondId,ids[4]),/HISTORY_SCOPE/);
 await assert.rejects(pendingHistory.b.readRequestHistory(projectId,'bad'),/HISTORY_INPUT/);
 const stopped=new AbortController();stopped.abort();
 await assert.rejects(pendingHistory.b.readRequestHistory(projectId,ids[4],{signal:stopped.signal}),/CANCELLED/);
 const x=await setup(),before={drafts:structuredClone([...x.m.draftHistory]),reservations:structuredClone([...x.m.saveReservations]),rows:structuredClone([...x.m.rows])};
 const both=await Promise.all([x.b.adoptReservedResult(x.args),x.b.adoptReservedResult(x.args)]);
 assert.deepEqual(both[0],both[1]);const result=both[0];assert.equal(result.state,'recorded-cloud-result-adoption');assert.equal(x.m.resultAdoptions.size,1);
 assert.deepEqual((await x.b.readSelection(projectId)).selection,result.adoption.selection);assert.equal(await x.b.readDraft(projectId),null);
 assert.deepEqual((await x.b.readSaveReservation(projectId)).reservation,x.reservation);assert.deepEqual(await x.b.readResultAdoption(projectId),result);
 assert.deepEqual([...x.m.draftHistory],before.drafts);assert.deepEqual([...x.m.saveReservations],before.reservations);assert.deepEqual([...x.m.rows],before.rows);
 await assert.rejects(x.b.beginDraft({...x.args,projectId,draftId:ids[1],ownerId:ids[2],commandId:secondId,expectedSelection:result.adoption.selection}),/CLOUD_DRAFT_BUSY/);
 await assert.rejects(x.b.adoptReservedResult({...x.args,proposalSha256:'b'.repeat(64)}),/CLOUD_ADOPTION_REPLAY/);
 x.f.c.remote.revision++;
 await assert.rejects(x.b.adoptReservedResult(x.args),/CLOUD_BASE_EXPECTED_MISMATCH/);assert.deepEqual(await x.b.readResultAdoption(projectId),result);
 for(const mode of ['quota','cancel','advance','stale','corrupt']){
  const y=await setup(),controller=new AbortController();
  if(mode==='quota')y.m.failNextCommit=true;
  if(mode==='stale'){const bad=structuredClone(y.args.expectedReservation);bad.createdAt='2026-01-01T00:00:00Z';y.args.expectedReservation=bad;}
  if(mode==='cancel'||mode==='advance')y.m.afterCommit=()=>{if(mode==='cancel')controller.abort();else y.f.c.remote.revision++;};
  if(mode==='corrupt')y.m.beforeTransaction=(names,access)=>{if(access==='readwrite'){y.m.beforeTransaction=null;const o=y.m.rows.get(ids[4]).originals[0];o.blob=new Blob([new Uint8Array(o.blob.size)]);}};
  await assert.rejects(y.b.adoptReservedResult({...y.args,signal:controller.signal}),/quota|CLOUD_BASE_CANCELLED|CLOUD_BASE_EXPECTED_MISMATCH|CLOUD_ADOPTION_STALE|CLOUD_ORIGINAL_MISMATCH/);
  const committed=['cancel','advance','corrupt'].includes(mode);assert.equal(y.m.resultAdoptions.size,committed?1:0);assert.equal(y.m.history.size,committed?2:1);assert.equal(y.m.saveReservations.size,1);assert.equal(y.m.draftHistory.size,1);
  if(mode==='cancel'){y.m.afterCommit=null;const recovered=await y.b.adoptReservedResult(y.args);assert.deepEqual(recovered.adoption,[...y.m.resultAdoptions.values()][0]);}
 }
 // Base closure correspondence is immutable and leaves every occupied/history row.
 for(const mode of ['normal','quota','cancel','advance','stale','corrupt','guard','input']){
  const z=await setup(),adopted=await z.b.adoptReservedResult(z.args),controller=new AbortController();
  const preserved={drafts:structuredClone([...z.m.draftHistory]),reservations:structuredClone([...z.m.saveReservations]),adoptions:structuredClone([...z.m.resultAdoptions]),heads:structuredClone([...z.m.heads])};
  const input={expectedAdoption:structuredClone(adopted.adoption),closureIntentSha256:'c'.repeat(64),proposalSha256:'d'.repeat(64),client:z.f.client,masterPassword:'fixture-password',signal:controller.signal};
  assert.equal(await z.b.readResultClosure(projectId),null);
  if(mode==='quota')z.m.failNextCommit=true;
  if(mode==='cancel'||mode==='advance')z.m.afterCommit=()=>{if(mode==='cancel')controller.abort();else z.f.c.remote.revision++;};
  if(mode==='stale')input.expectedAdoption.proposalSha256='f'.repeat(64);
  if(mode==='guard')input.beforeCommit=()=>{throw Error('synthetic guard changed');};
  if(mode==='corrupt')z.m.beforeTransaction=(names,access)=>{if(access==='readwrite'){z.m.beforeTransaction=null;const o=z.m.rows.get(ids[4]).originals[0];o.blob=new Blob([new Uint8Array(o.blob.size)]);}};
  const operation=z.b.recordResultClosure(input);if(mode==='input')input.expectedAdoption.adoptedAt='mutated';
  if(mode==='normal'||mode==='input'){
   const saved=await operation;assert.equal(saved.state,'recorded-cloud-base-result-closure');assert.equal(saved.cacheState,'revalidation-required');
   const retry={...input,expectedAdoption:adopted.adoption};assert.deepEqual(await z.b.recordResultClosure(retry),saved);assert.deepEqual(await z.b.readResultClosure(projectId),saved);
   const race=await Promise.all([z.b.recordResultClosure(retry),z.b.recordResultClosure(retry)]);assert.deepEqual(race,[saved,saved]);
   await assert.rejects(z.b.recordResultClosure({...retry,proposalSha256:'e'.repeat(64)}),/CLOUD_CLOSURE_REPLAY/);
   const row=z.m.resultClosures.get(ids[4]);row.proposalSha256='e'.repeat(64);await assert.rejects(z.b.readResultClosure(projectId),/CLOUD_CLOSURE_CORRUPT/);
  }else{
   const error={quota:/quota/,cancel:/CLOUD_BASE_CANCELLED/,advance:/CLOUD_BASE_REMOTE_CHANGED/,stale:/CLOUD_CLOSURE_STALE/,corrupt:/CLOUD_ORIGINAL_MISMATCH/,guard:/synthetic guard changed/}[mode];await assert.rejects(operation,error);
   assert.equal(z.m.resultClosures.size,['cancel','advance','corrupt'].includes(mode)?1:0);
   if(mode==='cancel'){z.m.afterCommit=null;const saved=structuredClone(z.m.resultClosures.get(ids[4]));const recovered=await z.b.recordResultClosure({...input,signal:undefined});assert.deepEqual(recovered.closure,saved);}
  }
  assert.deepEqual([...z.m.draftHistory],preserved.drafts);assert.deepEqual([...z.m.saveReservations],preserved.reservations);assert.deepEqual([...z.m.resultAdoptions],preserved.adoptions);assert.deepEqual([...z.m.heads],preserved.heads);
 }
 // Logical reservation termination preserves the original row and every byte.
 for(const mode of ['normal','quota','cancel','advance','stale','corrupt','guard','input','race','hash-cancel']){
  const z=await setup(),adopted=await z.b.adoptReservedResult(z.args);
  const closure=(await z.b.recordResultClosure({expectedAdoption:adopted.adoption,closureIntentSha256:'c'.repeat(64),proposalSha256:'d'.repeat(64),client:z.f.client,masterPassword:'fixture-password'})).closure;
  const prior=structuredClone({drafts:[...z.m.draftHistory],reservations:[...z.m.saveReservations],adoptions:[...z.m.resultAdoptions],heads:[...z.m.heads],closures:[...z.m.resultClosures]});
  const controller=new AbortController(),input={expectedAdoption:structuredClone(adopted.adoption),expectedClosure:structuredClone(closure),terminalJournalSha256:'e'.repeat(64),client:z.f.client,masterPassword:'fixture-password',signal:controller.signal};
  assert.equal(await z.b.readReservationTermination(projectId),null);assert.deepEqual(await z.b.readActiveSaveReservation(projectId),await z.b.readSaveReservation(projectId));
  if(mode==='quota')z.m.failNextCommit=true;
  if(mode==='cancel'||mode==='advance')z.m.afterCommit=()=>{if(mode==='cancel')controller.abort();else z.f.c.remote.revision++;};
  if(mode==='stale')input.expectedClosure.proposalSha256='f'.repeat(64);
  if(mode==='guard')input.beforeCommit=()=>{throw Error('synthetic termination guard');};
  if(mode==='corrupt')z.m.beforeTransaction=(names,access)=>{if(access==='readwrite'){z.m.beforeTransaction=null;const o=z.m.rows.get(ids[4]).originals[0];o.blob=new Blob([new Uint8Array(o.blob.size)]);}};
  let b=z.b;
  if(mode==='hash-cancel')b=Base.create({indexedDB:z.m.indexedDB,dbName:'cloud-base-dev-unit',enableDevelopment:true,subtle:{digest:async(a,v)=>{if(new TextDecoder().decode(v).startsWith('cloud-base-reservation-termination-v1'))controller.abort();return webcrypto.subtle.digest(a,v);}}});
  const operation=b.terminateSaveReservation(input);if(mode==='input'){input.expectedAdoption.adoptedAt='mutated';input.expectedClosure.recordedAt='mutated';}
  if(['normal','input','race'].includes(mode)){
   const competing=mode==='race'?b.terminateSaveReservation(input):null;
   const saved=await operation;if(competing)assert.deepEqual(await competing,saved);
   assert.equal(saved.state,'terminated-cloud-save-reservation-history');assert.equal(saved.cacheState,'revalidation-required');
   const retry={...input,expectedAdoption:adopted.adoption,expectedClosure:closure};assert.deepEqual(await b.terminateSaveReservation(retry),saved);
   assert.deepEqual(await b.readReservationTermination(projectId),saved);assert.equal(await b.readActiveSaveReservation(projectId),null);
   assert.deepEqual((await b.readSaveReservation(projectId)).reservation,adopted.adoption.reservation);
   await assert.rejects(b.beginDraft({projectId,ownerId:adopted.adoption.reservation.draft.ownerId,draftId:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',commandId:'ffffffff-ffff-4fff-8fff-ffffffffffff',expectedSelection:adopted.adoption.selection,client:z.f.client,masterPassword:'fixture-password'}),/CLOUD_DRAFT_BUSY/);
   await assert.rejects(b.terminateSaveReservation({...retry,terminalJournalSha256:'f'.repeat(64)}),/TERMINATION_REPLAY/);
   assert.throws(()=>Base.validateReservationTerminationRecord({...saved.termination,extra:true}),/TERMINATION_CORRUPT/);
   if(mode==='normal'){
    const expectedHistory={state:'verified-cloud-request-history',cacheState:'revalidation-required',projectId,requestId:ids[4],reservation:adopted.adoption.reservation,adoption:adopted.adoption,closure,termination:saved.termination};
    const reads=z.f.c.reads,ops=z.m.operations.length;
    assert.deepEqual(await b.readRequestHistory(projectId,ids[4]),expectedHistory);
    assert.ok(z.m.operations.slice(ops).every(o=>o.mode==='readonly'));
    assert.equal(z.f.c.reads,reads,'historical reading never contacts remote');
    // Historical reads are independent of current pointers, even if these are
    // unavailable. This is not permission to edit under corrupt current state.
    const head=z.m.heads.get(projectId),draftHead=z.m.draftHeads.get(projectId),requestHead=z.m.requestHeads.get(projectId);
    z.m.heads.delete(projectId);z.m.draftHeads.delete(projectId);z.m.requestHeads.delete(projectId);
    assert.deepEqual(await b.readRequestHistory(projectId,ids[4]),expectedHistory);
    z.m.heads.set(projectId,head);z.m.draftHeads.set(projectId,draftHead);z.m.requestHeads.set(projectId,requestHead);
    const result=await b.readRequestHistory(projectId,ids[4]);result.reservation.createdAt='changed caller';
    assert.deepEqual(await b.readRequestHistory(projectId,ids[4]),expectedHistory);
    for(const [store,key] of [[z.m.saveReservations,ids[4]],[z.m.resultAdoptions,ids[4]],[z.m.resultClosures,ids[4]],[z.m.draftHistory,z.reservation.draft.id],[z.m.history,z.selection.id],[z.m.history,ids[4]],[z.m.rows,snapshotId],[z.m.rows,ids[4]]]){
     const row=store.get(key);store.delete(key);
     await assert.rejects(b.readRequestHistory(projectId,ids[4]),/HISTORY_CORRUPT|BASE_MISSING/);
     store.set(key,row);
    }
    for(const id of [snapshotId,ids[4]]){
     const row=structuredClone(z.m.rows.get(id)),o=z.m.rows.get(id).originals[0];o.blob=new Blob([new Uint8Array(o.blob.size)]);
     await assert.rejects(b.readRequestHistory(projectId,ids[4]),/ORIGINAL_MISMATCH/);z.m.rows.set(id,row);
    }
    // A validly-shaped terminal row changed while hashing must not be returned.
    let changed=false;
    const racing=Base.create({indexedDB:z.m.indexedDB,dbName:'cloud-base-dev-history',enableDevelopment:true,subtle:{async digest(a,v){
     if(!changed){changed=true;z.m.reservationTerminations.get(ids[4]).terminalJournalSha256='f'.repeat(64);}
     return webcrypto.subtle.digest(a,v);
    }}});
    await assert.rejects(racing.readRequestHistory(projectId,ids[4]),/HISTORY_CHANGED/);
    z.m.reservationTerminations.set(ids[4],structuredClone(saved.termination));
    // Replacing a Blob with equal metadata at the reread is detected too.
    let readsOfHistory=0;const targetCopy=structuredClone(z.m.rows.get(ids[4]));
    z.m.beforeTransaction=names=>{if(!names.includes('selectionHeads')&&names.includes('saveReservations')&&++readsOfHistory===2){const o=z.m.rows.get(ids[4]).originals[0];o.blob=new Blob([new Uint8Array(o.blob.size)]);}};
    await assert.rejects(b.readRequestHistory(projectId,ids[4]),/ORIGINAL_MISMATCH/);
    z.m.beforeTransaction=null;z.m.rows.set(ids[4],targetCopy);
    assert.deepEqual(await b.readRequestHistory(projectId,ids[4]),expectedHistory);
   }
   const stored=z.m.reservationTerminations.get(ids[4]);stored.terminatedAt='2026-12-12T00:00:00Z';await assert.rejects(b.readReservationTermination(projectId),/TERMINATION_CORRUPT/);await assert.rejects(b.readActiveSaveReservation(projectId),/TERMINATION_CORRUPT/);
  }else{
   await assert.rejects(operation,{quota:/quota/,cancel:/CANCELLED/,advance:/REMOTE_CHANGED/,stale:/TERMINATION_STALE/,corrupt:/ORIGINAL_MISMATCH/,guard:/synthetic termination guard/,'hash-cancel':/CANCELLED/}[mode]);
   assert.equal(z.m.reservationTerminations.size,['cancel','advance','corrupt'].includes(mode)?1:0);
   if(mode==='cancel'||mode==='advance'){z.m.afterCommit=null;const stored=structuredClone(z.m.reservationTerminations.get(ids[4]));assert.deepEqual((await b.readReservationTermination(projectId)).termination,stored);assert.equal(await b.readActiveSaveReservation(projectId),null);}
  }
  assert.deepEqual({drafts:[...z.m.draftHistory],reservations:[...z.m.saveReservations],adoptions:[...z.m.resultAdoptions],heads:[...z.m.heads],closures:[...z.m.resultClosures]},prior);
 }
 // Repeated generations retain all request histories and originals.
 const cycleFixture=await setup(),cb=cycleFixture.b,cm=cycleFixture.m,cf=cycleFixture.f,net={client:cf.client,masterPassword:'fixture-password'};
 async function completeBase(reservation){
  const adopted=await cb.adoptReservedResult({...net,expectedReservation:reservation,expectedSnapshot:structuredClone(cf.c.remote),proposalSha256:'a'.repeat(64)});
  const closure=await cb.recordResultClosure({...net,expectedAdoption:adopted.adoption,closureIntentSha256:'b'.repeat(64),proposalSha256:'c'.repeat(64)});
  await cb.terminateSaveReservation({...net,expectedAdoption:adopted.adoption,expectedClosure:closure.closure,terminalJournalSha256:'d'.repeat(64)});
  return cb.readRequestHistory(projectId,reservation.id);
 }
 let completed=await completeBase(cycleFixture.reservation);const completedRows=[structuredClone(completed)],firstSnapshots=structuredClone([...cm.rows]);
 const cycleId=n=>'bbbbbbbb-bbbb-4bbb-8bbb-'+String(n).padStart(12,'0');
 for(let cycle=1;cycle<=3;cycle++){
  const baseId=cycleId(cycle*10),input={...net,projectId,snapshotId:baseId,selectionId:cycleId(cycle*10+1),draftId:cycleId(cycle*10+2),ownerId:cycleId(cycle*10+3),commandId:cycleId(cycle*10+4),expectedHistory:completed};
  await cb.capture({...net,projectId,snapshotId:baseId});
  const before={heads:structuredClone([...cm.heads]),drafts:structuredClone([...cm.draftHeads]),history:structuredClone([...cm.history]),commands:structuredClone([...cm.draftHistory])};
  if(cycle===1){
   cm.failNextCommit=true;await assert.rejects(cb.beginNextDraft(input),/quota/);
   assert.deepEqual({heads:[...cm.heads],drafts:[...cm.draftHeads],history:[...cm.history],commands:[...cm.draftHistory]},before);
   await assert.rejects(cb.beginNextDraft({...input,client:{...cf.client,getProject:async()=>{throw Error('offline');}}}),/offline/);
   await assert.rejects(cb.beginNextDraft({...input,beforeCommit:async()=>{throw Error('guard changed');}}),/guard changed/);
   const stale=structuredClone(completed);stale.termination.terminatedAt='2026-12-12T00:00:00Z';await assert.rejects(cb.beginNextDraft({...input,expectedHistory:stale}),/CYCLE_STALE/);
   const abort=new AbortController();cm.afterCommit=()=>abort.abort();await assert.rejects(cb.beginNextDraft({...input,signal:abort.signal}),/CANCELLED/);cm.afterCommit=null;
  }
  const frozen=structuredClone(input.expectedHistory),startedPromise=cb.beginNextDraft({...input,expectedHistory:frozen});frozen.termination.terminatedAt='changed caller';
  const started=await startedPromise;
  assert.equal(started.draft.generation,completed.reservation.draft.generation+1);assert.equal(started.draft.baseSelection.generation,completed.adoption.selection.generation+1);
  const noNetwork={getProject(){throw Error('unexpected retry network');},readSession(){throw Error('unexpected retry network');},download(){throw Error('unexpected retry network');}};
  assert.deepEqual(await cb.beginNextDraft({...input,client:noNetwork}),started);
  assert.deepEqual(await cb.readDraft(projectId),started);
  await assert.rejects(cb.beginNextDraft({...input,commandId:cycleId(cycle*10+9),draftId:cycleId(cycle*10+8)}),/CYCLE_STALE/);
  const document=structuredClone(started.draft.document);document.project.displayName='Cycle '+cycle;
  const edited=await cb.updateDraft({projectId,ownerId:input.ownerId,commandId:cycleId(cycle*10+5),expectedDraft:started.draft,document});
  assert.deepEqual(await cb.beginNextDraft({...input,client:noNetwork}),started,'historical retry never rewinds a later edit');assert.deepEqual(await cb.readDraft(projectId),edited);
  const reserved=await cb.reserveDraftSave({...net,projectId,ownerId:input.ownerId,requestId:cycleId(cycle*10+6),expectedDraft:edited.draft});
  assert.equal(cm.requestHeads.get(projectId).requestId,reserved.reservation.id);
  await assert.rejects(cb.updateDraft({projectId,ownerId:input.ownerId,commandId:cycleId(cycle*10+7),expectedDraft:edited.draft,document}),/DRAFT_RESERVED/);
  cf.c.remote={...cf.c.remote,revision:cf.c.remote.revision+1,display_name:reserved.reservation.payload.displayName,document:structuredClone(reserved.reservation.payload.document),asset_paths:reserved.reservation.payload.assetPaths};cf.c.session.revision=cf.c.remote.revision;
  completed=await completeBase(reserved.reservation);completedRows.push(structuredClone(completed));
  for(const h of completedRows)assert.deepEqual(await cb.readRequestHistory(projectId,h.requestId),h);
  assert.equal(await cb.readDraft(projectId),null);assert.equal(await cb.readActiveSaveReservation(projectId),null);
 }
 assert.equal(cm.saveReservations.size,4);assert.equal(cm.resultAdoptions.size,4);assert.equal(cm.reservationTerminations.size,4);
 for(const [id,row] of firstSnapshots)assert.deepEqual(cm.rows.get(id),row);
 const y=await setup(),expected=structuredClone(y.args.expectedReservation),pending=y.b.adoptReservedResult({...y.args,expectedReservation:expected});expected.createdAt='wrong';await pending;
 y.m.resultAdoptions.get(ids[4]).proposalSha256='b'.repeat(64);await assert.rejects(y.b.readResultAdoption(projectId),/CLOUD_ADOPTION_DIGEST/);
 }
 console.log('Cloud base store: PASS (atomic immutable snapshots, concurrent duplicate rejection, scientific/original revalidation, offline restart, quota rollback, separate revisions, cancellation, limits, corruption, credentials, draft generation CAS, immutable edit recovery and frozen save reservation recovery)');
}
module.exports={fixture,memoryBase};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
