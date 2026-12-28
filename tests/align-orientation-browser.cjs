'use strict';
// Exercise the guided toolbar path, not just the legacy modal. The same three
// asymmetric markers must retain their handedness and angle in each view.
module.exports = async function checkOrientation(page, assert, cases = [
    {W:120,H:144,T:[[.2,0,-20],[0,.2,-20],[0,0,1]],rot:0},
    {W:120,H:144,T:[[-.2,-.04,157],[-.04,.2,15],[0,0,1]],rot:0},
    {W:120,H:144,T:[[-.2,-.04,157],[-.04,.2,15],[0,0,1]],rot:90,flip:true},
    {W:120,H:144,T:[[-.2,-.04,157],[-.04,.2,15],[0,0,1]],rot:45,flip:true,pitchY:60}
]) {
    for(const spec of cases) {
        const before=await page.evaluate(async({W,H,T,rot,flip,pitchY})=>{
            await App.createNewProject('Synthetic orientation');await App.addSection();
            const s=App.project.sections[0], p=App.panels.get(s.id), key='MSI_A',he='HE_STAIN';
            const points=[[36.5,67.5],[80.5,67.5],[51.5,95.5]];
            const rows=['x,y,signal'];
            for(let y=0;y<H;y++)for(let x=0;x<W;x++){
                const i=points.findIndex(([u,v])=>Math.hypot(x+.5-u,y+.5-v)<4);
                rows.push([x,y,[25,60,100][i]||0].join(','));
            }
            await p.addMsiLayer(key,new File([rows.join('\n')+'\n'],'test.csv',{type:'text/csv'}),
                {kind:'txt',x:'x',y:'y',v:'signal',sep:',',bakeMode:'full'},{sourceFileId:'test-run',deferBulkRefresh:true});
            const photo=document.createElement('canvas'),ctx=photo.getContext('2d');
            photo.width=photo.height=900;
            for(const [i,pt] of points.entries()){
                const [u,v]=applyAffinePoint(invertAffine(T),...pt);
                ctx.fillStyle=['red','lime','blue'][i];ctx.fillRect(u-16,v-16,32,32);
            }
            await p.addImageLayer(he,await new Promise(r=>photo.toBlob(r)),'image/png');
            await p.finishBulkAdd(key);
            const frame=alignmentFrameDescriptor(s,key,p);
            const record={scope:'source',frame:{...frame,version:'msi-alignment-frame-v2'},imageIdentity:alignmentImageIdentity(s.images[he]),
                renderContract:'msi-shared-display-v1',alignmentContractVersion:2,alignment_raster_basis:'legacy-msi-pixel-edges-v1',
                coordinateProvenance:'source-coordinate-map-v1',T_he_to_msi:T};
            Object.assign(s.meta,{alignmentHeKey:he,alignmentMsiKey:key,alignment:{[he]:{byFrame:{[frame.key]:record}}},
                displayTransform:{version:2,baseOrientation:'native-raster',mirror:[flip?-1:1,0,0,1]},shareDefaultRotation:37});
            s.meta.world_coords.msi_um_per_px={x:30,y:pitchY||30};
            if(pitchY)App.updateMsiDisplaySettings({aspectMode:'physical'},false);
            Object.defineProperty(s,'_viewerLocalTransform',{configurable:true,enumerable:false,value:{tx:0,ty:0,scale:1,rot,rotMSI:0,rotHE:15}});
            App.setActiveSection(s.id);App.setViewMode('compound');App.setFocusCompoundKey(key);
            COLORMAPS[App.getMsiDisplaySettings().colormap]=Array.from({length:256},(_,i)=>
                !i?[0,0,0]:i<105?[255,0,0]:i<205?[0,255,0]:[0,0,255]);
            App.refreshMsiDisplayControls();p._msiLutCache?.clear();p.imageSettings[key].opacity=1;p.setupCanvasSize();p.renderComposite();
            if(!p._resolveHeMsiAlignment(he,key).T)throw Error('Fixture has no active HE registration');
            return JSON.stringify([s.meta.alignment,App.project.rois,Array.from(p.msiValueRasters.get(key).values)]);
        },spec);
        await page.locator('#tb-align-heif').click();
        await page.waitForFunction(()=>document.querySelector('.aw [data-msi-img]')?.dataset.ready==='true');
        await page.locator('.aw .msi-align-view-controls > button').nth(1).click();
        const sample=opacity=>page.evaluate(async opacity=>{
            const s=App.project.sections[0],p=App.panels.get(s.id);
            const slider=document.querySelector('.aw .msi-align-opacity input');
            slider.value=opacity;slider.dispatchEvent(new Event('input'));
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            const centers=c=>{
                const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
                return [0,1,2].map(k=>{
                    let x=0,y=0,n=0;
                    for(let i=0;i<d.length;i+=4){
                        const w=d[i+k]*d[i+3];x+=w*(i/4%c.width+.5);y+=w*(Math.floor(i/4/c.width)+.5);n+=w;
                    }
                    if(!n)throw Error('Missing marker '+k);
                    return [x/n,y/n];
                });
            };
            const preview=SharePreview._bakeRotatedCanvas(p.dom.cdisp,SharePreview._viewRotation(s)-90);
            return {align:centers(document.querySelector('.aw .msi-align-composite canvas')),preview:centers(preview)};
        },opacity);
        const msi=await sample(1),he=await sample(0);
        const vectors=([a,b,c])=>[b,c].flatMap(pt=>{
            const d=pt.map((v,i)=>v-a[i]);return d.map(v=>v/Math.hypot(...d));
        });
        for(const [i,v] of vectors(msi.preview).entries())assert.ok(Math.abs(v-vectors(msi.align)[i])<.03,'Align MSI direction must match Preview');
        for(let i=0;i<3;i++)assert.ok(Math.hypot(...msi.align[i].map((v,j)=>v-he.align[i][j]))<2,'HE and MSI markers must coincide');
        assert.ok(await page.locator('.aw [data-save]').isDisabled());
        if(spec.pitchY){
            const x=page.locator('.aw-side .aw-offsets input[type=number]').first();
            await x.fill('10');
            const shift=await page.evaluate(({W,H,T})=>{
                const s=App.project.sections[0],view=sectionLayerViewLinear(s,'msi');
                const frame=sectionMsiPhysicalFrame(s,'MSI_A',W,H,view);
                const next=JSON.parse(document.querySelector('.aw [data-he-img]').dataset.tMatrix);
                return applyAffinePoint(frame.matrix,next[0][2]-T[0][2],next[1][2]-T[1][2]);
            },spec);
            assert.ok(Math.hypot(shift[0]-10,shift[1])<1e-8,'Horizontal fine adjustment drifted: '+shift);
            await page.locator('.aw-side button').filter({hasText:/微調整を戻す|Undo fine adjustment/}).click();
            assert.deepEqual(JSON.parse(await page.locator('.aw [data-he-img]').getAttribute('data-t-matrix')),spec.T);
        }
        await page.locator('.aw [data-modal-cancel]').click();
        const after=await page.evaluate(()=>{
            const s=App.project.sections[0],p=App.panels.get(s.id);
            return JSON.stringify([s.meta.alignment,App.project.rois,Array.from(p.msiValueRasters.get('MSI_A').values)]);
        });
        assert.equal(after,before,'Viewing the registration must preserve its matrix, ROIs and MSI values');
        console.log('PASS guided Align and Preview',spec.rot,Boolean(spec.flip),msi.align,msi.preview);
    }
};
