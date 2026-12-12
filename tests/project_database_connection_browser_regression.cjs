'use strict';
// Disposable origins only: real old/new wrappers, real IndexedDB lifecycle.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),crypto=require('node:crypto');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),fixture=path.join(__dirname,'fixtures/storage-v6');
const safety=fs.readFileSync(path.join(root,'project-store-safety.js'),'utf8');
const legacySafety=fs.readFileSync(path.join(fixture,'project-store-safety.js'),'utf8');
const manifest=JSON.parse(fs.readFileSync(path.join(fixture,'manifest.json'),'utf8')),pageErrors=[];
for(const [file,info] of Object.entries(manifest.files))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(fixture,file))).digest('hex'),info.fixtureSha256,'Pinned legacy fixture '+file);
assert.equal(manifest.sourceCommit,'ed327edbd52943d20be19118515588bbdc32e6fb');
function wrapper(file){const html=fs.readFileSync(path.join(root,file),'utf8'),start=html.indexOf('const ProjectStorage = (() => {');assert.ok(start>=0);return html.slice(start,html.indexOf('\n})();',start)+6);}
const wrappers={manager:wrapper('index.html'),viewer:wrapper('viewer/index.html')};
const oldWrappers=Object.fromEntries(['manager','viewer'].map(kind=>[kind,fs.readFileSync(path.join(fixture,kind+'-storage.js'),'utf8')]));
function harness(route){
 const kind=route.includes('viewer')?'viewer':'manager',oldHtml=route.startsWith('/legacy'),oldModule=oldHtml&&!route.endsWith('-new-module')||route.startsWith('/mixed');
 return `<!doctype html><meta charset="utf-8"><title>Storage barrier fixture</title>
 <script>
 window.openEvents=[];const nativeOpen=indexedDB.open.bind(indexedDB);
 indexedDB.open=function(...args){const r=nativeOpen(...args),entry={name:args[0],version:args[1],events:[]};openEvents.push(entry);
  for(const type of ['upgradeneeded','blocked','success','error'])r.addEventListener(type,()=>entry.events.push({type,error:type==='error'&&r.error?r.error.name:null}));return r;};
 </script><script src="/${oldModule?'legacy-safety':'safety'}.js"></script><script>
 const uid=p=>p+'_'+crypto.randomUUID();
 const uiT=s=>String(s);
 ${oldHtml?oldWrappers[kind]:wrappers[kind]}
 window.storage=ProjectStorage;window.ready=true;
 </script>`;
}
async function page(context,origin,route){const p=await context.newPage();p.on('dialog',d=>d.dismiss());p.on('pageerror',e=>pageErrors.push(e.message));await p.goto(origin+route);await p.waitForFunction(()=>window.ready===true);return p;}
async function errorOf(p,operation,arg){return p.evaluate(async({operation,arg})=>{try{await ({open:()=>storage.open(),write:()=>storage.putProject(arg),remove:()=>storage.deleteProject(arg),activate:()=>storage.getProject(arg,{activate:true}),rename:()=>storage.renameBlob(arg.id,arg.name)})[operation]();return null;}catch(e){return {code:e.code||null,name:e.name};}},{operation,arg});}
async function snapshot(p){return p.evaluate(async()=>{
 const db=await storage.open(),names=Array.from(db.objectStoreNames);
 const records=await new Promise((resolve,reject)=>{const tx=db.transaction(names,'readonly'),out={};for(const name of names){const r=tx.objectStore(name).getAll();r.onsuccess=()=>{out[name]=r.result;};}tx.oncomplete=()=>resolve(out);tx.onabort=()=>reject(tx.error);});
 for(const item of records.blobs||[]){const bytes=await item.blob.arrayBuffer();item.blob={bytes:Array.from(new Uint8Array(bytes)),sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join(''),type:item.blob.type};}
 return {version:db.version,records};
 });}
