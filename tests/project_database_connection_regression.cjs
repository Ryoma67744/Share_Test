'use strict';
// Adversarial lifecycle ordering. Real blocked/versionchange behavior is also
// covered by the Chromium database-barrier regression.
const assert=require('node:assert/strict');
const Store=require('../project-store-safety.js');
const names=['projects','blobs','project_index','pq_index','project_recovery','blob_pins','archive_jobs','preferences'];
function database(version=7,existing=names){
 const stores=new Set(existing);
 return {version,closed:0,created:[],objectStoreNames:{contains:name=>stores.has(name)},
  close(){this.closed++;},createObjectStore(name,options){this.created.push({name,options});stores.add(name);}};
}
function opener(){
 const requests=[];
 return {requests,open(...args){
  const request={args,result:database(),error:null,aborts:0};
  request.transaction=null;requests.push(request);return request;
 }};
}
function upgrading(request){request.transaction={abort:()=>request.aborts++};request.onupgradeneeded();}
const create=(indexedDB,extra={})=>Store.createDatabaseConnection({name:'synthetic-projects',version:7,writerProtocol:1,indexedDB,...extra});
const error=(request,name)=>{request.error=Object.assign(new Error(name),{name});let prevented=false;request.onerror({preventDefault(){prevented=true;}});assert.equal(prevented,true);};

