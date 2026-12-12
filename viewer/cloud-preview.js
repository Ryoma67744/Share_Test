/* Explicit staging-only read surface. No DB, authority, draft or import modules
 * are loaded; the controller exposes read operations only. Detached verification is never an editing capability. */
(function(root){
 'use strict';
 const staging='https://vpxctpsepiiztljgacgo.supabase.co';
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
 const fail=code=>Object.assign(new Error(code),{code});
 function readClient(config){
  if(config?.enableDevelopment!==true||config.baseUrl!==staging||typeof config.anonKey!=='string'||!config.anonKey||root.DESI_OFFLINE===true)throw fail('PREVIEW_DISABLED');
  const key=config.anonKey;
  const client=root.CloudPrivateClient.create({baseUrl:staging,anonKey:key,fetch:root.fetch.bind(root),rpc:async(name,args,{signal}={})=>{
   if(!['list_cloud_projects_v1','get_cloud_project_v1','request_cloud_read_session_v1'].includes(name))throw fail('PREVIEW_READ_ONLY');
   const response=await root.fetch(staging+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(args),signal,cache:'no-store',credentials:'omit',redirect:'error'});
   if(!response.ok)throw fail('PREVIEW_REQUEST_FAILED');
   return response.json();
  }});
  return Object.freeze({listProjects:client.listProjects,getProject:client.getProject,readSession:client.readSession,download:client.download});
 }
 function mount({document:d,client,verifyLatest=root.CloudLatestCandidate.verifyLatestCloud}){
  const el=id=>d.getElementById(id),password=el('password');
  let generation=0,controller=null,disposed=false;
  const clearResult=()=>{el('result').hidden=true;for(const id of ['project-name','observation','summary','document'])el(id).replaceChildren();};
  function stop(message,{forget=false,list=false}={}){
   generation++;controller?.abort();controller=null;clearResult();el('cancel').disabled=true;
   if(list)el('projects').replaceChildren();if(forget)password.value='';el('status').textContent=message;
  }
  function start(message){
   stop(message);controller=new AbortController();el('cancel').disabled=false;
   return {generation,signal:controller.signal,masterPassword:password.value};
  }
  const current=op=>!disposed&&op.generation===generation&&!op.signal.aborted;
  function finish(op,message){if(current(op)){controller=null;el('cancel').disabled=true;el('status').textContent=message;}}
  async function open(projectId){
   if(disposed||!uuid.test(projectId)||!password.value.trim())return;
   const op=start('最新版と全原本を検証しています。');
   try{
    const result=await verifyLatest({enableDevelopment:true,client,projectId,candidateId:'preview-'+root.crypto.randomUUID(),masterPassword:op.masterPassword,signal:op.signal});
    if(!current(op))return;
    if(result.state!=='verified-cloud-candidate'||result.projectId!==projectId||result.cacheState!=='verified-at-observation')throw fail('PREVIEW_UNVERIFIED');
    el('project-name').textContent=result.project.displayName;
    el('observation').textContent='取得時点の検証済み内容（'+new Date().toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+' JST）。現在の鮮度や編集・保存の許可を保証する表示ではありません。';
    for(const [name,value] of [['リビジョン',result.observedRevision],['セクション数',result.project.sections?.length||0],['ROI数',result.project.rois?.length||0],['検証した原本数',result.assetCount],['原本の合計バイト',result.totalBytes]]){
     const dt=d.createElement('dt'),dd=d.createElement('dd');dt.textContent=name;dd.textContent=String(value);el('summary').append(dt,dd);
    }
    el('document').textContent=JSON.stringify(result.project,null,2);el('result').hidden=false;
    finish(op,'検証が完了しました。閲覧専用で表示しています。');
   }catch(_){if(current(op)){clearResult();finish(op,'取得・検証できませんでした。接続・パスワードを確認し、一覧から再取得してください。');}}
  }
  async function list(event){
   event.preventDefault();if(disposed||!password.value.trim())return;
   const op=start('一覧を取得しています。');el('projects').replaceChildren();
   try{
    const rows=await client.listProjects(op.masterPassword,{signal:op.signal});if(!current(op))return;
    if(!Array.isArray(rows))throw fail('PREVIEW_LIST');
    const ids=new Set(),fragment=d.createDocumentFragment();
    for(const row of rows){
     if(!row||!uuid.test(row.id)||ids.has(row.id)||typeof row.display_name!=='string'||!row.display_name.trim()||row.display_name.length>300||!Number.isSafeInteger(row.revision)||row.revision<0)throw fail('PREVIEW_LIST');
     ids.add(row.id);const li=d.createElement('li'),button=d.createElement('button');button.type='button';button.textContent=row.display_name+' · revision '+row.revision;
     if(row.revision===0){button.disabled=true;button.textContent+='（初回保存前）';}else button.addEventListener('click',()=>open(row.id));
     li.append(button);fragment.append(li);
    }
    el('projects').append(fragment);finish(op,rows.length?'プロジェクトを選ぶと、最新版と原本を取得・検証します。':'保存済みプロジェクトはありません。');
   }catch(_){if(current(op)){el('projects').replaceChildren();finish(op,'一覧を取得できませんでした。接続・パスワードを確認してください。');}}
  }
  const cancel=()=>stop('取得を中止しました。'),disconnect=()=>stop('表示とパスワードを消去しました。',{forget:true,list:true});
  const changed=()=>stop('パスワードが変わりました。一覧を取得してください。',{list:true});
  const offline=()=>stop('オフラインです。再接続後に一覧を取得してください。',{list:true});
  const leave=()=>disconnect();
  el('connect').addEventListener('submit',list);el('cancel').addEventListener('click',cancel);el('disconnect').addEventListener('click',disconnect);password.addEventListener('input',changed);
  root.addEventListener('offline',offline);root.addEventListener('pagehide',leave);
  el('list').disabled=false;el('status').textContent='検証環境のパスワードを入力してください。';
  return {dispose(){disconnect();disposed=true;el('list').disabled=true;el('connect').removeEventListener('submit',list);el('cancel').removeEventListener('click',cancel);el('disconnect').removeEventListener('click',disconnect);password.removeEventListener('input',changed);root.removeEventListener('offline',offline);root.removeEventListener('pagehide',leave);}};
 }
 root.CloudPreview=Object.freeze({readClient,mount});
 if(root.document?.getElementById('connect')){
  try{mount({document:root.document,client:readClient(root.CLOUD_PREVIEW_CONFIG)});}
  catch(_){root.document.getElementById('status').textContent='この画面は専用の検証環境でのみ利用できます。';}
 }
})(globalThis);
