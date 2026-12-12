'use strict';
const assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const {buildManifest}=require('../viewer/cloud-integrity.js');
const {verifyRoundTrip,scientific}=require('../viewer/cloud-scientific-restore.js');
const ratio=require('../viewer/msi-ratio-model.js');
const projectId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';
async function main(){
 const numerator={blobId:'msi',sourceFileId:'stable-source',kind:'parquet',colIdx:1,name:'A'},denominator={...numerator,colIdx:2,name:'B'};
 const binding={numerator:ratio.makeInputRef(numerator,'MSI_A'),denominator:ratio.makeInputRef(denominator,'MSI_B'),coordinateConfirmed:true};
 const project={id:'local',storageRevision:7,displayName:'fixture',meta:{msiRatios:{schemaVersion:1,definitions:[{id:'ratio',name:'A/B',revision:1,operation:'divide',calculationVersion:'msi-ratio-v1',numeratorPolicy:'nonnegative',invalidPolicy:'exclude',denominatorMin:0,bindings:{s:binding}}]},roiMedia:{items:[{id:'p',blobId:'photo'}]}},sections:[{id:'s',ordinal:1,meta:{alignment:{HE:{bySource:{x:{T_he_to_msi:[1,0,0,1,2,3]}}}}},images:{HE:{blobId:'he'}},msiSeries:{MSI_A:numerator,MSI_B:denominator},msiFiles:{f:{blobId:'msi'}}}],rois:[{sectionId:'s',colorKey:'roi',polyMsi:[[0,0],[1,0],[1,1]]}],memo:{freeNote:'scientific fixture'}};
 const referenceBindings=[{label:'s/images/HE',blobId:'he'},{label:'s/msiSeries/MSI_A',blobId:'msi'},{label:'s/msiSeries/MSI_B',blobId:'msi'},{label:'s/msiFiles/f',blobId:'msi'},{label:'roiMedia/p',blobId:'photo'}];
 const readBlob=async id=>({id,blob:new Blob([id])});
 const manifest=await buildManifest({projectId,requestId,references:referenceBindings,readBlob,subtle:webcrypto.subtle});
 const records=new Map();for(const ref of referenceBindings){const path=manifest.entries.find(x=>x.label===ref.label).path;records.set(path,{id:'new-'+ref.blobId,path,blob:new Blob([ref.blobId])});}
 const args={project,projectId,manifest,referenceBindings,expectedStorageRevision:7,localId:'new-local',readOriginal:async path=>records.get(path),subtle:webcrypto.subtle};
 const before=JSON.stringify(project),r=await verifyRoundTrip(args);
 assert.equal(JSON.stringify(project),before);assert.equal(r.verified,true);assert.equal(r.assetCount,3);assert.equal(r.project.id,'new-local');assert.ok(!('storageRevision' in r.project));assert.equal(r.project.sections[0].msiSeries.MSI_A.blobId,'new-msi');assert.deepEqual(r.project.rois,project.rois);assert.deepEqual(r.project.meta.msiRatios,project.meta.msiRatios);
 await assert.rejects(verifyRoundTrip({...args,readOriginal:async()=>null}),/CLOUD_RESTORE_ORIGINAL/);
 await assert.rejects(verifyRoundTrip({...args,readOriginal:async path=>({...records.get(path),blob:new Blob(['corrupt'])})}),/CLOUD_ORIGINAL_MISMATCH/);
 const unsupported=structuredClone(project);unsupported.meta.msiRatios.schemaVersion=99;
 assert.throws(()=>scientific(unsupported),/CLOUD_SCIENCE_RATIO_INVALID/);
 const badAlignment=structuredClone(project);badAlignment.sections[0].meta.alignment.HE.bySource.x.alignmentContractVersion=2;
 assert.throws(()=>scientific(badAlignment),/CLOUD_SCIENCE_ALIGNMENT_INVALID/);
 const wrongRoot=structuredClone(project);wrongRoot.sections[0].meta.alignment=wrongRoot.sections[0].meta.alignment.HE;
 assert.throws(()=>scientific(wrongRoot),/CLOUD_SCIENCE_ALIGNMENT_INVALID/);
 const old=structuredClone(project);for(const entry of Object.values(old.sections[0].msiSeries))delete entry.sourceFileId;
 old.meta.msiRatios.definitions[0].bindings.s={numerator:ratio.makeInputRef(old.sections[0].msiSeries.MSI_A,'MSI_A'),denominator:ratio.makeInputRef(old.sections[0].msiSeries.MSI_B,'MSI_B'),coordinateConfirmed:true};
 await assert.rejects(verifyRoundTrip({...args,project:old}),/CLOUD_SCIENCE_RATIO_INVALID/);
 console.log('Cloud scientific restore: PASS (verified original bytes, detached round-trip, alignment/ratio reference validation, legacy identity rejection)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
