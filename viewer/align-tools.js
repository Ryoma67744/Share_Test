/* Align-only controls. These display windows never enter the project or the quantitative path. */
const AlignTools = (() => {
    'use strict';
    const t=RegistrationView.say,R=MsiRegistration;
    function el(tag,parent,label,cls){
        const e=document.createElement(tag);
        if(label!=null)e.textContent=label;
        if(cls)e.className=cls;
        if(parent)parent.append(e);
        return e;
    }
    function button(parent,label,action,cls='btn'){
        const b=el('button',parent,label,cls);
        b.type='button';b.onclick=action;
        return b;
    }
    function histogram(img,raster,raw,win){
        const W=img.naturalWidth,H=img.naturalHeight;
        const valid=raster?.W===W && raster.H===H && raster.values;
        let d;
        if(!valid){
            const c=el('canvas');c.width=W;c.height=H;
            const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
            d=ctx.getImageData(0,0,W,H).data;
        }
        const rr=Array.isArray(raw)&&raw.length===2&&raw.every(Number.isFinite)?raw:[0,255];
        let min=Number.isFinite(win?.min)?win.min:0,max=Number.isFinite(win?.max)?win.max:rr[1];
        if(!(max>min))max=min+1;
        const initial={min,max};
        const at=i=>valid?raster.measuredMask&&!raster.measuredMask[i]?NaN:raster.values[i]:
            !d[4*i+3]?NaN:rr[0]+(rr[1]-rr[0])*d[4*i]/255;
        const bins=new Uint32Array(100);
        for(let i=0;i<W*H;i++){
            const v=at(i);if(!Number.isFinite(v))continue;
            min=Math.min(v,min);max=Math.max(v,max);
        }
        for(let i=0;i<W*H;i++){
            const v=at(i);
            if(Number.isFinite(v))bins[Math.min(99,Math.floor(100*(v-min)/(max-min)))]++;
        }
        return {initial,min,max,bins};
    }
    function range(parent,onChange){
        const cache=new Map(),box=el('div',parent,null,'aw-range');
        const label=el('b',box,'Range'),low=el('input',box),track=el('div',box,null,'aw-hist');
        const c=el('canvas',track);c.width=200;c.height=36;
        const a=el('input',track),b=el('input',track),high=el('input',box);
        let current,raf=0;
        const reset=button(box,'↺',()=>{if(current)commit({...current.initial});});
        reset.title=t('初期の表示範囲に戻す','Reset display range');
        reset.setAttribute('aria-label',reset.title);
        for(const e of [low,high,a,b]){
            const slider=e===a||e===b;
            e.type=slider?'range':'number';e.step='any';
            e.setAttribute('aria-label',e===low||e===a?t('Range 下限','Range minimum'):t('Range 上限','Range maximum'));
            e.oninput=()=>{
                if(!current)return;
                const v=slider?(e===a?a:b).valueAsNumber:e.valueAsNumber;
                const next={...current.win,[e===a||e===low?'min':'max']:v};
                if(Number.isFinite(v)&&next.min<next.max)commit(next,slider?null:e);
                else if(slider)render();
                else e.setAttribute('aria-invalid','true');
            };
            e.onblur=()=>{if(current)render();};
            e.onkeydown=event=>{if(event.key==='Enter')e.blur();};
        }
        function render(active){
            const {bins,min,max,win}=current;
            for(const e of [a,b]){e.min=min;e.max=max;}
            a.value=win.min;b.value=win.max;
            if(active!==low)low.value=win.min;
            if(active!==high)high.value=win.max;
            for(const e of [low,high])e.removeAttribute('aria-invalid');
            const g=c.getContext('2d'),top=Math.log1p(Math.max(1,...bins));
            g.clearRect(0,0,200,36);
            bins.forEach((n,i)=>{
                const x=min+(max-min)*i/100;
                g.fillStyle=x<win.min||x>win.max?'#c6d1e0':'#77a5ed';
                g.fillRect(2*i,36,2,-34*Math.log1p(n)/top);
            });
            a.style.zIndex=(win.min-min)/(max-min)>.5?'2':'1';
        }
        function commit(win,active){
            current.win=win;
            current.min=Math.min(current.min,win.min);current.max=Math.max(current.max,win.max);
            render(active);
            if(!raf)raf=requestAnimationFrame(()=>{raf=0;onChange();});
        }
        return {
            peek(id){return cache.get(id)?.win;},
            select(id,img,ras,raw,win,relative){
                let entry=cache.get(id);
                if(!entry){
                    entry=histogram(img,ras,raw,win);entry.win={...entry.initial};cache.set(id,entry);
                }
                label.textContent=relative?t('Range (相対)','Range (relative)'):'Range';
                if(entry!==current){current=entry;render();}
                return {...current.win};
            },
            box,destroy(){cancelAnimationFrame(raf);cache.clear();}
        };
    }
    // Apply a delta in fixed-image pixels, about its centre. The full prior
    // affine (including any calibrated shear/reflection) stays intact.
    function offsets(parent,apply){
        const wrap=el('div',parent,null,'aw-offsets');
        const values=[0,0,0,100],controls=[];
        const specs=[[t('左右','X'),-100,100,.1],[t('上下','Y'),-100,100,.1],
            [t('回転','Rotation'),-180,180,.1],[t('倍率','Scale'),25,200,.1]];
        function sync(){
            controls.forEach(([sl,num],i)=>{
                sl.min=Math.min(specs[i][1],values[i]);sl.max=Math.max(specs[i][2],values[i]);sl.value=values[i];
                if(document.activeElement!==num)num.value=values[i];
            });
        }
        specs.forEach(([text,lo,hi,step],i)=>{
            const row=el('label',wrap),unit=['px','px','°','%'][i];
            el('span',row,text);
            const sl=el('input',row),num=el('input',row);controls.push([sl,num]);
            el('small',row,unit);
            for(const e of [sl,num]){
                e.type=e===sl?'range':'number';e.step=step;e.setAttribute('aria-label',text+' ('+unit+')');
                e.oninput=()=>{
                    const v=e.valueAsNumber;
                    if(!Number.isFinite(v)||i===3&&v<=0)return;
                    values[i]=v;sync();apply();
                };
                e.onblur=()=>{num.value=values[i];};
            }
        });
        sync();
        return {wrap,reset(){values.splice(0,4,0,0,0,100);sync();},
            delta(w,h){
                const [x,y,angle,scale]=values,u=w/2,v=h/2;
                const a=Math.cos(angle*Math.PI/180)*scale/100,b=Math.sin(angle*Math.PI/180)*scale/100;
                return [[a,-b,x+u-a*u+b*v],[b,a,y+v-b*u-a*v],[0,0,1]];
            },
            limit(mode,disabled){
                controls.forEach((pair,i)=>pair.forEach(e=>e.disabled=disabled||i>=2&&mode==='translation'||i===3&&mode==='rigid'));
            }};
    }
    function compare(parent,fixed,moving,oldT,newT){
        const pair=el('div',null,null,'aw-candidates');
        const test=(m,x,y)=>x>=0&&y>=0&&x<m.w*m.sx&&y<m.h*m.sy&&m.mask[Math.floor(y/m.sy)*m.w+Math.floor(x/m.sx)];
        const scale=330/Math.max(fixed.w*fixed.sx,fixed.h*fixed.sy);
        for(const [T,label] of [[oldT,t('現在の位置','Current')],[newT,t('自動整合の候補','Proposed')]]){
            const pane=el('div',pair);
            el('b',pane,label+'　Dice '+maskDiceUnderAffine(moving,fixed,T).toFixed(3));
            const c=el('canvas',pane);c.width=Math.max(1,Math.round(scale*fixed.w*fixed.sx));c.height=Math.max(1,Math.round(scale*fixed.h*fixed.sy));
            const ctx=c.getContext('2d'),d=ctx.createImageData(c.width,c.height),inv=R.inverse(T);
            for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
                const u=(x+.5)/scale,v=(y+.5)/scale,p=R.point(inv,u,v);
                const f=test(fixed,u,v),m=test(moving,...p);
                d.data.set(f&&m?[246,248,255,255]:f?[244,122,160,255]:m?[50,191,244,255]:[13,24,45,255],4*(y*c.width+x));
            }
            ctx.putImageData(d,0,0);
        }
        el('small',pair,t('桃色＝固定　水色＝移動　白＝重なり。組織内部も確認してください。','Pink = fixed, blue = moving, white = overlap. Check internal features too.'));
        parent.prepend(pair);
    }
    // Fixed image is HE. Invert the authoritative HE→legacy transform
    // for display; sample non-uniform axes at the output pixel centres.
    // The destination contains one layer only. Never filter landmarks,
    // another overlaid image, or pixels used by the silhouette algorithm.
    function drawLayer(ctx,grey,paint){
        ctx.save();
        if(grey&&'filter' in ctx)ctx.filter='grayscale(1)';
        paint();
        ctx.restore();
        if(grey&&!('filter' in ctx)){
            const data=ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height),d=data.data;
            for(let i=0;i<d.length;i+=4)d[i]=d[i+1]=d[i+2]=.2126*d[i]+.7152*d[i+1]+.0722*d[i+2];
            ctx.putImageData(data,0,0);
        }
    }
    const buffers=new WeakMap();
    function overlay(ctx,he,image,w,h,T,g,blink,opacity,mono){
        const W=he.naturalWidth,H=he.naturalHeight,scale=Math.min(w/W,h/H);
        const x=(w-scale*W)/2,y=(h-scale*H)/2;
        ctx.save();
        if(blink!==true)drawLayer(ctx,mono,()=>ctx.drawImage(he,x,y,scale*W,scale*H));
        if(blink===false){ctx.restore();return;}
        ctx.globalAlpha=blink===true?1:opacity;
        const plane=g&&R.plane(g,T),inv=R.inverse(T);
        if(!inv){ctx.restore();return;}
        if(!plane||plane.direct){
            ctx.translate(x,y);ctx.scale(scale,scale);
            ctx.transform(inv[0][0],inv[1][0],inv[0][1],inv[1][1],inv[0][2],inv[1][2]);
            ctx.imageSmoothingEnabled=false;ctx.drawImage(image,0,0);
        }else{
            let src=buffers.get(image);
            if(!src){
                src=new Uint32Array(image.getContext('2d').getImageData(0,0,image.width,image.height).data.buffer);
                buffers.set(image,src);
            }
            const c=el('canvas');c.width=w;c.height=h;
            const buf=c.getContext('2d'),img=buf.createImageData(w,h),pixels=new Uint32Array(img.data.buffer);
            for(let j=0;j<h;j++)for(let i=0;i<w;i++){
                const [u,v]=R.point(T,(i+.5-x)/scale,(j+.5-y)/scale);
                const a=Math.floor(plane.x.toDisplay(u)),b=Math.floor(plane.y.toDisplay(v));
                if(a>=0&&a<image.width&&b>=0&&b<image.height)pixels[j*w+i]=src[b*image.width+a];
            }
            buf.putImageData(img,0,0);ctx.drawImage(c,0,0);
        }
        ctx.restore();
    }
    return {el,button,range,offsets,compare,overlay,drawLayer};
})();

