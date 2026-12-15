/* Bridge the registration tools to the existing verified HE to MSI resolver.
 * The only persisted coordinates are the original registrations and ROI vertices. */
const RegistrationView = (() => {
    'use strict';
    const R=MsiRegistration, G=MsiSpatialGroups;
    const say=(ja,en)=>globalThis.AppI18n?.getLocale()==='en'?en:ja;
    const keys=s=>Object.keys(s.images||{}).filter(k=>k!=='HE_STAIN_TIC'&&!/^MSI_/i.test(k));
    const prefs=s=>s.meta?.registration?.version===1?s.meta.registration:null;
    function inventory(s,panel,he,extra) {
        const members=new Map(),seen=new Map(),rows=[];
        for(const group of G.registry(s)?.groups||[])for(const m of group.members){
            members.set(m.key,{group,member:m});
        }
        for(const [key,ent] of Object.entries(s.msiSeries||{})){
            const id=G.memberKey(ent);
            if(!id)continue;
            if(seen.has(id)){seen.get(id).keys.push(key);continue;}
            const match=members.get(id);
            const cached=panel?.msiValueRasters?.get(key)?.sourceGeometry||ent.sourceGeometry;
            const g=extra?.id===id?extra.geometry:cached||(match?R.geometry(match.group,match.member):null);
            const row={id,key,keys:[key],ent,g,label:s.msiFiles?.[ent.sourceFileId]?.filename||ent.filename||key,
                groupId:match?.group.id,plane:null};
            rows.push(row);seen.set(id,row);
            if(!g||!s.images?.[he]||!G.geometryKey(g)||match&&match.group.frameKey!==G.geometryKey(g))continue;
            const frame=alignmentFrameDescriptor(s,key,{msiValueRasters:new Map([[key,{sourceGeometry:g}]])});
            const result=resolveHeMsiAlignment(s,he,key,panel,frame);
            if(result.status!=='ready'||result.renderContract!=='msi-shared-display-v1'||
                result.record?.imageIdentity!==alignmentImageIdentity(s.images[he]))continue;
            row.plane=R.plane(g,result.T);row.record=result.record;
        }
        return rows;
    }
    function plan(s,panel=undefined,config=prefs(s),extra) {
        if(!config?.enabled||!s.images?.[config.he]||alignmentImageIdentity(s.images[config.he])!==config.imageId)return null;
        const rows=inventory(s,panel,config.he,extra);
        const ref=rows.find(r=>r.id===config.anchor);
        if(!ref?.plane)return null;
        const all=new Map();
        for(const row of rows){
            row.map=R.between(row.plane,ref.plane);
            if(row.map)for(const k of row.keys)all.set(k,row);
        }
        return {ref,rows,all,he:config.he,config,section:s};
    }
    function mode(panel) {
        const s=panel.section;
        return !!prefs(s)?.enabled&&!(typeof App!=='undefined'&&App.focusCompoundKey&&isRatioDisplayKey(App.focusCompoundKey)&&App.viewMode==='compound'&&!App.activeOverlay);
    }
    function refresh(panel){
        panel._registration=mode(panel)?plan(panel.section,panel):null;
        return panel._registration;
    }
    function anchor(panel) {
        return mode(panel)?panel._registration?.ref.key:null;
    }
    function adjustBounds(panel,frame,ref) {
        const model=panel._registration;
        if(!model)return;
        // Keep the reference and scale bar fixed. Add symmetric transparent
        // margins for measurements extending outside the reference footprint.
        const M=sectionMsiCanvasMatrix(panel.section,ref.w,ref.h,frame,'msi');
        let w=frame.width,h=frame.height;
        for(const r of model.rows)if(r.map&&r!==model.ref){
            for(const p of R.footprint(r.map)){
                const [x,y]=R.point(M,...p);
                w=Math.max(w,Math.abs(x*2-frame.width));h=Math.max(h,Math.abs(y*2-frame.height));
            }
        }
        const shrink=Math.min(1,6144/Math.max(w,h),4000/Math.sqrt(w*h));
        if(!Number.isFinite(shrink)||shrink<0.01) {
            panel._registration=null;return;
        }
        frame.width=Math.ceil(w*shrink-1e-8);frame.height=Math.ceil(h*shrink-1e-8);
        if(frame.msiDisplay)frame.backingScale*=shrink;
        frame.baseW*=shrink;frame.baseH*=shrink;
    }
    function warp(source,link) {
        // Inverse nearest-neighbour sampling on irregular legacy grids.
        // Only rendered RGBA samples are touched. Empty cells remain transparent.
        const corners=R.footprint(link);
        const left=Math.floor(Math.min(...corners.map(p=>p[0]))),top=Math.floor(Math.min(...corners.map(p=>p[1])));
        const w=Math.ceil(Math.max(...corners.map(p=>p[0])))-left,h=Math.ceil(Math.max(...corners.map(p=>p[1])))-top;
        const read=R.between(link.to,link.from);
        if(!(w>0&&h>0&&w<=16384&&h<=16384&&w*h<=16000000&&link.from.w*link.from.h<=16000000))return null;
        const buffer=document.createElement('canvas');
        buffer.width=link.from.w;buffer.height=link.from.h;
        const ctx=buffer.getContext('2d',{willReadFrequently:true});
        ctx.drawImage(source,0,0,buffer.width,buffer.height);
        const input=new Uint32Array(ctx.getImageData(0,0,buffer.width,buffer.height).data.buffer);
        buffer.width=w;buffer.height=h;
        const out=ctx.createImageData(w,h),pixels=new Uint32Array(out.data.buffer);
        const I=read.affine,X=read.from.x,Y=read.from.y,U=read.to.x,V=read.to.y;
        const xs=Float64Array.from({length:w},(_,i)=>X.toLegacy(left+i+.5));
        for(let y=0;y<h;y++){
            const v=Y.toLegacy(y+top+.5);
            const x0=I[0][1]*v+I[0][2],y0=I[1][1]*v+I[1][2];
            for(let x=0;x<w;x++){
                const i=Math.floor(U.toDisplay(I[0][0]*xs[x]+x0));
                const j=Math.floor(V.toDisplay(I[1][0]*xs[x]+y0));
                if(i>=0&&j>=0&&i<link.from.w&&j<link.from.h)pixels[y*w+x]=input[j*link.from.w+i];
            }
        }
        ctx.putImageData(out,0,0);
        return {buffer,left,top};
    }
    function draw(ctx,source,link) {
        if(!link)return false;
        if(link.direct){
            const [[a,b,x],[c,d,y]]=link.affine;
            ctx.save();ctx.transform(a,c,b,d,x,y);
            ctx.drawImage(source,0,0,link.from.w,link.from.h);ctx.restore();
        }else{
            const out=warp(source,link);
            if(!out)return false;
            ctx.drawImage(out.buffer,out.left,out.top);
        }
        return true;
    }
    function paint(panel,key,ctx,source) {
        const m=panel._registration,row=m?.all.get(key);
        const actual=panel.msiValueRasters?.get(key)?.sourceGeometry;
        if(!row||!actual||G.geometryKey(actual)!==G.geometryKey(row.g))return false;
        return draw(ctx,source,row.map);
    }
    // Use the same reference grid in all single-compound report tiles.
    // Return a serializable mapping for inverse sampling, never transformed values.
    function report(s,panel,key,orientation,pitch,aspectMode) {
        const m=plan(s,panel),row=m?.all.get(key);
        if(!row||G.geometryKey(panel.msiValueRasters.get(key)?.sourceGeometry)!==G.geometryKey(row.g))
            return null;
        const ref=m.ref;
        const frame=MsiDisplayGeometry.createFrame({width:ref.plane.w,height:ref.plane.h,
            sourceWidth:ref.g.legacy.W,sourceHeight:ref.g.legacy.H,registeredPitch:pitch,orientation,aspectMode});
        const b=frame.bounds,cx=b.x+b.width/2,cy=b.y+b.height/2;
        for(const r of m.rows)if(r.map&&r!==ref){
            for(const p of R.footprint(r.map)){
                const [x,y]=R.point(frame.matrix,...p);
                b.width=Math.max(b.width,2*Math.abs(x-cx));b.height=Math.max(b.height,2*Math.abs(y-cy));
            }
        }
        b.x=cx-b.width/2;b.y=cy-b.height/2;
        return {frame,transform:frame.matrix,pixelPitch:frame.calibrated?frame.displayPitch:null,
            registration:{from:ref.g,to:row.g,fromT:ref.plane.T,toT:row.plane.T}};
    }
    function signature(model){
        return JSON.stringify([model.config.imageId,model.config.anchor,...model.rows.filter(r=>r.plane)
            .map(r=>[r.id,r.groupId,G.geometryKey(r.g),r.plane.T]).sort((a,b)=>a[0].localeCompare(b[0]))]);
    }
    function shape(poly,meta) {
        return JSON.stringify([meta?.version,meta?.sourceRef,meta?.groupId,meta?.frameKey,poly]);
    }
    function origin(model,meta){
        const r=model.rows.find(x=>x.plane&&G.sourceReference(x.ent)===meta?.sourceRef);
        if(!r||!meta?.displayGeometry||!meta.displayGeometry.x||!meta.displayGeometry.y)return null;
        if(meta.version==='msi-group-v1'&&!G.roiCompatible(meta,r.g,model.section,r.ent))return null;
        const a=meta.displayGeometry,b=r.g.displayGeometry;
        return a.version===b.version&&a.W===b.W&&a.H===b.H&&['x','y'].every(k=>a[k].origin===b[k].origin&&a[k].step===b[k].step)
            && (meta.version==='msi-source-v1'||meta.version==='msi-group-v1'&&meta.groupId===r.groupId&&meta.frameKey===G.geometryKey(r.g))?r:null;
    }
    // A reviewed projection is tied to the polygon, image, reader and actual
    // transforms. A stale review never authorizes a new set of measurements.
    function project(s,poly,meta,g,entry){
        const config=prefs(s);
        if(!config||!entry||!g||!meta||!Array.isArray(poly))return null;
        const id=G.memberKey(entry);
        if(!id||meta.sourceRef===G.sourceReference(entry))return null;
        if(!Array.isArray(config.approved)||!config.approved.includes(shape(poly,meta))){
            // Same XY metadata can still describe two physically shifted runs.
            // In registration mode do not reuse another run's unreviewed polygon.
            return config.enabled?{unavailable:true}:null;
        }
        const m=plan(s,undefined,{...config,enabled:true},{id,geometry:g});
        if(!m||signature(m)!==config.review)return {unavailable:true};
        const from=origin(m,meta),to=m.rows.find(r=>r.id===id);
        if(!from||!to?.plane||!G.geometryKey(g))return {unavailable:true};
        const link=R.between(from.plane,to.plane);
        if(!link)return {unavailable:true};
        const vertices=link.roi(poly);
        return {poly:vertices,geometry:g,originalMeta:meta,meta:{version:'msi-source-v1',sourceRef:g.sourceRef,displayGeometry:g.displayGeometry},
            coverage:R.coverage(vertices,to.plane.w,to.plane.h)};
    }
    function pair(s,pair,g,entry) {
        const r=project(s,pair.poly,pair.geometry,g,entry);
        return !r?pair:r.unavailable?null:{...pair,poly:r.poly,geometry:r.meta};
    }
    function status(panel,active,omitted){
        const parent=panel.dom?.host;
        if(!parent?.appendChild)return;
        if(!active){if(panel.dom.registrationLabel)panel.dom.registrationLabel.hidden=true;return;}
        let badge=panel.dom.registrationLabel;
        if(!badge){
            badge=document.createElement('button');badge.type='button';badge.className='reg-badge';
            badge.onclick=()=>RegistrationUI.open(panel,'measurement');
            parent.appendChild(badge);panel.dom.registrationLabel=badge;
        }
        const model=panel._registration;
        badge.hidden=false;
        const review=model?.config.approved?.length&&signature(model)!==model.config.review;
        badge.dataset.alert=String(!model||!!omitted.length||!!review);
        badge.textContent=!model?say('基準を再確認','Check reference'):omitted.length?
            say('位置未確認のため非表示 · ','Hidden · ')+omitted.join(', '):review?
            say('ROI 要再確認','Check ROIs'):say('共通座標 · ','Registered · ')+model.ref.label;
        badge.title=badge.textContent;
    }
    return {report,status,say,keys,prefs,inventory,plan,mode,refresh,anchor,adjustBounds,draw,paint,signature,shape,origin,project,pair};
})();
