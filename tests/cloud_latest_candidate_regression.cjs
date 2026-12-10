'use strict';
const assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const {buildManifest}=require('../viewer/cloud-integrity.js'),{serialize}=require('../viewer/cloud-document.js');
const ratio=require('../viewer/msi-ratio-model.js');
const {verifyLatestCloud}=require('../viewer/cloud-latest-candidate.js');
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
async function main(){
 let f=await fixture();const before=structuredClone(f.c.remote),out=await verifyLatestCloud(f.args);
 assert.equal(out.state,'verified-cloud-candidate');assert.equal(out.cacheState,'verified-at-observation');assert.equal(out.projectId,projectId);assert.equal(out.observedRevision,2);
 assert.equal(out.project.id,'detached-latest');assert.ok(!Object.hasOwn(out.project,'storageRevision'));
 assert.equal(out.assetCount,3);assert.equal(out.totalBytes,[...f.originals.values()].reduce((n,b)=>n+b.size,0));
 assert.equal(f.c.reads,2);assert.equal(f.c.sessions,1);assert.equal(f.c.downloads.length,3);assert.equal(new Set(f.c.downloads).size,3,'shared MSI original is downloaded once');
 assert.deepEqual(out.project.sections[0].meta,f.project.sections[0].meta);assert.deepEqual(out.project.meta.msiRatios,f.project.meta.msiRatios);assert.deepEqual(out.project.rois,f.project.rois);
 assert.equal(out.project.sections[0].msiSeries.MSI_A.blobId,out.project.sections[0].msiSeries.MSI_B.blobId);
 assert.equal(out.project.sections[0].msiSeries.MSI_A.blobId,out.project.sections[0].msiFiles.f.blobId);
 const again=serialize({project:{...out.project,storageRevision:0},projectId,manifest:f.manifest,referenceBindings:refsOf(out.project),expectedStorageRevision:0});
 assert.deepEqual(again.document,f.saved.document,'every scientific field survives detached reconstruction');
 assert.equal(out.originals.length,3);assert.equal(new Set(out.originals.map(r=>r.id)).size,3);
 for(const original of out.originals){assert.deepEqual(Object.keys(original).sort(),['blob','id','path']);assert.equal(await original.blob.text(),await f.originals.get(original.path).text());}
 assert.deepEqual(f.c.remote,before,'caller response is never mutated');assert.ok(!JSON.stringify(out).includes('fixture-password'));assert.ok(!JSON.stringify(out).includes('a'.repeat(64)));
 out.project.memo.freeNote='caller edits detached candidate';assert.deepEqual(f.c.remote,before);

 // Corrected alignment contracts and a newer cloud revision remain exact.
 f=await fixture({modernAlignment:true});f.c.remote.revision=7;f.c.session.revision=7;
 const modern=await verifyLatestCloud(f.args);assert.equal(modern.observedRevision,7);assert.deepEqual(modern.project.sections[0].meta,f.project.sections[0].meta);
 f=await fixture({modernAlignment:true});f.c.remote.document.project.sections[0].meta.alignment.HE.bySource.x.frame.key='';
 await assert.rejects(verifyLatestCloud(f.args),/CLOUD_SCIENCE_ALIGNMENT_INVALID/);
 // Extra RPC/session fields must never become candidate metadata or secrets.
 f=await fixture();f.c.remote.masterPassword='rpc-secret';f.c.remote.unknown={token:'unknown-secret'};f.c.session.extraToken='session-extra-secret';
 const clean=await verifyLatestCloud(f.args);for(const secret of ['rpc-secret','unknown-secret','session-extra-secret'])assert.ok(!JSON.stringify(clean).includes(secret));

 // Feature gating and malformed caller settings refuse all network access.
 for(const overrides of [{enableDevelopment:false},{enableDevelopment:undefined},{projectId:'bad'},{candidateId:'bad/id'},{masterPassword:''},{maxBytes:0},{maxBytes:1.2},{maxTotalBytes:0},{maxTotalBytes:Number.MAX_SAFE_INTEGER+1}]){
  f=await fixture();await assert.rejects(verifyLatestCloud({...f.args,...overrides}),/CLOUD_LATEST_(DISABLED|INPUT|SIZE_LIMIT)/);assert.equal(f.c.reads,0);
 }
 // Invalid document identity, schema, reference set and scientific contracts
 // cannot reach the original transport or issue a read capability.
 const invalid=[
  r=>{r.id=requestId;},r=>{r.protocol=2;},r=>{r.revision=0;},r=>{r.revision=1.5;},r=>{r.revision=Number.MAX_SAFE_INTEGER+1;},r=>{r.updated_at='invalid';},
  r=>{r.display_name='mismatched';},r=>{r.document.schema='unknown';},r=>{r.document.project.storageRevision=7;},r=>{r.document.project.masterPassword='secret';},r=>{r.document.project.unreviewedField='unknown';},
  r=>{r.asset_paths=[];},r=>{r.asset_paths.push(r.asset_paths[0]);},r=>{r.document.project.sections[0].images.HE.cloudAssetPath='not-a-manifest-path';},
  r=>{r.document.originalManifest.projectId=requestId;}
 ];
 for(const change of invalid){f=await fixture();change(f.c.remote);await assert.rejects(verifyLatestCloud(f.args),/CLOUD_(LATEST_REMOTE|DOCUMENT_|MANIFEST_|SCIENCE_)/);assert.equal(f.c.sessions,0);assert.equal(f.c.downloads.length,0);}
 for(const change of [r=>{r.document.project.meta.msiRatios.schemaVersion=99;},r=>{r.document.project.sections[0].meta.alignment=r.document.project.sections[0].meta.alignment.HE;}]){f=await fixture();change(f.c.remote);await assert.rejects(verifyLatestCloud(f.args),/CLOUD_SCIENCE_/);}
 for(const bad of [null,{}, {protocol:1,id:projectId,revision:2}]){f=await fixture();f.c.remote=bad;await assert.rejects(verifyLatestCloud(f.args),/CLOUD_LATEST_REMOTE/);assert.equal(f.c.sessions,0);}

 // Size limits cover distinct bytes, before session or download. A valid
 // manifest may contain safe per-file values whose sum would overflow.
 for(const limits of [{maxBytes:10},{maxTotalBytes:30}]){
  f=await fixture();await assert.rejects(verifyLatestCloud({...f.args,...limits}),{code:'CLOUD_LATEST_SIZE_LIMIT'});assert.equal(f.c.sessions,0);assert.equal(f.c.downloads.length,0);
 }
 f=await fixture();f.c.remote.document.originalManifest.assets[0].bytes=Number.MAX_SAFE_INTEGER;
 await assert.rejects(verifyLatestCloud({...f.args,maxBytes:Number.MAX_SAFE_INTEGER,maxTotalBytes:Number.MAX_SAFE_INTEGER}),{code:'CLOUD_LATEST_SIZE_LIMIT'});assert.equal(f.c.sessions,0);
 f=await fixture();for(const asset of f.c.remote.document.originalManifest.assets)asset.bytes=100*1024*1024;
 await assert.rejects(verifyLatestCloud(f.args),{code:'CLOUD_LATEST_SIZE_LIMIT'});assert.equal(f.c.sessions,0);
 f=await fixture();f.c.remote.document.originalManifest.assets[0].bytes=256*1024*1024+1;
 await assert.rejects(verifyLatestCloud(f.args),{code:'CLOUD_LATEST_SIZE_LIMIT'});assert.equal(f.c.sessions,0);

 for(const edit of [s=>{s.project_id=requestId;},s=>{s.revision=3;},s=>{s.protocol=2;},s=>{s.bucket='public';},s=>{s.token='bad';},s=>{s.expires_at=at;}]){
  f=await fixture();edit(f.c.session);await assert.rejects(verifyLatestCloud(f.args),{code:'CLOUD_LATEST_SESSION'});assert.equal(f.c.downloads.length,0);
 }
 f=await fixture();f.c.session=null;await assert.rejects(verifyLatestCloud(f.args),{code:'CLOUD_LATEST_SESSION'});assert.equal(f.c.downloads.length,0);
 for(const kind of ['missing','same-size-corrupt','truncated','overrun']){
  f=await fixture();f.c.downloadHook=path=>{const b=f.originals.get(path);return kind==='missing'?null:kind==='same-size-corrupt'?new Blob([new Uint8Array(b.size)]):kind==='truncated'?b.slice(0,b.size-1):new Blob([b,'x']);};
  await assert.rejects(verifyLatestCloud(f.args),/CLOUD_(ORIGINAL_|RESTORE_|LATEST_)/);assert.equal(f.c.reads,1);
 }
 // Final same-revision payload changes are as unsafe as revision changes.
 for(const change of [r=>{r.revision=3;},r=>{r.document.project.memo.freeNote='remote edit';},r=>{r.updated_at='2026-12-10T00:00:00Z';},r=>{r.asset_paths.reverse();}]){
  f=await fixture();f.c.getHook=n=>{const value=structuredClone(f.c.remote);if(n===2)change(value);return value;};
  await assert.rejects(verifyLatestCloud(f.args),{code:'CLOUD_LATEST_REMOTE_CHANGED'});assert.equal(f.c.reads,2);
 }
 // An async client may hand out a mutable response object; freeze it before
 // later callbacks can mutate its document or capability.
 f=await fixture();const sharedResponse=structuredClone(f.c.remote),sharedSession=structuredClone(f.c.session);
 f.c.getHook=n=>n===1?sharedResponse:structuredClone(f.c.remote);
 f.c.sessionHook=()=>{sharedResponse.document.project.memo.freeNote='changed externally';return sharedSession;};
 f.c.downloadHook=path=>{sharedSession.token='b'.repeat(64);return f.originals.get(path);};
 const frozen=await verifyLatestCloud(f.args);assert.equal(frozen.project.memo.freeNote,'scientific fixture');

 for(const boundary of ['before','first-read','session','download','hash','final-read']){
  f=await fixture();const ac=new AbortController(),args={...f.args,signal:ac.signal};
  if(boundary==='before')ac.abort();
  if(boundary==='first-read'||boundary==='final-read')f.c.getHook=n=>{if(n===(boundary==='first-read'?1:2))ac.abort();return structuredClone(f.c.remote);};
  if(boundary==='session')f.c.sessionHook=()=>{ac.abort();return structuredClone(f.c.session);};
  if(boundary==='download')f.c.downloadHook=path=>{ac.abort();return f.originals.get(path);};
  if(boundary==='hash')args.subtle={digest:async(...a)=>{ac.abort();return webcrypto.subtle.digest(...a);}};
  await assert.rejects(verifyLatestCloud(args),/CLOUD_(LATEST|INTEGRITY|RESTORE)_CANCELLED/);
  if(boundary==='before')assert.equal(f.c.reads,0);
 }
 for(const phase of ['first-read','session','download','final-read']){
  f=await fixture();const offline=()=>{throw Error('synthetic offline');};
  if(phase==='first-read'||phase==='final-read')f.c.getHook=n=>{if(n===(phase==='first-read'?1:2))offline();return structuredClone(f.c.remote);};
  if(phase==='session')f.c.sessionHook=offline;if(phase==='download')f.c.downloadHook=offline;
  await assert.rejects(verifyLatestCloud(f.args),/synthetic offline/);
 }
 console.log('Latest cloud candidate: PASS (revision 2 detached science, mixed original generations, exact readback, original hashes, bounded transfers, session scope, immutable snapshots, cancellation, no writes)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