/* One workspace for source drafts and the two review panels. */
const AlignGuide=(()=>{
    const {el,button,range,offsets}=AlignTools;
    const V=RegistrationView,t=V.say,R=MsiRegistration;
    const name=s=>s.displayName||s.name||'Sec '+s.ordinal;
    function mount({card,workspace,section:s,panel,state,session,get,change,copy,apply,commitBatch,mark,undo,windowChanged,abortAuto,limit,galleryThumbnail}){
        const q=sel=>card.querySelector(sel),sub=sel=>q('[data-'+sel+']');
        const head=q('.msi-align-header'),tools=q('.msi-align-toolbar'),foot=q('.msi-align-footer');
        const views=q('.msi-align-view-controls'),details=q('.msi-align-details-body');
        details.querySelector('p')?.remove();
        const save=sub('save'),cancel=sub('modal-cancel'),msi=sub('align-msi'),layer=sub('align-layer');
        const sectionLabel=name(s);
        card.classList.add('aw');
        const nav=el('nav',null,null,'aw-nav');
        const title=el('strong',nav,'Align  '+t('位置合わせ','Alignment'));
        title.title=App.project.name||'';
        const same=button(nav,t('同じ切片の測定','Same section'),()=>show('edit'));
        const other=button(nav,t('別の切片を比較','Compare sections'),()=>show('sections'));
        same.dataset.tab='edit';other.dataset.tab='sections';
        const wrap=el('div',card,null,'aw-side');
        const target=el('section',wrap);
        const heading=el('h3',target,t('調整する測定','Measurement to adjust'));
        const list=el('div',target,null,'aw-sources');
        const copyBox=el('div',target,null,'aw-copy');
        const review=button(target,t('測定の重なりを確認・ROI','Review overlay & ROIs'),()=>show('measurement'));
        review.dataset.review='';
        const points=el('section',wrap);
        el('h3',points,t('対応点','Landmarks'));
        const msg=el('div',points,null,'aw-prompt');
        msg.setAttribute('role','status');
        const row=el('div',points,null,'aw-row');
        const add=button(row,t('＋ 対応点を追加','＋ Add pair'),()=>{
            stopBlink();workspace.setMode('split');mark();refresh();
        });
        add.dataset.addPair='';
        const back=button(row,t('1組戻す','Undo'),undo);
        back.dataset.undoPair='';
        const aux=el('div',points,null,'aw-row');
        aux.append(sub('solve'),sub('clear-lm'));
        sub('clear-lm').textContent=t('全消去','Clear');
        const qc=el('div',points,null,'aw-note');
        points.append(sub('fit-status'));
        const tuning=el('section',wrap);
        el('h3',tuning,t('位置の微調整','Fine adjustment'));
        let origin=null,applied=null,draftId,timer=null,blink=null,child=null;
        const adjust=offsets(tuning,()=>{
            const {ready,T}=get();if(!ready)return;
            const he=panel.imageSources[state.layerKey];
            if(!he?.naturalWidth)return;
            origin=origin||T;
            const delta=adjust.delta(he.naturalWidth,he.naturalHeight);
            const inv=R.inverse(delta);if(!inv)return;
            const next=R.product(origin,inv);
            if(!R.inverse(next))return;
            stopBlink();workspace.setMode('overlay');
            applied=JSON.stringify(next);apply(next);
        });
        const revert=button(tuning,t('微調整を戻す','Undo fine adjustment'),()=>{
            if(origin){const T=origin;origin=null;adjust.reset();applied=null;apply(T);}
        });
        const tip=el('div',tuning,t('左の画像を固定して右を動かします。','Keep the left image fixed and move the right.'),'aw-note');
        const original=head.firstElementChild;
        const channel=AlignGallery.picker(msi,{section:s,thumbnail:galleryThumbnail});
        const greyLayers=new Set();
        const monochrome=()=>greyLayers.has(state.layerKey);
        const setMono=value=>{
            if(value)greyLayers.add(state.layerKey);
            else greyLayers.delete(state.layerKey);
            refreshMono();workspace.requestComposite();
        };
        const splitMono=AlignGallery.mono(q('.msi-align-pane-header'),setMono);
        const overMono=AlignGallery.mono(q('.msi-align-composite'),setMono);
        function refreshMono(){
            const on=monochrome(),key=state.layerKey;
            sub('he-img').classList.toggle('aw-grayscale',on);
            splitMono(on,key);overMono(on,key);
        }
        const bar=el('div',tools,null,'aw-bar');
        el('b',bar,t('表示分子','Ion'));bar.append(channel.box,sub('align-otsu').closest('label'));
        const win=range(bar,windowChanged);
        const top=el('div',tools,null,'aw-top');
        el('b',top,sectionLabel);
        top.append(layer,sub('auto-align'),views);tools.prepend(top);
        layer.title=t('固定する HE / IF','Fixed HE / IF');
        const advanced=sub('pick="he"').parentElement;
        advanced.append(sub('pick-status'));details.prepend(advanced);
        const restricted=el('select',details);
        for(const [v,l] of [['free',t('移動・回転・倍率','Move, rotate, scale')],['rigid',t('移動・回転','Move and rotate')],['translation',t('移動のみ','Move only')]]){
            el('option',restricted,l).value=v;
        }
        restricted.setAttribute('aria-label',t('手動補正の範囲','Allowed adjustments'));
        restricted.onchange=()=>{limit(restricted.value);refresh();};
        details.append(sub('reset'));
        // The legacy source dropdown still serves programmatic integrations.
        // Guided saves use the selected frame, never the implicit global mode.
        original.hidden=true;
        head.prepend(nav);
        const proposal=el('dialog',card,null,'aw-proposal');
        const closeAuto=()=>{abortAuto();proposal.close();};
        button(proposal,'×',closeAuto,'btn aw-x').setAttribute('aria-label',t('候補を閉じる','Close candidate'));
        proposal.append(sub('auto-result'));
        proposal.oncancel=e=>{e.preventDefault();closeAuto();};
        const toggle=button(views,t('交互表示','Blink'),()=>{
            if(timer){stopBlink();workspace.setMode('overlay');return;}
            workspace.setMode('overlay');blink=true;
            toggle.setAttribute('aria-pressed','true');workspace.requestComposite();
            timer=setInterval(()=>{blink=!blink;workspace.requestComposite();},600);
        });
        function stopBlink(){
            clearInterval(timer);timer=null;blink=null;toggle.setAttribute('aria-pressed','false');
        }
        views.addEventListener('click',e=>{if(e.target!==toggle){stopBlink();workspace.requestComposite();}});
        const scope=el('dialog',card,null,'aw-proposal aw-apply');
        const batchBtn=button(foot,t('同じ補正を適用…','Apply to others…'),choose);
        batchBtn.dataset.batch='';
        for(const b of [sub('apply-group'),sub('apply-all')])if(b)b.hidden=true;
        const status=q('.msi-align-footer-status');
        cancel.textContent=t('閉じる','Close');foot.append(cancel,save);
        const close=button(nav,t('閉じる','Close'),()=>card._close(null));
        const childHost=el('div',card,null,'reg-dialog aw-review');
        childHost.hidden=true;
        function show(tab){
            if(get().saving||child&&!child.leave())return;
            child?.destroy();child=null;
            stopBlink();
            const edit=tab==='edit';
            card.classList.toggle('aw-other',!edit);
            childHost.hidden=edit;
            same.setAttribute('aria-pressed',String(tab!=='sections'));
            other.setAttribute('aria-pressed',String(tab==='sections'));
            close.hidden=edit;
            if(edit){workspace.refresh();return;}
            child=RegistrationUI.embed(panel,tab,childHost,()=>{
                show('edit');refresh();
            },(k,h)=>{show('edit');select(k,h);});
        }
        function select(k,h=state.layerKey,reference=k){
            const file=s.msiSeries[reference]?.sourceFileId;
            if(get().ready&&!file&&!k)return;
            change(h,k,file||'__individual__',{individual:true});
        }
        const member=key=>MsiSpatialGroups.memberKey(s.msiSeries[key]);
        const labels=()=>V.inventory(s,panel,state.layerKey);
        const current=()=>member(get().key);
        const byId=(r,entry)=>entry.context.layerKey===state.layerKey&&r.keys.includes(entry.context.channel);
        function choose(){
            const {ready,frame}=get();
            if(!ready)return;
            scope.replaceChildren();
            el('h3',scope,t('同じ補正を適用','Apply the same alignment'));
            const rows=labels(),source=rows.find(r=>r.id===current());
            if(!source)return;
            el('p',scope,t('コピー元　','From  ')+source.label);
            el('p',scope,t('選択した測定の補正と対応点を置き換えます。元の対応点はコピーしません。','Replace selected corrections and clear their old points. Source points stay with the source.'));
            const targets=[];
            for(const r of rows){
                if(r===source)continue;
                const l=el('label',scope),check=el('input',l);check.type='checkbox';
                const f=alignmentFrameDescriptor(s,r.key,panel);
                const dirty=session.entries({dirtyOnly:true}).some(d=>byId(r,d));
                const issue=dirty?t('先に下書きを保存','Save its draft first'):
                    !f.confirmed||!frame.coordinateKey||f.coordinateKey!==frame.coordinateKey?t('座標の一致を確認できません','Unverified or different grid'):'';
                check.disabled=!!issue;
                el('span',l,r.label+'　'+(issue||(r.record?t('保存済みの補正を置換','Replace saved alignment'):t('未調整','Unaligned'))));
                targets.push({check,frame:f,key:r.key});
            }
            const buttons=el('div',scope,null,'aw-row');
            button(buttons,t('戻る','Cancel'),()=>scope.close());
            const selected=()=>targets.filter(a=>a.check.checked&&!a.check.disabled);
            const ok=button(buttons,'',()=>{
                const batch=selected();
                if(!batch.length)return;
                scope.close();commitBatch(batch);
            },'btn primary');
            scope.onchange=()=>{const n=selected().length;ok.disabled=!n;ok.textContent=t('コピー元と '+n+' 件を保存','Save source + '+n);};
            scope.onchange();scope.showModal();
        }
        const remembered=new Map();
        let listSig='',lastRows=[],currentName='';
        function refresh(message){
            const {ready,key,draft,T,saving,frame}=get();
            refreshMono();channel.refresh();
            if(!draft||!T){
                msg.textContent=message||t('読込中','Loading');
                save.disabled=add.disabled=back.disabled=batchBtn.disabled=true;
                list.replaceChildren();
                for(const r of labels()){
                    button(list,r.label,()=>select(r.key));
                }
                return;
            }
            const id=current(),dirty=session.entries({dirtyOnly:true});
            const changed=session.isDirty(draft.key);
            if(ready)remembered.set(id,state.msiKey);
            const sig=JSON.stringify([state.layerKey,id,ready,saving,dirty.map(d=>d.key),s.meta.alignment?.[state.layerKey]?.editOrder]);
            if(listSig!==sig){
                listSig=sig;lastRows=labels();
                list.replaceChildren();copyBox.replaceChildren();
                const row=lastRows.find(r=>r.id===id);
                currentName=row?.label||key;
                heading.textContent=t('調整する測定','Measurement')+'　'+lastRows.filter(r=>r.plane).length+' / '+lastRows.length;
                for(const r of lastRows){
                    const selected=r===row;
                    const b=button(list,'',()=>{if(!selected)select(remembered.get(r.id)||r.key,state.layerKey,r.key);});
                    b.dataset.measure=r.key;b.disabled=saving;
                    b.setAttribute('aria-pressed',String(selected));
                    const label=el('strong',b,r.label);label.title=r.label;
                    const editing=dirty.some(d=>byId(r,d));
                    const tag=selected&&!ready&&!saving?t('読込中','Loading'):editing?t('調整中','Editing'):
                        r.record?r.record.scope==='source'?t('保存済み','Saved'):t('共通補正','Shared'):
                        r.g&&!r.plane&&s.meta.alignment?.[state.layerKey]?.bySource?.[r.ent.sourceFileId]?t('要確認','Check'):t('未調整','Unaligned');
                    el('small',b,tag,editing?'edit':r.record?'done':'wait');
                }
                const candidates=lastRows.filter(r=>r!==row&&r.record);
                if(candidates.length){
                    const from=el('select',copyBox);
                    from.setAttribute('aria-label',t('コピー元','Copy from'));
                    candidates.forEach(r=>el('option',from,r.label));
                    const clone=button(copyBox,t('補正をコピー','Copy alignment'),()=>{
                        const r=candidates[from.selectedIndex];
                        if(!ready||!r||!confirm(r.label+' → '+currentName+'\n'+t('保存済みの補正だけをコピーします。対象の対応点は消去されます。','Copy the saved transform and clear target points?')))return;
                        restricted.value='free';limit('free');copy(r.record);
                        workspace.setMode('overlay');
                    });
                    clone.dataset.copy='';clone.disabled=!ready;
                }
            }
            const panes=card.querySelectorAll('.msi-align-pane-header strong');
            if(panes.length===2){
                panes[0].textContent=t('HE / IF（固定）　','HE / IF (fixed)  ')+(s.images[state.layerKey]?.filename||state.layerKey);
                panes[1].textContent=t('MSI（調整対象）　','MSI (moving)  ')+(msi.selectedOptions[0]?.textContent||key);
            }
            if(draftId!==draft.key||applied!==JSON.stringify(T)){
                if(draftId!==draft.key){stopBlink();restricted.value='free';limit('free');}
                draftId=draft.key;origin=null;applied=JSON.stringify(T);adjust.reset();
            }
            adjust.limit(restricted.value,!ready);revert.disabled=!origin||!ready;
            sub('auto-align').disabled=!ready||restricted.value!=='free';
            const he=state.landmarks.he.length,ms=state.landmarks.msi.length;
            msg.textContent=(!ready?sub('pick-status').textContent:he!==ms||state.pickMode!=='none'?
                (he>ms||state.pickMode==='msi'?t('右の MSI で同じ場所をクリック','Click the matching point on MSI'):t('左の HE / IF をクリック','Click a point on HE / IF')):
                t('3組以上を離して指定','Place 3+ widely spaced pairs'))+'　'+Math.min(he,ms)+t('組',' pairs');
            const resid=he&&he===ms?computeLandmarkResiduals(state.landmarks,T,null):null;
            qc.textContent=resid?'RMSE '+resid.rmse_px.toFixed(2)+' px  /  Max '+resid.max_px.toFixed(2)+' px':'';
            add.disabled=!ready;back.disabled=!ready||!he&&!ms;
            save.disabled=!ready||!changed||he!==ms;
            save.textContent=t('この測定だけ保存','Save this run');
            const short=currentName.match(/(?:^|[^a-z])(NEG|POS)(?:[^a-z]|$)/i)?.[1];
            if(short)save.textContent=t(short.toUpperCase()+' だけ保存','Save '+short.toUpperCase());
            status.textContent=t('保存先　','Save to  ')+sectionLabel+' / '+state.layerKey+' / '+currentName+
                (App.shareMode?.token?t('（共有位置合わせ）',' (shared alignment)'):t(' のみ',' only'));
            status.title=status.textContent;
            batchBtn.hidden=lastRows.length<2;
            batchBtn.disabled=!ready||he!==ms||!changed&&!state.seedVerified||!frame?.confirmed;
            same.disabled=other.disabled=review.disabled=saving;
            review.hidden=lastRows.length<2;
            win.box.inert=!ready;
            if(ready)tip.textContent=changed?t('重ね合わせを確認して保存してください。','Check the overlay before saving.'):
                t('調整すると重ね合わせに切り替わります。','Adjusting switches to overlay.');
        }
        show('edit');
        return {refresh,win,show,proposal,monochrome,blink:()=>blink,
            savedMessage:batch=>batch?t('選択した補正を保存しました','Selected alignments saved'):currentName+t(' を保存しました',' saved'),
            canLeave(){
                if(child&&!child.leave())return false;
                const dirty=session.entries({dirtyOnly:true});
                if(!dirty.length)return true;
                return confirm(t('未保存の補正を破棄しますか？','Discard unsaved alignments?')+'\n'+dirty.map(d=>
                    d.context.layerKey+' / '+(lastRows.find(r=>r.keys.includes(d.context.channel))?.label||d.context.channel)).join('\n'));
            },
            dismiss(e){
                if(!proposal.open&&!scope.open&&!child)return false;
                e.preventDefault();e.stopImmediatePropagation();
                if(proposal.open)closeAuto();else if(scope.open)scope.close();else show('edit');
                return true;
            },
            destroy(){stopBlink();channel.destroy();win.destroy();child?.destroy();}
        };
    }
    return {mount};
})();