async function seedLegacy(p){return p.evaluate(async()=>{
 const science={id:'science',displayName:'Synthetic MSI',sections:[{id:'section-A',images:{HE:{blobId:'original',filename:'image.tif'}},msiFiles:{NEG:{blobId:'msi',filename:'scan.parquet'}},meta:{alignment:{HE:{matrix:[1,0,12,0,1,-4]}},world_coords:{msi_um_per_px:[50,50]},ratios:[{numerator:'a',denominator:'b',zeroPolicy:'mask'}]}}],rois:[{id:'roi',points:[[0,0],[10,0],[0,10]],label:'synthetic'}],analysis:{values:[0,1.25,null,-2],method:'synthetic'},memo:{freeNote:'preserve exactly'}};
 // The manager intentionally has no blob import API. Setup originals in the
 // disposable fixture DB, then exercise the frozen production project writer.
 const initialDb=await storage.open();
 await new Promise((resolve,reject)=>{const tx=initialDb.transaction('blobs','readwrite');
  tx.objectStore('blobs').add({id:'original',filename:'image.tif',blob:new Blob([new Uint8Array([0,1,2,127,128,255])],{type:'application/octet-stream'})});
  tx.objectStore('blobs').add({id:'msi',filename:'scan.parquet',blob:new Blob(['synthetic MSI original\u0000bytes'])});
  tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
 });
 await storage.putProject(science,{createOnly:true});
 const updated=await storage.getProject(science.id);updated.displayName='Legacy write proved';await storage.putProject(updated);
 const temporary=await storage.putProject({id:'delete-before-upgrade',sections:[],rois:[]},{createOnly:true});await storage.deleteProject(temporary.id);
 if(await storage.getProject(temporary.id))throw Error('Legacy delete fixture did not work');
 const db=await storage.open();
 await new Promise((resolve,reject)=>{const tx=db.transaction(['preferences','project_recovery','blob_pins','archive_jobs','pq_index'],'readwrite');
  tx.objectStore('preferences').put({id:'recovery',enabled:false});
  tx.objectStore('preferences').put({id:'cloud-write-fence-v1:science',protocol:1,kind:'cloud-write-fence-development',marker:{localId:'science',projectId:'fixture-cloud-id'},createdAt:'2026-12-09T00:00:00Z'});
  tx.objectStore('project_recovery').put({id:'preserved-draft',projectId:'separate-project',project:{id:'draft',sections:[],meta:{alignment:[1,0,0,0,1,0]}}});
  tx.objectStore('blob_pins').put({id:'preserved-pin',kind:'zip-export',blobIds:['original']});
  tx.objectStore('archive_jobs').put({id:'preserved-job',kind:'zip-import',state:'staging',ownedBlobIds:['msi']});
  tx.objectStore('pq_index').put({id:'preserved-index',offsets:[0,1024,2048]});
  tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
 });
 // Separate pending journal must remain untouched by the project DB upgrade.
 const journal=await new Promise((resolve,reject)=>{const r=indexedDB.open('fixture-pending',1);r.onupgradeneeded=()=>r.result.createObjectStore('pending',{keyPath:'projectId'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 await new Promise((resolve,reject)=>{const tx=journal.transaction('pending','readwrite');tx.objectStore('pending').put({projectId:'fixture-cloud-id',state:'pending',input:{requestId:'request-1',payload:{source:'synthetic',values:[1,2,3]}}});tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});journal.close();
 window.legacyDb=db;window.legacyClosed=false;const onChange=db.onversionchange;db.onversionchange=e=>{window.legacyClosed=true;onChange.call(db,e);};
 return await storage.getProject('science');
 });}
async function pending(p){return p.evaluate(()=>new Promise((resolve,reject)=>{const r=indexedDB.open('fixture-pending',1);r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction('pending','readonly'),q=tx.objectStore('pending').getAll();tx.oncomplete=()=>{db.close();resolve(q.result);};tx.onabort=()=>{db.close();reject(tx.error);};};}));}
async function legacyAndPreservation(browser,origin,legacyKind){
 const context=await browser.newContext();
 try{
  const old=await page(context,origin,'/legacy-'+legacyKind),record=await seedLegacy(old),before=await snapshot(old),journal=await pending(old);
  assert.equal(before.version,6);assert.equal(record.displayName,'Legacy write proved');
  const newer=await page(context,origin,'/'+(legacyKind==='manager'?'viewer':'manager'));
  const after=await snapshot(newer);assert.equal(after.version,7);assert.deepEqual(after.records,before.records,'Upgrade preserves every record, scientific field and original byte/hash');
  assert.equal(await old.evaluate(()=>legacyClosed),true,'Old live connection received versionchange and closed');
  assert.deepEqual(await pending(newer),journal,'Independent pending journal is unchanged');
  for(const [operation,arg] of [['write',{...record,displayName:'must not overwrite'}],['remove',record.id],['open',null]])assert.equal((await errorOf(old,operation,arg)).name,'VersionError','Old fixed-v6 client cannot '+operation);
  assert.deepEqual((await snapshot(newer)).records,before.records,'Rejected legacy writes/deletion cannot mutate originals or metadata');
  for(const [operation,arg] of [['write',{...record,displayName:'must not overwrite'}],['remove',record.id],['activate',record.id]])assert.equal((await errorOf(newer,operation,arg)).code,'CLOUD_LOCAL_WRITE_FENCED','Ordinary new client honors fence for '+operation);
  assert.deepEqual((await snapshot(newer)).records,before.records);
  const second=await page(context,origin,'/'+legacyKind);
  const viewer=legacyKind==='manager'?newer:second;
  assert.equal((await errorOf(viewer,'rename',{id:'original',name:'must-not-rename.tif'})).code,'CLOUD_LOCAL_WRITE_FENCED','Viewer cannot rename originals referenced by fenced project');
  const local=await newer.evaluate(async()=>{const p=await storage.putProject({id:'local-only',sections:[],rois:[],displayName:'Local only'},{createOnly:true});p.displayName='Still editable';return storage.putProject(p);});
  assert.equal((await second.evaluate(id=>storage.getProject(id),local.id)).displayName,'Still editable');
  assert.equal(await second.evaluate(id=>storage.deleteProject(id),local.id),true,'Local only deletion remains available');
  await second.reload();await second.waitForFunction(()=>window.ready===true);
  assert.equal((await snapshot(second)).version,7);assert.deepEqual((await snapshot(second)).records,before.records,'Reload and two normal clients preserve fenced source');
  assert.deepEqual(await pending(second),journal);
  const staleHtml=await page(context,origin,'/legacy-'+legacyKind+'-new-module');
  assert.equal((await errorOf(staleHtml,'open')).name,'VersionError','Old HTML cannot reopen upgraded DB even with new module');
  assert.deepEqual((await snapshot(newer)).records,before.records);
 }finally{await context.close();}
}
async function mixedAssets(browser,origin,kind){
 const context=await browser.newContext();
 try{
  const old=await page(context,origin,'/legacy-'+kind);await seedLegacy(old);const before=await snapshot(old);
  const mixed=await page(context,origin,'/mixed-'+kind);
  const error=await errorOf(mixed,'open');assert.equal(error.code,'PROJECT_STORAGE_CLIENT_MISMATCH');
  assert.equal(await mixed.evaluate(()=>openEvents.filter(x=>x.name==='desi-projects').length),0,'Mixed new HTML/old module stops before IDB open');
  assert.deepEqual(await snapshot(old),before,'Failed mixed-cache client cannot upgrade or alter DB6');
 }finally{await context.close();}
}
async function blockedAndLateOpen(browser,origin,kind){
 const context=await browser.newContext();
 try{
  const old=await page(context,origin,'/legacy-'+kind);await seedLegacy(old);const before=await snapshot(old);
  await old.evaluate(()=>{legacyDb.onversionchange=()=>{window.blockerNotified=true;};});
  const newer=await page(context,origin,'/'+kind);
  const error=await errorOf(newer,'open');assert.equal(error.code,'PROJECT_STORAGE_UPGRADE_BLOCKED');
  assert.equal(await old.evaluate(()=>window.blockerNotified),true);
  assert.deepEqual(await snapshot(old),before,'Blocked upgrade makes no changes');
  await old.evaluate(()=>legacyDb.close());
  await newer.waitForFunction(()=>openEvents.some(x=>x.name==='desi-projects'&&x.events.some(e=>e.type==='error'&&e.error==='AbortError')));
  // Fixed-version observer proves the abandoned open did not upgrade after
  // rejection. It is explicitly closed before the user's later retry.
  assert.equal(await newer.evaluate(()=>new Promise((resolve,reject)=>{const r=indexedDB.open('desi-projects',6);r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result;resolve(db.version);db.close();};})),6);
  const after=await snapshot(newer);assert.equal(after.version,7);assert.deepEqual(after.records,before.records,'Only an explicit retry upgrades after the blocker closes');
 }finally{await context.close();}
}
async function activeUpgradeCancellation(browser,origin){
 const context=await browser.newContext();
 try{
  const observer=await page(context,origin,'/observer');
  const result=await observer.evaluate(async()=>{
   const name='fixture-active-upgrade-cancel';
   const openAt=version=>new Promise((resolve,reject)=>{const r=indexedDB.open(name,version);r.onupgradeneeded=()=>{for(const store of ['projects','blobs'])r.result.createObjectStore(store,{keyPath:'id'});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   const contents=async db=>{
    const data=await new Promise((resolve,reject)=>{const tx=db.transaction(['projects','blobs'],'readonly'),p=tx.objectStore('projects').getAll(),b=tx.objectStore('blobs').getAll();tx.oncomplete=()=>resolve({projects:p.result,blobs:b.result});tx.onabort=()=>reject(tx.error);});
    for(const record of data.blobs)record.blob=Array.from(new Uint8Array(await record.blob.arrayBuffer()));
    return {version:db.version,stores:Array.from(db.objectStoreNames),data};
   };
   const seed=await openAt(6);
   await new Promise((resolve,reject)=>{const tx=seed.transaction(['projects','blobs'],'readwrite');
    tx.objectStore('projects').put({id:'sentinel',storageRevision:12,alignment:[1,0,4,0,1,-2],ratios:[{a:'x',b:'y'}]});
    tx.objectStore('blobs').put({id:'sentinel-raw',filename:'sentinel.bin',blob:new Blob([new Uint8Array([0,5,127,128,255])])});
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
   });
   const before=await contents(seed);seed.close();
   let captured,closeInvoked=false;
   const connection=ProjectStoreSafety.createDatabaseConnection({name,version:7,writerProtocol:1,indexedDB:{open(...args){captured=indexedDB.open(...args);return captured;}}});
   const outcome=connection.open().then(()=>({code:'unexpected-success'}),e=>({code:e.code}));
   // Registration comes after open(), so the real helper's upgrade handler
   // has already added stores when this listener cancels the active upgrade.
   const ended=new Promise(resolve=>{
    captured.addEventListener('upgradeneeded',()=>{closeInvoked=true;connection.close();});
    captured.addEventListener('error',()=>resolve({type:'error',name:captured.error.name}));
    captured.addEventListener('success',()=>{captured.result.close();resolve({type:'success'});});
   });
   const rejected=await outcome,finalEvent=await ended;
   const probe=await openAt(6),afterRollback=await contents(probe);probe.close();
   const retry=ProjectStoreSafety.createDatabaseConnection({name,version:7,writerProtocol:1});
   const upgraded=await retry.open(),afterRetry=await contents(upgraded);retry.close();
   return {before,rejected,finalEvent,closeInvoked,afterRollback,afterRetry};
  });
  assert.equal(result.closeInvoked,true);assert.equal(result.rejected.code,'PROJECT_STORAGE_CONNECTION_CLOSED');
  assert.deepEqual(result.finalEvent,{type:'error',name:'AbortError'},'Cancelling an active upgrade aborts its IDB transaction');
  assert.deepEqual(result.afterRollback,result.before,'Cancelled upgrade leaves v6 schema, records and original bytes intact');
  assert.equal(result.afterRetry.version,7);assert.deepEqual(result.afterRetry.data,result.before.data,'A later explicit retry preserves all original content');
 }finally{await context.close();}
}
async function simultaneousAndFuture(browser,origin){
 const context=await browser.newContext();
 try{
  const a=await page(context,origin,'/manager'),b=await page(context,origin,'/viewer');
  const versions=await Promise.all([a.evaluate(async()=>(await storage.open()).version),b.evaluate(async()=>(await storage.open()).version)]);
  assert.deepEqual(versions,[7,7]);
  await b.evaluate(async()=>{await storage.putBlob({id:'future-original',blob:new Blob(['future sentinel'])});await storage.putProject({id:'future-project',sections:[{images:{HE:{blobId:'future-original'}}}]},{createOnly:true});});
  const before=await snapshot(a);
  const upgrader=await page(context,origin,'/observer');
  await upgrader.evaluate(()=>new Promise((resolve,reject)=>{const r=indexedDB.open('desi-projects',8);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('New clients failed to close for future upgrade'));r.onsuccess=()=>{r.result.close();resolve();};}));
  for(const current of [a,b])assert.equal((await errorOf(current,'open')).code,'PROJECT_STORAGE_VERSION_CHANGED','Live page stays fenced after future versionchange');
  const fresh=await page(context,origin,'/manager'),failure=await errorOf(fresh,'open');assert.equal(failure.name,'VersionError');
  assert.equal(failure.code,'PROJECT_STORAGE_VERSION_CHANGED');
  const requests=await fresh.evaluate(()=>openEvents.filter(x=>x.name==='desi-projects'));assert.equal(requests.length,1);assert.equal(requests[0].version,7,'No versionless retry');
  assert.equal((await errorOf(fresh,'open')).code,'PROJECT_STORAGE_VERSION_CHANGED');assert.equal(await fresh.evaluate(()=>openEvents.filter(x=>x.name==='desi-projects').length),1,'Unsupported schema remains sticky');
  const kept=await upgrader.evaluate(()=>new Promise((resolve,reject)=>{const r=indexedDB.open('desi-projects',8);r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction(['projects','blobs'],'readonly'),p=tx.objectStore('projects').getAll(),b=tx.objectStore('blobs').get('future-original');tx.oncomplete=async()=>{const bytes=await b.result.blob.text();db.close();resolve({projects:p.result,bytes});};tx.onabort=()=>reject(tx.error);};}));
  assert.deepEqual(kept.projects,before.records.projects);assert.equal(kept.bytes,'future sentinel');
 }finally{await context.close();}
}
async function main(){
 const server=http.createServer((req,res)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':'text/html; charset=utf-8');res.end(req.url==='/safety.js'?safety:req.url==='/legacy-safety.js'?legacySafety:harness(req.url));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  for(const kind of ['manager','viewer']){await legacyAndPreservation(browser,origin,kind);await mixedAssets(browser,origin,kind);await blockedAndLateOpen(browser,origin,kind);}
  await activeUpgradeCancellation(browser,origin);
  await simultaneousAndFuture(browser,origin);
  assert.deepEqual(pageErrors,[]);
  console.log('Project database connection browser: PASS (pinned legacy writes/deletes, DB6-to-7 preservation, mixed assets, blocked/late and active upgrade cancellation, two tabs, reload, Local only and future-version refusal)');
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
