/* Staging-only ordinary-viewer integration. Never included in normal builds. */
(function(root){
 'use strict';
 if(root.CLOUD_MANAGED_ROUTE!==true)return;
 const fail=code=>Object.assign(new Error(code),{code}),copy=value=>structuredClone(value);
 const config=root.CLOUD_WORKBENCH_CONFIG,params=new URLSearchParams(location.search),workspaceId=params.get('workspace');
 const valid=config?.enableDevelopment===true&&config.baseUrl==='https://vpxctpsepiiztljgacgo.supabase.co'&&location.hostname==='127.0.0.1'&&location.protocol==='http:'&&location.pathname==='/viewer/cloud-editor.html'&&!location.hash&&[...params.keys()].join(',')==='workspace'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(workspaceId||'')&&root.DESI_OFFLINE!==true;
 if(!valid)return; // App.init refuses the route before touching local storage.
 let session=null,connection=null,viewId=null,closed=false,pending=null,saving=null,loaded=false;
 const views=new WeakMap(),indexes=new Map();
 const block=()=>{throw fail('CLOUD_VIEWER_UNSUPPORTED');};
 const active=()=>{if(closed||!session)throw fail('CLOUD_VIEWER_CLOSED');};
 const snapshot=project=>{if(!project||(Object.getPrototypeOf(project)!==Object.prototype&&Object.getPrototypeOf(project)!==null)||Reflect.ownKeys(project).some(k=>typeof k!=='string'||k==='storageRevision'||!Object.getOwnPropertyDescriptor(project,k).enumerable||!Object.hasOwn(Object.getOwnPropertyDescriptor(project,k),'value')))throw fail('CLOUD_VIEWER_PROJECT');return copy(project);};
 const canonical=value=>JSON.stringify(value); // frozen copies from the same view
 const unavailable=['btn-new-project','btn-import-zip','btn-export-zip','btn-export-ppt','btn-publish-share','btn-publish-changes','btn-share-info','btn-add-section','btn-add-parquet','btn-replace-parquet','btn-delete-project','btn-mrm-register','btn-build-tic','tb-add-heif','tb-add-msi','tb-add-raw','tb-del-section','btn-refresh-share'];
 function status(state,message){
  if(!['error','saving','dirty','opened','saved'].includes(state))return; // Legacy sync badges cannot certify a managed save.
  const el=document.getElementById('cloud-draft-status');if(!el)return;
  el.textContent=state==='error'?'下書きを確定できません。入力を保持しています。同じ保存を再試行してください。':state==='saving'?'下書きへ保存中…':state==='dirty'?'未保存の編集があります · クラウド送信はまだです':state==='opened'?'作業コピーを開いています · クラウド送信はまだです':'このブラウザの下書きに保存 · クラウド送信はまだです';
  el.dataset.state=state;el.title=state==='error'?String(message||''):'';
 }
 async function password(){
  const cover=document.createElement('div');cover.id='cloud-viewer-login';cover.style.cssText='position:fixed;inset:0;z-index:100000;background:#f8fafc;display:grid;place-items:center';
  cover.innerHTML='<form style="background:white;padding:32px;max-width:520px;border:1px solid #cbd5e1"><h1>検証プロジェクトを開く</h1><p>このブラウザの管理下書きを、原本とクラウドの最新版を照合して開きます。</p><label>検証環境のパスワード<input id="cloud-viewer-password" type="password" autocomplete="off" required style="display:block;border:1px solid #94a3b8;padding:8px"></label><button type="submit" id="cloud-viewer-open" style="padding:8px">検証して開く</button><p id="cloud-viewer-login-status" role="status"></p><a href="/cloud-workbench.html">保存・復旧画面へ戻る</a></form>';
  document.body.append(cover);
  return new Promise(resolve=>{cover.querySelector('form').onsubmit=async e=>{
   e.preventDefault();const input=cover.querySelector('input'),button=cover.querySelector('button'),notice=cover.querySelector('[role=status]');button.disabled=true;notice.textContent='原本と保存状態を確認しています。';
   try{
    const c=await CloudWorkbench.connectExisting({config,projectId:workspaceId});connection?.close();connection=c.connection;
    const draft=await c.baseStore.readDraft(workspaceId);if(!draft)throw fail('CLOUD_VIEWER_NO_DRAFT');
    session=await CloudManagedEditor.open({enableDevelopment:true,baseStore:c.baseStore,projectId:workspaceId,expectedDraft:draft.draft,client:c.client,masterPassword:input.value});
    viewId=draft.draft.draftId;input.value='';cover.remove();resolve();
   }catch(_){session=null;connection?.close();connection=null;notice.textContent='開けませんでした。パスワード・通信・未解決の保存要求を確認してください。';button.disabled=false;}
  };});
 }
 async function getProject(id){active();if(id!==viewId)throw fail('CLOUD_VIEWER_SCOPE');const value=await session.readProject();const project=value.project;views.set(project,copy(value.draft));return project;}
 async function putProject(project){
  active();if(saving)throw fail('CLOUD_VIEWER_BUSY');if(project?.id!==viewId||!views.has(project))throw fail('CLOUD_VIEWER_SCOPE');
  const run=async()=>{
   // Retry the exact failed snapshot first. Only then may newer on-screen input
   // become another command; App's save-revision loop handles concurrent edits.
   for(;;){
    if(pending&&pending.reference!==project)throw fail('CLOUD_VIEWER_RECOVERY_REQUIRED');
    if(!pending)pending={reference:project,project:snapshot(project),expectedDraft:copy(views.get(project)),commandId:crypto.randomUUID()};
    const request=pending;status('saving');
    const saved=await session.saveProject({project:request.project,expectedDraft:request.expectedDraft,commandId:request.commandId});
    views.set(project,copy(saved.draft));pending=null;
    if(canonical(project)===canonical(request.project)){status('saved');return saved.project;}
   }
  };
  saving=run();try{return await saving;}catch(e){status('error',e.code||e.message);throw e;}finally{saving=null;}
 }
 async function initialize(app,storage){
  if(loaded)throw fail('CLOUD_VIEWER_ALREADY_OPEN');loaded=true;
  // Replace the entire API, including unknown future mutations, before the
  // ordinary App opens a DB or recovers archive imports. No legacy fallthrough.
  for(const key of Object.keys(storage))storage[key]=block;
  Object.assign(storage,{open:async()=>undefined,getProject,putProject,
   listProjects:async()=>{active();const v=await session.readProject();return [{id:viewId,displayName:v.project.displayName,updatedAt:v.project.updatedAt||''}];},
   getBlob:async id=>{active();return session.readOriginal(id);},getArchiveJobs:async()=>[],getRecoveryEnabled:async()=>false,listRecoveries:async()=>[],releaseProject:async()=>undefined,
   getPqIndex:async id=>copy(indexes.get(id)||null),putPqIndex:async value=>{active();await session.readOriginal(value.id);indexes.set(value.id,copy(value));},deletePqIndex:async id=>{indexes.delete(id);}});
  // Prevent original-changing actions before they mutate the live project.
  for(const name of ['newProject','deleteProject','addSection','deleteSection','refreshFromShare','_importProjectFromServer'])if(typeof app[name]==='function')app[name]=block;
  for(const name of ['addImageLayer','addMsiLayer','removeLayer','replaceParquet'])if(typeof SectionPanel.prototype[name]==='function')SectionPanel.prototype[name]=block;
  document.addEventListener('drop',e=>{e.preventDefault();e.stopImmediatePropagation();},true);
  document.addEventListener('change',e=>{if(e.target?.type==='file'){e.preventDefault();e.stopImmediatePropagation();status('error','この検証画面では原本の追加・差し替えは扱いません。');}},true);
  root.addEventListener('pagehide',()=>{closed=true;session?.close();connection?.close();indexes.clear();});
  root.addEventListener('beforeunload',e=>{if(pending||saving||(app._saveRevision||0)>(app._savedRevision||0)){e.preventDefault();e.returnValue='';}});
  await password();
 }
 function mount(app){
  document.body.classList.add('cloud-managed-viewer');
  const bar=document.createElement('div');bar.id='cloud-managed-bar';bar.style.cssText='padding:8px;background:#e0f2fe;display:flex;gap:12px;align-items:center;flex-wrap:wrap;z-index:100';
  bar.innerHTML='<strong>検証環境 · クラウド作業コピー</strong><span id="cloud-draft-status" role="status"></span><button id="cloud-draft-save" class="btn">下書きを保存／再試行</button><a id="cloud-save-screen" href="/cloud-workbench.html">クラウド保存・復旧画面へ</a><span>原本の追加・削除・差し替えは未対応です。</span>';
  document.body.prepend(bar);status('opened');
  document.getElementById('cloud-draft-save').onclick=()=>app._flushSave().catch(e=>status('error',e.code||e.message));
  document.getElementById('cloud-save-screen').onclick=async e=>{e.preventDefault();if(await app._flushSave()!==false)location.assign('/cloud-workbench.html');};
  for(const id of unavailable){const button=document.getElementById(id);if(button){button.disabled=true;button.hidden=true;button.style.setProperty('display','none','important');}}
  const picker=document.getElementById('project-picker');if(picker)picker.disabled=true;
  const back=document.getElementById('btn-projects');if(back){back.disabled=true;back.title='上部のクラウド保存・復旧画面へ戻ってください。';}
  const legacy=document.getElementById('sync-status');if(legacy)legacy.style.setProperty('display','none','important');
  // Dynamic file controls are presentation-only guards; the complete storage
  // replacement and fixed-manifest editor are the persistence boundary.
  const css=document.createElement('style');css.textContent='.cloud-managed-viewer .thumb-file-group .file-actions [data-action="delete-file"],.cloud-managed-viewer .thumb-file-group .file-actions [data-action="rename"]{display:none!important}';document.head.append(css);
 }
 Object.defineProperty(root,'CloudManagedViewer',{value:Object.freeze({enabled:true,initialize,mount,status,projectId:()=>viewId}),writable:false,configurable:false});
})(globalThis);