async function main(){
 const indexedDB=opener();
 assert.equal(Store.VERSION,7);assert.equal(Store.WRITER_PROTOCOL,1);
 for(const input of [{version:6},{writerProtocol:0},{writerProtocol:undefined},{name:''}]){
  assert.throws(()=>create(indexedDB,input),{code:'PROJECT_STORAGE_CLIENT_MISMATCH'});
 }
 assert.equal(indexedDB.requests.length,0,'Incompatible cached code cannot even attempt to open the DB');
 assert.throws(()=>create({}),{code:'PROJECT_STORAGE_UNAVAILABLE'});

 // One request is shared, and schema-7 upgrades do not rewrite records or
 // recreate stores. Older missing stores are additive only.
 const c=create(indexedDB),first=c.open();assert.equal(c.open(),first);
 let req=indexedDB.requests.at(-1);assert.deepEqual(req.args,['synthetic-projects',7]);
 upgrading(req);assert.deepEqual(req.result.created,[]);
 req.onsuccess();const db=await first;assert.equal(await c.open(),db);
 assert.equal(indexedDB.requests.length,1);
 c.close();assert.equal(db.closed,1);
 const next=c.open();req=indexedDB.requests.at(-1);req.result=database(7,['projects','blobs']);upgrading(req);
 assert.deepEqual(req.result.created.map(x=>x.name),names.filter(x=>!['projects','blobs'].includes(x)));
 assert.ok(req.result.created.every(x=>x.options.keyPath==='id'));req.onsuccess();await next;c.close();

 // The blocked request must remain cancelled even if an explicit retry has
 // begun; late upgrade abort/error/success cannot replace the retry's cache.
 let notices=0;const blockedFactory=opener(),blocked=create(blockedFactory,{onBlocked(){notices++;throw Error('notification failure');}});
 const pending=blocked.open(),rejected=assert.rejects(pending,{code:'PROJECT_STORAGE_UPGRADE_BLOCKED'});
 const abandoned=blockedFactory.requests[0];abandoned.onblocked();await rejected;assert.equal(notices,1);
 const retry=blocked.open(),active=blockedFactory.requests[1];
 upgrading(abandoned);assert.equal(abandoned.aborts,1);assert.deepEqual(abandoned.result.created,[]);
 error(abandoned,'AbortError');active.onsuccess();assert.equal(await retry,active.result);
 abandoned.onsuccess();assert.equal(abandoned.result.closed,2);assert.equal(await blocked.open(),active.result);
 assert.equal(blockedFactory.requests.length,2);blocked.close();

 // Explicit close also cancels an in-flight request without a late upgrade.
 const closingFactory=opener(),closing=create(closingFactory),inFlight=closing.open();
 const closed=assert.rejects(inFlight,{code:'PROJECT_STORAGE_CONNECTION_CLOSED'});closing.close();await closed;
 const closingRequest=closingFactory.requests[0];upgrading(closingRequest);closingRequest.onsuccess();
 assert.equal(closingRequest.aborts,1);assert.equal(closingRequest.result.closed,2);
 const reopened=closing.open();closingFactory.requests[1].onsuccess();await reopened;closing.close();

 // Cancellation after onupgradeneeded must abort the still-active transaction;
 // closing only the later success handle would allow a cancelled upgrade to commit.
 const activeFactory=opener(),cancelActive=create(activeFactory),activeUpgrade=cancelActive.open();
 const activeRejected=assert.rejects(activeUpgrade,{code:'PROJECT_STORAGE_CONNECTION_CLOSED'}),activeRequest=activeFactory.requests[0];
 upgrading(activeRequest);assert.equal(activeRequest.aborts,0);cancelActive.close();await activeRejected;
 assert.equal(activeRequest.aborts,1);error(activeRequest,'AbortError');
 activeRequest.onsuccess();assert.equal(activeRequest.result.closed,1);
 const afterAbort=cancelActive.open();activeFactory.requests[1].onsuccess();await afterAbort;cancelActive.close();

 // Any upgrade exception rolls back; it never publishes a usable connection.
 const failedFactory=opener(),failed=create(failedFactory),upgradePromise=failed.open();
 const upgradeFailure=assert.rejects(upgradePromise,/synthetic upgrade failure/),bad=failedFactory.requests[0];
 bad.result.objectStoreNames.contains=()=>{throw Error('synthetic upgrade failure');};upgrading(bad);await upgradeFailure;
 assert.equal(bad.aborts,1);error(bad,'AbortError');bad.onsuccess();assert.equal(bad.result.closed,2);
 const goodPromise=failed.open();failedFactory.requests[1].onsuccess();await goodPromise;failed.close();

 // Ordinary open errors allow an explicit retry, with the version still fixed.
 const retryFactory=opener(),recoverable=create(retryFactory),failedOpen=recoverable.open();
 const openingFailure=assert.rejects(failedOpen,{name:'UnknownError'});error(retryFactory.requests[0],'UnknownError');await openingFailure;
 const afterFailure=recoverable.open();assert.deepEqual(retryFactory.requests[1].args,['synthetic-projects',7]);
 retryFactory.requests[1].onsuccess();await afterFailure;recoverable.close();
 let synchronousCalls=0;const synchronous=create({open(){synchronousCalls++;throw Error('synchronous open failure');}});
 await assert.rejects(synchronous.open(),/synchronous open failure/);await assert.rejects(synchronous.open(),/synchronous open failure/);assert.equal(synchronousCalls,2);

 // A newer schema is a page-lifetime barrier, not a cue to reopen without a
 // version or delete/recreate the database. Explicit close cannot clear it.
 const futureFactory=opener(),future=create(futureFactory),futurePromise=future.open();
 const futureFailure=assert.rejects(futurePromise,{name:'VersionError',code:'PROJECT_STORAGE_VERSION_CHANGED'});
 error(futureFactory.requests[0],'VersionError');await futureFailure;future.close();
 await assert.rejects(future.open(),{code:'PROJECT_STORAGE_VERSION_CHANGED'});assert.equal(futureFactory.requests.length,1);
 for(const newVersion of [8,null]){
  const changingFactory=opener(),changing=create(changingFactory),opened=changing.open(),r=changingFactory.requests[0];
  r.onsuccess();await opened;r.result.onversionchange({newVersion});assert.equal(r.result.closed,1);
  await assert.rejects(changing.open(),{code:'PROJECT_STORAGE_VERSION_CHANGED'});
  changing.close();await assert.rejects(changing.open(),{code:'PROJECT_STORAGE_VERSION_CHANGED'});
  assert.equal(changingFactory.requests.length,1);
 }
 const wrongFactory=opener(),wrong=create(wrongFactory),wrongPromise=wrong.open(),wrongResult=assert.rejects(wrongPromise,{code:'PROJECT_STORAGE_VERSION_CHANGED'});
 wrongFactory.requests[0].result.version=8;wrongFactory.requests[0].onsuccess();await wrongResult;
 assert.equal(wrongFactory.requests[0].result.closed,1);await assert.rejects(wrong.open(),{code:'PROJECT_STORAGE_VERSION_CHANGED'});

 // A stale handle's close/versionchange cannot invalidate a newer connection.
 const staleFactory=opener(),stale=create(staleFactory),oldPromise=stale.open(),old=staleFactory.requests[0];old.onsuccess();await oldPromise;stale.close();
 const currentPromise=stale.open(),current=staleFactory.requests[1];current.onsuccess();await currentPromise;
 old.result.onversionchange({newVersion:8});old.result.onclose();assert.equal(await stale.open(),current.result);stale.close();
 console.log('Project database connection: PASS (writer compatibility, shared open, additive upgrade, blocked/late cancellation, retry races, upgrade rollback, future-version barrier)');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
