/* Development-only immutable cloud snapshots, historical base selections and
 * isolated working drafts and immutable save reservations. No send or deletion. */
(function(root,factory){
 const node=typeof module==='object'&&module.exports;
 const api=factory(node?require('./cloud-latest-candidate.js'):root.CloudLatestCandidate,
  node?require('./cloud-document.js'):root.CloudDocument,
  node?require('./cloud-scientific-restore.js'):root.CloudScientificRestore,
  node?require('./cloud-migration-preview.js'):root.CloudMigrationPreview);
 if(node)module.exports=api;else root.CloudBaseStore=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(latest,doc,science,preview){
 'use strict';
 const fail=code=>Object.assign(new Error(code),{code});
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const positive=v=>Number.isSafeInteger(v)&&v>0;
 const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
 const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
 const snapshotKeys=['protocol','id','revision','display_name','document','asset_paths','updated_at'];
 const limit=256*1024*1024;
 function canonical(v){
  if(v===null||typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return JSON.stringify(v);
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  if(v&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
  throw fail('CLOUD_BASE_CORRUPT');
 }
 function selected(remote){
  if(!remote||typeof remote!=='object')throw fail('CLOUD_BASE_CORRUPT');
  return structuredClone(Object.fromEntries(snapshotKeys.map(k=>[k,remote[k]])));
 }
  const selectionKeys=['id','protocol','kind','projectId','generation','previousSelectionId','previousSelectionSha256','snapshotId','snapshotSha256','observedRevision','selectedAt','cacheState'];
  const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  function validateSelection(row){
   if(!exact(row,selectionKeys)||!uuid(row.id)||row.protocol!==1||row.kind!=='cloud-base-selection-development'||!uuid(row.projectId)||!positive(row.generation)||!uuid(row.snapshotId)||!hash(row.snapshotSha256)||!positive(row.observedRevision)||row.observedRevision===Number.MAX_SAFE_INTEGER||!stamp(row.selectedAt)||row.cacheState!=='revalidation-required')throw fail('CLOUD_BASE_SELECTION_CORRUPT');
   if(row.generation===1?(row.previousSelectionId!==null||row.previousSelectionSha256!==null):(!uuid(row.previousSelectionId)||row.previousSelectionId===row.id||!hash(row.previousSelectionSha256)))throw fail('CLOUD_BASE_SELECTION_CORRUPT');
  }
  const draftKeys=['id','draftId','ownerId','projectId','protocol','kind','generation','previousCommandId','previousDraftSha256','baseSelection','document','documentSha256','createdAt','updatedAt','cacheState'];
  function validateDraft(row){
   if(!exact(row,[...draftKeys,...(Object.hasOwn(row||{},'cycleStart')?['cycleStart']:[])])||!uuid(row.id)||!uuid(row.draftId)||!uuid(row.ownerId)||!uuid(row.projectId)||row.protocol!==1||row.kind!=='cloud-working-draft-development'||!positive(row.generation)||!hash(row.documentSha256)||!stamp(row.createdAt)||!stamp(row.updatedAt)||row.cacheState!=='revalidation-required')throw fail('CLOUD_DRAFT_CORRUPT');
   validateSelection(row.baseSelection);
   if(row.baseSelection.projectId!==row.projectId)throw fail('CLOUD_DRAFT_CORRUPT');
   if(row.generation===1?(row.previousCommandId!==null||row.previousDraftSha256!==null||row.createdAt!==row.updatedAt):(!uuid(row.previousCommandId)||row.previousCommandId===row.id||!hash(row.previousDraftSha256)))throw fail('CLOUD_DRAFT_CORRUPT');
   if(Object.hasOwn(row,'cycleStart')){
    const c=row.cycleStart;
    if(!exact(c,['protocol','previousRequestId','previousTerminationSha256','terminalJournalSha256','previousDraftId','previousCommandId','previousDraftSha256','firstCommandId','firstGeneration'])||c.protocol!==1||![c.previousRequestId,c.previousDraftId,c.previousCommandId,c.firstCommandId].every(uuid)||![c.previousTerminationSha256,c.terminalJournalSha256,c.previousDraftSha256].every(hash)||!positive(c.firstGeneration)||c.firstGeneration<2||row.generation<c.firstGeneration||row.draftId===c.previousDraftId)throw fail('CLOUD_DRAFT_CYCLE_CORRUPT');
    if(row.generation===c.firstGeneration&&(row.id!==c.firstCommandId||row.previousCommandId!==c.previousCommandId||row.previousDraftSha256!==c.previousDraftSha256||row.createdAt!==row.updatedAt))throw fail('CLOUD_DRAFT_CYCLE_CORRUPT');
   }
   doc.validateDocument({document:row.document,projectId:row.projectId,assetPaths:row.document?.originalManifest?.assets?.map(a=>a.path)});
  }
  const reservationKeys=['id','protocol','kind','state','createdAt','projectId','draftId','draft','draftSha256','payload','payloadSha256','cacheState'];
  function savePayload(draft,requestId){
   const document=structuredClone(draft.document);
   document.originalManifest.requestId=requestId;
   const displayName=document.project.displayName?.trim();
   if(typeof displayName!=='string'||!displayName||displayName.length>300)throw fail('CLOUD_SAVE_RESERVATION_INPUT');
   return {projectId:draft.projectId,requestId,expectedRevision:draft.baseSelection.observedRevision,displayName,document,assetPaths:document.originalManifest.assets.map(a=>a.path).sort()};
  }
  function validateReservation(row){
   if(!exact(row,reservationKeys)||!uuid(row.id)||row.protocol!==1||row.kind!=='cloud-save-reservation-development'||row.state!=='reserved'||!stamp(row.createdAt)||!uuid(row.projectId)||!uuid(row.draftId)||!hash(row.draftSha256)||!hash(row.payloadSha256)||row.cacheState!=='revalidation-required')throw fail('CLOUD_SAVE_RESERVATION_CORRUPT');
   validateDraft(row.draft);
   if(row.draft.projectId!==row.projectId||row.draft.draftId!==row.draftId||row.id===row.draft.document.originalManifest.requestId||canonical(row.payload)!==canonical(savePayload(row.draft,row.id)))throw fail('CLOUD_SAVE_RESERVATION_CORRUPT');
   doc.validateDocument({projectId:row.projectId,document:row.payload.document,assetPaths:row.payload.assetPaths});
  }
  function validateAdoption(row){
   if(!exact(row,['id','protocol','kind','projectId','reservation','selection','proposalSha256','adoptedAt','cacheState','adoptionSha256'])||!uuid(row.id)||row.protocol!==1||row.kind!=='cloud-result-adoption-development'||!uuid(row.projectId)||!hash(row.proposalSha256)||!hash(row.adoptionSha256)||!stamp(row.adoptedAt)||row.cacheState!=='revalidation-required')throw fail('CLOUD_ADOPTION_CORRUPT');
   validateReservation(row.reservation);validateSelection(row.selection);
   const r=row.reservation,s=row.selection,old=r.draft.baseSelection;
   if(row.id!==r.id||row.projectId!==r.projectId||s.id!==r.id||s.snapshotId!==r.id||s.projectId!==r.projectId||s.generation!==old.generation+1||s.previousSelectionId!==old.id||s.observedRevision!==r.payload.expectedRevision+1||s.selectedAt!==row.adoptedAt)throw fail('CLOUD_ADOPTION_CORRUPT');
  }
 function create({indexedDB=globalThis.indexedDB,dbName,enableDevelopment=false,subtle=globalThis.crypto?.subtle,maxBytes=limit,maxTotalBytes=limit}={}){
  if(enableDevelopment!==true)throw fail('CLOUD_BASE_DISABLED');
  if(!indexedDB||typeof indexedDB.open!=='function'||typeof dbName!=='string'||!/^cloud-base-dev-[A-Za-z0-9_-]+$/.test(dbName)||!positive(maxBytes)||!positive(maxTotalBytes))throw fail('CLOUD_BASE_INPUT');
  const active=signal=>{if(signal?.aborted)throw fail('CLOUD_BASE_CANCELLED');};
  function validate(row){
   if(!exact(row,['id','protocol','kind','createdAt','snapshot','snapshotSha256','originals'])||!uuid(row.id)||row.protocol!==1||row.kind!=='cloud-base-development'||!stamp(row.createdAt)||typeof row.snapshotSha256!=='string'||!/^[a-f0-9]{64}$/.test(row.snapshotSha256)||!Array.isArray(row.originals))throw fail('CLOUD_BASE_CORRUPT');
   const s=row.snapshot;
   if(!exact(s,snapshotKeys)||s.protocol!==1||!uuid(s.id)||!positive(s.revision)||s.revision===Number.MAX_SAFE_INTEGER||!stamp(s.updated_at)||typeof s.display_name!=='string'||!s.display_name||s.display_name!==s.display_name.trim()||s.display_name.length>300)throw fail('CLOUD_BASE_CORRUPT');
   doc.validateDocument({projectId:s.id,document:s.document,assetPaths:s.asset_paths});
   if(s.document.project.displayName?.trim()!==s.display_name)throw fail('CLOUD_BASE_CORRUPT');
   const assets=s.document.originalManifest.assets;let bytes=0;
   if(assets.length!==row.originals.length)throw fail('CLOUD_BASE_CORRUPT');
   for(let i=0;i<assets.length;i++){
    const a=assets[i],o=row.originals[i];
    if(a.bytes>maxBytes||a.bytes>maxTotalBytes-bytes)throw fail('CLOUD_BASE_SIZE_LIMIT');bytes+=a.bytes;
    if(!exact(o,['id','path','blob'])||o.id!==row.id+'-cloud-original-'+i||o.path!==a.path||!(o.blob instanceof Blob))throw fail('CLOUD_BASE_CORRUPT');
   }
   return bytes;
  }
  async function digest(snapshot,signal){
   active(signal);if(!subtle||typeof subtle.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
   const raw=await subtle.digest('SHA-256',new TextEncoder().encode('cloud-base-snapshot-v1\n'+canonical(snapshot)));active(signal);
   return Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
  }
  async function verify(row,signal){
   active(signal);const totalBytes=validate(row),s=row.snapshot;
   if(await digest(s,signal)!==row.snapshotSha256)throw fail('CLOUD_BASE_DIGEST');
   const originals=new Map(row.originals.map(o=>[o.path,o]));
   const readOriginal=async path=>{active(signal);const o=originals.get(path);if(!o)throw fail('CLOUD_BASE_CORRUPT');return o;};
   const project=await doc.restoreCandidate({document:s.document,projectId:s.id,assetPaths:s.asset_paths,localId:row.id,readOriginal,subtle,signal,maxBytes});
   const refs=preview.references(project);if(refs.issues.length)throw fail('CLOUD_BASE_CORRUPT');
   const checked=await science.verifyRoundTrip({project:{...project,storageRevision:0},projectId:s.id,manifest:s.document.originalManifest,referenceBindings:refs.entries,expectedStorageRevision:0,localId:row.id,readOriginal,subtle,signal,maxBytes});
   const finalRefs=preview.references(checked.project);if(finalRefs.issues.length)throw fail('CLOUD_BASE_CORRUPT');
   const serialized=doc.serialize({project:{...checked.project,storageRevision:0},projectId:s.id,manifest:s.document.originalManifest,referenceBindings:finalRefs.entries,expectedStorageRevision:0});
   if(serialized.displayName!==s.display_name||canonical(serialized.document)!==canonical(s.document))throw fail('CLOUD_BASE_CORRUPT');
   active(signal);
   return {state:'stored-cloud-base',cacheState:'revalidation-required',snapshotId:row.id,projectId:s.id,observedRevision:s.revision,project:checked.project,originals:row.originals,assetCount:row.originals.length,totalBytes};
  }
  const requestStores=['saveReservations','resultAdoptions','resultClosures','reservationTerminations'];
  function requestHead(reservation){
   return {projectId:reservation.projectId,requestId:reservation.id,selectionGeneration:reservation.draft.baseSelection.generation};
  }
  // History stays request-addressed; only the newest reservation is current.
  // Every predecessor must have durable termination and a linked next draft.
  function catalogRows(rows,projectId){
   const reservations=rows.saveReservations.slice().sort((a,b)=>a.draft.baseSelection.generation-b.draft.baseSelection.generation),ids=new Set(),groups=[];
   if(reservations.slice(1).some(r=>!r.draft?.cycleStart))throw fail('CLOUD_REQUEST_CATALOG_CORRUPT');
   for(const r of reservations){
    validateReservation(r);if(r.projectId!==projectId||ids.has(r.id))throw fail('CLOUD_REQUEST_CATALOG_CORRUPT');ids.add(r.id);
    const find=name=>{const matches=rows[name].filter(v=>v.id===r.id);if(matches.length>1)throw fail('CLOUD_REQUEST_CATALOG_CORRUPT');return matches[0]||null;};
    const a=find('resultAdoptions'),c=find('resultClosures'),t=find('reservationTerminations');
    if(a){validateAdoption(a);if(canonical(a.reservation)!==canonical(r))throw fail('CLOUD_ADOPTION_CORRUPT');}
    if(c){validateClosure(c);if(!a||c.projectId!==projectId||c.adoptionSha256!==a.adoptionSha256)throw fail('CLOUD_CLOSURE_CORRUPT');}
    if(t){validateReservationTermination(t);if(!c||canonical(t.closure)!==canonical(c))throw fail('CLOUD_RESERVATION_TERMINATION_CORRUPT');}
    const previous=groups.at(-1);
    if(previous){const start=r.draft.cycleStart;if(!previous.termination||!start||start.previousRequestId!==previous.reservation.id||start.previousTerminationSha256!==previous.termination.terminationSha256||start.terminalJournalSha256!==previous.termination.terminalJournalSha256||r.draft.baseSelection.generation!==previous.adoption.selection.generation+1)throw fail('CLOUD_REQUEST_CATALOG_CORRUPT');}
    else if(r.draft.cycleStart)throw fail('CLOUD_REQUEST_CATALOG_CORRUPT');
    groups.push({reservation:r,adoption:a,closure:c,termination:t});
   }
   for(const name of requestStores.slice(1))if(rows[name].some(r=>!ids.has(r.id)))throw fail({resultAdoptions:'CLOUD_ADOPTION_CORRUPT',resultClosures:'CLOUD_CLOSURE_CORRUPT',reservationTerminations:'CLOUD_RESERVATION_TERMINATION_CORRUPT'}[name]);
   return {...(groups.at(-1)||{reservation:null,adoption:null,closure:null,termination:null}),requestCatalog:groups};
  }
  function checkRequestHead(head,reservation){
   if(reservation?canonical(head)!==canonical(requestHead(reservation)):head!==null)throw fail('CLOUD_REQUEST_HEAD_CORRUPT');
  }
  function open(){return new Promise((resolve,reject)=>{
   const r=indexedDB.open(dbName,9);let blocked=false,upgradeError;
   r.onblocked=()=>{blocked=true;reject(fail('CLOUD_BASE_BLOCKED'));};
   r.onupgradeneeded=event=>{
    const db=r.result,tx=r.transaction;
    if(blocked){tx.abort();return;}
    if(event.oldVersion<1)db.createObjectStore('snapshots',{keyPath:'id'});
    if(event.oldVersion<2){db.createObjectStore('selectionHeads',{keyPath:'projectId'});const h=db.createObjectStore('selectionHistory',{keyPath:'id'});h.createIndex('byProject','projectId');h.createIndex('byProjectGeneration',['projectId','generation'],{unique:true});}
    if(event.oldVersion<3){const d=db.createObjectStore('draftHeads',{keyPath:'projectId'});d.createIndex('byDraft','draftId',{unique:true});const h=db.createObjectStore('draftHistory',{keyPath:'id'});h.createIndex('byProject','projectId');h.createIndex('byDraftGeneration',['draftId','generation'],{unique:true});h.createIndex('byProjectGeneration',['projectId','generation'],{unique:true});}
    if(event.oldVersion<4){const store=db.createObjectStore('saveReservations',{keyPath:'id'});store.createIndex('byProject','projectId',{unique:true});store.createIndex('byDraft','draftId',{unique:true});}
    if(event.oldVersion<5){const store=db.createObjectStore('resultAdoptions',{keyPath:'id'});store.createIndex('byProject','projectId',{unique:true});}
    if(event.oldVersion<6){const store=db.createObjectStore('resultClosures',{keyPath:'id'});store.createIndex('byProject','projectId',{unique:true});}
    if(event.oldVersion<7){const store=db.createObjectStore('reservationTerminations',{keyPath:'id'});store.createIndex('byProject','projectId',{unique:true});}
    if(event.oldVersion<8){
     const heads=db.createObjectStore('requestHeads',{keyPath:'projectId'}),rows={};let remaining=requestStores.length;
     for(const name of requestStores){
      const store=tx.objectStore(name);store.deleteIndex('byProject');store.createIndex('byProject','projectId');
      const get=store.getAll();get.onsuccess=()=>{try{
       rows[name]=get.result;if(--remaining)return;
       const projects=new Set(requestStores.flatMap(n=>rows[n].map(row=>row.projectId)));
       for(const id of projects){
        const group=Object.fromEntries(requestStores.map(n=>[n,rows[n].filter(row=>row.projectId===id)]));
        const value=catalogRows(group,id);if(value.reservation)heads.add(requestHead(value.reservation));
       }
      }catch(e){upgradeError=e;tx.abort();}};
     }
    }
   };
   r.onerror=()=>reject(upgradeError||r.error||fail('CLOUD_BASE_OPEN'));
   r.onsuccess=()=>{if(blocked){r.result.close();return;}r.result.onversionchange=()=>r.result.close();resolve(r.result);};
  });}
  async function operation(mode,id,row,signal){
   active(signal);const db=await open();
   try{active(signal);return await new Promise((resolve,reject)=>{
    const tx=db.transaction('snapshots',mode),store=tx.objectStore('snapshots');let result,error;
    tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(error||tx.error||fail('CLOUD_BASE_ABORT'));tx.onerror=()=>{};
    const r=store.get(id);r.onsuccess=()=>{try{
     active(signal);
     if(mode==='readwrite'){if(r.result!==undefined)throw fail('CLOUD_BASE_EXISTS');store.add(row);result=row;}
     else result=r.result===undefined?null:r.result;
    }catch(e){error=e;tx.abort();}};
   });}finally{db.close();}
  }
  async function capture({snapshotId,projectId,client,masterPassword,signal}={}){
   if(!uuid(snapshotId)||!uuid(projectId)||!client||['getProject','readSession','download'].some(k=>typeof client[k]!=='function'))throw fail('CLOUD_BASE_INPUT');
   active(signal);let snapshot;
   // Return an isolated reviewed clone to Latest as well as retaining one.
   // Shared mutable RPC responses cannot diverge across the await boundary.
   const wrapped={getProject:async(...args)=>{const s=selected(await client.getProject(...args));snapshot=s;return structuredClone(s);},readSession:(...args)=>client.readSession(...args),download:(...args)=>client.download(...args)};
   const candidate=await latest.verifyLatestCloud({enableDevelopment:true,client:wrapped,masterPassword,projectId,candidateId:snapshotId,signal,subtle,maxBytes,maxTotalBytes});active(signal);
   if(snapshot.id!==candidate.projectId||snapshot.revision!==candidate.observedRevision)throw fail('CLOUD_BASE_CORRUPT');
   const row={id:snapshotId,protocol:1,kind:'cloud-base-development',createdAt:new Date().toISOString(),snapshot:structuredClone(snapshot),snapshotSha256:await digest(snapshot,signal),originals:structuredClone(candidate.originals)};
   const result=await verify(row,signal);
   await operation('readwrite',snapshotId,row,signal);
   // An abort after durable commit is ambiguous; keep the row for read(id).
   active(signal);return result;
  }
  // Exact-result persistence primitive. The expectation is data, not authority
  // or a reusable freshness permit. Every successful retry rechecks remote bytes.
  async function captureExpected({snapshotId,expectedSnapshot,client,masterPassword,signal}={}){
   if(!uuid(snapshotId)||!exact(expectedSnapshot,snapshotKeys)||!client||['getProject','readSession','download'].some(k=>typeof client[k]!=='function'))throw fail('CLOUD_BASE_INPUT');
   const expected=selected(expectedSnapshot),encoded=canonical(expected),projectId=expected.id;
   if(!uuid(projectId))throw fail('CLOUD_BASE_INPUT');
   const wrapped={getProject:async(...args)=>{
    const value=selected(await client.getProject(...args));active(signal);
    if(canonical(value)!==encoded)throw fail('CLOUD_BASE_EXPECTED_MISMATCH');
    return value;
   },readSession:(...args)=>client.readSession(...args),download:(...args)=>client.download(...args)};
   const existing=await operation('readonly',snapshotId,null,signal);active(signal);
   if(existing&&canonical(existing.snapshot)!==encoded)throw fail('CLOUD_BASE_EXPECTED_MISMATCH');
   if(!existing){
    try{await capture({snapshotId,projectId,client:wrapped,masterPassword,signal});}
    catch(error){if(error.code!=='CLOUD_BASE_EXISTS')throw error;}
   }
   // A racing insert or a response lost after add is recovered only if both
   // stored and remote snapshots still equal the frozen expectation.
   const row=await revalidateRow({snapshotId,client:wrapped,masterPassword,signal},projectId);active(signal);
   if(canonical(row.snapshot)!==encoded)throw fail('CLOUD_BASE_EXPECTED_MISMATCH');
   return {state:'stored-expected-cloud-base',cacheState:'revalidation-required',snapshotId,projectId,observedRevision:row.snapshot.revision,snapshotSha256:row.snapshotSha256};
  }
  async function read(snapshotId,{signal}={}){
   if(!uuid(snapshotId))throw fail('CLOUD_BASE_INPUT');
   const row=await operation('readonly',snapshotId,null,signal);active(signal);
   if(row&&row.id!==snapshotId)throw fail('CLOUD_BASE_CORRUPT');
   return row?verify(row,signal):null;
  }
  // Read-only gate for future base-selection CAS. Neither this observation
  // nor its digest grants authority, current-cache adoption or send permission.
  async function revalidateRow({snapshotId,client,masterPassword,signal}={},projectId){
   if(!uuid(snapshotId)||!client||['getProject','readSession','download'].some(k=>typeof client[k]!=='function'))throw fail('CLOUD_BASE_INPUT');
   const row=await operation('readonly',snapshotId,null,signal);active(signal);
   if(!row)throw fail('CLOUD_BASE_MISSING');
   if(row.id!==snapshotId)throw fail('CLOUD_BASE_CORRUPT');
   if(projectId!==undefined&&row.snapshot?.id!==projectId)throw fail('CLOUD_BASE_SELECTION_INPUT');
   await verify(row,signal);
   const expected=canonical(row.snapshot);
   const wrapped={getProject:async(...args)=>{
    const value=selected(await client.getProject(...args));
    if(canonical(value)!==expected)throw fail('CLOUD_BASE_REMOTE_CHANGED');
    return value;
   },readSession:(...args)=>client.readSession(...args),download:(...args)=>client.download(...args)};
   await latest.verifyLatestCloud({enableDevelopment:true,client:wrapped,masterPassword,projectId:row.snapshot.id,candidateId:snapshotId,signal,subtle,maxBytes,maxTotalBytes});active(signal);
   const after=await operation('readonly',snapshotId,null,signal);active(signal);
   if(!after||after.id!==row.id||after.createdAt!==row.createdAt||after.snapshotSha256!==row.snapshotSha256||canonical(after.snapshot)!==expected)throw fail('CLOUD_BASE_LOCAL_CHANGED');
   await verify(after,signal);
   return after;
  }
  async function revalidate(args){
   const row=await revalidateRow(args);
   return {state:'cloud-base-revalidated',snapshotId:row.id,projectId:row.snapshot.id,observedRevision:row.snapshot.revision,snapshotSha256:row.snapshotSha256,cacheState:'revalidation-required'};
  }
  const selectionResult=selection=>({state:'recorded-cloud-base-selection',cacheState:'revalidation-required',selection:structuredClone(selection)});
  async function previousDigest(row,signal){
   if(row===null)return null;
   active(signal);if(!subtle||typeof subtle.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
   const raw=await subtle.digest('SHA-256',new TextEncoder().encode('cloud-base-selection-v1\n'+canonical(row)));active(signal);
   return Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
  }
  function assertState(value,projectId){
   const chain=value.projectHistory.slice().sort((a,b)=>a.generation-b.generation);
   for(let i=0;i<chain.length;i++){validateSelection(chain[i]);if(chain[i].projectId!==projectId||chain[i].generation!==i+1||chain[i].previousSelectionId!==(i?chain[i-1].id:null))throw fail('CLOUD_BASE_SELECTION_CORRUPT');}
   if(canonical(value.head)!==canonical(chain.at(-1)||null))throw fail('CLOUD_BASE_SELECTION_CORRUPT');
   if(value.head!==null){validateSelection(value.head);if(value.head.projectId!==projectId||!value.headHistory||canonical(value.head)!==canonical(value.headHistory))throw fail('CLOUD_BASE_SELECTION_CORRUPT');}
   if(value.history!==null)validateSelection(value.history);
  }
  // All requests and callbacks stay inside one IDB transaction. Hashing and
  // transport are deliberately outside; no arbitrary awaits keep a tx alive.
  async function selectionTransaction({projectId,selectionId,snapshotId,commandId,requestId,signal,commit}){
   active(signal);const db=await open();
   try{active(signal);return await new Promise((resolve,reject)=>{
    const tx=db.transaction(['snapshots','selectionHeads','selectionHistory','draftHeads','draftHistory','saveReservations','resultAdoptions','resultClosures','reservationTerminations','requestHeads'],commit?'readwrite':'readonly');let result,error;
    tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(error||tx.error||fail('CLOUD_BASE_ABORT'));tx.onerror=()=>{};
    const heads=tx.objectStore('selectionHeads'),history=tx.objectStore('selectionHistory'),snapshots=tx.objectStore('snapshots'),draftHeads=tx.objectStore('draftHeads'),draftHistory=tx.objectStore('draftHistory'),reservations=tx.objectStore('saveReservations'),adoptions=tx.objectStore('resultAdoptions'),closures=tx.objectStore('resultClosures'),terminations=tx.objectStore('reservationTerminations'),requestHeads=tx.objectStore('requestHeads');
    const request=(r,fn)=>{r.onsuccess=()=>{try{active(signal);fn(r.result===undefined?null:r.result);}catch(e){error=e;tx.abort();}};};
    const get=(store,key,fn)=>request(store.get(key),fn);
    request(history.index('byProject').getAll(projectId),projectHistory=>{
     get(heads,projectId,head=>{
      const withHeadHistory=headHistory=>{
       const withHistory=entry=>{
        const target=snapshotId||head?.snapshotId;
        const withSnapshot=snapshot=>{
         get(draftHeads,projectId,draftHead=>{
          request(draftHistory.index('byProject').getAll(projectId),draftRows=>{
           const finish=command=>{
            const catalog={};let remaining=requestStores.length;
            for(const name of requestStores)request(tx.objectStore(name).index('byProject').getAll(projectId),rows=>{
             catalog[name]=rows;if(--remaining)return;
             const {reservation,adoption,closure,termination,requestCatalog}=catalogRows(catalog,projectId);
             get(requestHeads,projectId,currentRequest=>{
              checkRequestHead(currentRequest,reservation);
              // Select by the explicit request reference, never by index.get's
              // first row. Catalog equality detects missing/orphaned pointers.
              const finishRequest=pointed=>{
               if(canonical(pointed)!==canonical(reservation))throw fail('CLOUD_REQUEST_HEAD_CORRUPT');
               const withRequested=requestedReservation=>{
                result={requestCatalog,currentRequest,termination,closure,head,headHistory,history:entry,snapshot,projectHistory,draftHead,draftRows,command,reservation:pointed,requestedReservation,adoption};
                assertAdoptionState(result,projectId);
                assertState(result,projectId);assertDraftState(result,projectId);assertReservationState(result,projectId);
                if(commit)result=commit(result,heads,history,draftHeads,draftHistory,reservations,adoptions,closures,terminations,requestHeads);
               };
               if(requestId)get(reservations,requestId,withRequested);else withRequested(null);
              };
              if(currentRequest)get(reservations,currentRequest.requestId,finishRequest);else finishRequest(null);
             });
            });
           };
           if(commandId)get(draftHistory,commandId,finish);else finish(null);
          });
         });
        };
        if(target)get(snapshots,target,withSnapshot);else withSnapshot(null);
       };
       if(selectionId)get(history,selectionId,withHistory);else withHistory(null);
      };
      if(head)get(history,head.id,withHeadHistory);else withHeadHistory(null);
     });
    });
   });}finally{db.close();}
  }
  function validateBinding(row,selection){
   if(!row)throw fail('CLOUD_BASE_MISSING');validate(row);
   if(row.id!==selection.snapshotId||row.snapshot.id!==selection.projectId||row.snapshotSha256!==selection.snapshotSha256||row.snapshot.revision!==selection.observedRevision)throw fail('CLOUD_BASE_SELECTION_CORRUPT');
  }
  // metadata equality cannot prove Blob identity. Known APIs never replace a
  // snapshot; post-commit and readSelection verify bytes again before return.
  function snapshotMetadata(row){
   validate(row);return canonical({...row,originals:row.originals.map(o=>({id:o.id,path:o.path,bytes:o.blob.size,type:o.blob.type}))});
  }
  async function readSelection(projectId,{signal}={}){
   if(!uuid(projectId))throw fail('CLOUD_BASE_SELECTION_INPUT');
   const value=await selectionTransaction({projectId,signal});active(signal);
   if(!value.head)return null;
   validateBinding(value.snapshot,value.head);await verify(value.snapshot,signal);
   return selectionResult(value.head);
  }
  async function select({selectionId,projectId,snapshotId,expectedSelection,client,masterPassword,signal}={}){
   if(!uuid(selectionId)||!uuid(projectId)||!uuid(snapshotId)||expectedSelection===undefined)throw fail('CLOUD_BASE_SELECTION_INPUT');
   // Prevent mutation of the caller's expected row while crypto/network awaits.
   const expected=structuredClone(expectedSelection);
   if(expected!==null){validateSelection(expected);if(expected.projectId!==projectId||expected.id===selectionId)throw fail('CLOUD_BASE_SELECTION_INPUT');}
   const previousSha256=await previousDigest(expected,signal);
   const generation=expected===null?1:expected.generation+1;
   if(!positive(generation))throw fail('CLOUD_BASE_SELECTION_INPUT');
   const request={projectId,selectionId,snapshotId,signal};
   function matchingHistory(value){
    const h=value.history;if(!h)return null;
    if(h.projectId!==projectId||h.snapshotId!==snapshotId||h.generation!==generation||h.previousSelectionId!==(expected?.id||null)||h.previousSelectionSha256!==previousSha256)throw fail('CLOUD_BASE_SELECTION_REPLAY');
    validateBinding(value.snapshot,h);return h;
   }
   function checkExpected(value){if(value.draftHead)throw fail('CLOUD_DRAFT_BUSY');if(canonical(value.head)!==canonical(expected))throw fail('CLOUD_BASE_SELECTION_STALE');}
   const before=await selectionTransaction(request);active(signal);
   const prior=matchingHistory(before);
   if(prior){await verify(before.snapshot,signal);return selectionResult(prior);}
   checkExpected(before);
   if(!before.snapshot)throw fail('CLOUD_BASE_MISSING');
   validate(before.snapshot);if(before.snapshot.id!==snapshotId||before.snapshot.snapshot.id!==projectId)throw fail('CLOUD_BASE_SELECTION_INPUT');
   const verified=await revalidateRow({snapshotId,client,masterPassword,signal},projectId);active(signal);
   // A remote revision is only an observation. Newer cloud writes after the
   // final remote read are caught by future save-time revalidation/server CAS.
   const entry={id:selectionId,protocol:1,kind:'cloud-base-selection-development',projectId,generation,previousSelectionId:expected?.id||null,previousSelectionSha256:previousSha256,snapshotId,snapshotSha256:verified.snapshotSha256,observedRevision:verified.snapshot.revision,selectedAt:new Date().toISOString(),cacheState:'revalidation-required'};
   validateSelection(entry);const metadata=snapshotMetadata(verified);
   const recorded=await selectionTransaction({...request,commit:(value,heads,history)=>{
    const existing=matchingHistory(value);if(existing)return existing;
    checkExpected(value);validateBinding(value.snapshot,entry);
    if(snapshotMetadata(value.snapshot)!==metadata)throw fail('CLOUD_BASE_LOCAL_CHANGED');
    history.add(entry);heads.put(entry);return entry;
   }});active(signal);
   // A failure here is ambiguous, never rollback/delete the durable selection.
   const after=await operation('readonly',snapshotId,null,signal);active(signal);
   validateBinding(after,recorded);await verify(after,signal);
   return selectionResult(recorded);
  }
  function assertDraftState(value,projectId){
   const rows=value.draftRows.slice().sort((a,b)=>a.generation-b.generation),drafts=new Set();
   for(let i=0;i<rows.length;i++){
    const r=rows[i],previous=rows[i-1];validateDraft(r);
    if(r.projectId!==projectId||r.generation!==i+1||r.previousCommandId!==(previous?.id||null)||!value.projectHistory.some(h=>canonical(h)===canonical(r.baseSelection)))throw fail('CLOUD_DRAFT_CORRUPT');
    if(!previous){if(r.cycleStart)throw fail('CLOUD_DRAFT_CYCLE_CORRUPT');drafts.add(r.draftId);}
    else if(r.draftId===previous.draftId){
     if(r.ownerId!==previous.ownerId||r.createdAt!==previous.createdAt||canonical(r.baseSelection)!==canonical(previous.baseSelection)||canonical(r.cycleStart||null)!==canonical(previous.cycleStart||null))throw fail('CLOUD_DRAFT_CORRUPT');
    }else{
     const c=r.cycleStart,g=value.requestCatalog.find(g=>g.reservation.id===c?.previousRequestId);
     if(drafts.has(r.draftId)||!c||c.firstCommandId!==r.id||c.firstGeneration!==r.generation||!g?.termination||canonical(g.reservation.draft)!==canonical(previous)||c.previousDraftId!==previous.draftId||c.previousCommandId!==previous.id||c.previousDraftSha256!==g.reservation.draftSha256||c.previousTerminationSha256!==g.termination.terminationSha256||c.terminalJournalSha256!==g.termination.terminalJournalSha256||r.baseSelection.previousSelectionId!==g.adoption.selection.id||r.baseSelection.generation!==g.adoption.selection.generation+1)throw fail('CLOUD_DRAFT_CYCLE_CORRUPT');
     drafts.add(r.draftId);
    }
   }
   if(canonical(value.draftHead)!==canonical(rows.at(-1)||null))throw fail('CLOUD_DRAFT_CORRUPT');
   if(value.draftHead){const sameRequest=value.reservation?.draftId===value.draftHead.draftId,target=sameRequest&&value.adoption?value.adoption.selection:value.draftHead.baseSelection;if(canonical(value.head)!==canonical(target))throw fail('CLOUD_DRAFT_CORRUPT');}
   if(value.command!==null)validateDraft(value.command);
  }
  async function draftDigest(value,domain,signal){
   active(signal);if(!subtle||typeof subtle.digest!=='function')throw fail('CLOUD_HASH_UNAVAILABLE');
   const raw=await subtle.digest('SHA-256',new TextEncoder().encode(domain+'\n'+canonical(value)));active(signal);
   return Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
  }
  async function verifyDraft(row,snapshot,signal){
   validateDraft(row);validateBinding(snapshot,row.baseSelection);await verify(snapshot,signal);
   if(canonical(row.document.originalManifest)!==canonical(snapshot.snapshot.document.originalManifest))throw fail('CLOUD_DRAFT_BASE');
   if(await draftDigest(row.document,'cloud-working-document-v1',signal)!==row.documentSha256)throw fail('CLOUD_DRAFT_DIGEST');
   const project=await verifyWorkingDocument(row.document,row.projectId,row.draftId,snapshot,signal);
   active(signal);return {state:'stored-working-draft',cacheState:'revalidation-required',draft:structuredClone(row),project};
  }
  async function verifyWorkingDocument(document,projectId,draftId,snapshot,signal){
   const byPath=new Map(snapshot.originals.map(o=>[o.path,o]));
   const readOriginal=async path=>{active(signal);return byPath.get(path);};
   const project=await doc.restoreCandidate({document:document,projectId:projectId,assetPaths:snapshot.snapshot.asset_paths,localId:draftId,readOriginal,subtle,signal,maxBytes});
   const refs=preview.references(project);if(refs.issues.length)throw fail('CLOUD_DRAFT_CORRUPT');
   const checked=await science.verifyRoundTrip({project:{...project,storageRevision:0},projectId:projectId,manifest:document.originalManifest,referenceBindings:refs.entries,expectedStorageRevision:0,localId:draftId,readOriginal,subtle,signal,maxBytes});
   const finalRefs=preview.references(checked.project);if(finalRefs.issues.length)throw fail('CLOUD_DRAFT_CORRUPT');
   const serialized=doc.serialize({project:{...checked.project,storageRevision:0},projectId:projectId,manifest:document.originalManifest,referenceBindings:finalRefs.entries,expectedStorageRevision:0});
   if(canonical(serialized.document)!==canonical(document))throw fail('CLOUD_DRAFT_SCIENCE');
   active(signal);return checked.project;
  }
  async function readDraft(projectId,{signal}={}){
   if(!uuid(projectId))throw fail('CLOUD_DRAFT_INPUT');
   const value=await selectionTransaction({projectId,signal});active(signal);
   return value.draftHead&&!(value.adoption&&value.reservation?.draftId===value.draftHead.draftId)?verifyDraft(value.draftHead,value.snapshot,signal):null;
  }
  async function checkedDraftCommit(request,entry,metadata,check){
   const recorded=await selectionTransaction({...request,commit:(value,heads,history,draftHeads,draftHistory)=>{
    const replay=check(value);if(replay)return replay;
    validateBinding(value.snapshot,entry.baseSelection);
    if(snapshotMetadata(value.snapshot)!==metadata)throw fail('CLOUD_BASE_LOCAL_CHANGED');
    draftHistory.add(entry);draftHeads.put(entry);return entry;
   }});active(request.signal);
   // Post-commit failure is ambiguous: keep both records for exact recovery.
   const after=await selectionTransaction(request);active(request.signal);
   if(canonical(after.command)!==canonical(recorded))throw fail('CLOUD_DRAFT_CORRUPT');
   return verifyDraft(recorded,after.snapshot,request.signal);
  }
  async function beginDraft({projectId,draftId,ownerId,commandId,expectedSelection,client,masterPassword,signal}={}){
   if(!uuid(projectId)||!uuid(draftId)||!uuid(ownerId)||!uuid(commandId))throw fail('CLOUD_DRAFT_INPUT');
   const expected=structuredClone(expectedSelection);validateSelection(expected);
   if(expected.projectId!==projectId)throw fail('CLOUD_DRAFT_INPUT');
   const request={projectId,snapshotId:expected.snapshotId,commandId,signal};
   function check(value){
    const h=value.command;
    if(h){if(h.projectId!==projectId||h.draftId!==draftId||h.ownerId!==ownerId||h.generation!==1||canonical(h.baseSelection)!==canonical(expected))throw fail('CLOUD_DRAFT_REPLAY');return h;}
    if(value.draftHead)throw fail('CLOUD_DRAFT_BUSY');
    if(canonical(value.head)!==canonical(expected))throw fail('CLOUD_DRAFT_STALE');
    validateBinding(value.snapshot,expected);return null;
   }
   const before=await selectionTransaction(request);const existing=check(before);
   if(existing)return verifyDraft(existing,before.snapshot,signal);
   const snapshot=await revalidateRow({snapshotId:expected.snapshotId,client,masterPassword,signal},projectId);validateBinding(snapshot,expected);
   const now=new Date().toISOString(),document=structuredClone(snapshot.snapshot.document);
   const entry={id:commandId,draftId,ownerId,projectId,protocol:1,kind:'cloud-working-draft-development',generation:1,previousCommandId:null,previousDraftSha256:null,baseSelection:expected,document,documentSha256:await draftDigest(document,'cloud-working-document-v1',signal),createdAt:now,updatedAt:now,cacheState:'revalidation-required'};
   await verifyDraft(entry,snapshot,signal);
   return checkedDraftCommit(request,entry,snapshotMetadata(snapshot),check);
  }
  async function beginNextDraft({projectId,draftId,ownerId,commandId,selectionId,snapshotId,expectedHistory,client,masterPassword,signal,beforeCommit}={}){
   if(![projectId,draftId,ownerId,commandId,selectionId,snapshotId].every(uuid)||(beforeCommit!==undefined&&typeof beforeCommit!=='function'))throw fail('CLOUD_DRAFT_CYCLE_INPUT');
   const expected=structuredClone(expectedHistory);
   if(!exact(expected,['state','cacheState','projectId','requestId','reservation','adoption','closure','termination'])||expected.state!=='verified-cloud-request-history'||expected.cacheState!=='revalidation-required'||expected.projectId!==projectId||!expected.termination)throw fail('CLOUD_DRAFT_CYCLE_INPUT');
   const actual=await readRequestHistory(projectId,expected.requestId,{signal});
   if(canonical(actual)!==canonical(expected))throw fail('CLOUD_DRAFT_CYCLE_STALE');
   const previous=expected.reservation.draft,old=expected.adoption.selection;
   if(draftId===previous.draftId||commandId===previous.id||selectionId===old.id)throw fail('CLOUD_DRAFT_CYCLE_INPUT');
   const generation=previous.generation+1;if(!positive(generation))throw fail('CLOUD_DRAFT_CYCLE_INPUT');
   const cycleStart={protocol:1,previousRequestId:expected.requestId,previousTerminationSha256:expected.termination.terminationSha256,terminalJournalSha256:expected.termination.terminalJournalSha256,previousDraftId:previous.draftId,previousCommandId:previous.id,previousDraftSha256:await draftDigest(previous,'cloud-working-draft-v1',signal),firstCommandId:commandId,firstGeneration:generation};
   const request={projectId,snapshotId,selectionId,commandId,signal};
   function check(value){
    if(value.command){const h=value.command;if(h.draftId!==draftId||h.ownerId!==ownerId||canonical(h.cycleStart)!==canonical(cycleStart)||h.baseSelection.id!==selectionId||h.baseSelection.snapshotId!==snapshotId||h.generation!==generation)throw fail('CLOUD_DRAFT_REPLAY');return h;}
    if(value.draftRows.some(r=>r.draftId===draftId))throw fail('CLOUD_DRAFT_CYCLE_STALE');
    if(canonical(value.reservation)!==canonical(expected.reservation)||canonical(value.adoption)!==canonical(expected.adoption)||canonical(value.closure)!==canonical(expected.closure)||canonical(value.termination)!==canonical(expected.termination)||canonical(value.head)!==canonical(old)||canonical(value.draftHead)!==canonical(previous)||value.history)throw fail('CLOUD_DRAFT_CYCLE_STALE');
    return null;
   }
   const before=await selectionTransaction(request),prior=check(before);
   if(prior)return verifyDraft(prior,before.snapshot,signal);
   const snapshot=await revalidateRow({snapshotId,client,masterPassword,signal},projectId);
   if(snapshot.snapshot.revision<old.observedRevision)throw fail('CLOUD_DRAFT_CYCLE_STALE');
   const now=new Date().toISOString(),selection={id:selectionId,protocol:1,kind:'cloud-base-selection-development',projectId,generation:old.generation+1,previousSelectionId:old.id,previousSelectionSha256:await previousDigest(old,signal),snapshotId,snapshotSha256:snapshot.snapshotSha256,observedRevision:snapshot.snapshot.revision,selectedAt:now,cacheState:'revalidation-required'};
   const document=structuredClone(snapshot.snapshot.document),entry={id:commandId,draftId,ownerId,projectId,protocol:1,kind:'cloud-working-draft-development',generation,previousCommandId:previous.id,previousDraftSha256:cycleStart.previousDraftSha256,baseSelection:selection,document,documentSha256:await draftDigest(document,'cloud-working-document-v1',signal),createdAt:now,updatedAt:now,cacheState:'revalidation-required',cycleStart};
   validateSelection(selection);await verifyDraft(entry,snapshot,signal);const metadata=snapshotMetadata(snapshot);
   if(beforeCommit)await beforeCommit();active(signal);
   const recorded=await selectionTransaction({...request,commit:(value,heads,history,draftHeads,draftHistory)=>{
    const replay=check(value);if(replay)return replay;
    if(snapshotMetadata(value.snapshot)!==metadata)throw fail('CLOUD_BASE_LOCAL_CHANGED');
    history.add(selection);heads.put(selection);draftHistory.add(entry);draftHeads.put(entry);return entry;
   }});active(signal);
   const after=await selectionTransaction(request);
   if(canonical(after.command)!==canonical(recorded))throw fail('CLOUD_DRAFT_CYCLE_STALE');
   return verifyDraft(recorded,after.snapshot,signal);
  }
  async function updateDraft({projectId,ownerId,commandId,expectedDraft,document,signal}={}){
   if(!uuid(projectId)||!uuid(ownerId)||!uuid(commandId))throw fail('CLOUD_DRAFT_INPUT');
   const expected=structuredClone(expectedDraft),frozen=structuredClone(document);validateDraft(expected);
   if(expected.projectId!==projectId||expected.id===commandId)throw fail('CLOUD_DRAFT_INPUT');
   if(expected.ownerId!==ownerId)throw fail('CLOUD_DRAFT_BUSY');
   const generation=expected.generation+1;if(!positive(generation))throw fail('CLOUD_DRAFT_INPUT');
   const previousSha256=await draftDigest(expected,'cloud-working-draft-v1',signal),documentSha256=await draftDigest(frozen,'cloud-working-document-v1',signal);
   const request={projectId,commandId,snapshotId:expected.baseSelection.snapshotId,signal};
   function check(value){
    const h=value.command;
    if(h){if(h.projectId!==projectId||h.ownerId!==ownerId||h.draftId!==expected.draftId||h.generation!==generation||h.previousCommandId!==expected.id||h.previousDraftSha256!==previousSha256||h.documentSha256!==documentSha256||canonical(h.document)!==canonical(frozen))throw fail('CLOUD_DRAFT_REPLAY');return h;}
    if(value.reservation&&(!value.termination||value.reservation.draftId===value.draftHead?.draftId))throw fail('CLOUD_DRAFT_RESERVED');
    if(canonical(value.head)!==canonical(expected.baseSelection)||canonical(value.draftHead)!==canonical(expected))throw fail('CLOUD_DRAFT_STALE');
    return null;
   }
   const before=await selectionTransaction(request),existing=check(before);
   if(existing)return verifyDraft(existing,before.snapshot,signal);
   await verifyDraft(expected,before.snapshot,signal);
   if(canonical(frozen?.originalManifest)!==canonical(expected.document.originalManifest))throw fail('CLOUD_DRAFT_BASE');
   const entry={...expected,id:commandId,generation,previousCommandId:expected.id,previousDraftSha256:previousSha256,document:frozen,documentSha256,updatedAt:new Date().toISOString()};
   await verifyDraft(entry,before.snapshot,signal);
   return checkedDraftCommit(request,entry,snapshotMetadata(before.snapshot),check);
  }
  function assertReservationState(value,projectId){
   if(value.reservation){
    validateReservation(value.reservation);
    if(value.reservation.projectId!==projectId||!value.draftRows.some(r=>canonical(r)===canonical(value.reservation.draft))||(value.reservation.draftId===value.draftHead?.draftId?canonical(value.reservation.draft)!==canonical(value.draftHead):!value.termination))throw fail('CLOUD_SAVE_RESERVATION_CORRUPT');
   }
   if(value.requestedReservation)validateReservation(value.requestedReservation);
  }
  async function verifyReservation(row,snapshot,signal){
   validateReservation(row);
   if(await draftDigest(row.draft,'cloud-working-draft-v1',signal)!==row.draftSha256||await draftDigest(row.payload,'cloud-save-reservation-payload-v1',signal)!==row.payloadSha256)throw fail('CLOUD_SAVE_RESERVATION_DIGEST');
   await verifyDraft(row.draft,snapshot,signal);
   await verifyWorkingDocument(row.payload.document,row.projectId,row.draftId,snapshot,signal);
   active(signal);return {state:'reserved-draft-save',cacheState:'revalidation-required',reservation:structuredClone(row)};
  }
  async function readSaveReservation(projectId,{signal}={}){
   if(!uuid(projectId))throw fail('CLOUD_SAVE_RESERVATION_INPUT');
   const value=await selectionTransaction({projectId,signal});
   const snapshot=value.adoption?await operation('readonly',value.reservation.draft.baseSelection.snapshotId,null,signal):value.snapshot;
   return value.reservation?verifyReservation(value.reservation,snapshot,signal):null;
  }
  async function reserveDraftSave({projectId,ownerId,requestId,expectedDraft,client,masterPassword,signal}={}){
   if(!uuid(projectId)||!uuid(ownerId)||!uuid(requestId))throw fail('CLOUD_SAVE_RESERVATION_INPUT');
   const expected=structuredClone(expectedDraft);validateDraft(expected);
   if(expected.projectId!==projectId||requestId===expected.document.originalManifest.requestId)throw fail('CLOUD_SAVE_RESERVATION_INPUT');
   if(expected.ownerId!==ownerId)throw fail('CLOUD_DRAFT_BUSY');
   const request={projectId,requestId,snapshotId:expected.baseSelection.snapshotId,signal};
   function check(value){
    const prior=value.requestedReservation;
    if(prior){
     if(prior.projectId!==projectId||canonical(prior.draft)!==canonical(expected))throw fail('CLOUD_SAVE_RESERVATION_REPLAY');
     if(!value.requestCatalog.some(g=>canonical(g.reservation)===canonical(prior)))throw fail('CLOUD_SAVE_RESERVATION_CORRUPT');
     return prior;
    }
    if(value.reservation&&(!value.termination||value.reservation.draftId===value.draftHead?.draftId))throw fail('CLOUD_DRAFT_RESERVED');
    if(canonical(value.head)!==canonical(expected.baseSelection)||canonical(value.draftHead)!==canonical(expected))throw fail('CLOUD_DRAFT_STALE');
    return null;
   }
   const before=await selectionTransaction(request),prior=check(before);
   if(prior)return verifyReservation(prior,before.snapshot,signal);
   const snapshot=await revalidateRow({snapshotId:expected.baseSelection.snapshotId,client,masterPassword,signal},projectId);
   const payload=savePayload(expected,requestId);
   const entry={id:requestId,protocol:1,kind:'cloud-save-reservation-development',state:'reserved',createdAt:new Date().toISOString(),projectId,draftId:expected.draftId,draft:expected,draftSha256:await draftDigest(expected,'cloud-working-draft-v1',signal),payload,payloadSha256:await draftDigest(payload,'cloud-save-reservation-payload-v1',signal),cacheState:'revalidation-required'};
   await verifyReservation(entry,snapshot,signal);
   const metadata=snapshotMetadata(snapshot);
   const recorded=await selectionTransaction({...request,commit:(value,heads,history,draftHeads,draftHistory,reservations,adoptions,closures,terminations,requestHeads)=>{
    const existing=check(value);if(existing)return existing;
    validateBinding(value.snapshot,expected.baseSelection);
    if(snapshotMetadata(value.snapshot)!==metadata)throw fail('CLOUD_BASE_LOCAL_CHANGED');
    reservations.add(entry);if(value.currentRequest)requestHeads.put(requestHead(entry));else requestHeads.add(requestHead(entry));return entry;
   }});active(signal);
   // The immutable reservation is the edit fence. Never remove it on a lost
   // response, cancellation or failed post-commit verification. It grants no
   // send permission; cloud and other journal DBs are outside this transaction.
   const after=await selectionTransaction(request);active(signal);
   if(canonical(after.reservation)!==canonical(recorded)||canonical(after.requestedReservation)!==canonical(recorded))throw fail('CLOUD_SAVE_RESERVATION_CORRUPT');
   return verifyReservation(recorded,after.snapshot,signal);
  }
  // One retained closure per project. The original draft head and reservation
  // remain immutable evidence; a closure makes them unavailable for new work.
  function assertAdoptionState(value,projectId){
   const a=value.adoption;if(!a)return;
   validateAdoption(a);
   if(a.projectId!==projectId||canonical(a.reservation)!==canonical(value.reservation)||(value.draftHead?.draftId===a.reservation.draftId&&canonical(a.selection)!==canonical(value.head))||!value.draftRows.some(r=>canonical(r)===canonical(a.reservation.draft))||!value.projectHistory.some(h=>canonical(h)===canonical(a.selection))||!value.projectHistory.some(h=>canonical(h)===canonical(a.reservation.draft.baseSelection)))throw fail('CLOUD_ADOPTION_CORRUPT');
  }
  async function verifyAdoption(row,signal,snapshots){
   validateAdoption(row);const unsigned=structuredClone(row);delete unsigned.adoptionSha256;
   if(await draftDigest(unsigned,'cloud-result-adoption-v1',signal)!==row.adoptionSha256||await previousDigest(row.reservation.draft.baseSelection,signal)!==row.selection.previousSelectionSha256)throw fail('CLOUD_ADOPTION_DIGEST');
   const source=snapshots?snapshots.source:await operation('readonly',row.reservation.draft.baseSelection.snapshotId,null,signal);
   await verifyReservation(row.reservation,source,signal);
   const target=snapshots?snapshots.target:await operation('readonly',row.selection.snapshotId,null,signal);validateBinding(target,row.selection);await verify(target,signal);
   const p=row.reservation.payload,t=target.snapshot;
   if(t.display_name!==p.displayName||canonical(t.document)!==canonical(p.document)||canonical(t.asset_paths)!==canonical(p.assetPaths))throw fail('CLOUD_ADOPTION_CORRUPT');
   return {state:'recorded-cloud-result-adoption',cacheState:'revalidation-required',adoption:structuredClone(row)};
  }
  async function readResultAdoption(projectId,{signal}={}){
   if(!uuid(projectId))throw fail('CLOUD_ADOPTION_INPUT');
   const value=await selectionTransaction({projectId,signal});
   return value.adoption?verifyAdoption(value.adoption,signal):null;
  }
  // Low-level Base transition: the caller supplies historical correspondence,
  // not authority. The binding orchestrator checks receipt/project/journal too.
  async function adoptReservedResult({expectedReservation,expectedSnapshot,proposalSha256,client,masterPassword,signal,beforeCommit}={}){
   const reservation=structuredClone(expectedReservation);validateReservation(reservation);
   if(!exact(expectedSnapshot,snapshotKeys)||!hash(proposalSha256)||(beforeCommit!==undefined&&typeof beforeCommit!=='function'))throw fail('CLOUD_ADOPTION_INPUT');
   const expected=selected(expectedSnapshot),p=reservation.payload,old=reservation.draft.baseSelection;
   if(expected.id!==reservation.projectId||expected.revision!==p.expectedRevision+1||expected.display_name!==p.displayName||canonical(expected.document)!==canonical(p.document)||canonical(expected.asset_paths)!==canonical(p.assetPaths))throw fail('CLOUD_ADOPTION_INPUT');
   const request={projectId:reservation.projectId,snapshotId:reservation.id,requestId:reservation.id,signal};
   function check(value){
    if(canonical(value.reservation)!==canonical(reservation)||canonical(value.requestedReservation)!==canonical(reservation)||canonical(value.draftHead)!==canonical(reservation.draft))throw fail('CLOUD_ADOPTION_STALE');
    if(value.adoption){if(value.adoption.proposalSha256!==proposalSha256)throw fail('CLOUD_ADOPTION_REPLAY');return value.adoption;}
    if(canonical(value.head)!==canonical(old))throw fail('CLOUD_ADOPTION_STALE');
    return null;
   }
   const before=await selectionTransaction(request);check(before);
   const source=await operation('readonly',old.snapshotId,null,signal);await verifyReservation(reservation,source,signal);
   const observation=await captureExpected({snapshotId:reservation.id,expectedSnapshot:expected,client,masterPassword,signal});
   const target=await operation('readonly',reservation.id,null,signal);validate(target);
   if(target.snapshotSha256!==observation.snapshotSha256||canonical(target.snapshot)!==canonical(expected))throw fail('CLOUD_BASE_LOCAL_CHANGED');
   const metadata=snapshotMetadata(target),adoptedAt=new Date().toISOString();
   const selection={id:reservation.id,protocol:1,kind:'cloud-base-selection-development',projectId:reservation.projectId,generation:old.generation+1,previousSelectionId:old.id,previousSelectionSha256:await previousDigest(old,signal),snapshotId:reservation.id,snapshotSha256:target.snapshotSha256,observedRevision:expected.revision,selectedAt:adoptedAt,cacheState:'revalidation-required'};
   const unsigned={id:reservation.id,protocol:1,kind:'cloud-result-adoption-development',projectId:reservation.projectId,reservation,selection,proposalSha256,adoptedAt,cacheState:'revalidation-required'};
   const entry={...unsigned,adoptionSha256:await draftDigest(unsigned,'cloud-result-adoption-v1',signal)};validateAdoption(entry);
   if(beforeCommit)await beforeCommit();active(signal);
   const recorded=await selectionTransaction({...request,commit:(value,heads,history,draftHeads,draftHistory,reservations,adoptions)=>{
    const prior=check(value);if(prior)return prior;
    if(snapshotMetadata(value.snapshot)!==metadata)throw fail('CLOUD_BASE_LOCAL_CHANGED');
    // Closure and new selection are atomic; old heads/history/reservation stay.
    adoptions.add(entry);history.add(selection);heads.put(selection);return entry;
   }});active(signal);
   // A later cloud write or postcommit corruption leaves historical adoption,
   // never a successful fresh return or a rollback/release.
   await captureExpected({snapshotId:reservation.id,expectedSnapshot:expected,client,masterPassword,signal});
   const after=await selectionTransaction(request);active(signal);
   if(canonical(after.adoption)!==canonical(recorded))throw fail('CLOUD_ADOPTION_CORRUPT');
   return verifyAdoption(recorded,signal);
  }
  async function verifyClosure(row,adoption,signal,snapshots){
   validateClosure(row);const unsigned=structuredClone(row);delete unsigned.closureSha256;
   if(row.id!==adoption.id||row.projectId!==adoption.projectId||row.adoptionSha256!==adoption.adoptionSha256||await draftDigest(unsigned,'cloud-base-result-closure-v1',signal)!==row.closureSha256)throw fail('CLOUD_CLOSURE_CORRUPT');
   await verifyAdoption(adoption,signal,snapshots);
   return {state:'recorded-cloud-base-result-closure',cacheState:'revalidation-required',closure:structuredClone(row)};
  }
  async function readResultClosure(projectId,{signal}={}){
   if(!uuid(projectId))throw fail('CLOUD_CLOSURE_INPUT');
   const value=await selectionTransaction({projectId,signal});
   return value.closure?verifyClosure(value.closure,value.adoption,signal):null;
  }
  // Historical hash references are not journal/authority authentication. The
  // integrated binder supplies freshly verified correspondence and guards.
  async function recordResultClosure({expectedAdoption,closureIntentSha256,proposalSha256,client,masterPassword,signal,beforeCommit}={}){
   const adoption=structuredClone(expectedAdoption);validateAdoption(adoption);
   if(!hash(closureIntentSha256)||!hash(proposalSha256)||(beforeCommit!==undefined&&typeof beforeCommit!=='function'))throw fail('CLOUD_CLOSURE_INPUT');
   const request={projectId:adoption.projectId,snapshotId:adoption.selection.snapshotId,signal};
   function check(value){
    if(canonical(value.adoption)!==canonical(adoption)||canonical(value.head)!==canonical(adoption.selection)||canonical(value.draftHead)!==canonical(adoption.reservation.draft)||canonical(value.reservation)!==canonical(adoption.reservation))throw fail('CLOUD_CLOSURE_STALE');
    if(value.closure&&(value.closure.closureIntentSha256!==closureIntentSha256||value.closure.proposalSha256!==proposalSha256))throw fail('CLOUD_CLOSURE_REPLAY');
   }
   const before=await selectionTransaction(request);check(before);await verifyAdoption(adoption,signal);
   const metadata=snapshotMetadata(before.snapshot);
   await revalidate({snapshotId:adoption.selection.snapshotId,client,masterPassword,signal});
   const unsigned={id:adoption.id,projectId:adoption.projectId,protocol:1,kind:'cloud-base-result-closure-development',adoptionSha256:adoption.adoptionSha256,closureIntentSha256,proposalSha256,recordedAt:new Date().toISOString(),cacheState:'revalidation-required'};
   const entry={...unsigned,closureSha256:await draftDigest(unsigned,'cloud-base-result-closure-v1',signal)};
   if(beforeCommit)await beforeCommit();active(signal);
   const recorded=await selectionTransaction({...request,commit:(value,heads,history,draftHeads,draftHistory,reservations,adoptions,closures)=>{
    check(value);if(snapshotMetadata(value.snapshot)!==metadata)throw fail('CLOUD_BASE_LOCAL_CHANGED');if(value.closure)return value.closure;closures.add(entry);return entry;
   }});active(signal);
   await revalidate({snapshotId:adoption.selection.snapshotId,client,masterPassword,signal});
   const after=await selectionTransaction(request);check(after);
   if(canonical(after.closure)!==canonical(recorded))throw fail('CLOUD_CLOSURE_CORRUPT');
   return verifyClosure(recorded,after.adoption,signal);
  }
  async function verifyReservationTermination(row,value,signal,snapshots){
   validateReservationTermination(row);
   const unsigned=structuredClone(row);delete unsigned.terminationSha256;
   if(!value.closure||canonical(row.closure)!==canonical(value.closure)||row.id!==value.reservation?.id||row.projectId!==value.reservation?.projectId||await draftDigest(value.reservation,'cloud-base-reservation-history-v1',signal)!==row.reservationSha256||await draftDigest(unsigned,'cloud-base-reservation-termination-v1',signal)!==row.terminationSha256)throw fail('CLOUD_RESERVATION_TERMINATION_CORRUPT');
   await verifyClosure(value.closure,value.adoption,signal,snapshots);
   return {state:'terminated-cloud-save-reservation-history',cacheState:'revalidation-required',termination:structuredClone(row)};
  }
  async function readReservationTermination(projectId,{signal}={}){
   if(!uuid(projectId))throw fail('CLOUD_RESERVATION_TERMINATION_INPUT');
   const value=await selectionTransaction({projectId,signal});
   return value.termination?verifyReservationTermination(value.termination,value,signal):null;
  }
  // This is occupancy only, never permission to edit or send. Historical reads
  // retain the original reservation for provenance and interruption recovery.
  async function readActiveSaveReservation(projectId,{signal}={}){
   if(!uuid(projectId))throw fail('CLOUD_SAVE_RESERVATION_INPUT');
   const value=await selectionTransaction({projectId,signal});
   if(value.termination){await verifyReservationTermination(value.termination,value,signal);return null;}
   const snapshot=value.adoption?await operation('readonly',value.reservation.draft.baseSelection.snapshotId,null,signal):value.snapshot;
   return value.reservation?verifyReservation(value.reservation,snapshot,signal):null;
  }
  // The terminal journal hash is a historical reference, not authentication.
  // The binding orchestrator validates the actual journal and authority.
  async function terminateSaveReservation({expectedAdoption,expectedClosure,terminalJournalSha256,client,masterPassword,signal,beforeCommit}={}){
   const adoption=structuredClone(expectedAdoption),closure=structuredClone(expectedClosure);validateAdoption(adoption);validateClosure(closure);
   if(!hash(terminalJournalSha256)||(beforeCommit!==undefined&&typeof beforeCommit!=='function'))throw fail('CLOUD_RESERVATION_TERMINATION_INPUT');
   const request={projectId:adoption.projectId,snapshotId:adoption.selection.snapshotId,signal};
   function check(value){
    if(canonical(value.adoption)!==canonical(adoption)||canonical(value.closure)!==canonical(closure)||canonical(value.head)!==canonical(adoption.selection)||canonical(value.draftHead)!==canonical(adoption.reservation.draft)||canonical(value.reservation)!==canonical(adoption.reservation))throw fail('CLOUD_RESERVATION_TERMINATION_STALE');
    if(value.termination&&value.termination.terminalJournalSha256!==terminalJournalSha256)throw fail('CLOUD_RESERVATION_TERMINATION_REPLAY');
   }
   const before=await selectionTransaction(request);check(before);await verifyClosure(closure,adoption,signal);
   const metadata=snapshotMetadata(before.snapshot);
   await revalidate({snapshotId:adoption.selection.snapshotId,client,masterPassword,signal});
   const unsigned={id:adoption.id,projectId:adoption.projectId,protocol:1,kind:'cloud-base-reservation-termination-development',closure,reservationSha256:await draftDigest(adoption.reservation,'cloud-base-reservation-history-v1',signal),terminalJournalSha256,terminatedAt:new Date().toISOString(),cacheState:'revalidation-required'};
   const entry={...unsigned,terminationSha256:await draftDigest(unsigned,'cloud-base-reservation-termination-v1',signal)};
   if(beforeCommit)await beforeCommit();active(signal);
   const recorded=await selectionTransaction({...request,commit:(value,heads,history,draftHeads,draftHistory,reservations,adoptions,closures,terminations)=>{
    check(value);if(snapshotMetadata(value.snapshot)!==metadata)throw fail('CLOUD_BASE_LOCAL_CHANGED');if(value.termination)return value.termination;terminations.add(entry);return entry;
   }});active(signal);
   // Postcommit failure retains the first marker and all original/history rows.
   await revalidate({snapshotId:adoption.selection.snapshotId,client,masterPassword,signal});
   const after=await selectionTransaction(request);check(after);
   if(canonical(after.termination)!==canonical(recorded))throw fail('CLOUD_RESERVATION_TERMINATION_CORRUPT');
   return verifyReservationTermination(recorded,after,signal);
  }
  // Request-addressed immutable history is independent of current heads. A
  // later editing cycle must not make recovery read a different reservation.
  // Read all directly referenced rows in one transaction; never repair or infer
  // missing history from a current pointer or a caller-supplied digest.
  async function requestHistoryTransaction(projectId,requestId,signal){
   active(signal);const db=await open();
   try{active(signal);return await new Promise((resolve,reject)=>{
    const names=['saveReservations','resultAdoptions','resultClosures','reservationTerminations','draftHistory','selectionHistory','snapshots'];
    const tx=db.transaction(names,'readonly');let result,error;
    tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(error||tx.error||fail('CLOUD_BASE_ABORT'));tx.onerror=()=>{};
    const get=(name,id,next)=>{const r=tx.objectStore(name).get(id);r.onsuccess=()=>{try{active(signal);next(r.result===undefined?null:r.result);}catch(e){error=e;tx.abort();}};};
    get('saveReservations',requestId,reservation=>get('resultAdoptions',requestId,adoption=>get('resultClosures',requestId,closure=>get('reservationTerminations',requestId,termination=>{
     if(!reservation){if(adoption||closure||termination)throw fail('CLOUD_REQUEST_HISTORY_CORRUPT');result=null;return;}
     validateReservation(reservation);
     if(reservation.id!==requestId||reservation.projectId!==projectId)throw fail('CLOUD_REQUEST_HISTORY_SCOPE');
     if(adoption){validateAdoption(adoption);if(adoption.id!==requestId||canonical(adoption.reservation)!==canonical(reservation))throw fail('CLOUD_REQUEST_HISTORY_CORRUPT');}
     if(closure){validateClosure(closure);if(!adoption||closure.id!==requestId||closure.projectId!==projectId||closure.adoptionSha256!==adoption.adoptionSha256)throw fail('CLOUD_REQUEST_HISTORY_CORRUPT');}
     if(termination){validateReservationTermination(termination);if(!closure||canonical(termination.closure)!==canonical(closure))throw fail('CLOUD_REQUEST_HISTORY_CORRUPT');}
     const old=reservation.draft.baseSelection;
     get('draftHistory',reservation.draft.id,draft=>get('selectionHistory',old.id,sourceSelection=>get('snapshots',old.snapshotId,source=>{
      if(canonical(draft)!==canonical(reservation.draft)||canonical(sourceSelection)!==canonical(old))throw fail('CLOUD_REQUEST_HISTORY_CORRUPT');
      const finish=(targetSelection,target)=>{
       if(adoption&&canonical(targetSelection)!==canonical(adoption.selection))throw fail('CLOUD_REQUEST_HISTORY_CORRUPT');
       result={reservation,adoption,closure,termination,draft,sourceSelection,targetSelection,source,target};
      };
      if(adoption)get('selectionHistory',adoption.selection.id,targetSelection=>get('snapshots',adoption.selection.snapshotId,target=>finish(targetSelection,target)));else finish(null,null);
     })));
    }))));
   });}finally{db.close();}
  }
  async function verifyRequestHistory(value,signal){
   if(!value)return;
   const snapshots={source:value.source,target:value.target};
   if(value.termination)await verifyReservationTermination(value.termination,value,signal,snapshots);
   else if(value.closure)await verifyClosure(value.closure,value.adoption,signal,snapshots);
   else if(value.adoption)await verifyAdoption(value.adoption,signal,snapshots);
   else await verifyReservation(value.reservation,value.source,signal);
  }
  function historyMetadata(value){
   if(!value)return null;
   return canonical({...value,source:snapshotMetadata(value.source),target:value.target?snapshotMetadata(value.target):null});
  }
  async function readRequestHistory(projectId,requestId,{signal}={}){
   if(!uuid(projectId)||!uuid(requestId))throw fail('CLOUD_REQUEST_HISTORY_INPUT');
   const before=await requestHistoryTransaction(projectId,requestId,signal);
   await verifyRequestHistory(before,signal);
   const after=await requestHistoryTransaction(projectId,requestId,signal);active(signal);
   if(historyMetadata(before)!==historyMetadata(after))throw fail('CLOUD_REQUEST_HISTORY_CHANGED');
   // Equal metadata does not prove equal Blob bytes; verify the reread too.
   await verifyRequestHistory(after,signal);active(signal);
   if(!after)return null;
   return {state:'verified-cloud-request-history',cacheState:'revalidation-required',projectId,requestId,
    reservation:structuredClone(after.reservation),adoption:structuredClone(after.adoption),closure:structuredClone(after.closure),termination:structuredClone(after.termination)};
  }
  return {beginNextDraft,readRequestHistory,terminateSaveReservation,readReservationTermination,readActiveSaveReservation,recordResultClosure,readResultClosure,adoptReservedResult,readResultAdoption,capture,captureExpected,read,revalidate,select,readSelection,beginDraft,readDraft,updateDraft,reserveDraftSave,readSaveReservation};
 }
 // Structural metadata validation only; original bytes require an instance read.
  function validateClosure(row){
   if(!exact(row,['id','projectId','protocol','kind','adoptionSha256','closureIntentSha256','proposalSha256','recordedAt','cacheState','closureSha256'])||!uuid(row.id)||!uuid(row.projectId)||row.protocol!==1||row.kind!=='cloud-base-result-closure-development'||!stamp(row.recordedAt)||row.cacheState!=='revalidation-required'||!['adoptionSha256','closureIntentSha256','proposalSha256','closureSha256'].every(k=>hash(row[k])))throw fail('CLOUD_CLOSURE_CORRUPT');
  }
 function validateReservationTermination(row){
  if(!exact(row,['id','projectId','protocol','kind','closure','reservationSha256','terminalJournalSha256','terminatedAt','cacheState','terminationSha256'])||!uuid(row.id)||!uuid(row.projectId)||row.protocol!==1||row.kind!=='cloud-base-reservation-termination-development'||!stamp(row.terminatedAt)||row.cacheState!=='revalidation-required'||!['reservationSha256','terminalJournalSha256','terminationSha256'].every(k=>hash(row[k])))throw fail('CLOUD_RESERVATION_TERMINATION_CORRUPT');
  validateClosure(row.closure);if(row.id!==row.closure.id||row.projectId!==row.closure.projectId)throw fail('CLOUD_RESERVATION_TERMINATION_CORRUPT');
 }
 function validateReservationTerminationRecord(value){const row=structuredClone(value);validateReservationTermination(row);return row;}
 function validateReservationRecord(value){const row=structuredClone(value);validateReservation(row);return row;}
 function validateAdoptionRecord(value){const row=structuredClone(value);validateAdoption(row);return row;}
 function validateClosureRecord(value){const row=structuredClone(value);validateClosure(row);return row;}
 return {create,validateReservationRecord,validateAdoptionRecord,validateClosureRecord,validateReservationTerminationRecord};
});
