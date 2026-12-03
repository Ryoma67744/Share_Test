'use strict';
// Use the real viewer preflight against immutable candidate/pending documents.
// No network, credentials, originals, or production datasets are involved.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const PublishSafety=require('../viewer/publish-safety.js');
const html=fs.readFileSync(require.resolve('../viewer/index.html'),'utf8');
function standalone(name){const at=html.indexOf('async function '+name+'(');assert.ok(at>=0);return html.slice(at,html.indexOf('\n}',at)+2);}
async function main(){
 const original={publish_revision:9,meta:{project_slug:'synthetic-alignment'},sections:[
  {id:'server-a',display_name:'Section A',meta:{client_id:'section-a',alignment:{HE:{byGroup:{'group-a':{scope:'group'}}}}}},
  {id:'server-b',display_name:'Section B',meta:{client_id:'section-b',alignment:{HE:{byGroup:{'group-b':{scope:'group'}}}}}},
 ]};
 const current={sections:original.sections.map(section=>({id:section.meta.client_id,meta:structuredClone(section.meta)}))};
 current.sections.push({id:'retake-a',meta:{}},{id:'retake-b',meta:{}});
 let doc=structuredClone(original),unlocks=0,reads=0,readFailure=null;
 const network={signal:new AbortController().signal,timeoutMs:15000};
 const context=vm.createContext({PublishSafety,_changeText:key=>key,_spatialPublishWarning:missing=>'Missing '+missing.map(s=>s.clientSectionId).join(','),
  SupabaseClient:{unlockProjectMaster:async(slug,pw,options)=>{assert.equal(slug,'synthetic-alignment');assert.equal(pw,'fixture-only');assert.equal(options,network);unlocks++;return [{token:'fixture-token'}];},
   fetchProjectDoc:async(token,options)=>{assert.equal(token,'fixture-token');assert.equal(options,network);reads++;if(readFailure)throw readFailure;return structuredClone(doc);}}});
 vm.runInContext(standalone('_preflightPublishAlignment'),context);
 const run=(snapshot,extra={})=>context._preflightPublishAlignment(snapshot,{slug:'synthetic-alignment',baseServerRevision:9,create:false,...extra},'fixture-only',network);
 await run(current);assert.equal(reads,1);
 const old=current.sections.map(section=>({id:section.id,meta:{}}));
 await assert.rejects(run(current,{submittedSections:old}),error=>error.code==='ALIGNMENT_REPAIR_REQUIRED'&&error.alignmentMissing.length===2);
 // Current valid editor state cannot authorize a different old request.
 assert.deepEqual(current.sections[0].meta,original.sections[0].meta);
 const missing=structuredClone(current);missing.sections[0].meta.alignment={};
 await assert.rejects(run(missing),error=>error.code==='ALIGNMENT_REPAIR_REQUIRED'&&error.alignmentMissing.length===1);
 doc.publish_revision=10;
 await assert.rejects(run(missing),error=>error.code==='PT409','never compare a failed base-9 payload against newer public data');
 doc=structuredClone(original);doc.meta.project_slug='another-project';
 await assert.rejects(run(current),/共有先が一致/);
 doc=structuredClone(original);readFailure=new Error('Synthetic interrupted read');
 await assert.rejects(run(current),/Synthetic interrupted read/);
 readFailure=null;
 const previous=unlocks;await run(missing,{create:true,baseServerRevision:0});assert.equal(unlocks,previous,'new publication has no prior public alignment');
 // Whole-section removal remains a separately reviewed publication operation.
 await run({sections:current.sections.filter(section=>section.id!=='section-a')});
 console.log('Alignment publish preflight: PASS (exact revision/slug, actual pending payload, new projects, read failures, additional sections)');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
