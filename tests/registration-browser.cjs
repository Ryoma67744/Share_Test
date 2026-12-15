'use strict';
// Exercise both registration paths using the alignment test's synthetic, offline fixture.
module.exports=async(page,assert)=>{
    await page.evaluate(async()=>{
        const p=App.panels.get(App.project.sections[0].id);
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
    const open=()=>page.locator('#tb-coordinate').click();
    const dialog=page.locator('.reg-dialog[open]');
    await open();
    assert.equal(await dialog.locator('tbody tr').count(),2);
    await dialog.locator('tbody button').last().click();
    await page.locator('.reg-controls').waitFor();
    await page.locator('.reg-controls button').click();
    assert.equal(await page.locator('.reg-controls select').first().inputValue(),'translation');
    const x=page.locator('[data-offx-num]');
    const original=Number(await x.inputValue());
    await x.evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input'));e.dispatchEvent(new Event('change'));},original+4);
    await page.locator('[data-save]').click();
    await dialog.waitFor();
    await dialog.locator('.reg-card input[type=checkbox]').first().check();
    // Identical grid metadata does not establish anatomical correspondence.
    // Before review only the source may receive labels in the archive.
    await dialog.locator('button.reg-ok').click();await dialog.waitFor({state:'hidden'});
    const labels=()=>page.evaluate(async()=>{
        const tables=await buildSampleCsvGroups(App.project.sections[0],App.project);
        return tables.map(t=>t.csvText.split('example').length-1).sort((a,b)=>a-b);
    });
    assert.deepEqual(await labels(),[0,16]);
    await open();await dialog.locator('.reg-rois input').check();
    await dialog.locator('button.reg-ok').click();await dialog.waitFor({state:'hidden'});
    assert.deepEqual(await labels(),[16,16]);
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
    const compare=async()=>{await open();await dialog.locator('nav button').last().click();await dialog.locator('canvas[data-next=true]').waitFor();};
    await compare();
    for(const [x,y] of [[.48,.38],[.53,.57],[.49,.62]]){
        for(let i=0;i<2;i++){
            const canvas=dialog.locator('.reg-panes canvas').nth(i);
            const b=await canvas.boundingBox();
            await canvas.click({position:{x:b.width*(x+i*.02),y:b.height*y}});
        }
    }
    assert.match(await dialog.locator('.reg-aside b').last().innerText(),/RMSE/);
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
    await compare();assert.match(await dialog.locator('.reg-aside b').last().innerText(),/RMSE/);
    await dialog.locator('header button').click();
    console.log('PASS per-file correction and separate-section landmark registration survive reload');
};
