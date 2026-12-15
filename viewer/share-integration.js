/* Merge verified, hydrated master copies only. Never derive a coordinate frame
 * from a file name, pixel dimensions, pitch or position in the section array. */
(function(root,factory){
    if(typeof module==='object'&&module.exports)module.exports=factory(require('./msi-spatial-groups.js'));
    else root.ShareIntegration=factory(root.MsiSpatialGroups);
})(globalThis,function(Groups){
    'use strict';
    const copy=v=>typeof structuredClone==='function'?structuredClone(v):JSON.parse(JSON.stringify(v));
    const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);
    const fail=(key,detail='')=>{
        const label=globalThis.AppI18n?.t(key)||key;
        throw Object.assign(new Error(label+(detail?' ('+detail+')':'')),{code:'INTEGRATION_CONFLICT'});
    };
    function same(a,b){
        if(a===b)return true;
        if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
        const keys=Object.keys(a);
        return keys.length===Object.keys(b).length&&keys.every(k=>own(b,k)&&same(a[k],b[k]));
    }
    function index(items,getId){
        const map=new Map();
        for(const entry of items||[]){
            const id=getId(entry);
            if(!id||map.has(id))fail('識別子が不足または重複しています。',id);
            map.set(id,entry);
        }
        return map;
    }
    const groups=s=>s?.meta?.spatialGroups?.groups||[];
    const paths=s=>s?.storage_paths||s?.storagePaths||s||{};
    const fileKey=e=>e.sourceFileId||e.id||e.path||e.storagePath||e.blobId;
    const frameEqual=(a,b)=>a&&b&&a.id===b.id&&a.frameVersion===b.frameVersion&&a.frameKey===b.frameKey;
    // Works both with the current editor and an immutable, already prepared request.
    function inspect(doc,sections){
        const local=index(sections,s=>s.id);
        const counts={sections:0,files:0,layers:0,images:0,frames:0,alignments:0};
        for(const s of doc.sections||[]){
            const l=local.get(s.meta?.client_id||s.client_id||s.id);
            if(!l)counts.sections++;
            const old=paths(s),next=paths(l);
            const sources=p=>new Set([...Object.values(p.msiFiles||{}),...Object.values(p.msiSeries||{})].map(fileKey).filter(Boolean));
            const retained=sources(next);
            for(const id of sources(old))if(!retained.has(id))counts.files++;
            for(const k of Object.keys(old.msiSeries||{}))if(!own(next.msiSeries,k))counts.layers++;
            for(const k of Object.keys(old.images||{}))if(!own(next.images,k))counts.images++;
            for(const g of groups(s))if(!groups(l).some(v=>frameEqual(g,v)))counts.frames++;
            for(const [key,a] of Object.entries(s.meta?.alignment||{})){
                const b=l?.meta?.alignment?.[key];
                if(!b)counts.alignments++;
                else for(const scope of ['byFrame','bySource','byGroup','sharedByCoordinate'])
                    for(const id of Object.keys(a?.[scope]||{}))if(!own(b[scope],id))counts.alignments++;
            }
        }
        return {...counts,loss:Object.values(counts).some(Boolean)};
    }
    function mergeRegistry(target,remote){
        if(!remote.meta?.spatialGroups)return;
        if(!Groups.registry(remote)||target.meta.spatialGroups&&!Groups.registry(target))
            fail('座標グループを検証できません。',target.displayName);
        const result=copy(remote.meta.spatialGroups),local=target.meta.spatialGroups;
        for(const entry of local?.groups||[]){
            const prior=result.groups.find(x=>x.id===entry.id);
            if(!prior){result.groups.push(copy(entry));continue;}
            if(!frameEqual(prior,entry))fail('同じ座標IDが異なる測定座標を指しています。',target.displayName);
            const members=index(prior.members,m=>m.key);
            for(const m of entry.members){
                if(!members.has(m.key))prior.members.push(copy(m));
                else if(!same(m,members.get(m.key)))fail('座標グループを検証できません。',target.displayName);
            }
        }
        result.nextId=Math.max(result.nextId,local?.nextId||1);
        target.meta.spatialGroups=result;
        if(!Groups.registry(target))fail('座標グループを検証できません。',target.displayName);
    }
    function mergeAssets(target,remote,refs){
        for(const field of ['msiFiles','msiSeries','images']){
            const merged={...remote[field],...target[field]};
            for(const [key,b] of Object.entries(remote[field]||{})){
                if(!own(target[field],key))continue;
                const a=target[field][key],path=e=>e.blobId?refs[e.blobId]?.path:e.storagePath;
                // A reused file ID is insufficient proof of byte identity.
                if(!path(a)||path(a)!==path(b)
                  ||field==='msiSeries'&&(a.sourceFileId!==b.sourceFileId||Groups.memberKey(a)!==Groups.memberKey(b)))
                    fail('同じ名前の原本または分子が異なります。別コピーで確認してください。',target.displayName+' / '+key);
            }
            target[field]=merged;
        }
    }
    function mergeTransforms(target,other,identity){
        const meta=target.meta,from=other.meta||{},left=meta.alignment||{},right=from.alignment||{};
        const result={...copy(right),...left};
        for(const [key,b] of Object.entries(right)){
            if(!own(left,key)||same(left[key],b))continue;
            const a=left[key];
            for(const field of ['byGroup','bySource','byFrame','sharedByCoordinate']){
                if(!b[field])continue;
                for(const [id,record] of Object.entries(b[field])){
                    if(own(a[field],id)&&!same(a[field][id],record))
                        fail('同じ画像の位置合わせが競合しています。',target.displayName+' / '+key);
                }
                a[field]={...copy(b[field]),...a[field]};
            }
            if(a.T_he_to_msi&&b.T_he_to_msi&&!same(a.T_he_to_msi,b.T_he_to_msi))
                fail('同じ画像の位置合わせが競合しています。',target.displayName+' / '+key);
            result[key]={...copy(b),...a};
        }
        if(Object.keys(result).length)meta.alignment=result;
        for(const [key,layer] of Object.entries(result)){
            const image=target.images[key];
            if(!image)fail('位置合わせに対応するHE/IF画像がありません。',key);
            for(const r of [layer,...['byGroup','bySource','byFrame','sharedByCoordinate'].flatMap(k=>Object.values(layer[k]||{}))]){
                if(r?.imageIdentity&&r.imageIdentity!==identity(image))fail('画像と位置合わせの参照が一致しません。',key);
            }
            for(const [gid,r] of Object.entries(layer.byGroup||{})){
                if(!groups(target).some(g=>g.id===gid&&r.groupId===gid&&g.frameKey===r.groupFrameKey&&g.frameVersion===r.groupFrameVersion))
                    fail('座標グループを検証できません。',key);
            }
        }
        const w=meta.world_coords||{},z=from.world_coords||{};
        if(!Object.keys(left).length&&!Object.keys(right).length&&w.T_he_to_msi&&z.T_he_to_msi&&!same(w.T_he_to_msi,z.T_he_to_msi))
            fail('同じ画像の位置合わせが競合しています。',target.displayName);
        if(from.world_coords){
            meta.world_coords={...copy(z),...w};
            if(z.T_he_to_msi_by_source)meta.world_coords.T_he_to_msi_by_source={...copy(z.T_he_to_msi_by_source),...w.T_he_to_msi_by_source};
        }
        for(const k of ['alignmentHeKey','alignmentSourceMode','alignmentMsiKey','perSourceAlign','alignmentFrameVersion'])
            if(meta[k]==null&&from[k]!=null)meta[k]=copy(from[k]);
    }
    function combine(local,remote,{imageIdentity,validate}){
        if(!local?.shareInfo?.slug||local.shareInfo.slug!==remote?.shareInfo?.slug||remote.__importFailures||local.__importFailures
          ||local.__share||remote.__share||!Number.isSafeInteger(remote.shareInfo.serverRevision))
            fail('共有版または原本の取得が不完全です。');
        const result=copy(local),a=index(result.sections,s=>s.id),b=index(remote.sections,s=>s.id);
        const refs={...remote.shareInfo.blobPaths,...result.shareInfo.blobPaths};
        for(const [id,src] of b){
            const t=a.get(id);
            if(src.meta?.client_id&&src.meta.client_id!==id||t?.meta?.client_id&&t.meta.client_id!==id)
                fail('切片の識別子が一致しません。',id);
            if(!t){result.sections.push(copy(src));continue;}
            t.meta=t.meta||{};
            mergeAssets(t,src,refs);
            mergeRegistry(t,src);
            mergeTransforms(t,src,imageIdentity);
            if(src.meta?.registration){
                if(t.meta.registration && !same(t.meta.registration,src.meta.registration))
                    fail('共通座標の設定が競合しています。',id);
                t.meta.registration=copy(src.meta.registration);
            }
            for(const link of src.meta?.sectionLinks||[]){
                const links=t.meta.sectionLinks||(t.meta.sectionLinks=[]);
                const existing=links.find(r=>r.refId===link.refId&&(same(r.keys,link.keys)||
                    (r.version===2&&link.version===2&&Array.isArray(r.ids)&&same(r.ids,link.ids))));
                if(existing&&!same(existing,link))fail('切片間の位置合わせが競合しています。',id);
                if(!existing)links.push(copy(link));
            }
            if(src.meta?.layerDisplay)t.meta.layerDisplay={...copy(src.meta.layerDisplay),...t.meta.layerDisplay};
        }
        result.sections.forEach((s,i)=>s.ordinal=i+1);
        result.meta=result.meta||{};
        // Preserve server-only annotations, reject ambiguous collisions. Viewer
        // annotations remain owned by the separate collaboration tables.
        result.rois=(result.rois||[]).filter(r=>!r._collab);
        for(const r of remote.rois||[]){
            if(r._collab)continue;
            const matches=result.rois.filter(x=>x.colorKey===r.colorKey);
            if(!matches.length){result.rois.push(copy(r));continue;}
            if(matches.length!==1||matches[0].name!==r.name)fail('ROIの編集が競合しています。',r.colorKey);
            const to=matches[0];
            for(const field of ['polysBySection','geometryBySection','serverIdsBySection']){
                for(const [key,v] of Object.entries(r[field]||{})){
                    if(field!=='serverIdsBySection'&&own(to[field],key)&&!same(to[field][key],v))
                        fail('ROIの編集が競合しています。',r.colorKey);
                }
                if(r[field])to[field]={...copy(r[field]),...to[field]};
            }
        }
        for(const [field,list] of [['msiRatios','definitions'],['roiMedia','items']]){
            const remoteMeta=remote.meta?.[field];
            if(!remoteMeta?.[list]?.length)continue;
            if(!result.meta[field]?.[list]?.length){result.meta[field]=copy(remoteMeta);continue;}
            const items=result.meta[field][list],byId=index(items,v=>v.id);
            for(const v of remoteMeta[list]){
                const old=byId.get(v.id);
                if(!old)items.push(copy(v));
                else if(!same({...v,blobId:null},{...old,blobId:null}))fail('同じIDの編集内容が異なります。',field);
            }
        }
        const overlays=(result.overlays||[]).filter(x=>!x._local&&!x._server);
        if(remote.overlays?.length){
            if(overlays.length&&!same(overlays,remote.overlays))fail('同じIDの編集内容が異なります。','Overlay');
            if(!overlays.length)result.overlays=copy(remote.overlays);
        }
        result.memo={...remote.memo,...result.memo};
        result.anatomyPalette={...remote.anatomyPalette,...result.anatomyPalette};
        result.shareInfo={...result.shareInfo,blobPaths:refs,serverRevision:remote.shareInfo.serverRevision};
        // Only the staged copy is changed. The caller checks the unresolved job
        // against the server and the original persisted epoch before installation.
        delete result.shareInfo.pendingPublish;
        delete result.shareInfo.alignmentRepairReview;
        delete result.__publishPending;
        validate(result);
        return result;
    }
    return Object.freeze({inspect,combine});
});
