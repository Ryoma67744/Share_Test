'use strict';
// Real IndexedDB in two Chromium tabs; all remote bytes are synthetic fixtures.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),{randomUUID}=require('node:crypto');
const {chromium}=require('playwright'),fixture=require('./cloud_base_store_browser_regression.cjs');
async function main(){
 const sources=new Map(fixture.sources);sources.set('/viewer/cloud-managed-editor.js',fs.readFileSync(require.resolve('../viewer/cloud-managed-editor.js'),'utf8'));
 const html=fixture.harness+'<script src="/viewer/cloud-managed-editor.js"></script>';
 const server=http.createServer((req,res)=>{if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end(html);}else if(sources.has(req.url)){res.setHeader('Content-Type','text/javascript');res.end(sources.get(req.url));}else{res.writeHead(404);res.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  const context=await browser.newContext(),a=await context.newPage(),b=await context.newPage(),errors=[],external=[];
  const open=async(page)=>page.evaluate(async()=>{const expectedDraft=(await bases.readDraft(args.projectId)).draft;window.editor=await CloudManagedEditor.open({...args,baseStore:bases,expectedDraft});window.editorExpected=expectedDraft;return editor.readProject();});
  const view=async page=>page.evaluate(async()=>{const view=await editor.readProject();window.editorExpected=view.draft;return view;});
  const save=async(page,project,commandId)=>page.evaluate(async input=>{try{const result=await editor.saveProject({...input,expectedDraft:window.editorExpected});window.editorExpected=result.draft;return {result};}catch(e){return {error:typeof e.code==='string'?e.code:e.name||e.message};}},{project,commandId});
  for(const p of [a,b]){p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(!r.url().startsWith(origin+'/'))external.push(r.url());});await p.goto(origin);await p.waitForFunction(()=>window.CloudManagedEditor&&window.ready);await p.evaluate(()=>setup());}
  const ids={snapshotId:randomUUID(),selectionId:randomUUID(),draftId:randomUUID(),ownerId:randomUUID(),commandId:randomUUID()};
  await a.evaluate(async ids=>{await bases.capture({...args,snapshotId:ids.snapshotId});const s=await bases.select({...args,...ids,expectedSelection:null});await bases.beginDraft({...args,...ids,expectedSelection:s.selection});},ids);
  const before=await a.evaluate(id=>describe(id),ids.snapshotId),pa=await open(a),pb=await open(b);
  assert.deepEqual(pa,pb);const ea=structuredClone(pa.project),eb=structuredClone(pb.project);ea.memo.freeNote='first tab ROI';ea.rois[0].polyMsi=[[0,0],[3,0],[3,3]];eb.memo.freeNote='second tab';
  const results=await Promise.all([save(a,ea,randomUUID()),save(b,eb,randomUUID())]);assert.equal(results.filter(r=>r.result).length,1);assert.match(results.find(r=>r.error).error,/CLOUD_DRAFT_STALE|CLOUD_EDITOR_STALE/);
  const winner=results.find(r=>r.result).result;
  await a.reload();await a.waitForFunction(()=>window.CloudManagedEditor);await a.evaluate(()=>setup());
  const restarted=await open(a);assert.deepEqual(restarted.draft,winner.draft);assert.deepEqual(restarted.project,winner.project);
  // Fail after the actual IndexedDB commit, then recover the exact command.
  await a.evaluate(async()=>{const original=bases.updateDraft;let once=true;window.editor=await CloudManagedEditor.open({...args,expectedDraft:(await bases.readDraft(args.projectId)).draft,baseStore:{...bases,async updateDraft(input){const value=await original(input);if(once){once=false;throw Object.assign(Error('lost response'),{code:'SYNTHETIC_RESPONSE_LOST'});}return value;}}});});
  const p=(await view(a)).project;p.memo.freeNote='response lost after durable edit';const command=randomUUID();
  assert.equal((await save(a,p,command)).error,'SYNTHETIC_RESPONSE_LOST');
  const committed=await a.evaluate(()=>bases.readDraft(args.projectId));
  assert.equal((await save(a,p,randomUUID())).error,'CLOUD_EDITOR_RECOVERY_REQUIRED');
  const retry=await save(a,p,command);assert.equal(retry.error,undefined);assert.deepEqual(retry.result.draft,committed.draft);
  // Quota abort rolls back; retry keeps the same command and old expected row.
  await a.evaluate(()=>{const original=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(...args){if(this.name==='draftHistory'){IDBObjectStore.prototype.add=original;throw new DOMException('synthetic quota','QuotaExceededError');}return original.apply(this,args);};});
  const q=(await view(a)).project;q.memo.freeNote='quota retry';const quotaCommand=randomUUID();
  assert.equal((await save(a,q,quotaCommand)).error,'QuotaExceededError');assert.deepEqual((await a.evaluate(()=>bases.readDraft(args.projectId))).draft,committed.draft);
  assert.equal((await save(a,q,quotaCommand)).error,undefined);
  // Opening requires a fresh base. Existing local edits need no network, and
  // never imply a new remote save capability.
  await a.evaluate(()=>{args.client.getProject=async()=>{throw Object.assign(Error('offline'),{code:'SYNTHETIC_OFFLINE'});};});
  const offline=(await view(a)).project;offline.memo.freeNote='local draft while offline';assert.equal((await save(a,offline,randomUUID())).error,undefined);
  assert.equal(await a.evaluate(async()=>{try{await CloudManagedEditor.open({...args,baseStore:bases,expectedDraft:(await bases.readDraft(args.projectId)).draft});return null;}catch(e){return e.code;}}),'SYNTHETIC_OFFLINE');
  await a.reload();await a.waitForFunction(()=>window.CloudManagedEditor);await a.evaluate(()=>setup());const reopened=await open(a);assert.equal(reopened.project.memo.freeNote,'local draft while offline');
  const bad=structuredClone(reopened.project);bad.sections[0].images.HE.blobId=bad.sections[0].msiSeries.MSI_A.blobId;
  assert.equal((await save(a,bad,randomUUID())).error,'CLOUD_DOCUMENT_REFERENCE');
  assert.deepEqual(await a.evaluate(id=>describe(id),ids.snapshotId),before,'All original bytes, hashes and scientific base retained');
  await a.evaluate(()=>{control.remote.revision=3;});
  assert.equal(await a.evaluate(async()=>{try{await CloudManagedEditor.open({...args,baseStore:bases,expectedDraft:(await bases.readDraft(args.projectId)).draft});return null;}catch(e){return e.code;}}),'CLOUD_BASE_REMOTE_CHANGED');
  await a.evaluate(()=>{control.remote.revision=2;});
  const reservation=await a.evaluate(async requestId=>{const d=await bases.readDraft(args.projectId);return bases.reserveDraftSave({...args,requestId,ownerId:d.draft.ownerId,expectedDraft:d.draft});},randomUUID());
  assert.ok(reservation.reservation.id);
  assert.equal(await a.evaluate(async()=>{try{await editor.readProject();return null;}catch(e){return e.code;}}),'CLOUD_EDITOR_RESERVED');
  const corruptionId=before.originals[0].id;await a.evaluate(id=>rawChange(id,'blob'),ids.snapshotId);
  assert.match(await a.evaluate(async id=>{try{await editor.readOriginal(id);return '';}catch(e){return e.code;}},corruptionId),/CLOUD_ORIGINAL_MISMATCH|CLOUD_BASE_DIGEST|CLOUD_BASE_CORRUPT/);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.equal(await a.evaluate(()=>control.writes),0);
  console.log('Managed editor Chromium: PASS (two-tab CAS, reload, lost commit response, quota, offline local editing, fresh-open refusal, immutable original scope, reservation fence)');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
