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
 const rows=new Map(),operations=[];let tail=Promise.resolve();
 const control={rows,operations,failNextCommit:false};
 const db={close(){},transaction(name,mode){
  assert.equal(name,'snapshots');let release,done=false,count=0,draft;
  const previous=tail;tail=new Promise(r=>{release=r;});
  const ready=previous.then(()=>{draft=new Map([...rows].map(([k,v])=>[k,structuredClone(v)]));});
  const tx={error:null,abort(){if(done)return;done=true;tx.onabort?.();release();},objectStore(store){
   assert.equal(store,'snapshots');
   function issue(op,value){
    const req={};count++;
    ready.then(()=>setImmediate(()=>{
     if(done)return;
     try{
      operations.push({op,mode});
      if(op==='get')req.result=structuredClone(draft.get(value));
      else if(op==='getAll')req.result=structuredClone([...draft.values()]);
      else {
       assert.equal(mode,'readwrite');
       if(op==='add'&&draft.has(value.id))throw Error('ConstraintError');
       draft.set(value.id,structuredClone(value));
      }
      req.onsuccess?.();
     }catch(e){req.error=tx.error=e;req.onerror?.();tx.abort();}
     count--;
     if(!count&&!done)setImmediate(()=>{
      if(done||count)return;
      if(control.failNextCommit){control.failNextCommit=false;tx.error=Object.assign(Error('quota'),{name:'QuotaExceededError'});tx.abort();return;}
      done=true;if(mode==='readwrite'){rows.clear();for(const [k,v] of draft)rows.set(k,structuredClone(v));}
      tx.oncomplete?.();release();
     });
    }));return req;
   }
   return {get:id=>issue('get',id),getAll:()=>issue('getAll'),put:r=>issue('put',r),add:r=>issue('add',r)};
  }};return tx;
 }};
 control.indexedDB={open(name,version){assert.match(name,/^cloud-base-dev-/);assert.equal(version,1);const req={};setImmediate(()=>{req.result=db;req.onsuccess?.();});return req;}};
 return control;
}
const snapshotId='44444444-4444-4444-8444-444444444444',secondId='55555555-5555-4555-8555-555555555555';
async function main(){
 const memory=memoryBase(),make=extra=>Base.create({indexedDB:memory.indexedDB,dbName:'cloud-base-dev-unit',enableDevelopment:true,subtle:webcrypto.subtle,...extra});
 assert.throws(()=>Base.create({indexedDB:memory.indexedDB,dbName:'cloud-base-dev-unit'}),/CLOUD_BASE_DISABLED/);
 for(const dbName of ['desi-projects','cloud-update-dev-unit','fixture-resolution-journal','cloud-base-dev-'])assert.throws(()=>make({dbName}),/CLOUD_BASE_INPUT/);
 const store=make();assert.deepEqual(Object.keys(store).sort(),['capture','read','revalidate'],'no adoption, current pointer, edits, release or delete');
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
 console.log('Cloud base store: PASS (atomic immutable snapshots, concurrent duplicate rejection, scientific/original revalidation, offline restart, quota rollback, separate revisions, cancellation, limits, corruption, credentials)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
