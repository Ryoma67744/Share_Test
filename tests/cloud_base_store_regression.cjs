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
 const rows=new Map(),heads=new Map(),history=new Map(),draftHeads=new Map(),draftHistory=new Map(),operations=[],stores={snapshots:rows,selectionHeads:heads,selectionHistory:history,draftHeads,draftHistory};let tail=Promise.resolve();
 const control={rows,heads,history,draftHeads,draftHistory,operations,failNextCommit:false,beforeTransaction:null,afterCommit:null};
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
      else {
       assert.equal(mode,'readwrite');const key=['selectionHeads','draftHeads'].includes(store)?value.projectId:value.id;
       if(op==='add'&&draft.has(key))throw Error('ConstraintError');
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
   return {get:id=>issue('get',id),getAll:()=>issue('getAll'),put:r=>issue('put',r),add:r=>issue('add',r),index:n=>{assert.equal(n,'byProject');return {getAll:id=>issue('byProject',id)};}};
  }};return tx;
 }};
 control.indexedDB={open(name,version){assert.match(name,/^cloud-base-dev-/);assert.equal(version,3);const req={};setImmediate(()=>{req.result=db;req.onsuccess?.();});return req;}};
 return control;
}
const snapshotId='44444444-4444-4444-8444-444444444444',secondId='55555555-5555-4555-8555-555555555555';
async function main(){
 const memory=memoryBase(),make=extra=>Base.create({indexedDB:memory.indexedDB,dbName:'cloud-base-dev-unit',enableDevelopment:true,subtle:webcrypto.subtle,...extra});
 assert.throws(()=>Base.create({indexedDB:memory.indexedDB,dbName:'cloud-base-dev-unit'}),/CLOUD_BASE_DISABLED/);
 for(const dbName of ['desi-projects','cloud-update-dev-unit','fixture-resolution-journal','cloud-base-dev-'])assert.throws(()=>make({dbName}),/CLOUD_BASE_INPUT/);
 const store=make();assert.deepEqual(Object.keys(store).sort(),['beginDraft','capture','read','readDraft','readSelection','revalidate','select','updateDraft'],'no authority adoption, send, release or delete');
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
 console.log('Cloud base store: PASS (atomic immutable snapshots, concurrent duplicate rejection, scientific/original revalidation, offline restart, quota rollback, separate revisions, cancellation, limits, corruption, credentials, draft generation CAS and immutable edit recovery)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
