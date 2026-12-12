'use strict';
// Synthetic read-only cloud responses over an isolated local fixture origin.
// No Supabase, IndexedDB persistence, journal, upload or real research data.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),{createHash}=require('node:crypto');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const scripts=['project-archive.js','msi-ratio-model.js','cloud-migration-preview.js','cloud-integrity.js','cloud-document.js','cloud-scientific-restore.js','cloud-latest-candidate.js'].map(n=>'viewer/'+n);
const sources=new Map(scripts.map(n=>['/'+n,fs.readFileSync(path.join(root,n),'utf8')]));
const harness=`<!doctype html><meta charset="utf-8"><title>Latest cloud candidate fixture</title>${scripts.map(n=>'<script src="/'+n+'"></script>').join('')}<script>
window.setup=async()=>{
 const projectId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';
 const numerator={blobId:'msi',sourceFileId:'stable-source',kind:'parquet',colIdx:1,name:'A'},denominator={...numerator,colIdx:2,name:'B'};
 const binding={numerator:MsiRatioModel.makeInputRef(numerator,'MSI_A'),denominator:MsiRatioModel.makeInputRef(denominator,'MSI_B'),coordinateConfirmed:true};
 const source={id:'source-local',storageRevision:7,displayName:'Synthetic latest',meta:{msiRatios:{schemaVersion:1,definitions:[{id:'ratio',name:'A/B',revision:1,operation:'divide',calculationVersion:'msi-ratio-v1',numeratorPolicy:'nonnegative',invalidPolicy:'exclude',denominatorMin:0,bindings:{s:binding}}]},roiMedia:{items:[{id:'p',blobId:'photo'}]}},sections:[{id:'s',ordinal:1,meta:{alignment:{HE:{bySource:{x:{T_he_to_msi:[1,0,0,1,2,3]}}}}},images:{HE:{blobId:'he'}},msiSeries:{MSI_A:numerator,MSI_B:denominator},msiFiles:{f:{blobId:'msi'}}}],rois:[{sectionId:'s',colorKey:'roi',polyMsi:[[0,0],[1,0],[1,1]]}],memo:{freeNote:'Retain all scientific fields'}};
 const referenceBindings=[{label:'s/images/HE',blobId:'he'},{label:'s/msiSeries/MSI_A',blobId:'msi'},{label:'s/msiSeries/MSI_B',blobId:'msi'},{label:'s/msiFiles/f',blobId:'msi'},{label:'roiMedia/p',blobId:'photo'}];
 const originals={he:new Blob(['he']),msi:new Blob(['msi']),photo:new Blob(['photo'])};
 const manifest=await CloudIntegrity.buildManifest({projectId,requestId,references:referenceBindings,readBlob:async id=>({id,blob:originals[id]})});
 const saved=CloudDocument.serialize({project:source,projectId,manifest,referenceBindings,expectedStorageRevision:7});
 const byPath=new Map();for(const ref of referenceBindings)byPath.set(manifest.entries.find(e=>e.label===ref.label).path,originals[ref.blobId]);
 const remote={protocol:1,id:projectId,revision:2,display_name:saved.displayName,document:saved.document,asset_paths:saved.assetPaths,updated_at:'2026-12-10T00:00:00Z',masterPassword:'synthetic-remote-secret',privateDebug:'synthetic-response-metadata'};
 const session={protocol:1,bucket:'cloud-originals-v1',token:'a'.repeat(64),expires_at:new Date(Date.now()+600000).toISOString(),project_id:projectId,revision:2,privateDebug:'synthetic-session-metadata'};
 window.control={remote,session,source,manifest,byPath,reads:0,sessions:0,downloads:[],writes:0,mode:null};
 const forbidden=()=>{control.writes++;throw Error('unexpected write or real network');};
 window.fetch=forbidden;
 IDBFactory.prototype.open=forbidden;IDBFactory.prototype.deleteDatabase=forbidden;
 for(const method of ['setItem','removeItem','clear'])Storage.prototype[method]=forbidden;
 window.args={enableDevelopment:true,masterPassword:'synthetic-master-secret',projectId,candidateId:'detached-candidate',client:{
  getProject:async(pw,id)=>{
   if(pw!=='synthetic-master-secret'||id!==projectId)throw Error('wrong read scope');
   control.reads++;const observed=structuredClone(control.remote);
   if(control.mode==='same-revision-race'&&control.reads===2)observed.document.project.memo.freeNote='concurrent scientific change';
   if(control.mode==='revision-race'&&control.reads===2)observed.revision=3;
   return observed;
  },
  readSession:async(pw,id,revision)=>{
   if(pw!=='synthetic-master-secret'||id!==projectId||revision!==2)throw Error('wrong session scope');
   control.sessions++;return structuredClone(control.session);
  },
  download:async(id,lease,assetPath,options)=>{
   if(id!==projectId||lease.token!==control.session.token||lease.revision!==2)throw Error('wrong download scope');
   const blob=control.byPath.get(assetPath);if(!blob||options.expectedBytes!==blob.size)throw Error('wrong download manifest size');
   control.downloads.push(assetPath);
   if(control.mode==='corrupt')return new Blob(['x'.repeat(blob.size)]);
   return blob;
  },
  saveProject:forbidden,upload:forbidden,createProject:forbidden
 }};
 return {source:structuredClone(source),totalBytes:manifest.assets.reduce((n,a)=>n+a.bytes,0),assetCount:manifest.assets.length,entries:manifest.entries.length};
};
window.attempt=async options=>{
 try{window.latestResult=await CloudLatestCandidate.verifyLatestCloud({...args,...options});return {result:latestResult};}
 catch(error){return {error:error.code||error.message};}
};
window.describe=async()=>({
 ...latestResult,
 originals:await Promise.all(latestResult.originals.map(async record=>({...record,blob:undefined,text:await record.blob.text(),bytes:record.blob.size,hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await record.blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('')})))
});
window.ready=true;
</script>`;
async function main(){
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://fixture');
  if(sources.has(url.pathname)){res.setHeader('Content-Type','text/javascript');res.end(sources.get(url.pathname));}
  else if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(harness);}
  else{res.statusCode=404;res.end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({headless:true,channel:'chromium',executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  const page=await browser.newPage(),errors=[],external=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(!request.url().startsWith(origin+'/'))external.push(request.url());});
  await page.goto(origin);await page.waitForFunction(()=>window.ready);
  const source=await page.evaluate(()=>setup());
  assert.equal(source.assetCount,3);assert.equal(source.entries,5);assert.equal(source.totalBytes,10);
  const success=await page.evaluate(()=>attempt());assert.equal(success.error,undefined);
  const candidate=await page.evaluate(()=>describe());
  assert.equal(candidate.state,'verified-cloud-candidate');assert.equal(candidate.cacheState,'verified-at-observation');assert.equal(candidate.observedRevision,2);
  assert.equal(candidate.project.id,'detached-candidate');assert.ok(!('storageRevision' in candidate.project));
  assert.equal(candidate.assetCount,3);assert.equal(candidate.totalBytes,10);assert.equal(candidate.originals.length,3);
  for(const original of candidate.originals){
   assert.equal(original.bytes,Buffer.byteLength(original.text));assert.equal(original.hash,createHash('sha256').update(original.text).digest('hex'));
   assert.match(original.id,/^detached-candidate-cloud-original-\d+$/);
  }
  assert.deepEqual(candidate.originals.map(x=>x.text).sort(),['he','msi','photo']);
  const section=candidate.project.sections[0],msi=candidate.originals.find(x=>x.text==='msi');
  assert.equal(section.msiSeries.MSI_A.blobId,msi.id);assert.equal(section.msiSeries.MSI_B.blobId,msi.id);assert.equal(section.msiFiles.f.blobId,msi.id);
  assert.deepEqual(candidate.project.rois,source.source.rois);assert.deepEqual(candidate.project.meta.msiRatios,source.source.meta.msiRatios);
  assert.deepEqual(section.meta.alignment,source.source.sections[0].meta.alignment);assert.deepEqual(candidate.project.memo,source.source.memo);
  const returnedKeys=await page.evaluate(()=>({result:Object.keys(latestResult).sort(),originals:latestResult.originals.map(x=>Object.keys(x).sort())}));
  assert.deepEqual(returnedKeys.result,['assetCount','cacheState','observedRevision','originals','project','projectId','state','totalBytes']);
  for(const keys of returnedKeys.originals)assert.deepEqual(keys,['blob','id','path']);
  for(const secret of ['synthetic-master-secret','synthetic-remote-secret','synthetic-response-metadata','synthetic-session-metadata','a'.repeat(64)])assert.ok(!JSON.stringify(candidate).includes(secret),'No secret or response metadata in candidate');
  assert.deepEqual(await page.evaluate(()=>({reads:control.reads,sessions:control.sessions,downloads:control.downloads.length,writes:control.writes})),{reads:2,sessions:1,downloads:3,writes:0});

  // Reject the aggregate budget before granting any read session or reading
  // bytes. The budget counts unique originals, not five shared references.
  await page.evaluate(()=>setup());
  const capped=await page.evaluate(()=>attempt({maxTotalBytes:9}));assert.equal(capped.error,'CLOUD_LATEST_SIZE_LIMIT');
  assert.deepEqual(await page.evaluate(()=>({sessions:control.sessions,downloads:control.downloads.length,writes:control.writes})),{sessions:0,downloads:0,writes:0});
  await page.evaluate(()=>setup());
  const exact=await page.evaluate(()=>attempt({maxTotalBytes:10}));assert.equal(exact.error,undefined);assert.equal(exact.result.totalBytes,10);

  // Same byte count with wrong contents must fail the SHA-256 comparison.
  await page.evaluate(async()=>{await setup();control.mode='corrupt';});
  const corrupt=await page.evaluate(()=>attempt());assert.equal(corrupt.error,'CLOUD_ORIGINAL_MISMATCH');
  await page.evaluate(async()=>{await setup();control.mode='same-revision-race';});
  const changed=await page.evaluate(()=>attempt());assert.equal(changed.error,'CLOUD_LATEST_REMOTE_CHANGED');
  await page.evaluate(async()=>{await setup();control.mode='revision-race';});
  const advanced=await page.evaluate(()=>attempt());assert.equal(advanced.error,'CLOUD_LATEST_REMOTE_CHANGED');
  await page.evaluate(async()=>{await setup();control.remote.document.project.meta.msiRatios.schemaVersion=99;});
  const badScience=await page.evaluate(()=>attempt());assert.equal(badScience.error,'CLOUD_SCIENCE_RATIO_INVALID');
  await page.evaluate(()=>setup());
  const cancelled=await page.evaluate(()=>{const controller=new AbortController();controller.abort();return attempt({signal:controller.signal});});
  assert.equal(cancelled.error,'CLOUD_LATEST_CANCELLED');assert.equal(await page.evaluate(()=>control.reads),0);
  assert.equal(await page.evaluate(()=>control.writes),0);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Cloud latest candidate browser: PASS (revision 2 detached science roundtrip, shared original deduplication, browser SHA-256/Blob, aggregate budget before transfer, corrupt bytes and remote races, credential exclusion, no writes)');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
