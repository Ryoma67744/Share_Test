'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const Integration=require('../viewer/share-integration.js');
const Groups=require('../viewer/msi-spatial-groups.js');
const Safety=require('../viewer/publish-safety.js');
const {fixture}=require('./alignment_recovery_regression.cjs');
const copy=structuredClone;
const opts={imageIdentity:entry=>entry.alignmentImageReference,validate:()=>{}};
async function main(){
    const {project}=fixture({erase:false});project.rois=[];
    const local=copy(project);
    local.sections=local.sections.slice(0,2);
    local.shareInfo={slug:'fixture',serverRevision:3,blobPaths:{},pendingPublish:{jobId:'rejected',slug:'fixture'}};
    for(const sec of local.sections){
        const a=sec.msiSeries.MSI_A;
        local.shareInfo.blobPaths[a.blobId]={path:'fixture/publish-v2/'+a.sourceFileId};
    }
    const remote=copy(local);
    remote.shareInfo.serverRevision=14;delete remote.shareInfo.pendingPublish;
    for(const sec of remote.sections){
        const pos=copy(sec.msiSeries.MSI_A);
        pos.sourceFileId='pos-'+sec.id;pos.blobId='pos-blob-'+sec.id;
        pos.sourceReference=JSON.stringify([pos.sourceFileId,'xlsx','Sheet1',1,'Example','v1']);
        pos.sourceGeometry.sourceRef=pos.sourceReference;
        pos.sourceGeometry.legacy.x[1][0]+=0.001;
        sec.msiFiles[pos.sourceFileId]={blobId:pos.blobId,id:pos.sourceFileId};
        sec.msiSeries.MSI_POS=pos;
        remote.shareInfo.blobPaths[pos.blobId]={path:'fixture/publish-v2/'+pos.sourceFileId};
        assert.ok(Groups.ensureGroup(sec,pos,pos.sourceGeometry));
        sec.meta.client_id=sec.id;
        sec.images={};delete sec.meta.alignment;
    }
    remote.sections[0].meta.registration={version:1,enabled:false};
    remote.sections[1].meta.sectionLinks=[{refId:remote.sections[0].id,keys:['A','B'],version:1}];
    const remoteCopy=Integration.combine(local,remote,opts);
    assert.deepEqual(remoteCopy.sections[0].meta.registration,remote.sections[0].meta.registration);
    assert.deepEqual(remoteCopy.sections[1].meta.sectionLinks,remote.sections[1].meta.sectionLinks);
    const conflict=copy(local),peer=copy(remote);
    const link={version:2,refId:remote.sections[0].id,ids:['neg','pos'],keys:['A','B']};
    conflict.sections[1].meta.sectionLinks=[link];
    peer.sections[1].meta.sectionLinks=[{...link,keys:['C','D']}];
    assert.throws(()=>Integration.combine(conflict,peer,opts),/切片間/);
    const changed=copy(local);changed.sections[0].meta.registration={version:1,enabled:true};
    assert.throws(()=>Integration.combine(changed,remote,opts),/共通座標/);
    const before=copy(local),cloud=copy(remote);
    const diff=Integration.inspect(remote,local.sections);
    assert.equal(diff.layers,2);assert.equal(diff.frames,2);
    const merged=Integration.combine(local,remote,opts);
    assert.deepEqual(before,local);assert.deepEqual(remote,cloud);
    assert.equal(Integration.inspect(remote,merged.sections).loss,false);
    assert.equal(merged.shareInfo.pendingPublish,undefined);
    assert.equal(merged.shareInfo.serverRevision,14);
    for(const [i,sec] of merged.sections.entries()){
        assert.equal(sec.meta.spatialGroups.groups.length,2);
        assert.deepEqual(sec.images,local.sections[i].images);
        assert.deepEqual(sec.meta.alignment,local.sections[i].meta.alignment);
        assert.equal(Object.keys(sec.msiSeries).length,2);
        assert.ok(merged.shareInfo.blobPaths[sec.msiSeries.MSI_POS.blobId]);
    }
    const collision=copy(remote);
    collision.sections[0].meta.spatialGroups.groups[0].frameKey='invalid';
    assert.throws(()=>Integration.combine(local,collision,opts),{code:'INTEGRATION_CONFLICT'});
    const image=copy(remote);image.sections[0].images.HE_Stain={blobId:'another-image'};
    assert.throws(()=>Integration.combine(local,image,opts),{code:'INTEGRATION_CONFLICT'});
    const swapped=copy(remote);swapped.shareInfo.slug='elsewhere';
    assert.throws(()=>Integration.combine(local,swapped,opts),{code:'INTEGRATION_CONFLICT'});
    const html=fs.readFileSync(require.resolve('../viewer/index.html'),'utf8');
    const i=html.indexOf('async function _preflightPublishAlignment(');
    const doc={...remote,publish_revision:14,meta:{project_slug:'fixture'}};
    const run=vm.runInNewContext('('+html.slice(i,html.indexOf('\n}',i)+2)+')',{
        PublishSafety:Safety,ShareIntegration:Integration,_changeText:k=>k,
        SupabaseClient:{unlockProjectMaster:async()=>({token:'read'}),fetchProjectDoc:async()=>doc}});
    const ctx={slug:'fixture',baseServerRevision:14};
    await assert.rejects(run(merged,{...ctx,submittedSections:local.sections}),{code:'SHARE_REVIEW_REQUIRED'});
    await run(merged,ctx);
    await run(local,{...ctx,confirmedOverwrite:true});
    await assert.rejects(run(local,{...ctx,baseServerRevision:13,confirmedOverwrite:true}),{code:'PT409'});
    const unknown=copy(local);
    unknown.shareInfo.pendingPublish.commitArgs={_confirmed_revision:14};
    await assert.rejects(Safety.run(unknown,{slug:'fixture'},{
        uuid:()=> 'ignored',freezeSources(){},state:()=>({exists:true,protocol:2,server_revision:14}),
        commit:()=>assert.fail('lost replacement replayed without consent')}),{code:'SHARE_REVIEW_REQUIRED'});
    console.log('Integration: PASS (independent frames, HE and transform retention, pending, CAS, source conflicts)');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
