/* Transient display controls shared by Align and the section comparison.
 * Selecting a card goes through the existing select/change handler. Previews
 * never select a channel, write a registration or change the active Range. */
const AlignGallery=(()=>{
    'use strict';
    const t=RegistrationView.say;
    function mono(parent,change){
        const b=AlignTools.button(parent,'',()=>change(b.getAttribute('aria-pressed')!=='true'),'btn aw-mono');
        b.dataset.heMono='';
        AlignTools.el('span',b,null,'aw-switch').ariaHidden='true';
        const text=AlignTools.el('span',b);
        return (enabled,key)=>{
            b.setAttribute('aria-pressed',String(enabled));
            text.textContent=/^IF[_ ]/i.test(key)?t('IFモノクロ','IF mono'):t('HEモノクロ','HE mono');
            b.title=t('この画像の表示だけを切り替えます','Grayscale for this image only');
        };
    }

    function describe(section,option){
        const key=option.value,entry=section.msiSeries?.[key];
        const synthetic=!entry;
        const tic=synthetic||key==='MSI_TIC';
        const meta=entry?.compoundMeta||{};
        const name=tic?'TIC':ratioSafeName(compoundDisplayInfo(key,entry).text);
        const mz=meta.precursor!=null||meta.product!=null
            ?[meta.precursor,meta.product].map(v=>v==null?'—':Number.isFinite(+v)?Number(v).toFixed(2):String(v)).join(' → ')
            :Number.isFinite(meta.mz)?'m/z '+meta.mz.toFixed(4):'';
        const detail=synthetic?t('合成 · 相対強度','Composite · relative'):mz;
        const terms=[name,detail,meta.precursor,meta.product,meta.mz].join(' ').toLowerCase();
        return {key,name,tic,synthetic,terms,detail};
    }

    // Keep a single decode in flight. Unobserve off-screen originals and drop
    // their canvases, even for a method containing thousands of transitions.
    function previews(viewport,load,alive,ionCount){
        const visible=new Set(),jobs=new Map();
        let busy=false,raf=0,stopped=false;
        function schedule(){
            if(!stopped&&!busy&&!raf)raf=requestAnimationFrame(pump);
        }
        async function pump(){
            raf=0;
            if(!alive())return;
            const pending=Array.from(visible).filter(el=>el.dataset.state==='pending'&&!el.hidden);
            const next=pending.find(el=>!jobs.get(el).row.synthetic)||pending[0];
            if(!next)return;
            busy=true;
            const job=jobs.get(next),{row,slot}=job;
            next.dataset.state='loading';
            const current=()=>!stopped&&alive()&&visible.has(next)&&!next.hidden;
            try{
                const source=await load(row.key,current);
                if(!current())return;
                if(!source?.width||!source.height)throw new Error('No preview');
                const canvas=document.createElement('canvas');
                const scale=Math.min(1,300/source.width,240/source.height);
                canvas.width=Math.max(1,Math.round(source.width*scale));
                canvas.height=Math.max(1,Math.round(source.height*scale));
                canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);
                slot.replaceChildren(canvas);next.dataset.state='ready';
            }catch(err){
                if(current()){
                    slot.textContent=t('プレビューなし','No preview');
                    next.dataset.state='unavailable';
                }
            }finally{
                if(next.dataset.state==='loading')next.dataset.state='pending';
                busy=false;schedule();
            }
        }
        const observer=new IntersectionObserver(entries=>{
            for(const e of entries){
                const tile=e.target;
                if(e.isIntersecting){
                    visible.add(tile);
                }else{
                    visible.delete(tile);
                    if(tile.dataset.state==='ready'){
                        jobs.get(tile).slot.textContent='…';
                        tile.dataset.state='pending';
                    }
                }
            }
            schedule();
        },{root:viewport,rootMargin:'60px 0px'});
        return {
            add(tile,row,slot){
                jobs.set(tile,{row,slot});
                // Do not download an entire large acquisition just to preview
                // its composite. An explicit selection still opens the full TIC.
                if(row.synthetic&&ionCount>=64){
                    tile.dataset.state='deferred';slot.textContent=t('選択時に合成','Build on selection');return;
                }
                tile.dataset.state='pending';observer.observe(tile);
            },
            schedule,
            stop(){stopped=true;observer.disconnect();visible.clear();jobs.clear();cancelAnimationFrame(raf);}
        };
    }

    function picker(select,{section,thumbnail,comparison=false}){
        const {el,button}=AlignTools;
        const box=el('div',null,null,'aw-search');
        let layout='images',dialog=null;
        const available=()=>Array.from(select.options).filter(o=>!o.disabled&&o.value);
        const keyOf=k=>comparison?AlignComparisonImages.keyOf(k):k;
        function options(){
            if(!comparison)return available();
            const current=section.msiSeries?.[keyOf(select.value)];
            if(!current)return [];
            const member=MsiSpatialGroups.memberKey(current);
            return available().filter(o=>{
                const ent=section.msiSeries?.[keyOf(o.value)];
                return ent&&MsiSpatialGroups.memberKey(ent)===member;
            });
        }
        const choose=key=>{
            if(select.disabled||!select.isConnected)return;
            select.value=key;
            select.dispatchEvent(new Event('change',{bubbles:true}));
            refresh();
        };
        const step=d=>{
            const a=available(),index=a.findIndex(o=>o.selected);
            if(a.length)choose(a[(index+d+a.length)%a.length].value);
        };
        const prev=button(box,'‹',()=>step(-1));prev.setAttribute('aria-label',t('前の分子','Previous ion'));
        box.append(select);
        select.hidden=!comparison;
        const trigger=button(box,'',open,'btn aw-browse');
        trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-expanded','false');
        const active=el('span',trigger,null,'aw-ion-name');
        active.hidden=comparison;
        el('span',trigger,t('一覧','Browse'),'aw-browse-label');
        const next=button(box,'›',()=>step(1));next.setAttribute('aria-label',t('次の分子','Next ion'));
        function refresh(){
            const o=select.selectedOptions[0];
            const entry=section.msiSeries?.[keyOf(select.value)];
            trigger.hidden=comparison&&!entry;
            active.textContent=o&&!comparison?describe(section,o).name:'';
            trigger.title=t('表示分子の一覧を開く','Browse ions')+(o?' · '+o.textContent:'');
            trigger.setAttribute('aria-label',trigger.title);
            trigger.disabled=select.disabled||!o;
            prev.disabled=next.disabled=select.disabled||select.options.length<2;
        }
        function open(){
            if(dialog||select.disabled)return;
            const choices=options();
            if(!choices.length)return;
            const rows=choices.map(o=>describe(section,o)),start=select.value;
            const counts=new Map();
            for(const row of rows)counts.set(row.name,(counts.get(row.name)||0)+1);
            const d=dialog=el('dialog',document.body,null,'aw-gallery');
            const title=t('表示分子を選択','Select an ion');
            d.setAttribute('aria-label',title);
            const head=el('div',d,null,'ag-head');
            el('strong',head,title);
            const entry=section.msiSeries?.[keyOf(start)]||section.msiSeries?.[rows.find(r=>!r.synthetic)?.key];
            const file=section.msiFiles?.[entry?.sourceFileId]?.filename||entry?.filename;
            const label=[section.displayName||section.name||'Sec '+section.ordinal,file].filter(Boolean).join(' · ');
            el('span',head,label,'ag-source').title=label;
            const search=el('input',head);
            search.type='search';search.placeholder=t('分子名・m/z で検索','Search name or m/z');
            search.setAttribute('aria-label',search.placeholder);
            const toggle=el('div',head,null,'ag-layout');
            const gridButton=button(toggle,t('画像','Images'),()=>style('images'));
            const listButton=button(toggle,t('リスト','List'),()=>style('list'));
            const close=button(head,'×',()=>finish(),'btn ag-close');
            close.setAttribute('aria-label',t('一覧を閉じる','Close gallery'));
            const meta=el('div',d,null,'ag-meta'),count=el('b',meta);
            count.setAttribute('role','status');
            el('span',meta,t('表示中　','Current  ')+rows.find(r=>r.key===start)?.name);
            const viewport=el('div',d,null,'ag-scroll');
            const grid=el('div',viewport,null,'ag-grid');
            const empty=el('div',viewport,t('一致する分子がありません','No matching ions'),'ag-empty');
            button(empty,t('検索をクリア','Clear search'),()=>{search.value='';filter();search.focus();});
            const footer=el('div',d,null,'ag-foot');
            el('span',footer,t('各分子の表示範囲を使用します。画像の明るさは分子間で比較できません。','Each ion uses its own display range. Brightness is not comparable across ions.'));
            el('span',footer,t('矢印で移動　Enter で選択　Esc で閉じる','Arrows to move · Enter to select · Esc to close'));
            const alive=()=>dialog===d&&d.open&&select.isConnected&&select.value===start;
            const queue=previews(viewport,thumbnail,alive,rows.filter(r=>!r.synthetic).length);
            function finish(key){
                if(dialog!==d)return;
                dialog=null;queue.stop();trigger.setAttribute('aria-expanded','false');
                d.close();d.remove();
                if(trigger.isConnected)trigger.focus({preventScroll:true});
                if(key&&select.value===start)choose(key);
            }
            d.oncancel=e=>{e.preventDefault();finish();};
            d.onclose=()=>finish();
            d.onclick=e=>{
                if(e.target!==d)return;
                const b=d.getBoundingClientRect();
                if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)finish();
            };
            for(const [i,row] of rows.entries()){
                const item=row.item=button(grid,'',()=>finish(row.key),'ag-ion');
                item.dataset.ion=row.key;
                item.setAttribute('aria-pressed',String(row.key===start));
                row.slot=el('span',item,'…','ag-preview');
                row.slot.setAttribute('aria-hidden','true');
                const info=el('span',item,null,'ag-info');
                el('b',info,row.name);
                const detail=[row.detail,counts.get(row.name)>1?'#'+(i+1):''].filter(Boolean).join(' · ');
                el('small',info,detail);
                item.title=[row.name,detail].filter(Boolean).join('　');
            }
            function filter(){
                const tokens=search.value.toLowerCase().replaceAll('->',' ').trim().split(/[\s→>]+/).filter(Boolean);
                let n=0,tic=0;
                for(const row of rows){
                    row.item.hidden=!tokens.every(token=>row.terms.includes(token));
                    if(!row.item.hidden)row.tic?tic++:n++;
                }
                empty.hidden=!!(n+tic);
                count.textContent=[n||!tic?n+t(' 分子',n===1?' ion':' ions'):'',tic?'TIC':''].filter(Boolean).join(' ＋ ');
                viewport.scrollTop=0;queue.schedule();
            }
            search.oninput=filter;
            function style(mode){
                d.dataset.layout=layout=mode;
                gridButton.setAttribute('aria-pressed',String(mode==='images'));
                listButton.setAttribute('aria-pressed',String(mode==='list'));
                viewport.scrollTop=0;
            }
            d.onkeydown=e=>{
                e.stopPropagation();
                if(e.isComposing)return;
                if(e.key==='Escape'){e.preventDefault();finish();return;}
                const items=rows.filter(r=>!r.item.hidden).map(r=>r.item);
                if(!items.length)return;
                if(e.target===search){
                    if(e.key==='Enter'){e.preventDefault();items[0].click();}
                    if(e.key==='ArrowDown'){e.preventDefault();items[0].focus();}
                    return;
                }
                const i=items.indexOf(e.target);
                if(i<0)return;
                const cols=getComputedStyle(grid).gridTemplateColumns.split(' ').length;
                const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-cols,ArrowDown:cols,Home:-i,End:items.length-1-i}[e.key];
                if(delta===undefined)return;
                e.preventDefault();
                if(i+delta<0&&e.key==='ArrowUp')search.focus();
                else items[Math.max(0,Math.min(i+delta,items.length-1))].focus();
            };
            trigger.setAttribute('aria-expanded','true');
            style(layout);filter();d.showModal();
            const selected=rows.find(r=>r.key===start)?.item;
            if(selected)selected.scrollIntoView({block:'nearest'});
            (innerWidth>760?search:close).focus({preventScroll:true});
            for(const row of rows)queue.add(row.item,row,row.slot);
        }
        refresh();
        return {box,refresh,destroy(){dialog?.close();}};
    }
    return {picker,mono};
})();
