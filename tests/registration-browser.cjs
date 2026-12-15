'use strict';
// Exercise both registration paths using the alignment test's synthetic, offline fixture.
module.exports=async(page,assert)=>{
    await page.evaluate(async()=>{
        const p=App.panels.get(App.project.sections[0].id);
        const photo=document.createElement('canvas');photo.width=80;photo.height=240;
        const ctx=photo.getContext('2d');ctx.fillStyle='#ba2561';ctx.fillRect(36,0,9,240);
        await p.addImageLayer('HE_STAIN_2',await new Promise(resolve=>photo.toBlob(resolve)),'image/png');
        p.section.meta.alignmentHeKey='HE_STAIN';
        p.section.msiSeries.MSI_B.compoundMeta={name:'Example marker',precursor:306.1,product:143};
        const rows=['x,y,signal'];
        for(let y=0;y<240;y++)for(let x=0;x<80;x++)rows.push([x,y,Math.abs(x-40)<5?90:2].join(','));
        const file=new File([rows.join('\n')+'\n'],'positive.csv',{type:'text/csv'});
        await p.addMsiLayer('MSI_C',file,{kind:'txt',x:'x',y:'y',sep:',',bakeMode:'full',v:'signal'},{sourceFileId:'pos-distinct',deferBulkRefresh:true});
        await p.finishBulkAdd('MSI_C');App.setActiveSection(p.section.id);
        const s=p.section,meta=MsiSpatialGroups.roiMeta(s,s.msiSeries.MSI_A,p.msiValueRasters.get('MSI_A').sourceGeometry);
        App.project.rois.push({id:'roi-demo',name:'example',colorKey:'red',polysBySection:{[s.id]:[[31.5,50.5],[35.5,50.5],[35.5,54.5],[31.5,54.5]]},
            geometryBySection:{[s.id]:meta}});
        await App._flushSave();
    });
    const open=async()=>{await page.locator('#tb-align-heif').click();};
    const dialog=page.locator('.aw-review');
    const close=()=>page.locator('.aw [data-modal-cancel]').click();
    const ready=()=>page.waitForFunction(()=>document.querySelector('.aw [data-msi-img]')?.dataset.ready==='true');
    const value=async(sel,v)=>page.locator(sel).evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input'));},v);
    await open();await ready();
    assert.equal(await page.locator('#tb-coordinate').count(),0);
    assert.equal(await page.locator('.aw [data-measure]').count(),2);
    const key=page.locator('[data-align-msi]'),windowMax='.aw-bar .aw-range input[type=number]:last-of-type';
    const matrix=()=>page.locator('[data-he-img]').getAttribute('data-t-matrix');
    const originalMatrix=await matrix();
    const stored=()=>page.evaluate(()=>{
        const s=App.project.sections[0],p=App.panels.get(s.id);
        return ['MSI_A','MSI_C'].map(k=>p._resolveTHeToMsi('HE_STAIN',k));
    });
    const before=await stored();
    const gallery=page.locator('dialog.aw-gallery'),browse=page.locator('.aw-bar .aw-browse');
    const mono=page.locator('.aw [data-he-mono]:visible');
    const filters=()=>page.evaluate(()=>['he','msi'].map(k=>getComputedStyle(document.querySelector('[data-'+k+'-img]')).filter));
    const displaySettings=()=>page.evaluate(()=>{
        const p=App.panels.get(App.project.sections[0].id);
        return JSON.stringify([p.imageSettings.HE_STAIN,p.section.meta.alignment,App.focusCompoundKey,App.otsuBgRemove]);
    });
    const initialSettings=await displaySettings();
    assert.equal(await gallery.count(),0);
    assert.equal(await mono.getAttribute('aria-pressed'),'false');
    await mono.click();
    assert.deepEqual(await filters(),['grayscale(1)','none']);
    const modes=page.locator('.aw .msi-align-view-controls > button');
    await modes.nth(1).click();
    const composite=page.locator('.aw .msi-align-composite canvas');
    const colorCount=()=>composite.evaluate(c=>{
        const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
        let grey=0,colored=0;
        for(let i=0;i<d.length;i+=4)if(d[i+3]>100){
            if(d[i]>12&&Math.abs(d[i]-d[i+1])<2&&Math.abs(d[i+1]-d[i+2])<2)grey++;
            if(d[i]>d[i+1]+30||d[i+1]>d[i]+30||d[i+2]>d[i]+30)colored++;
        }
        return [grey,colored];
    });
    const painted=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await painted();
    const [grey,msi]=await colorCount();
    assert.ok(grey>10&&msi>10,'overlay keeps colored MSI on a grayscale HE');
    await mono.click();await painted();
    const [afterGrey,afterColor]=await colorCount();
    assert.ok(afterGrey<grey&&afterColor>0,'changing back removes monochrome HE and restores color');
    await mono.click();await modes.first().click();
    await browse.click();
    await gallery.locator('[data-ion="MSI_B"] canvas').waitFor();
    await gallery.locator('[data-ion^="__TIC"] canvas').waitFor();
    assert.equal(await gallery.locator('.ag-ion').count(),3);
    assert.equal(await gallery.locator('[data-ion="MSI_C"]').count(),0);
    await gallery.locator('.ag-layout button').last().click();
    assert.equal(await gallery.getAttribute('data-layout'),'list');
    await gallery.getByRole('searchbox').fill('306.10 143');
    assert.equal(await gallery.locator('.ag-ion:visible').count(),1);
    await page.keyboard.press('Escape');await gallery.waitFor({state:'detached'});
    assert.equal(await key.inputValue(),'MSI_A');
    assert.equal(await displaySettings(),initialSettings);
    assert.equal(await matrix(),originalMatrix);
    await value(windowMax,55);await ready();
    await page.locator('[data-align-otsu]').check();await ready();
    await browse.click();
    await gallery.locator('.ag-layout button').first().click();
    await gallery.getByRole('searchbox').fill('marker');
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await ready();
    assert.equal(await key.inputValue(),'MSI_B');
    await browse.click();await gallery.locator('[data-ion^="__TIC"]').click();await ready();
    assert.match(await key.inputValue(),/TIC/);
    await page.locator('.aw-bar .aw-search button').last().click();await ready();
    assert.equal(await key.inputValue(),'MSI_A');
    assert.deepEqual(await filters(),['grayscale(1)','none']);
    assert.equal(await page.locator(windowMax).inputValue(),'55');
    assert.equal(await matrix(),originalMatrix);
    assert.ok(await page.locator('[data-save]').isDisabled(),'display changes alone cannot save');
    const fromX=Number(await page.locator('[data-offx-num]').inputValue());
    await value('[data-offx-num]',fromX+2);
    const dirtyMatrix=await matrix();
    await page.locator('.aw [data-measure=MSI_C]').click();await ready();
    assert.ok(!await page.locator('[data-align-otsu]').isChecked());
    await browse.click();
    assert.equal(await gallery.locator('[data-ion="MSI_C"]').count(),1);
    assert.equal(await gallery.locator('[data-ion="MSI_A"]').count(),0);
    await gallery.locator('.ag-close').click();
    const layer=page.locator('[data-align-layer]');
    await layer.selectOption('HE_STAIN_2');await ready();
    assert.deepEqual(await filters(),['none','none'],'mono is per HE image');
    const originalCandidate=await matrix();
    await page.locator('[data-auto-align]').click();
    await page.locator('.aw-proposal .aw-candidates').waitFor();
    assert.equal(await page.locator('.aw-candidates canvas').count(),2);
    await page.keyboard.press('Escape');
    assert.equal(await matrix(),originalCandidate,'Escape rejects the candidate only');
    await layer.selectOption('HE_STAIN');await ready();
    await page.locator('.aw [data-copy]').click();
    assert.ok(await page.locator('.aw [data-auto-align]').isVisible());
    const x=page.locator('[data-offx-num]');
    const original=Number(await x.inputValue());
    await value('[data-offx-num]',original+4);
    await page.locator('[data-save]').click();
    await page.waitForFunction(()=>document.querySelector('.aw [data-measure=MSI_C] .done'));
    const after=await stored();
    assert.deepEqual(after[0],before[0],'target-only save leaves first measurement unchanged');
    assert.notDeepEqual(after[1],before[1]);
    await page.locator('.aw [data-measure=MSI_A]').click();await ready();
    assert.equal(await matrix(),dirtyMatrix,'the other pending draft remains intact');
    assert.ok(await page.locator('[data-align-otsu]').isChecked());
    await value('[data-offx-num]',fromX);
    if(await page.locator('[data-save]').isEnabled()){
        await page.locator('[data-save]').click();
        await page.waitForFunction(()=>document.querySelector('.aw [data-measure=MSI_A] .done'));
    }
    assert.deepEqual((await stored())[1],after[1],'later save preserves earlier target');
    await page.locator('[data-review]').click();
    assert.equal(await dialog.locator('tbody tr').count(),2);
    await dialog.locator('.reg-card input[type=checkbox]').first().check();
    // Identical grid metadata does not establish anatomical correspondence.
    // Before review only the source may receive labels in the archive.
    await dialog.locator('button.reg-ok').click();await dialog.waitFor({state:'hidden'});
    const labels=()=>page.evaluate(async()=>{
        const tables=await buildSampleCsvGroups(App.project.sections[0],App.project);
        return tables.map(t=>t.csvText.split('example').length-1).sort((a,b)=>a-b);
    });
    assert.deepEqual(await labels(),[0,16]);
    await page.locator('[data-review]').click();await dialog.locator('.reg-rois input').check();
    await dialog.locator('button.reg-ok').click();await dialog.waitFor({state:'hidden'});
    assert.deepEqual(await labels(),[16,16]);await close();
    const model=await page.evaluate(()=>{
        const p=App.panels.get(App.project.sections[0].id),m=p._registration;
        return [m?.rows.length,m?.all.get('MSI_C')?.map?.map(40,100),m?.ref.key];
    });
    assert.equal(model[0],2);
    assert.equal(model[2],'MSI_A');
    assert.ok(Math.abs(model[1][0]-36)<.1,JSON.stringify(model));
    const raw=await page.evaluate(async()=>{
        const s=App.project.sections[0],p=App.panels.get(s.id),roi=App.project.rois[0];
        const value=await extractRoiRawFromSection(p,'MSI_C',roi.polysBySection[s.id],roi);
        const tile=RegistrationView.report(s,p,'MSI_C',null,{x:30,y:30},'physical');
        return [value.registered,value.nPoints,Array.from(value.values),tile.frame.bounds.width];
    });
    assert.ok(raw[0]&&raw[1]===16&&raw[2].every(x=>x===90)&&raw[3]>80,JSON.stringify(raw));
    await page.addScriptTag({url:new URL('project-report-data.js',page.url()).href});
    const dims=await page.evaluate(async()=>{
        const s=App.project.sections[0],p=App.panels.get(s.id);
        const tile=RegistrationView.report(s,p,'MSI_C',null,{x:30,y:30},'physical');
        const image=await ProjectReportData.render(p.msiValueRasters.get('MSI_C'),100,{...tile,nearestUpscale:false});
        return [image.width,image.height];
    });
    assert.ok(Math.abs(dims[0]-88)<=1&&dims[1]===240,JSON.stringify(dims));
    const id=await page.evaluate(async()=>{
        App.project.rois=[]; // Clear the synthetic ROI before testing a separate section.
        await App.addSection();
        const s=App.project.sections.at(-1),p=App.panels.get(s.id);
        const c=document.createElement('canvas');c.width=240;c.height=560;
        const ctx=c.getContext('2d');ctx.fillStyle='#c03';ctx.fillRect(10,20,100,120);
        await p.addImageLayer('HE_STAIN',await new Promise(r=>c.toBlob(r)),'image/png');
        App.setActiveSection(s.id);await App._flushSave();return App.project.id;
    });
    const compare=async()=>{await open();if(await page.locator('.aw').count())await page.locator('[data-tab=sections]').click();await dialog.locator('canvas[data-next=true]').waitFor();};
    await compare();
    const channelLeft=dialog.locator('.reg-pane select').first();
    await channelLeft.selectOption('MSI_A');
    await dialog.locator('.reg-pane .aw-range').first().waitFor();
    await dialog.locator('.reg-pane').first().locator('.aw-browse').click();
    await gallery.locator('[data-ion="MSI_B"] canvas').waitFor();
    await gallery.locator('[data-ion="MSI_B"]').click();
    assert.equal(await channelLeft.inputValue(),'MSI_B');
    await page.waitForFunction(()=>!document.querySelector('[data-cross-auto]').disabled);
    await channelLeft.selectOption('HE_STAIN');
    await page.waitForFunction(()=>!document.querySelector('[data-cross-auto]').disabled);
    const monoSides=dialog.locator('[data-he-mono]:visible');
    await monoSides.first().click();
    assert.equal(await monoSides.first().getAttribute('aria-pressed'),'true');
    assert.equal(await monoSides.last().getAttribute('aria-pressed'),'false');
    for(const [x,y] of [[.48,.38],[.53,.57],[.49,.62]]){
        for(let i=0;i<2;i++){
            const canvas=dialog.locator('.reg-panes canvas.reg-canvas').nth(i);
            const b=await canvas.boundingBox();
            await canvas.click({position:{x:b.width*(x+i*.02),y:b.height*y}});
        }
    }
    assert.match(await dialog.locator('.reg-aside b').last().innerText(),/RMSE/);
    await value('.reg-aside .aw-offsets label:first-child input[type=number]',1);
    const quality=await dialog.locator('.reg-aside b').last().innerText();
    await dialog.locator('button.reg-ok').click();await dialog.waitFor({state:'hidden'});
    assert.notEqual(await page.evaluate(()=>App._flushSave()),false);
    await page.waitForFunction(()=>!App.saveTimer&&!App._saveInflight);
    await page.reload();
    await page.waitForFunction(id=>typeof App!=='undefined'&&App.project?.id===id&&App.panels.size===2,id);
    const result=await page.evaluate(()=>{
        const [a,b]=App.project.sections;App.setActiveSection(b.id);
        const link=b.meta.sectionLinks[0];
        return [a.meta.registration.enabled,link.pairs.length,link.rmse,link.refId===a.id];
    });
    assert.ok(result[0]&&result[1]===3&&result[2]<2&&result[3],JSON.stringify(result));
    await compare();
    assert.equal(await dialog.locator('.reg-aside b').last().innerText(),quality,'manual correction survives reload');
    await page.locator('dialog.reg-dialog>header button').click();
    console.log('PASS per-file correction and separate-section landmark registration survive reload');
};
