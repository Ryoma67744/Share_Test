/* Development-only initial-save orchestration. Existing empty cloud project
 * only. No project creation, authority switch, retry or journal deletion. */
(function(root,factory){
 const api=factory(typeof module==='object'&&module.exports?require('./cloud-save-preflight.js'):root.CloudSavePreflight);
 if(typeof module==='object'&&module.exports)module.exports=api;else root.CloudInitialSave=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(preflight){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 function same(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  if(Array.isArray(a))return a.length===b.length&&a.every((v,i)=>same(v,b[i]));
  const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
  return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&same(a[k],b[k]));
 }
 async function submitInitial({enableDevelopment=false,storage,journal,client,masterPassword,localId,expectedStorageRevision,projectId,requestId,signal,subtle,maxBytes}={}){
  if(enableDevelopment!==true||typeof journal?.claimInitial!=='function')throw fail('CLOUD_INITIAL_DISABLED');
  if(!uuid(projectId)||!uuid(requestId)||typeof journal.read!=='function'||!client||['getProject','uploadSession','upload','saveProject','readSession','download'].some(k=>typeof client[k]!=='function')||typeof masterPassword!=='string'||!masterPassword.trim())throw fail('CLOUD_INITIAL_INPUT');
  const active=()=>{if(signal?.aborted)throw fail('CLOUD_INITIAL_CANCELLED');};
  active();
  if(await journal.read(projectId))throw fail('CLOUD_JOURNAL_UNRESOLVED_REQUEST');
  active();
  return preflight.withPrepared({storage,localId,expectedStorageRevision,projectId,requestId,signal,subtle,maxBytes},async ctx=>{
   const input={projectId,requestId,expectedRevision:0,localId,expectedStorageRevision,...ctx.snapshot};
   const remote=await client.getProject(masterPassword,projectId,{signal});active();
   if(!remote||remote.protocol!==1||remote.id!==projectId||remote.revision!==0||!same(remote.document,{})||!same(remote.asset_paths,[]))throw fail('CLOUD_INITIAL_REMOTE_NOT_EMPTY');
   await ctx.assertCurrent();active();
   const row=structuredClone(await journal.claimInitial(structuredClone(input)));active();
   if(!row||row.protocol!==1||row.state!=='pending'||row.projectId!==projectId||!same(row.input,input)||!Number.isFinite(Date.parse(row.createdAt))||row.verification)throw fail('CLOUD_INITIAL_JOURNAL');
   const check=async()=>{
    active();const observed=await journal.read(projectId);active();
    if(!same(observed,row))throw fail('CLOUD_INITIAL_JOURNAL_CHANGED');
    await ctx.assertCurrent();active();
   };
   // No credentials enter the journal. Every mutation follows the durable
   // claim. Failed or ambiguous mutations leave the original row pending.
   await check();
   const session=await client.uploadSession(masterPassword,projectId,requestId,0,{signal});
   for(const asset of ctx.manifest.assets){
    await check();
    const blob=await ctx.getOriginal(asset.path);
    await check();
    if(await client.upload(projectId,requestId,session,asset.path,blob,{signal})!==true)throw fail('CLOUD_INITIAL_UPLOAD');
   }
   await check();
   const receipt=await client.saveProject(masterPassword,{...structuredClone(input),session},{signal});active();
   await check();
   let readSession;
   const verified=await ctx.verifyCommitted({receipt,expectedRevision:0,readRemote:()=>client.getProject(masterPassword,projectId,{signal}),
    readOriginal:async path=>{
     active();
     const asset=ctx.manifest.assets.find(a=>a.path===path);
     if(!asset)throw fail('CLOUD_INITIAL_ASSET_SCOPE');
     if(!readSession)readSession=await client.readSession(masterPassword,projectId,1,{signal});
     active();return client.download(projectId,readSession,path,{signal,expectedBytes:asset.bytes,maxBytes});
    }});
   await check();
   return {state:'verified-pending-adoption',projectId,requestId,localId,expectedStorageRevision,revision:verified.revision,assetCount:verified.assetCount};
  });
 }
 return {submitInitial};
});
