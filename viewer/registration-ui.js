/* Section registration. All edits are local drafts until a named Save action. */
const RegistrationUI=(()=>{
    'use strict';
    const V=RegistrationView,R=MsiRegistration,t=V.say;
    const node=(tag,parent,value,cls)=>{
        const e=document.createElement(tag);
        if(cls)e.className=cls;
        if(value!=null)e.textContent=value;
        if(parent)parent.append(e);
        return e;
    };
    const div=(p,c,v)=>node('div',p,v,c),line=p=>div(p,'reg-line'),note=(p,v)=>div(p,'reg-note',v);
    const button=(p,label,fn,cls)=>{
        const e=node('button',p,label,cls);e.type='button';e.addEventListener('click',fn);return e;
    };
    function choice(parent,values,selected,label){
        const el=node('select',parent);el.setAttribute('aria-label',label);
        for(const [value,text] of values){const o=node('option',el,text);o.value=value;o.selected=value===selected;}
        return el;
    }
    function checkbox(parent,label,value){
        const l=node('label',parent),e=node('input',l);e.type='checkbox';e.checked=!!value;
        node('span',l,' '+label);return e;
    }
    const sectionName=s=>s.displayName||s.name||'Sec '+s.ordinal;
    const filename=(s,k)=>s.images?.[k]?.filename||k;
    const warn=err=>showToast(err?.message||String(err),6000);
    const decimal=n=>Number.isFinite(n)?n.toFixed(2):'—';
    function confirmAll(s,he){
        const values=Object.values(s.meta?.alignment?.[he]?.byFrame||{});
        return !values.some(r=>r.scope==='source')||confirm(t('個別の位置合わせも今回の設定に置き換えます。全測定に反映しますか？','Replace individual corrections with this alignment for all measurements?'));
    }
    const transforms=()=>[['translation',t('移動のみ','Move only')],['rigid',t('移動・回転','Move + rotate')],['similarity',t('移動・回転・倍率','Move + rotate + scale')]];
    function controls({card,state,request,setLock,copy,isReady,section,panel}){
        const save=card.querySelector('[data-save]'),reset=card.querySelector('[data-reset]');
        if(!reset||!save)return;
        const bar=div(null,'reg-controls');reset.insertAdjacentElement('afterend',bar);
        const options=transforms();options[2][0]='free';
        const lock=choice(bar,options,request.lock||'free',t('手動補正の範囲','Adjustment mode'));
        const update=()=>{
            setLock(lock.value);
            for(const name of ['scale','scale-num','rotate','rotate-num','flip-lr','flip-ud']){
                const el=card.querySelector('[data-'+name+']');
                if(el)el.disabled=lock.value!=='free'&&(!name.startsWith('rotate')||lock.value==='translation');
            }
            for(const name of ['auto-align','reset']){
                const el=card.querySelector('[data-'+name+']');
                if(el)el.hidden=lock.value!=='free';
            }
        };
        lock.onchange=update;update();
        const source=card.querySelector('[data-align-source]');
        if(!source)return;
        const choices=choice(bar,[],null,t('位置合わせのコピー元','Copy alignment from'));
        const clone=button(bar,t('この測定へコピー','Copy to current'),()=>{
            const r=available[choices.selectedIndex];
            if(!r||!isReady()||!confirm(t('表示中の測定に倍率・回転・移動・反転をコピーします。元の対応点は引き継ぎません。Saveで確定します。','Copy this transform without landmarks? Save to commit.')))return;
            if(!copy(r.record))return;
            lock.value='translation';update();
        });
        let available=[];
        const refresh=()=>{
            const single=Object.values(section.msiSeries||{}).some(e=>e.sourceFileId===source.value);
            available=V.inventory(section,panel,card.querySelector('[data-align-layer]').value)
                .filter(r=>r.record&&r.ent.sourceFileId!==source.value);
            choices.replaceChildren();
            available.forEach(r=>node('option',choices,t('コピー元 · ','From · ')+r.label));
            choices.hidden=clone.hidden=!single||!available.length;
        };
        source.addEventListener('change',refresh);
        card.querySelector('[data-align-layer]').addEventListener('change',refresh);
        card.querySelector('[data-align-persource]')?.addEventListener('change',()=>setTimeout(refresh,100));
        if(!request.key&&source.value==='__all__'&&!section.meta.alignment?.[state.layerKey]?.sharedByCoordinate){
            const rows=V.inventory(section,panel,state.layerKey).filter(r=>r.plane);
            if(rows.length)note(bar,t('共通設定は未保存です。Sourceで調整済みの測定を選べます。','No common transform. Select an aligned source to recover its settings.'));
        }
        refresh();
    }
    function download(blob,name){
        const url=URL.createObjectURL(blob),a=document.createElement('a');
        a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    }
    function imageCanvas(parent){
        const c=node('canvas',parent,null,'reg-canvas');c.width=1000;c.height=645;return c;
    }
    function fitImage(canvas,img){
        const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height;
        if(!w||!h)throw new Error(t('画像を読み込めません','Image unavailable'));
        const z=Math.min(canvas.width/w,canvas.height/h);
        return [[z,0,(canvas.width-z*w)/2],[0,z,(canvas.height-z*h)/2],[0,0,1]];
    }
    function apply(ctx,m){ctx.transform(m[0][0],m[1][0],m[0][1],m[1][1],m[0][2],m[1][2]);}
    async function image(panel,key){
        if(!panel||panel._destroyed||!key)throw new Error(t('画像を登録し、対象の切片を表示してください。','Register an image and make the section visible.'));
        if(!panel.imageSources[key]?.naturalWidth)await panel.ensureLayerLoaded(key,{retry:true});
        const img=panel.imageSources[key];
        if(!img?.naturalWidth||panel._destroyed)throw new Error(t('画像を読み込めません。表示中の切片を確認してください。','Could not load the image. Check the visible sections.'));
        return img;
    }
    function open(panel,start='edit'){
        if(!panel||!App.project){showToast(t('先に切片を選択してください','Choose a section first'));return;}
        return Wizards.openAlignmentModal(panel,{guided:true,review:start==='measurement'});
    }
    function comparisonOnly(panel){
        const dlg=node('dialog',document.body,null,'reg-dialog');
        const head=node('header',dlg);
        node('h2',head,t('Align　別の切片を比較','Align · Compare sections'));
        button(head,t('閉じる','Close'),()=>{if(ui.leave())dlg.close();});
        const target=div(dlg,'reg-dialog aw-review');
        note(dlg,t('同じ切片の位置合わせには HE / IF と MSI の両方を追加してください。','Add HE / IF and MSI for same-section alignment.'));
        dlg.showModal();
        const ui=embed(panel,'sections',target,()=>dlg.close());
        dlg.oncancel=e=>{if(!ui.leave())e.preventDefault();};
        return new Promise(resolve=>{dlg.onclose=()=>{ui.destroy();dlg.remove();resolve();};});
    }
    function embed(panel,tab,d,finish,adjust){
        const project=App.project,head=node('header',d),picking=node('b',head);
        const pick=choice(head,project.sections.map(s=>[s.id,sectionName(s)]),panel.section.id,t('動かす切片','Moving section'));
        pick.hidden=tab!=='sections';
        if(tab==='measurement')button(head,t('位置合わせに戻る','Back to alignment'),()=>{if(leave())finish();});
        const body=div(d,'reg-body');
        let original=panel.section.id,generation=0,timer,dirty=false,live=true;
        const leave=()=>!d.inert&&(!dirty||confirm(t('未保存の変更を破棄しますか？','Discard unsaved changes?')));
        const clear=()=>{generation++;clearInterval(timer);};
        pick.onchange=()=>{if(!leave()){pick.value=original;return;}original=pick.value;render();};
        render();
        return {leave,destroy(){live=false;clear();d.replaceChildren();}};
        function render(swap){
            clear();dirty=!!swap&&!swap.prior;
            picking.textContent=tab==='sections'?t('右・動かす切片','Right · Moving section'):sectionName(panel.section);
            const n=generation,section=project.sections.find(s=>s.id===pick.value);
            panel=App.panels.get(pick.value);
            const current=()=>live&&generation===n&&App.project===project&&project.sections.includes(section)&&panel===App.panels.get(pick.value);
            body.replaceChildren();
            if(!panel||!section){
                button(body,t('表示して読み込む','Show and load'),()=>{
                    App.sectionVisibility().change([pick.value],true);render();
                });return;
            }
            const message=div(body,'reg-warning');
            const error=e=>{if(current())message.textContent=e?.message||String(e);};
            const run=f=>async e=>{
                if(!current()||d.inert)return;
                message.textContent='';
                const button=e.currentTarget;button.disabled=true;
                try{await f();}catch(err){error(err);}finally{button.disabled=false;}
            };
            const writable=!App.shareMode?.token&&!project.__share;
            const before=JSON.stringify([section.meta?.registration,section.meta?.sectionLinks,section.meta?.alignment]);
            async function save(field,value){
                if(!writable||!current())return;
                d.inert=true;
                try{await persist(field,value);}finally{d.inert=false;}
            }
            async function persist(field,value){
                if(await App._flushSave()===false)throw new Error(t('保存に失敗しました','Save failed'));
                const valid=()=>current()&&before===JSON.stringify([section.meta?.registration,section.meta?.sectionLinks,section.meta?.alignment]);
                if(!valid())throw new Error(t('変更されました。開き直してください。','Changed. Reopen this dialog.'));
                const copy={...section,meta:{...section.meta,[field]:value}},draft={...project,sections:project.sections.map(s=>s===section?copy:s)};
                if(project.shareInfo?.slug)draft.__publishPending=true;
                const rev=project.storageRevision;
                await ProjectStorage.putProject(draft);
                if(!valid()||rev!==project.storageRevision)throw new Error(t('保存後に状態が変わりました。再読み込みしてください。','State changed. Reload.'));
                project.storageRevision=draft.storageRevision;
                section.meta=copy.meta;dirty=false;App.queueSave(0);
                panel.setupCanvasSize();panel.drawAllRois();App.renderAnalysis();
                d.inert=false;finish();showToast(t('設定を保存しました','Saved'));
            }
            const env={body,project,panel,section,current,error,run,save,writable,adjust,swap,reverse:data=>{
                    original=pick.value=data.moving;render(data);
                },changed:()=>dirty=true,leave:()=>{if(!leave())return false;dirty=false;return true;},
                tick:fn=>{clearInterval(timer);if(fn)timer=setInterval(fn,600);}};
            if(tab==='sections')comparison(env);else measurements(env);
        }
    }
    function measurements({body,project,panel,section:s,current,error,run,save,writable,adjust,changed,tick,leave}){
        const prior=V.prefs(s),keys=V.keys(s);
        div(body,'reg-step',t('1　HEを選ぶ　 →　 2　測定ごとに位置合わせ　 →　 3　重なりを確認して保存','1   Choose HE     →     2   Align each measurement     →     3   Check and save'));
        const top=line(body);
        note(body,t('同一切片の連続測定で位置が異なる場合は、基準の補正をコピーしてから個別に微調整します。回転や倍率の違いが残るときは補正の範囲を変更できます。','For repeat scans, copy the reference alignment, then fine-tune the moving measurement. Unlock rotation or scale as needed.'));
        if(!keys.length){note(top,t('「+ HE/IF」でこの切片の組織画像を追加してください。','Add a histology image with + HE/IF.'));return;}
        node('b',top,t('基準画像','Histology'));
        const he=choice(top,keys.map(k=>[k,filename(s,k)]),prior?.he||s.meta.alignmentHeKey,t('基準画像','Histology'));
        const main=div(body,'reg-card');
        const table=node('table',div(main,'reg-table'));
        const head=node('tr',node('thead',table));
        for(const label of [t('基準','Grid'),t('測定ファイル','Measurement'),t('位置合わせ','Alignment'),t('倍率','Scale'),t('回転','Angle'),'X / Y (px)',t('対応点の残差','Residual'),''])node('th',head,label);
        const list=node('tbody',table);
        const info=note(main,t('基準は表示の格子を決めます。同じ切片で位置がずれたら、測定ごとに「調整」し、Saveを押してください。','Choose a display grid. Adjust each shifted measurement separately and press Save.'));
        const lower=div(body,'reg-card'),tools=line(lower);
        const enabled=checkbox(tools,t('共通座標で表示','Use common coordinates'),prior?.enabled);
        enabled.onchange=changed;
        const preview=div(lower,'reg-result'),canvas=imageCanvas(preview),aside=div(preview,'reg-aside');
        const comparisonBox=div(aside),options=line(aside);
        const display=choice(options,[['mix',t('2色重ね合わせ','Two colours')],['alpha',t('半透明','Blend')],['edge',t('輪郭','Edges')],['blink',t('交互表示','Blink')]],'mix',t('表示','Display'));
        const alpha=node('input',options);alpha.type='range';alpha.value=55;alpha.setAttribute('aria-label',t('透明度','Opacity'));
        const quality=note(aside,'');
        const roiCard=div(body,'reg-card');
        const foot=node('footer',body);
        if(writable)button(foot,t('設定を保存','Save settings'),run(async()=>{
            if(enabled.checked&&!model)throw new Error(t('先に基準測定の位置合わせを保存してください','Align the reference first.'));
            const approved=checks.filter(c=>c.el.checked).map(c=>c.signature);
            const value={...config(),enabled:enabled.checked,approved,review:approved.length?V.signature(model):null};
            await save('registration',value);
        }),'reg-ok');
        else note(foot,t('共通設定を変更できるのはプロジェクトの登録者です。','Only the project owner can update the display settings.'));
        let rows,ref,model,checks=[],seq=0,target,refKey,otherKey;
        function config(){return {version:1,enabled:true,he:he.value,imageId:alignmentImageIdentity(s.images[he.value]),anchor:ref?.id};}
        function measure(){
            rows=V.inventory(s,panel,he.value);
            ref=rows.find(r=>r.id===prior?.anchor)||rows.find(r=>r.plane&&/neg/i.test(r.label))||rows.find(r=>r.plane)||rows[0];
            list.replaceChildren();
            if(!ref){info.textContent=t('先にMSIデータを追加してください。','Add an MSI measurement.');return;}
            for(const row of rows){
                const tr=node('tr',list),radio=node('input',node('td',tr));radio.type='radio';radio.name='registration-grid';radio.checked=row===ref;
                radio.setAttribute('aria-label',row.label);radio.onchange=()=>{ref=row;changed();refresh();};
                const name=node('td',tr,row.label);note(name,row.keys.length+t(' レイヤー',' layers'));
                const r=row.record;
                node('td',tr,!r?t('未調整・要確認','Check alignment'):r.scope==='source'?t('個別','Individual'):r.scope==='group'?t('同一座標','Same grid'):t('共通','Shared'));
                node('td',tr,r?decimal(r.scale_pct)+'%':'—');node('td',tr,r?decimal(r.rotate_deg)+'°':'—');
                node('td',tr,r?decimal(r.offx)+' / '+decimal(r.offy):'—');
                const q=r?.landmarks?.he?.length?computeLandmarkResiduals(r.landmarks,r.T_he_to_msi,null):null;
                node('td',tr,q?decimal(q.rmse_px)+' px · '+q.n+t('組',' pairs'):t('未評価','Unrated'));
                button(node('td',tr),t('調整','Adjust'),run(async()=>{
                    if(!leave())return;
                    adjust(row.key,he.value);
                }));
            }
            refresh();
        }
        function refresh(){
            model=V.plan(s,panel,config());checks=[];
            comparisonBox.replaceChildren();roiCard.replaceChildren();
            const candidates=rows.filter(r=>r!==ref&&r.plane);
            if(!model||!candidates.length){
                display.disabled=alpha.disabled=true;
                tick();seq++;canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
                quality.textContent=t('2つの測定の位置合わせを保存すると、ここで比較できます。','Save two alignments to compare them here.');
                return;
            }
            display.disabled=alpha.disabled=false;
            const rowChoice=(label,row)=>{node('div',comparisonBox,label,'reg-note');return choice(comparisonBox,row.keys.map(k=>[k,formatDisplayName(k)]),row.key,label);};
            refKey=rowChoice(t('基準分子 · 緑','Reference · green'),ref);
            note(comparisonBox,t('比較する測定','Moving measurement'));
            target=choice(comparisonBox,candidates.map((r,i)=>[String(i),r.label]),'0',t('比較測定','Moving source'));
            const change=()=>{
                otherKey?.previousElementSibling?.remove();otherKey?.remove();
                otherKey=rowChoice(t('比較分子 · マゼンタ','Moving · magenta'),candidates[+target.value]);
                otherKey.onchange=paint;paint();
            };
            refKey.onchange=paint;target.onchange=change;display.onchange=paint;alpha.oninput=paint;
            node('h3',roiCard,t('位置合わせ済みの測定に共通のROI','ROI projection'));
            const reviews=div(roiCard,'reg-rois'),review=V.signature(model);
            for(const roi of project.rois||[]){
                const poly=roi.polysBySection?.[s.id],meta=msiRoiGeometryMeta(roi,s);
                if(!poly?.length||!V.origin(model,meta)||roi._collab)continue;
                const signature=V.shape(poly,meta);
                const el=checkbox(reviews,roi.name||roi.colorKey,prior?.review===review&&prior.approved?.includes(signature));
                el.onchange=()=>{changed();paint();};checks.push({el,signature,meta,poly,roi});
            }
            note(roiCard,!checks.length?t('この切片に座標付きのROIを作成すると選択できます。','Draw an ROI with a known source to select it here.'):
                t('選択した領域を確認し、保存すると各測定の元の信号を集計します。位置合わせ変更後は再確認が必要です。','Preview selected regions. Save to quantify native samples. Review again after alignment changes.'));
            if(prior?.approved?.length&&prior.review!==review)div(roiCard,'reg-warning',t('補正が変わっています。投影を再確認してください。','Registration changed. Review the projections.'));
            if(checks.length)button(roiCard,t('測定別の集計CSV','Measurement CSV'),run(()=>csv(s,model,checks,panel,current)));
            change();
        }
        async function paint(){
            const n=++seq;tick();
            if(!model||!otherKey)return;
            const a=refKey.value,b=otherKey.value;
            try{
                const imgs=await Promise.all([image(panel,a),image(panel,b)]);
                if(!current()||n!==seq)return;
                const m=V.plan(s,panel,config()),link=m?.all.get(b)?.map;
                if(!link||!m.all.has(a))throw new Error(t('座標が一致しません。再確認してください。','Recheck the source frames.'));
                const T=link.affine;
                quality.textContent=t('比較 → 基準　','Moving → reference  ')+'X '+decimal(T[0][2])+' / Y '+decimal(T[1][2])+' px · '+decimal(Math.hypot(T[0][0],T[1][0])*100)+'%  /  '+decimal(Math.atan2(T[1][0],T[0][0])*180/Math.PI)+'°';
                const draw=flip=>composite(canvas,imgs,display.value,alpha.value/100,flip,
                    (ctx,img)=>{if(!V.draw(ctx,img,link))throw new Error(t('表示範囲が大きすぎます','Preview exceeds size limit'));},
                    ctx=>{for(const c of checks)if(c.el.checked){
                        const src=V.origin(m,c.meta);if(!src)continue;
                        const poly=src.map.roi(c.poly);
                        ctx.beginPath();poly.forEach(([x,y],i)=>i?ctx.lineTo(x+.5,y+.5):ctx.moveTo(x+.5,y+.5));
                        ctx.closePath();ctx.strokeStyle='#ffdf43';ctx.lineWidth=1;ctx.stroke();
                    }});
                draw(false);let flip=false;
                if(display.value==='blink')tick(()=>draw(flip=!flip));
            }catch(e){if(current()&&seq===n)error(e);}
        }
        he.onchange=()=>{changed();measure();};measure();
    }
    async function csv(s,model,checks,panel,current){
        const chosen=checks.filter(c=>c.el.checked);
        if(!chosen.length)throw new Error(t('ROIを選択してください','Choose an ROI.'));
        const saved=V.prefs(s);
        if(saved?.review!==V.signature(model)||chosen.some(c=>!saved.approved?.includes(c.signature)))
            throw new Error(t('先に設定を保存し、もう一度開いてください。','Save settings and reopen first.'));
        const rows=[['section','roi','measurement','layer','status','coverage_fraction','n_points','n_valid','mean','median','sum','HE_to_MSI']];
        for(const r of model.rows)for(const key of r.keys){
            if(!current())return;
            const grid=await _ensureRoiRawGrid(s,key);
            for(const c of chosen){
                const base=[sectionName(s),c.roi.name||c.roi.colorKey,r.label,key];
                if(!r.plane||!grid||!grid.sourceGeometry||MsiSpatialGroups.geometryKey(grid.sourceGeometry)!==MsiSpatialGroups.geometryKey(r.g)){
                    rows.push([...base,'unavailable','','','','','','','']);continue;
                }
                const src=V.origin(model,c.meta),poly=R.between(src.plane,r.plane).roi(c.poly);
                const value=await extractRoiRawFromSection(panel,key,c.poly,c.roi);
                if(value.unavailable){rows.push([...base,value.reason||'unavailable','','','','','','','']);continue;}
                const sorted=Array.from(value.values).sort((a,b)=>a-b),n=sorted.length,sum=sorted.reduce((a,b)=>a+b,0);
                const coverage=R.coverage(poly,r.plane.w,r.plane.h);
                rows.push([...base,!n?'no-data':coverage<.999999?'partial':'ok',coverage,value.nPoints??'',n,
                    n?sum/n:'',n?(sorted[(n-1)>>1]+sorted[n>>1])/2:'',n?sum:'',JSON.stringify(r.plane.T)]);
            }
        }
        const live=V.plan(s,panel,model.config);
        if(!current()||!live||V.signature(live)!==saved.review)return;
        const escape=x=>csvEscape(typeof x==='string'&&/^\s*[=+@-]/.test(x)?"'"+x:String(x??''));
        download(new Blob(['\uFEFF'+rows.map(r=>r.map(escape).join(',')).join('\r\n')],{type:'text/csv'}),'registered-roi.csv');
    }
    function composite(canvas,imgs,mode,opacity,flip,moving,extra,mono=[]){
        const ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height,base=fitImage(canvas,imgs[0]);
        ctx.clearRect(0,0,W,H);
        for(let side=0;side<=1;side++){
            if(mode==='blink'&&side!==Number(flip))continue;
            const temp=document.createElement('canvas');temp.width=W;temp.height=H;
            const layer=temp.getContext('2d',{willReadFrequently:true});
            apply(layer,base);
            AlignTools.drawLayer(layer,mono[side],()=>side?moving(layer,imgs[1]):layer.drawImage(imgs[0],0,0));
            if(mode==='mix'||mode==='edge'){
                const pixels=layer.getImageData(0,0,W,H),data=pixels.data;
                const gray=i=>Math.round((data[i]*.25+data[i+1]*.6+data[i+2]*.15)*data[i+3]/255);
                for(let i=0;i<data.length;i+=4){
                    let v=gray(i);
                    if(mode==='edge')v=i+4*W<data.length&&i% (W*4)<W*4-4?Math.min(255,4*(Math.abs(v-gray(i+4))+Math.abs(v-gray(i+W*4)))):0;
                    data[i]=data[i+2]=side?v:0;data[i+1]=side?0:v;data[i+3]=255;
                }
                layer.putImageData(pixels,0,0);
            }
            ctx.save();
            if(mode==='mix'||mode==='edge')ctx.globalCompositeOperation='lighter';
            if(side&&mode!=='blink')ctx.globalAlpha=opacity;
            ctx.drawImage(temp,0,0);ctx.restore();
        }
        if(extra){ctx.save();apply(ctx,base);extra(ctx);ctx.restore();}
    }
    function comparison({body,section,project,panel,save,current,run,error,writable,tick,changed,leave,swap,reverse}){
        const C=AlignComparisonImages,reader=C.create();
        const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
        const refs=project.sections.filter(s=>s!==section);
        if(!refs.length){note(body,t('比較したい2切片を「表示切替」で表示してください。','Make two sections visible first.'));return;}
        const hint=div(body,'reg-step');
        const range=div(body,'reg-card'),selection=line(range);
        node('b',selection,t('固定する切片','Fixed section'));
        const links=Array.isArray(section.meta?.sectionLinks)?section.meta.sectionLinks:[];
        const matches=(l,s)=>l.refId===s.id||l.refId===MsiSpatialGroups.sectionKey(s);
        const ref=choice(selection,refs.map(s=>[s.id,sectionName(s)]),swap?.fixed||refs.find(s=>links[0]&&matches(links[0],s))?.id,t('固定する切片','Fixed section'));
        node('b',selection,t('動かす切片','Moving section')+' · '+sectionName(section));
        note(range,t('切片間の比較専用です。組織の対応点を左右で指定します。ROI・測定値・各切片のHE補正は変更されません。','Compare two sections with paired landmarks. This does not transfer ROIs or change raw data or HE alignment.'));
        const saved=note(range,'');
        const panes=div(body,'reg-panes'),left=div(panes,'reg-pane'),right=div(panes,'reg-pane');
        const lines=[line(left),line(right)];
        const canvases=[imageCanvas(left),imageCanvas(right)];
        const fields=[left,right].map((pane,i)=>{
            const controls=line(pane);
            const mask=checkbox(controls,t('背景を非表示（Otsu）','Hide background (Otsu)'),false);
            const ranges=AlignTools.range(controls,()=>{if(valid()){color(i);paint();}});
            mask.onchange=()=>{if(valid()){
                const data=sources[i];data.setMask(mask.checked);load(true);
            }};
            const grey=line(pane);
            const greyKeys=new Set();
            const greyId=()=>JSON.stringify([i?section.id:fixed.id,selectors[i].value]);
            const isGrey=()=>!sources[i].setMask&&greyKeys.has(greyId());
            const updateGrey=AlignGallery.mono(grey,on=>{
                if(!valid())return;
                if(on)greyKeys.add(greyId());else greyKeys.delete(greyId());
                updateGrey(on,selectors[i].value);paint();
            });
            return {controls,mask,ranges,grey,isGrey,updateGrey};
        });
        const sync=checkbox(selection,t('同じ分子に連動','Link matching ions'),false);
        const showBoth=button(selection,t('表示して読み込む','Show and load'),()=>{
            App.sectionVisibility().change([section.id,fixed.id],true);select();
        });
        const exchange=button(selection,t('左右を入れ替え','Swap sides'),()=>{
            if(!valid()||pending)return;
            const keys=selectors.map(e=>e.value).reverse(),ids=identities.slice().reverse();
            const prior=fixed.meta?.sectionLinks?.find(l=>matches(l,section)&&equal(l.ids,ids));
            if(prior&&!confirm(t('逆方向にも保存済み設定があります。逆方向の保存値を開きますか？','A reverse pair is saved. Open that saved version?')))return;
            if(prior&&!leave())return;
            reverse({moving:fixed.id,fixed:section.id,keys:prior?.keys||keys,prior:!!prior,
                mode:fitMode.value,mirror:mirror.checked,pairs:pairs.map(([a,b])=>[b,a]),T:fit&&R.inverse(fit.T)});
        });
        exchange.dataset.swap='';
        const row=line(body),fitMode=choice(row,transforms(),'similarity',t('補正方法','Model'));
        const mirror=checkbox(row,t('左右反転','Mirror'),false);
        const undo=button(row,t('1点戻す','Undo'),()=>{if(pending)pending=null;else pairs.pop();refit();});
        button(row,t('点をクリア','Clear'),()=>{pairs=[];pending=null;refit();});
        button(row,t('全体表示','Fit'),()=>{views=[null,null];paint();});
        note(row,t('ホイールで拡大・ドラッグで移動','Wheel to zoom · drag to pan'));
        const result=div(body,'reg-card reg-result'),out=imageCanvas(result),aside=div(result,'reg-aside');
        const style=choice(aside,[['alpha',t('半透明','Blend')],['mix',t('2色','Two colours')],['edge',t('輪郭','Edges')],['blink',t('交互表示','Blink')]],'alpha',t('表示','Preview'));
        const alpha=node('input',aside);alpha.type='range';alpha.value=55;alpha.setAttribute('aria-label',t('透明度','Opacity'));
        node('b',aside,t('重ね合わせの確認','Review alignment'));
        const score=node('b',aside),residual=note(aside,''),help=note(aside,'');
        const adjust=AlignTools.offsets(aside,()=>{
            if(!valid())return;
            base=base||fit?.T||R.identity();
            final=R.product(adjust.delta(images[0].naturalWidth,images[0].naturalHeight),base);
            method='manual';changed();paint();
        });
        button(aside,t('微調整を戻す','Undo fine adjustment'),()=>{
            if(!valid()||!base)return;
            final=base;base=null;adjust.reset();changed();paint();
        });
        const propose=button(selection,t('自動整合（シルエット）','Auto-align (silhouette)'),run(async()=>{
            if(!valid())return;
            const n=seq;
            const [fixedMask,movingMask]=await Promise.all(sources.map(v=>v.mask()));
            if(!valid()||seq!==n)return;
            const result=fixedMask&&movingMask&&autoAlignSilhouette(movingMask,fixedMask);
            if(!result)throw new Error(t('輪郭を抽出できません。対応点を指定してください。','No usable silhouette. Use landmarks.'));
            const next=buildHeToMsiAffine(result.state);
            const dlg=node('dialog',body,null,'aw-proposal');
            AlignTools.compare(dlg,fixedMask,movingMask,fit?.T||R.identity(),next);
            if(!result.reliableRotation)note(dlg,t('回転方向を別の目印でも確認してください。','Check the rotation against an independent feature.'));
            const actions=line(dlg);
            button(actions,t('元のままにする','Cancel'),()=>dlg.close());
            button(actions,t('この候補を使う','Use candidate'),()=>{
                if(valid()&&seq===n){
                    final=next;method='silhouette';base=null;adjust.reset();changed();paint();
                }
                dlg.close();
            },'reg-ok');
            dlg.addEventListener('keydown',e=>{if(e.key==='Escape')e.stopPropagation();});
            dlg.onclose=()=>dlg.remove();dlg.showModal();
        }));
        propose.dataset.crossAuto='';
        const foot=node('footer',body);
        const png=button(foot,'PNG',()=>out.toBlob(blob=>{if(blob)download(blob,'registration-preview.png');}));
        const commit=button(foot,t('この組み合わせを保存','Save this pair'),run(async()=>{
            if(!fit||pending||!valid())throw new Error(t('画像を再確認してください','Check images.'));
            const record={version:2,basis:'image-edges-v1',refId:MsiSpatialGroups.sectionKey(fixed),
                keys:selectors.map(e=>e.value),ids:identities,grids:sources.map(v=>v.grid),
                pairs,method,mode:fitMode.value,mirror:mirror.checked,T:fit.T,rmse:fit.rmse};
            await save('sectionLinks',[record,...links.filter(l=>!(matches(l,fixed)&&
                (l.version===2?equal(l.ids,record.ids):equal(l.keys,record.keys))))]);
        }),'reg-ok');
        commit.hidden=!writable;
        let selectors=[],fixed,images,identities,pairs=[],pending=null,views=[],fit,seq=0;
        let final=null,base=null,method='landmarks',sources;
        const signature=()=>selectors.map((v,i)=>C.id(i?section:fixed,v.value));
        const refit=()=>{
            final=base=null;method='landmarks';adjust.reset();changed();paint();
        };
        button(row,t('対応点で再計算','Fit from pairs'),refit);
        const valid=()=>current()&&images&&project.sections.includes(fixed)
            &&App.panels.get(fixed.id)?.section===fixed&&identities.every(Boolean)
            &&JSON.stringify(signature())===JSON.stringify(identities);
        function paint(){
            tick();commit.disabled=png.disabled=true;
            if(!valid())return;
            const m=fitMode.value;
            hint.textContent=(pending?t('② 右で同じ場所をクリック','② Click its match on the right'):t('① 左で目印をクリック','① Click a landmark on the left'))+
                '　·　'+(pairs.length+1)+t(' 組目　｜　分岐や輪郭など、離れた3点以上を推奨',' pair   ·   Use 3+ widely spaced points');
            undo.disabled=!pairs.length&&!pending;
            canvases.forEach((canvas,i)=>{
                const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);
                const T=views[i]||(views[i]=fitImage(canvas,images[i]));
                AlignTools.drawLayer(ctx,fields[i].isGrey(),()=>{apply(ctx,T);ctx.drawImage(images[i],0,0);});
                const dots=pairs.map(r=>r[1-i]);if(!i&&pending)dots.push(pending);
                canvas.dataset.next=String(i===Number(!!pending));
                dots.forEach((p,j)=>{
                    const [x,y]=R.point(T,...p);
                    ctx.fillStyle='#0d2545';ctx.strokeStyle=i?'#f79ecd':'#69fae3';ctx.lineWidth=3;
                    ctx.beginPath();ctx.arc(x,y,14,0,Math.PI*2);ctx.fill();ctx.stroke();
                    ctx.fillStyle='white';ctx.font='bold 17px sans-serif';ctx.textAlign='center';ctx.fillText(j+1,x,y+6);
                });
            });
            fit=final?R.evaluate(final,pairs):R.fit(pairs,m,mirror.checked);
            score.textContent=fit&&fit.rmse==null?t('対応点による評価なし','No landmark residuals'):fit?'RMSE '+decimal(fit.rmse)+' px  /  Max '+decimal(fit.max)+' px':m==='translation'?t('1組以上指定してください','Add at least one pair'):t('離れた2組以上を指定してください','Add at least two distinct pairs');
            residual.textContent=fit?fit.errors.map((e,i)=>(i+1)+' · '+decimal(e)+' px').join('　'):'';
            help.textContent=fit&&pairs.length>=3?t('対応点での残差です。別の目印でも確認してください。','Fit residuals only. Verify against separate landmarks.'):
                t('点数が少ないため、残差だけでは精度を判断できません。','Too few points to assess accuracy from residuals.');
            out.getContext('2d').clearRect(0,0,out.width,out.height);
            if(!fit)return;
            commit.disabled=!!pending;png.disabled=false;
            const draw=blink=>composite(out,images,style.value,alpha.value/100,blink,(ctx,img)=>{apply(ctx,fit.T);ctx.drawImage(img,0,0);},null,fields.map(f=>f.isGrey()));
            let blink=false;draw(false);if(style.value==='blink')tick(()=>draw(blink=!blink));
        }
        function color(i){
            const data=sources[i],f=fields[i],key=selectors[i].value;
            f.controls.hidden=!data.setMask;
            f.grey.hidden=!!data.setMask;
            f.updateGrey(f.isGrey(),key);
            if(!data.setMask){images[i]=data.img;return;}
            f.mask.checked=data.on;
            const win=f.ranges.select(JSON.stringify([i?section.id:fixed.id,key]),data.img,data.ras,data.raw,data.initial,data.tic);
            images[i]=C.color(data,win);
        }
        function load(keep=false){
            for(const f of fields)f.picker.refresh();
            if(current())body.querySelector('.reg-warning').textContent='';
            const n=++seq;tick();images=null;
            if(!keep){
                views=[null,null];pairs=[];pending=null;fit=base=final=null;method='landmarks';adjust.reset();
                saved.textContent='';
            }
            hint.textContent=t('画像を読み込み中…','Loading images…');
            for(const c of [...canvases,out])c.getContext('2d').clearRect(0,0,c.width,c.height);
            commit.disabled=png.disabled=exchange.disabled=propose.disabled=true;
            score.textContent=residual.textContent=help.textContent='';
            identities=signature();
            const active=()=>current()&&n===seq;
            Promise.all(selectors.map((e,i)=>reader.read(i?panel:App.panels.get(fixed.id),e.value,active))).then(data=>{
                if(!active())return;
                const grids=data.map(v=>v.grid);
                if(keep&&!equal(grids,sources.map(v=>v.grid)))throw new Error(t('座標が変わりました。再確認してください。','Grid changed. Recheck the pair.'));
                sources=data;images=[];color(0);color(1);
                if(!valid())throw new Error(t('画像の識別情報が変わりました。開き直してください。','Image identity changed. Reopen this comparison.'));
                if(!keep){
                    fitMode.value='similarity';mirror.checked=false;
                    const keys=selectors.map(v=>v.value);
                    const prior=links.find(l=>matches(l,fixed)&&(l.version===2?equal(l.ids,identities):equal(l.keys,keys)));
                    const restored=R.restoreLink(prior,identities,grids);
                    if(swap&&!swap.prior&&equal(swap.keys,keys)){
                        pairs=swap.pairs;final=swap.T;fitMode.value=swap.mode;mirror.checked=swap.mirror;method='inverse';
                        saved.textContent=t('左右を入れ替えました。','Sides swapped.');
                    }else if(restored){
                        pairs=structuredClone(prior.pairs);fitMode.value=prior.mode;mirror.checked=prior.mirror;
                        final=restored.T;method=prior.method||'landmarks';
                        saved.textContent=t('保存済みの位置を復元しました。','Restored saved alignment.');
                    }else if(prior||links.some(l=>matches(l,fixed)&&equal(l.keys,keys))){
                        saved.textContent=t('要確認：画像または座標が異なるため復元しません。','Image or grid changed. Check the pair.');
                    }
                    swap=null;
                }
                exchange.disabled=propose.disabled=false;paint();
            }).catch(e=>{if(active()){
                images=null;hint.textContent=t('画像を読み込めません。選択を確認してください。','Check the selected image.');
                error(e);
            }});
        }
        function select(){
            fixed=refs.find(s=>s.id===ref.value);
            const prior=links.find(l=>matches(l,fixed));
            const visible=App.sectionVisibility().ensure();
            showBoth.hidden=visible.has(String(fixed.id))&&visible.has(String(section.id))&&App.panels.has(fixed.id);
            let last;
            selectors=[fixed,section].map((s,i)=>{
                lines[i].replaceChildren();
                node('b',lines[i],(i?t('右・移動 ','Moving '):t('左・固定 ','Fixed '))+sectionName(s));
                const opts=C.options(s);
                const el=choice(lines[i],opts,swap?.keys[i]||prior?.keys?.[i],i?t('移動画像','Moving image'):t('固定画像','Reference image'));
                const field=fields[i];
                field.picker?.destroy();
                field.picker=AlignGallery.picker(el,{section:s,comparison:true,
                    async thumbnail(key,visible){
                        const active=()=>visible()&&current()&&selectors[i]===el;
                        const data=await reader.read(i?panel:App.panels.get(s.id),key,active);
                        if(!active()||!data)return;
                        const win=field.ranges.peek(JSON.stringify([s.id,key]))||data.initial;
                        return C.color(data,win);
                    }
                });
                lines[i].append(field.picker.box);
                el.onchange=()=>{
                    if(sync.checked&&s.msiSeries?.[el.value]){
                        const dest=i?fixed:section;
                        const equivalent=Object.keys(dest.msiSeries||{}).filter(k=>formatDisplayName(k)===formatDisplayName(el.value)&&
                            C.id(dest,k)===C.id(dest,last[1-i]));
                        if(equivalent.length===1)selectors[1-i].value=equivalent[0];
                        else saved.textContent=t('反対側に一意に対応する分子がありません。','No unique match on the other side.');
                    }
                    const same=!!sources&&equal(signature(),identities);
                    if(!same&&!leave()){
                        selectors.forEach((sel,j)=>{sel.value=last[j];fields[j].picker.refresh();});return;
                    }
                    last=selectors.map(e=>e.value);load(same);
                };
                return el;
            });
            last=selectors.map(e=>e.value);
            if(!showBoth.hidden){++seq;images=null;commit.disabled=true;return;}
            load();
        }
        canvases.forEach((canvas,i)=>{
            const xy=e=>{const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height];};
            let down;
            canvas.onwheel=e=>{
                e.preventDefault();if(!valid())return;
                const [x,y]=xy(e),f=e.deltaY>0?.8:1.25,view=views[i],zoom=view[0][0]*f/fitImage(canvas,images[i])[0][0];
                if(zoom<.25||zoom>40)return;
                views[i]=R.product([[f,0,x*(1-f)],[0,f,y*(1-f)],[0,0,1]],view);paint();
            };
            canvas.onpointerdown=e=>{
                if(!valid())return;
                down={p:xy(e),T:views[i],moved:false};canvas.setPointerCapture(e.pointerId);
            };
            canvas.onpointermove=e=>{
                if(!down||!valid())return;
                const [x,y]=xy(e),dx=x-down.p[0],dy=y-down.p[1];
                if(!down.moved&&Math.hypot(dx,dy)<7)return;
                down.moved=true;views[i]=R.product([[1,0,dx],[0,1,dy],[0,0,1]],down.T);paint();
            };
            canvas.onpointercancel=()=>down=null;
            canvas.onpointerup=e=>{
                const event=down;down=null;
                if(!event||event.moved||!valid()||i!==Number(!!pending)||pairs.length>=100)return;
                const pt=R.point(R.inverse(views[i]),...xy(e));
                if(pt[0]<0||pt[1]<0||pt[0]>=images[i].naturalWidth||pt[1]>=images[i].naturalHeight)return;
                if(!i)pending=pt;else{pairs.push([pt,pending]);pending=null;}
                if(!pending&&method==='landmarks')refit();
                else {changed();paint();}
            };
        });
        ref.onchange=()=>{if(!leave()){ref.value=fixed.id;return;}select();};fitMode.onchange=mirror.onchange=refit;
        style.onchange=alpha.oninput=paint;select();
    }
    return {open,embed,comparisonOnly,controls,confirmAll};
})();
