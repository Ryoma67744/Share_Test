'use strict';
const assert=require('node:assert/strict');
const {inspect,references}=require('../viewer/cloud-migration-preview.js');
const make=(id,name,extra={})=>({id,displayName:name,storageRevision:2,sections:[{id:'s',images:{HE:{blobId:'he'}},msiSeries:{a:{blobId:'msi'}},msiFiles:{source:{blobId:'msi'}}}],meta:{roiMedia:{items:[{id:'photo',blobId:'photo'}]}},...extra});
async function main(){
 const cases=[make('a','Local A'),make('b','Existing',{shareInfo:{slug:'published',serverRevision:1,viewerPassword:'must-not-return'}}),make('c','Remote only',{sections:[{id:'s',msiFiles:{f:{storagePath:'old/path'}}}]}),make('d','Missing',{sections:[{id:'s',images:{HE:{blobId:'absent'}}}]}),make('e','Same'),make('f','same'),make('g','Prior (サーバー版取り込み前 2026)'),make('h','Cloud title'),make('i','Pending',{__publishPending:true}),make('j','Recipient',{__share:true}),make('k','Existing private',{cloudInfo:{id:'private'}})];
 const before=JSON.stringify(cases),map=new Map(cases.map(x=>[x.id,x])),reads=[];
 const options={localRows:cases.map(p=>({id:p.id,displayName:p.displayName,storageRevision:p.storageRevision})),publishedRows:[{slug:'published',display_name:'Existing'}],cloudRows:[{id:'private',display_name:'Cloud title'}],readProject:async id=>structuredClone(map.get(id)),readBlob:async id=>{reads.push(id);return id==='absent'?null:{id,blob:new Blob([id])};}};
 const out=await inspect(options),rows=Object.fromEntries(out.projects.map(x=>[x.localId,x]));
 assert.equal(out.previewOnly,true);assert.equal(rows.a.status,'candidate-for-review');assert.equal(rows.a.originalCount,3);assert.equal(rows.a.originalBytes,10);
 assert.ok(rows.b.reasons.includes('existing-published-authority'));assert.ok(!JSON.stringify(out).includes('must-not-return'));
 assert.ok(rows.c.reasons.some(x=>x.startsWith('unresolved-original:')));
 assert.ok(rows.d.reasons.includes('missing-original:absent'));
 for(const id of ['e','f','h'])assert.ok(rows[id].reasons.includes('name-collision-or-unknown'));
 assert.ok(rows.g.reasons.includes('possible-recovery-copy'));assert.ok(rows.i.reasons.includes('incomplete-or-pending'));
 assert.ok(rows.j.reasons.includes('recipient-copy'));assert.ok(rows.k.reasons.includes('existing-private-authority'));
 assert.equal(JSON.stringify(cases),before);
 assert.equal(reads.filter(x=>x==='msi').length,9);
 let count=0;
 const changed=await inspect({...options,localRows:[options.localRows[0]],readProject:async()=>({...structuredClone(cases[0]),storageRevision:++count===1?2:3})});
 assert.ok(changed.projects[0].reasons.includes('local-project-changed-during-preview'));
 await assert.rejects(inspect({...options,cloudRows:undefined}),/CLOUD_PREVIEW_CATALOG_REQUIRED/);
 await assert.rejects(inspect({...options,localRows:[options.localRows[0],options.localRows[0]]}),/CLOUD_PREVIEW_CATALOG_INVALID/);
 const ac=new AbortController();ac.abort();await assert.rejects(inspect({...options,signal:ac.signal}),/CLOUD_PREVIEW_CANCELLED/);
 assert.ok(references({sections:[{id:'x'},{id:'x'}]}).issues.includes('invalid-section-identity'));
 console.log('Cloud migration preview: PASS (read-only inventory, original deduplication, missing data, revision change, no name-based merge, existing authority protection)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
