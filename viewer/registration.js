/* Coordinate maps use pixel edges. ROI coordinates refer to pixel centres.
 * No image resampling or matrix multiplication is used to change a source file. */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MsiRegistration = api;
})(globalThis, function () {
    'use strict';
    const identity = () => [[1,0,0],[0,1,0],[0,0,1]];
    const point = (m,x,y) => [m[0][0]*x+m[0][1]*y+m[0][2], m[1][0]*x+m[1][1]*y+m[1][2]];
    const product = (a,b) => a.map(r=>b[0].map((_,j)=>r[0]*b[0][j]+r[1]*b[1][j]+r[2]*b[2][j]));
    function inverse(matrix) {
        if(!Array.isArray(matrix)||matrix.length!==3||!matrix.every(r=>Array.isArray(r)&&r.length===3&&r.every(Number.isFinite))
            ||matrix[2][0]!==0||matrix[2][1]!==0||matrix[2][2]!==1) return null;
        const [[a,b,c],[d,e,f]]=matrix, det=a*e-b*d;
        if(!Number.isFinite(det)||Math.abs(det)<1e-12)return null;
        return [[e/det,-b/det,(b*f-c*e)/det],[-d/det,a/det,(c*d-a*f)/det],[0,0,1]];
    }
    function geometry(group,entry) {
        // The caller validates the registry and exact reader membership before use.
        const [,W,H,x,y,version,w,h,x0,dx,y0,dy]=JSON.parse(group.frameKey);
        return {sourceRef:entry.sourceRef,legacy:{x,y,W,H,confirmed:true},
            displayGeometry:{version,W:w,H:h,x:{origin:x0,step:dx},y:{origin:y0,step:dy}}};
    }
    function axis(pairs,scale) {
        const knots=pairs.map(([raw,i])=>[(raw-scale.origin)/scale.step+0.5,i+0.5]);
        // Non-injective old axes cannot be used to define anatomical correspondence.
        if(knots.length===0||knots.some(([x,y],i)=>!Number.isFinite(x+y)||i&&(x<=knots[i-1][0]||y<=knots[i-1][1])))return null;
        const direct=knots.every(([x,y])=>Math.abs(x-y)<1e-8);
        const interp=(v,a)=>{
            if(direct)return v;
            const b=1-a;
            if(knots.length===1)return v-knots[0][a]+knots[0][b];
            let i=0,j=knots.length-1;
            while(j-i>1){const k=(i+j)>>1;if(knots[k][a]<=v)i=k;else j=k;}
            const p=knots[i],q=knots[j];
            return p[b]+(v-p[a])*(q[b]-p[b])/(q[a]-p[a]);
        };
        return {direct,knots:direct?[]:knots,toLegacy:v=>interp(v,0),toDisplay:v=>interp(v,1)};
    }
    function plane(g,T) {
        const inv=inverse(T);
        if(!inv||!g?.legacy||!g.displayGeometry)return null;
        const grid=g.displayGeometry,x=axis(g.legacy.x,grid.x),y=axis(g.legacy.y,grid.y);
        if(!x||!y)return null;
        return {x,y,T,inv,w:grid.W,h:grid.H,direct:x.direct&&y.direct};
    }
    // Split at every slope change in either source axis. Endpoints alone
    // cannot map polygons exactly when the reader inserted gaps.
    function mapEdges(poly,plane,dir) {
        const axes=[plane.x,plane.y];
        if(plane.direct)return poly;
        const a=dir==='toDisplay'?1:0, out=[];
        for(let i=0;i<poly.length;i++){
            let p=poly[i],q=poly[(i+1)%poly.length],steps=[0];
            for(let j=0;j<2;j++)if(p[j]!==q[j]){
                for(const k of axes[j].knots){
                    const t=(k[a]-p[j])/(q[j]-p[j]);
                    if(t>0&&t<1)steps.push(t);
                }
            }
            steps.sort((u,v)=>u-v);
            for(const t of steps){
                if(out.length>=100000)throw new Error('ROI vertex limit exceeded');
                out.push(axes.map((ax,j)=>ax[dir](p[j]+t*(q[j]-p[j]))));
            }
        }
        return out;
    }
    function between(from,to) {
        if(!from||!to)return null;
        const affine=product(to.T,from.inv);
        if(!inverse(affine))return null;
        const direct=from.direct&&to.direct;
        const map=(x,y)=>{
            const [u,v]=point(affine,from.x.toLegacy(x),from.y.toLegacy(y));
            return [to.x.toDisplay(u),to.y.toDisplay(v)];
        };
        const edges=poly=>mapEdges(mapEdges(poly,from,'toLegacy').map(p=>point(affine,...p)),to,'toDisplay');
        const roi=poly=>edges(poly.map(([x,y])=>[x+.5,y+.5])).map(([x,y])=>[x-.5,y-.5]);
        return {from,to,affine,direct,map,edges,roi};
    }
    function footprint(link) {
        const {w,h}=link.from;
        return link.edges([[0,0],[w,0],[w,h],[0,h]]);
    }
    function area(poly) {
        let n=0;
        for(let i=0;i<poly.length;i++){
            const p=poly[i],q=poly[(i+1)%poly.length];
            n+=p[0]*q[1]-q[0]*p[1];
        }
        return Math.abs(n)/2;
    }
    function coverage(poly,w,h) {
        let clipped=poly;
        for(const [j,b,sign] of [[0,-.5,1],[0,w-.5,-1],[1,-.5,1],[1,h-.5,-1]]){
            const next=[];
            for(let i=0;i<clipped.length;i++){
                const p=clipped[i],q=clipped[(i+1)%clipped.length];
                const inside=sign*(p[j]-b)>=0,end=sign*(q[j]-b)>=0;
                if(inside)next.push(p);
                if(inside!==end)next.push(p.map((v,k)=>v+(q[k]-v)*(b-p[j])/(q[j]-p[j])));
            }
            clipped=next;
        }
        return area(poly)>0?Math.min(1,area(clipped)/area(poly)):null;
    }
    // Translation / rigid / similarity, optionally reflected about the moving X axis.
    function fit(pairs,mode='similarity',mirror=false) {
        if(!['translation','rigid','similarity'].includes(mode)||!Array.isArray(pairs)||
            pairs.length<(mode==='translation'?1:2)||!pairs.every(r=>Array.isArray(r)&&r.length===2&&
            r.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))))return null;
        const mean=(i,k)=>pairs.reduce((sum,r)=>sum+r[i][k],0)/pairs.length;
        const x=mean(0,0),y=mean(0,1),u=mean(1,0),v=mean(1,1),sign=mirror?-1:1;
        let dot=0,cross=0,norm=0,a=1,b=0;
        for(const [[X,Y],[U,V]] of pairs){
            const dx=sign*(X-x),dy=Y-y;
            dot+=dx*(U-u)+dy*(V-v); cross+=dx*(V-v)-dy*(U-u);norm+=dx*dx+dy*dy;
        }
        if(mode!=='translation'){
            const divisor=mode==='rigid'?Math.hypot(dot,cross):norm;
            if(divisor<1e-10)return null;
            a=dot/divisor;b=cross/divisor;
        }
        const T=[[sign*a,-b,u-sign*a*x+b*y],[sign*b,a,v-sign*b*x-a*y],[0,0,1]];
        if(!inverse(T))return null;
        const errors=pairs.map(([p,q])=>{const r=point(T,...p);return Math.hypot(r[0]-q[0],r[1]-q[1]);});
        return {T,errors,rmse:Math.sqrt(errors.reduce((s,e)=>s+e*e,0)/errors.length),max:Math.max(...errors)};
    }
    // The final transform can include corrections made after fitting. Do
    // not solve the landmarks again when loading a version 2 comparison.
    function evaluate(T,pairs) {
        if(!inverse(T)||!Array.isArray(pairs)||pairs.length>100||
            !pairs.every(r=>Array.isArray(r)&&r.length===2&&r.every(p=>
                Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))))return null;
        const errors=pairs.map(([p,q])=>{
            const xy=point(T,...p);return Math.hypot(xy[0]-q[0],xy[1]-q[1]);
        });
        if(!errors.every(Number.isFinite))return null;
        return {T,errors,rmse:errors.length?Math.hypot(...errors)/errors.length**.5:null,
            max:errors.length?Math.max(...errors):null};
    }
    function restoreLink(link,ids,grids){
        const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
        if(!link||!equal(link.ids,ids)||!Array.isArray(link.pairs)||link.pairs.length>100)return null;
        if(link.version===1)return fit(link.pairs,link.mode,link.mirror);
        if(link.version!==2||!equal(link.grids,grids)||link.basis!=='image-edges-v1')return null;
        return evaluate(link.T,link.pairs);
    }
    return Object.freeze({identity,inverse,product,point,geometry,plane,between,footprint,coverage,fit,evaluate,restoreLink});
});
