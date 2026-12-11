/* Isolated staging operator UI. Uses the same origin-history protocol; it does
 * not enroll another PC, unlock a migrated original or enable production UI. */
(function(root){
 'use strict';
 const staging='https://vpxctpsepiiztljgacgo.supabase.co',uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
 const fail=code=>Object.assign(new Error(code),{code}),copy=x=>structuredClone(x);
 const id=()=>crypto.randomUUID(),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=';
 function validateWorkspace(w){
  const keys=['projectId','initialRequestId','snapshotId','selectionId','draftId','ownerId','commandId'];
  if(!w||Object.keys(w).sort().join(',')!==keys.sort().join(',')||keys.some(k=>!uuid.test(w[k])))throw fail('WORKBENCH_CATALOG');return copy(w);
 }
 function clientFor(config){
  if(config?.enableDevelopment!==true||config.baseUrl!==staging||!config.anonKey||root.DESI_OFFLINE===true)throw fail('WORKBENCH_DISABLED');
  const key=config.anonKey;
  const allowed=['create_cloud_project_v1','list_cloud_projects_v1','get_cloud_project_v1','request_cloud_read_session_v1','request_cloud_asset_session_v1','save_cloud_project_v1','recover_cloud_save_receipt_v1'];
  return CloudPrivateClient.create({baseUrl:staging,anonKey:key,fetch:root.fetch.bind(root),rpc:async(name,args,{signal}={})=>{
   if(!allowed.includes(name))throw fail('WORKBENCH_RPC');
   const response=await root.fetch(staging+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(args),signal,cache:'no-store',credentials:'omit',redirect:'error'});
   const result=await response.json();if(!response.ok)throw fail(typeof result.code==='string'?result.code:'WORKBENCH_NETWORK');return result;
  }});
 }
 function catalog(){
  async function open(){return new Promise((resolve,reject)=>{const r=indexedDB.open('cloud-workbench-dev-catalog',1);r.onupgradeneeded=()=>{r.result.createObjectStore('workspaces',{keyPath:'projectId'});r.result.createObjectStore('commands',{keyPath:'key'});};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(fail('WORKBENCH_BLOCKED'));r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};});}
  async function run(store,mode,fn){const db=await open();try{return await new Promise((resolve,reject)=>{const t=db.transaction(store,mode);let result,error;const set=v=>{result=v;};t.oncomplete=()=>resolve(result);t.onabort=()=>reject(error||t.error||fail('WORKBENCH_ABORT'));t.onerror=()=>{};try{fn(t.objectStore(store),set,e=>{error=e;t.abort();});}catch(e){error=e;t.abort();}});}finally{db.close();}}
  return {
   list:()=>run('workspaces','readonly',(s,set,bad)=>{const r=s.getAll();r.onsuccess=()=>{try{set(r.result.map(validateWorkspace));}catch(e){bad(e);}};}),
   add:w=>run('workspaces','readwrite',s=>s.add(validateWorkspace(w))),
   command:key=>run('commands','readwrite',(s,set,bad)=>{const r=s.get(key);r.onsuccess=()=>{try{const v=r.result||{key,snapshotId:id(),selectionId:id(),draftId:id(),ownerId:id(),commandId:id(),requestId:id()};if(v.key!==key||Object.keys(v).sort().join(',')!==['key','snapshotId','selectionId','draftId','ownerId','commandId','requestId'].sort().join(',')||Object.entries(v).some(([k,x])=>k!=='key'&&!uuid.test(x)))throw fail('WORKBENCH_CATALOG');if(!r.result)s.add(v);set(copy(v));}catch(e){bad(e);}};})
  };
 }
 function stores(w){
  validateWorkspace(w);const suffix=w.projectId;
  const connection=ProjectStoreSafety.createDatabaseConnection({name:'cloud-workbench-dev-project-'+suffix,version:ProjectStoreSafety.VERSION,writerProtocol:ProjectStoreSafety.WRITER_PROTOCOL});
  const transaction=async(names,mode)=>(await connection.open()).transaction(names,mode);
  const storage=ProjectStoreSafety.create({transaction,uid:p=>p+'_'+id(),indexRowFor:p=>({id:p.id,displayName:p.displayName,storageRevision:p.storageRevision}),enableCloudAdoptionDevelopment:true,enableCloudWriteFenceDevelopment:true,enableCloudAuthorityDevelopment:true});
  const journal=CloudPendingJournal.create({dbName:'cloud-workbench-dev-initial-'+suffix,enableCloudInitialSaveDevelopment:true,enableCloudResolutionDevelopment:true});
  return {storage,journal,initialJournal:journal,baseStore:CloudBaseStore.create({dbName:'cloud-base-dev-workbench-'+suffix,enableDevelopment:true}),updateJournal:CloudUpdateJournal.create({dbName:'cloud-update-dev-workbench-'+suffix,enableDevelopment:true}),connection,transaction};
 }
 async function startWorkspace(w,common){
  const projectId=w.projectId,localId='workbench-'+projectId,{storage,journal,baseStore,client,masterPassword,signal}=common;
  const active=()=>{if(signal?.aborted)throw fail('WORKBENCH_CANCELLED');};active();
  let history=await journal.read(projectId);active();
  if(!history){
   let project=await storage.getProject(localId);
   if(!project){
    const blobId=localId+'-original',blob=new Blob([Uint8Array.from(atob(png),c=>c.charCodeAt(0))],{type:'image/png'});
    // The original is deterministic synthetic content. Keep it after failures.
    const t=await common.transaction(['blobs'],'readonly'),found=await new Promise((resolve,reject)=>{const r=t.objectStore('blobs').get(blobId);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    active();if(!found)await storage.putBlob({id:blobId,filename:'synthetic.png',blob});
    const msiId=localId+'-msi',rows=['x,y,A,B'];for(let y=0;y<16;y++)for(let x=0;x<32;x++)rows.push([x,y,x+y+1,(x%8)+1].join(','));
    const msi=new Blob([rows.join('\n')+'\n'],{type:'text/csv'});
    // Immutable add; an interrupted deterministic setup may already have it.
    const mt=await common.transaction(['blobs'],'readonly'),prior=await new Promise((resolve,reject)=>{const r=mt.objectStore('blobs').get(msiId);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});if(!prior)await storage.putBlob({id:msiId,filename:'synthetic-msi.csv',blob:msi});
    const entry={blobId:msiId,filename:'synthetic-msi.csv',mime:'text/csv',kind:'txt',sourceFileId:'synthetic-msi',sourceReference:'synthetic-msi-source',sourceRevision:'1',x:'x',y:'y',sep:',',bakeMode:'full'};
    active();project=await storage.putProject({id:localId,displayName:'SYNTHETIC '+projectId,sections:[{id:'s',ordinal:1,images:{HE:{blobId}},msiSeries:{MSI_A:{...entry,v:'A',compoundMeta:{base:'Synthetic A'}},MSI_B:{...entry,v:'B',compoundMeta:{base:'Synthetic B'}}},meta:{pixelSizeUm:25,visibleLayers:['MSI_A'],displayTransform:{version:2,baseOrientation:'native-raster'},world_coords:{msi_um_per_px:{x:25,y:25}}}}],rois:[],memo:{freeNote:'Synthetic staging workspace'}},{createOnly:true});
   }
   active();let remote;try{remote=await client.getProject(masterPassword,projectId,{signal});}catch(e){if(e.code!=='P0002')throw e;}
   active();if(!remote)await client.createProject(masterPassword,projectId,project.displayName,{signal});
   active();await CloudInitialSave.submitInitial({...common,projectId,localId,expectedStorageRevision:project.storageRevision,requestId:w.initialRequestId});
   history=await journal.read(projectId);
  }
  active();if(history.state==='pending'){
   const args={...common,projectId};
   const marked=await CloudPendingRecovery.recordPendingBaseline(args);
   if(marked.state==='unresolved')throw fail('WORKBENCH_INITIAL_RECEIPT_ABSENT');
   await CloudPendingRecovery.recordVerifiedWriteFence(args);
   await CloudAuthority.adoptVerifiedAuthority(args);await CloudPendingResolution.resolveVerifiedPending(args);
   history=await journal.read(projectId);
  }
  if(history.state!=='resolved'||history.input.localId!==localId)throw fail('WORKBENCH_INITIAL_HISTORY');
  // Do not reopen an old first draft after an update or a later cycle.
  if(await baseStore.readSaveReservation(projectId,{signal})||await baseStore.readDraft(projectId,{signal}))return;
  if(!await baseStore.read(w.snapshotId,{signal}))await baseStore.capture({...common,projectId,snapshotId:w.snapshotId});
  let selected=await baseStore.readSelection(projectId,{signal});
  if(!selected)selected=await baseStore.select({...common,projectId,snapshotId:w.snapshotId,selectionId:w.selectionId,expectedSelection:null});
  await baseStore.beginDraft({...common,projectId,draftId:w.draftId,ownerId:w.ownerId,commandId:w.commandId,expectedSelection:selected.selection});
 }
 function mount({document:d,client}){
  const el=k=>d.getElementById(k),cat=catalog(),storeCache=new Map();let busy=false,epoch=0,controller=null,current=null,displayed=null;
  function clear(){current=null;displayed=null;el('editor').hidden=true;el('name').value='';el('memo').value='';el('science').textContent='';el('summary').textContent='';}
  function controls(){for(const k of ['create','reload','open','local','save','recover','next'])el(k).disabled=busy||!el('password').value.trim();const editable=!busy&&!!displayed?.draft&&!displayed.reservation;el('name').disabled=false;el('memo').disabled=false;el('name').readOnly=!editable;el('memo').readOnly=!editable;el('local').disabled=!editable;el('save').disabled=busy||!current||(!displayed?.draft&&!displayed?.reservation)||!el('password').value.trim();el('next').disabled=busy||!current||!!displayed?.draft||!displayed?.completed;}
  function disconnect(){epoch++;controller?.abort();controller=null;busy=false;clear();el('password').value='';el('workspaces').replaceChildren();el('status').textContent='接続を終了しました。下書き・保存要求・原本はこのブラウザに保持しています。';controls();}
  async function list(signal){const rows=await cat.list();if(signal?.aborted)return rows;el('workspaces').replaceChildren();for(const w of rows){const option=d.createElement('option');option.value=w.projectId;option.textContent='検証プロジェクト '+w.projectId;el('workspaces').append(option);}return rows;}
  async function render(w,common){
   const draft=await common.baseStore.readDraft(w.projectId,{signal:common.signal}),reservation=await common.baseStore.readActiveSaveReservation(w.projectId,{signal:common.signal}),lastResult=await common.baseStore.readSaveReservation(w.projectId,{signal:common.signal}),last=lastResult?.reservation;
   const completed=last?await common.baseStore.readReservationTermination(w.projectId,{signal:common.signal}):null;
   if(common.signal.aborted)return;
   current=w;displayed={draft,reservation,completed};el('editor').hidden=false;el('name').value=draft?.draft.document.project.displayName||last?.payload.displayName||'';el('memo').value=draft?.draft.document.project.memo?.freeNote||last?.payload.document.project.memo?.freeNote||'';
   el('science').textContent=JSON.stringify(draft?.project||last?.payload.document.project||{},null,2);
   el('summary').textContent=reservation?'保存要求を保持しています。編集は停止中です。':draft?'下書き（基準revision '+draft.draft.baseSelection.observedRevision+'）。クラウド保存前の内容です。':'保存履歴が確定しています。次の編集では最新版を再検証します。';
   const viewer=el('managed-viewer');if(viewer){viewer.hidden=!draft||!!reservation;viewer.href='/viewer/cloud-editor.html?workspace='+encodeURIComponent(w.projectId);}
  }
  async function operation(action){
   if(busy||!el('password').value.trim())return;busy=true;const generation=++epoch;controller=new AbortController();const signal=controller.signal,masterPassword=el('password').value;controls();el('status').textContent='原本・履歴・保存状態を確認しています。';
   try{await action({signal,masterPassword});if(generation===epoch)el('status').textContent='操作が完了しました。下書きとクラウド保存の状態を確認してください。';}
   catch(e){if(generation===epoch){el('status').textContent=e.code==='WORKBENCH_RECEIPT_ABSENT'||e.code==='WORKBENCH_INITIAL_RECEIPT_ABSENT'?'受領を確認できません。要求を保持しています。再送せず、後で「保存状態を復旧」を実行してください。':'操作を確定できませんでした。保存済みの下書き・要求・原本を保持し、未確定の入力も画面に残しています。必要な入力をコピーしてから「開く」で状態を再確認してください。';current=null;displayed=null;}}
   finally{if(generation===epoch){busy=false;controller=null;controls();}}
  }
  function common(w,auth){validateWorkspace(w);if(!storeCache.has(w.projectId))storeCache.set(w.projectId,stores(w));return {enableDevelopment:true,...storeCache.get(w.projectId),client,...auth};}
  async function selected(){const rows=await cat.list(),w=rows.find(x=>x.projectId===el('workspaces').value);if(!w)throw fail('WORKBENCH_SELECTION');return w;}
  async function proof(w,c){const initialHistory=await c.journal.read(w.projectId);return CloudUpdateProvenance.prepare({enableDevelopment:true,baseStore:c.baseStore,projectId:w.projectId,initialHistory});}
  async function edit(w,c){
   if(!displayed?.draft||displayed.reservation)throw fail('WORKBENCH_DRAFT');
   const expected=copy(displayed.draft.draft),document=copy(expected.document);document.project.displayName=el('name').value.trim();if(!document.project.displayName||document.project.displayName.length>300)throw fail('WORKBENCH_NAME');
   const memo=el('memo').value;if(memo.length>10000)throw fail('WORKBENCH_MEMO');document.project.memo={...(document.project.memo||{}),freeNote:memo};
   if(same(document,expected.document))return displayed.draft;
   return c.baseStore.updateDraft({projectId:w.projectId,ownerId:expected.ownerId,commandId:id(),expectedDraft:expected,document,signal:c.signal});
  }
  el('create').onclick=()=>operation(async auth=>{const w=Object.fromEntries(['projectId','initialRequestId','snapshotId','selectionId','draftId','ownerId','commandId'].map(k=>[k,id()]));await cat.add(w);if(auth.signal.aborted)return;await list(auth.signal);el('workspaces').value=w.projectId;const c=common(w,auth);await startWorkspace(w,c);await render(w,c);});
  el('reload').onclick=()=>operation(async auth=>{clear();await list(auth.signal);});
  el('open').onclick=()=>operation(async auth=>{clear();const w=await selected(),c=common(w,auth);await startWorkspace(w,c);await render(w,c);});
  el('local').onclick=()=>operation(async auth=>{const w=current,c=common(w,auth);await edit(w,c);await render(w,c);});
  el('save').onclick=()=>operation(async auth=>{
   const w=current,c=common(w,auth);if(!w)throw fail('WORKBENCH_SELECTION');
   const active=await c.baseStore.readActiveSaveReservation(w.projectId,{signal:c.signal});
   if(!active){const edited=await edit(w,c),command=await cat.command('save:'+w.projectId+':'+edited.draft.id);await c.baseStore.reserveDraftSave({...c,projectId:w.projectId,ownerId:edited.draft.ownerId,expectedDraft:edited.draft,requestId:command.requestId});}
   const result=await CloudUpdateWorkflow.runReservedUpdate({...c,expectedProvenance:await proof(w,c),mode:'send',attemptId:id()});
   if(result.state==='reserved-update-needs-receipt-recovery')throw fail('WORKBENCH_RECEIPT_ABSENT');await render(w,c);
  });
  el('recover').onclick=()=>operation(async auth=>{const w=await selected(),c=common(w,auth);await startWorkspace(w,c);if(await c.baseStore.readSaveReservation(w.projectId,{signal:c.signal})){const result=await CloudUpdateWorkflow.runReservedUpdate({...c,expectedProvenance:await proof(w,c),mode:'recover'});if(result.state==='reserved-update-needs-receipt-recovery')throw fail('WORKBENCH_RECEIPT_ABSENT');}await render(w,c);});
  el('next').onclick=()=>operation(async auth=>{const w=current,c=common(w,auth),expected=await proof(w,c),command=await cat.command('next:'+w.projectId+':'+expected.binding.requestId);await CloudUpdateBinding.beginNextWorkingCopy({...c,...command,expectedProvenance:expected});await render(w,c);});
  el('cancel').onclick=()=>{controller?.abort();};el('disconnect').onclick=disconnect;
  el('password').oninput=()=>{epoch++;controller?.abort();controller=null;busy=false;clear();controls();el('status').textContent='パスワードを確認後、このブラウザの一覧を読み込んでください。';};
  root.addEventListener('pagehide',disconnect);root.addEventListener('offline',()=>controller?.abort());controls();
  return {dispose(){disconnect();for(const s of storeCache.values())s.connection.close();storeCache.clear();}};
 }
 async function connectExisting({config,projectId}){
  const client=clientFor(config),workspace=(await catalog().list()).find(w=>w.projectId===projectId);
  if(!workspace)throw fail('WORKBENCH_SELECTION');return {workspace,client,...stores(workspace)};
 }
 root.CloudWorkbench=Object.freeze({clientFor,mount,connectExisting});
 if(root.document?.getElementById('workspaces'))try{mount({document:root.document,client:clientFor(root.CLOUD_WORKBENCH_CONFIG)});}catch(_){root.document.getElementById('status').textContent='専用の検証環境でのみ利用できます。';}
})(globalThis);