/* Independent display state per measurement, even if molecule names or coordinates coincide. */
const AlignComparisonImages=(()=>{
    const {el}=AlignTools,t=RegistrationView.say;
    const prefix='__ALIGN_TIC|';
    const keyOf=k=>k.startsWith(prefix)?k.slice(prefix.length):k;
    const id=(s,k)=>s.images?.[k]?alignmentImageIdentity(s.images[k]):MsiSpatialGroups.memberKey(s.msiSeries?.[keyOf(k)]);
    const options=s=>{
        const rows=RegistrationView.inventory(s,null,null),list=RegistrationView.keys(s).map(k=>[k,s.images[k]?.filename||k]);
        for(const r of rows){
            if(!r.keys.includes('MSI_TIC'))list.push([prefix+r.key,t('TIC (相対) · ','TIC (relative) · ')+r.label]);
            for(const k of r.keys)list.push([k,formatDisplayName(k)+' · '+r.label]);
        }
        return list;
    };
    function create(){
        const masks=new Map(),enabled=new Map();
        async function read(panel,selected,current){
            const s=panel.section,k=keyOf(selected),ent=s.msiSeries?.[k];
            if(!ent){
                await panel.ensureLayerLoaded(k,{retry:true});
                const img=panel.imageSources[k];
                if(!img?.naturalWidth)throw new Error(t('画像を読み込めません','Cannot read image'));
                return {img,grid:[img.naturalWidth,img.naturalHeight],mask:()=>heTissueMask(img)};
            }
            const source=id(s,k),group=JSON.stringify([s.id,source]);
            const tic=selected!==k;
            const members=tic?Object.keys(s.msiSeries).filter(key=>id(s,key)===source):[k];
            let img,accum,geometry,canvas;
            for(const key of members){
                if(!current())return;
                await panel.ensureMsiLayerLoaded(key);
                if(!current())return;
                img=panel.imageSources[key];
                const frame=alignmentFrameDescriptor(s,key,panel);
                const grid=[img?.naturalWidth,img?.naturalHeight,frame.coordinateKey,
                    MsiSpatialGroups.geometryKey(frame.geometry)];
                if(!img?.naturalWidth||!frame.confirmed||!grid[2]||geometry&&JSON.stringify(grid)!==JSON.stringify(geometry))
                    throw new Error(t('MSI の座標を確認できません','Cannot verify the MSI grid'));
                geometry=grid;
                if(tic){
                    if(!accum)accum=TicCore.create(grid[0],grid[1]);
                    canvas=el('canvas');canvas.width=grid[0];canvas.height=grid[1];
                    const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);
                    TicCore.accumulate(accum,{width:grid[0],height:grid[1],pixels:ctx.getImageData(0,0,...grid.slice(0,2)).data});
                }
            }
            const [w,h]=geometry;
            if(tic){
                const ctx=canvas.getContext('2d'),data=ctx.createImageData(w,h);
                data.data.set(TicCore.finish(accum).pixels);ctx.putImageData(data,0,0);
                img=canvas;img.naturalWidth=w;img.naturalHeight=h;
            }
            const ras=tic?null:panel.msiValueRasters.get(k),raw=tic?null:ent.rawRange;
            const initial=tic?null:App.getMsiWindow(k,raw,ent.rawDispMax,ent.rawTrueMax,s);
            const getMask=async()=>{
                if(!masks.has(group)){
                    const keep=await alignmentOtsuSourceGrid(s,k,App.project,
                        {strength:App.otsuStrength,manualThreshold:App.otsuManualThreshold},current);
                    if(!current())return;
                    if(!keep||keep.W!==w||keep.H!==h)throw new Error(t('Otsu マスクを作成できません','No Otsu mask'));
                    masks.set(group,keep);
                }
                return masks.get(group);
            };
            const on=enabled.get(group)??!!App.otsuBgRemove;
            const keep=on?await getMask():null;
            return {img,grid:geometry,ras,raw,initial,tic,on,keep,setMask:v=>enabled.set(group,v),
                async mask(){
                    const m=await getMask();
                    return current()&&m?msiTissueMaskForAlign(s,panel,k,img,m):null;
                }};
        }
        return {read};
    }
    function color(data,win){
        const {img,ras,raw,keep}=data,w=img.naturalWidth,h=img.naturalHeight;
        const c=el('canvas');c.width=c.naturalWidth=w;c.height=c.naturalHeight=h;
        const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
        const pixels=ctx.getImageData(0,0,w,h),d=pixels.data,lut=getActiveColormap();
        for(let i=0;i<w*h;i++){
            if(keep&&!keep.keep[i]){d[4*i+3]=0;continue;}
            const v=ras?.W===w&&ras?.H===h?ras.values[i]:NaN;
            const ev=Number.isFinite(v)?msiValueEval(v,win,255):msiWindowEval(d[4*i],raw,win);
            d.set(lut[Math.round(ev.n*255)].slice(0,3),i*4);
        }
        ctx.putImageData(pixels,0,0);
        return c;
    }
    return {create,color,id,options,keyOf};
})();
