/* Kollisionsprüfung – Rechenkern (Feinprüfung zweier Bauteile).
   Diese Datei wird auf zwei Arten gebraucht:
   1. als gewöhnliches Skript in der Seite (stellt CLASHKERN bereit, für den Lauf ohne Worker),
   2. als Web Worker (new Worker("shared/clash.worker.js")), für den parallelen Lauf.

   WICHTIG: Der Abschnitt «AUS DEM IFCEDITOR» ist wörtlich aus dem IfcEditor V2.62.870 übernommen
   (Objekt «Clash», Zeilen 78162–78233, und dessen Worker-Quelltext, Zeilen 78277–78302). Dort nichts von Hand ändern, sonst rechnen die beiden
   Werkzeuge nicht mehr gleich. Eigene Ergänzungen stehen nur im Abschnitt «ERGÄNZUNGEN» am Schluss.
   Alle Masse sind Meter. Rechenraum: Y zeigt nach oben (so liefert web-ifc die Geometrie). */
"use strict";
(function (root) {
/* Abbruch und «Luft holen»: im Worker ohne Wirkung, in der Seite von clash.js gesetzt */
const HAKEN = { abbruch: null, abgeben: null };
const throwIfCancelled = () => { if (HAKEN.abbruch) HAKEN.abbruch(); };
const _abgeben = () => (HAKEN.abgeben ? HAKEN.abgeben() : Promise.resolve());

/* ───────────── AUS DEM IFCEDITOR (wörtlich) – Anfang ───────────── */
/* Ersatz für THREE.Box3.intersectsTriangle, wie im Worker des IfcEditors (dieselben 13 Achsen) */
class V3{constructor(){this.x=0;this.y=0;this.z=0;}set(x,y,z){this.x=x;this.y=y;this.z=z;return this;}}
class Tri3{constructor(a,b,c){this.a=a;this.b=b;this.c=c;}}
function satAx(ax,ay,az,v,ex,ey,ez){const r=ex*Math.abs(ax)+ey*Math.abs(ay)+ez*Math.abs(az),p0=v[0]*ax+v[1]*ay+v[2]*az,p1=v[3]*ax+v[4]*ay+v[5]*az,p2=v[6]*ax+v[7]*ay+v[8]*az;return Math.max(-Math.max(p0,p1,p2),Math.min(p0,p1,p2))>r;}
const TBV=new Float64Array(9);
class Box3{constructor(mi,ma){this.min=mi;this.max=ma;}
  intersectsTriangle(t){const mn=this.min,mx=this.max;if(mx.x<mn.x||mx.y<mn.y||mx.z<mn.z)return false;
    const cx=(mn.x+mx.x)*.5,cy=(mn.y+mx.y)*.5,cz=(mn.z+mx.z)*.5,ex=mx.x-cx,ey=mx.y-cy,ez=mx.z-cz,v=TBV;
    v[0]=t.a.x-cx;v[1]=t.a.y-cy;v[2]=t.a.z-cz;v[3]=t.b.x-cx;v[4]=t.b.y-cy;v[5]=t.b.z-cz;v[6]=t.c.x-cx;v[7]=t.c.y-cy;v[8]=t.c.z-cz;
    const f0x=v[3]-v[0],f0y=v[4]-v[1],f0z=v[5]-v[2],f1x=v[6]-v[3],f1y=v[7]-v[4],f1z=v[8]-v[5],f2x=v[0]-v[6],f2y=v[1]-v[7],f2z=v[2]-v[8];
    if(satAx(0,-f0z,f0y,v,ex,ey,ez)||satAx(0,-f1z,f1y,v,ex,ey,ez)||satAx(0,-f2z,f2y,v,ex,ey,ez)||satAx(f0z,0,-f0x,v,ex,ey,ez)||satAx(f1z,0,-f1x,v,ex,ey,ez)||satAx(f2z,0,-f2x,v,ex,ey,ez)||satAx(-f0y,f0x,0,v,ex,ey,ez)||satAx(-f1y,f1x,0,v,ex,ey,ez)||satAx(-f2y,f2x,0,v,ex,ey,ez))return false;
    if(satAx(1,0,0,v,ex,ey,ez)||satAx(0,1,0,v,ex,ey,ez)||satAx(0,0,1,v,ex,ey,ez))return false;
    return !satAx(f0y*f1z-f0z*f1y,f0z*f1x-f0x*f1z,f0x*f1y-f0y*f1x,v,ex,ey,ez);}}
const THREE={Vector3:V3,Box3,Triangle:Tri3};
const C = { EPS: 1e-7, _takt: 0, meshes: new Map(), daten: new Map(), haken: HAKEN,
  _sortSeg(m,lo,hi,axis){const a=m.order,c=m.tc; const qs=(l,r)=>{while(l<r){let i=l,j=r,p=c[a[(l+r)>>1]*3+axis];while(i<=j){while(c[a[i]*3+axis]<p)i++;while(c[a[j]*3+axis]>p)j--;if(i<=j){const z=a[i];a[i++]=a[j];a[j--]=z;}}if(j-l<r-i){if(l<j)qs(l,j);l=i;}else{if(i<r)qs(i,r);r=j;}}}; if(hi-lo>1)qs(lo,hi-1);},
  _buildNode(m,lo,hi,depth){if(hi<=lo)return null; const mn=[Infinity,Infinity,Infinity],mx=[-Infinity,-Infinity,-Infinity];for(let i=lo;i<hi;i++){const t=m.order[i],o=t*6;for(let a=0;a<3;a++){if(m.tb[o+a]<mn[a])mn[a]=m.tb[o+a];if(m.tb[o+3+a]>mx[a])mx[a]=m.tb[o+3+a];}}
    const node={min:mn,max:mx,lo,hi,left:null,right:null}; if(hi-lo<=12||depth>28)return node; const d=[mx[0]-mn[0],mx[1]-mn[1],mx[2]-mn[2]],ax=d[1]>d[0]?(d[2]>d[1]?2:1):(d[2]>d[0]?2:0); this._sortSeg(m,lo,hi,ax); const mid=(lo+hi)>>1; node.left=this._buildNode(m,lo,mid,depth+1);node.right=this._buildNode(m,mid,hi,depth+1);return node;},
  _nodeOverlap(a,b){return a.max[0]>=b.min[0]-this.EPS&&b.max[0]>=a.min[0]-this.EPS&&a.max[1]>=b.min[1]-this.EPS&&b.max[1]>=a.min[1]-this.EPS&&a.max[2]>=b.min[2]-this.EPS&&b.max[2]>=a.min[2]-this.EPS;},
  _sepAx(A,B,qx,qy,qz){
    const ll=qx*qx+qy*qy+qz*qz;if(ll<1e-20)return false;
    let amin=Infinity,amax=-Infinity,bmin=Infinity,bmax=-Infinity;
    for(let i=0;i<9;i+=3){const p=A[i]*qx+A[i+1]*qy+A[i+2]*qz;if(p<amin)amin=p;if(p>amax)amax=p;const z=B[i]*qx+B[i+1]*qy+B[i+2]*qz;if(z<bmin)bmin=z;if(z>bmax)bmax=z;}
    const e=this.EPS*Math.sqrt(ll);return amax<bmin-e||bmax<amin-e;
  },
  _triHit(A,B){
    const a0x=A[3]-A[0],a0y=A[4]-A[1],a0z=A[5]-A[2],a1x=A[6]-A[3],a1y=A[7]-A[4],a1z=A[8]-A[5],a2x=A[0]-A[6],a2y=A[1]-A[7],a2z=A[2]-A[8];
    const b0x=B[3]-B[0],b0y=B[4]-B[1],b0z=B[5]-B[2],b1x=B[6]-B[3],b1y=B[7]-B[4],b1z=B[8]-B[5],b2x=B[0]-B[6],b2y=B[1]-B[7],b2z=B[2]-B[8];
    const nax=a0y*a1z-a0z*a1y,nay=a0z*a1x-a0x*a1z,naz=a0x*a1y-a0y*a1x,nbx=b0y*b1z-b0z*b1y,nby=b0z*b1x-b0x*b1z,nbz=b0x*b1y-b0y*b1x;
    if(nax*nax+nay*nay+naz*naz<1e-20||nbx*nbx+nby*nby+nbz*nbz<1e-20)return false;
    if(this._sepAx(A,B,nax,nay,naz)||this._sepAx(A,B,nbx,nby,nbz))return false;
    const EA=[a0x,a0y,a0z,a1x,a1y,a1z,a2x,a2y,a2z],EB=[b0x,b0y,b0z,b1x,b1y,b1z,b2x,b2y,b2z];
    for(let i=0;i<9;i+=3){const ux=EA[i],uy=EA[i+1],uz=EA[i+2];for(let j=0;j<9;j+=3){const vx=EB[j],vy=EB[j+1],vz=EB[j+2];if(this._sepAx(A,B,uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx))return false;}}
    for(let i=0;i<9;i+=3){const vx=EA[i],vy=EA[i+1],vz=EA[i+2];if(this._sepAx(A,B,nay*vz-naz*vy,naz*vx-nax*vz,nax*vy-nay*vx))return false;}
    for(let j=0;j<9;j+=3){const vx=EB[j],vy=EB[j+1],vz=EB[j+2];if(this._sepAx(A,B,nby*vz-nbz*vy,nbz*vx-nbx*vz,nbx*vy-nby*vx))return false;}
    return true;
  },
  _surfaceHit(ma,mb){const st=[[ma.root,mb.root]],A=new Float64Array(9),B=new Float64Array(9);while(st.length){const [a,b]=st.pop();if(!a||!b||!this._nodeOverlap(a,b))continue;const al=!a.left&&!a.right,bl=!b.left&&!b.right;if(al&&bl){for(let i=a.lo;i<a.hi;i++){const ta=ma.order[i],oa=ta*6;for(let j=b.lo;j<b.hi;j++){const tb=mb.order[j],ob=tb*6;if(ma.tb[oa+3]<mb.tb[ob]-this.EPS||mb.tb[ob+3]<ma.tb[oa]-this.EPS||ma.tb[oa+4]<mb.tb[ob+1]-this.EPS||mb.tb[ob+4]<ma.tb[oa+1]-this.EPS||ma.tb[oa+5]<mb.tb[ob+2]-this.EPS||mb.tb[ob+5]<ma.tb[oa+2]-this.EPS)continue;this._tri(ma,ta,A);this._tri(mb,tb,B);if(this._triHit(A,B))return true;}}}else if(bl||(!al&&(a.hi-a.lo)>=(b.hi-b.lo))){st.push([a.left,b],[a.right,b]);}else{st.push([a,b.left],[a,b.right]);}}return false;},
  _edgeKey(A,B,q){const pa=Math.round(A[0]*q)+','+Math.round(A[1]*q)+','+Math.round(A[2]*q),pb=Math.round(B[0]*q)+','+Math.round(B[1]*q)+','+Math.round(B[2]*q);return pa<pb?pa+'|'+pb:pb+'|'+pa;},   // 2.62.845: ohne Arrays/join, gleicher Schluessel
  _closed(m){if(m.closed!==null)return m.closed;const set=new Set(),T=new Float64Array(9),q=1e4,P=[T.subarray(0,3),T.subarray(3,6),T.subarray(6,9)];for(let t=0;t<m.n;t++){this._tri(m,t,T);for(let e=0;e<3;e++){const k=this._edgeKey(P[e],P[(e+1)%3],q);if(set.has(k))set.delete(k);else set.add(k);}}m.closed=set.size===0;return m.closed;},
  _rayBox(n,o,d){let lo=0,hi=Infinity;for(let a=0;a<3;a++){if(Math.abs(d[a])<1e-15){if(o[a]<n.min[a]||o[a]>n.max[a])return false;continue;}let t1=(n.min[a]-o[a])/d[a],t2=(n.max[a]-o[a])/d[a];if(t1>t2){const z=t1;t1=t2;t2=z;}if(t1>lo)lo=t1;if(t2<hi)hi=t2;if(hi<lo)return false;}return hi>this.EPS;},
  _rayTri(T,o,d){   // 2.62.845: dieselbe Rechnung wie `_rayTriAlt`, ohne Hilfsarrays
    const e1x=T[3]-T[0],e1y=T[4]-T[1],e1z=T[5]-T[2],e2x=T[6]-T[0],e2y=T[7]-T[1],e2z=T[8]-T[2];
    const px=d[1]*e2z-d[2]*e2y,py=d[2]*e2x-d[0]*e2z,pz=d[0]*e2y-d[1]*e2x,det=e1x*px+e1y*py+e1z*pz;if(Math.abs(det)<1e-12)return null;
    const inv=1/det,tx=o[0]-T[0],ty=o[1]-T[1],tz=o[2]-T[2],u=(tx*px+ty*py+tz*pz)*inv;if(u<-1e-9||u>1+1e-9)return null;
    const qx=ty*e1z-tz*e1y,qy=tz*e1x-tx*e1z,qz=tx*e1y-ty*e1x,v=(d[0]*qx+d[1]*qy+d[2]*qz)*inv;if(v<-1e-9||u+v>1+1e-9)return null;
    const x=(e2x*qx+e2y*qy+e2z*qz)*inv;return x>this.EPS?x:null;
  },
  _inside(m,p){const d=[0.817286621,0.371390676,0.441931956],hits=[],st=[m.root],T=new Float64Array(9);while(st.length){const n=st.pop();if(!n||!this._rayBox(n,p,d))continue;if(n.left||n.right){st.push(n.left,n.right);continue;}for(let i=n.lo;i<n.hi;i++){this._tri(m,m.order[i],T);const t=this._rayTri(T,p,d);if(t!==null)hits.push(t);}}if(!hits.length)return false;hits.sort((a,b)=>a-b);let n=0,last=-Infinity;for(const t of hits)if(t-last>1e-6){n++;last=t;}return (n&1)===1;},
  _firstPoint(m){if(!m.n)return null;const T=new Float64Array(9);this._tri(m,0,T);return [T[0],T[1],T[2]];},
  _boxNode(n,b){return n.max[0]>=b.min[0]-this.EPS&&b.max[0]>=n.min[0]-this.EPS&&n.max[1]>=b.min[1]-this.EPS&&b.max[1]>=n.min[1]-this.EPS&&n.max[2]>=b.min[2]-this.EPS&&b.max[2]>=n.min[2]-this.EPS;},
  _surfaceInBox(m,b){
    /* Bis 2.62.552 entstanden pro Volumenzelle ein Box3, Triangle und vier
       Vector3. Bei bis zu 20'000 Zellen je Paar war die Speicherbereinigung
       selbst Teil der Laufzeit. Die Scratch-Bauteile werden jetzt wiederverwendet. */
    if(!this._volScratch)this._volScratch={T:new Float64Array(9),box:new THREE.Box3(new THREE.Vector3(),new THREE.Vector3()),tri:new THREE.Triangle(new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3())};
    const S=this._volScratch,T=S.T,box=S.box,tri=S.tri;box.min.set(b.min[0],b.min[1],b.min[2]);box.max.set(b.max[0],b.max[1],b.max[2]);const st=[m.root];
    while(st.length){const n=st.pop();if(!n||!this._boxNode(n,b))continue;if(n.left||n.right){st.push(n.left,n.right);continue;}for(let i=n.lo;i<n.hi;i++){const tid=m.order[i],o=tid*6;if(m.tb[o+3]<b.min[0]||m.tb[o]>b.max[0]||m.tb[o+4]<b.min[1]||m.tb[o+1]>b.max[1]||m.tb[o+5]<b.min[2]||m.tb[o+2]>b.max[2])continue;this._tri(m,tid,T);tri.a.set(T[0],T[1],T[2]);tri.b.set(T[3],T[4],T[5]);tri.c.set(T[6],T[7],T[8]);if(box.intersectsTriangle(tri))return true;}}return false;
  },
  async _volInterval(ma,mb,root,tol,onStep){
    let lower=0,upper=root.volume,cells=0,head=0;
    /* Breadth first statt tiefenfirst: grosse Zellen werden zuerst
       entschieden. Fuer reine Schwellenfragen findet das deutlich frueher
       einen sicheren lower>tol- bzw. upper<=tol-Nachweis. */
    const queue=[{min:root.min.slice(),max:root.max.slice(),d:0,v:root.volume}];
    while(head<queue.length&&cells<20000){throwIfCancelled();const c=queue[head++];cells++;const sa=this._surfaceInBox(ma,c),sb=this._surfaceInBox(mb,c);
      if(!sa&&!sb){const p=[(c.min[0]+c.max[0])/2,(c.min[1]+c.max[1])/2,(c.min[2]+c.max[2])/2];if(this._inside(ma,p)&&this._inside(mb,p))lower+=c.v;else upper-=c.v;if(lower>tol||upper<=tol)break;}
      else {const dx=c.max[0]-c.min[0],dy=c.max[1]-c.min[1],dz=c.max[2]-c.min[2],mx=Math.max(dx,dy,dz);if(c.d<18&&mx>=0.0005){const ax=dy>dx?(dz>dy?2:1):(dz>dx?2:0),mid=(c.min[ax]+c.max[ax])/2,m1=c.max.slice(),n2=c.min.slice();m1[ax]=mid;n2[ax]=mid;queue.push({min:c.min.slice(),max:m1,d:c.d+1,v:c.v/2},{min:n2,max:c.max.slice(),d:c.d+1,v:c.v/2});}}
      if((cells&255)===0){const jetzt=performance.now();if(jetzt-(this._takt||0)>=40){this._takt=jetzt;if(onStep)onStep(cells,lower,upper);await _abgeben();}}   // 2.62.845: statt sleep(0) je 256 Zellen
    }
    return {lower:Math.max(0,lower),upper:Math.max(lower,upper),cells,limited:head<queue.length};
  },
  _tri(m,t,out){const o=t*9,s=m.tris;for(let j=0;j<9;j++)out[j]=s[o+j];return out;},
  _mesh(key){let m=this.meshes.get(key);if(m)return m;const d=this.daten.get(key);if(!d)throw new Error('Geometrie fehlt: '+key);
    m={n:d.n,tris:d.tris,tb:d.tb,tc:d.tc,order:Array.from({length:d.n},(_,i)=>i),closed:null};m.root=this._buildNode(m,0,d.n,0);this.meshes.set(key,m);return m;},
  async pruefe(ka,kb,box,tol){
    const ma=this._mesh(ka),mb=this._mesh(kb);let hit=this._surfaceHit(ma,mb),contain=false,ca=null,cb=null;
    if(!hit){ca=this._closed(ma);cb=this._closed(mb);if(ca&&cb){const pa=this._firstPoint(ma),pb=this._firstPoint(mb);contain=(pa&&this._inside(mb,pa))||(pb&&this._inside(ma,pb));hit=!!contain;}}
    if(!hit)return null;
    if(tol>0){if(ca===null)ca=this._closed(ma);if(cb===null)cb=this._closed(mb);
      if(ca&&cb){const vi=await this._volInterval(ma,mb,box,tol,null);return vi.upper<=tol+1e-15?null:{contain:!!contain,volume:vi};}
      return {contain:!!contain,volume:{lower:0,upper:box.volume,cells:0,limited:true,open:true}};}
    return {contain:!!contain,volume:null};},
/* ───────────── AUS DEM IFCEDITOR (wörtlich) – Ende ───────────── */

/* ───────────── ERGÄNZUNGEN (nicht im IfcEditor) ───────────── */
  /* Ort der Kollision: Quader um alle Stellen, an denen sich Dreiecke der beiden Bauteile schneiden.
     Gleicher Suchweg wie _surfaceHit, aber ohne Abbruch beim ersten Treffer. Höchstens MAX_STELLEN Dreieckspaare
     werden ausgewertet, damit sehr fein vernetzte Bauteile nicht bremsen. Rückgabe {min,max,n} oder null. */
  MAX_STELLEN: 400,
  kontakt(ma, mb) {
    const st = [[ma.root, mb.root]], A = new Float64Array(9), B = new Float64Array(9), E = this.EPS;
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; let n = 0;
    while (st.length && n < this.MAX_STELLEN) {
      const [a, b] = st.pop();
      if (!a || !b || !this._nodeOverlap(a, b)) continue;
      const al = !a.left && !a.right, bl = !b.left && !b.right;
      if (al && bl) {
        for (let i = a.lo; i < a.hi && n < this.MAX_STELLEN; i++) {
          const ta = ma.order[i], oa = ta * 6;
          for (let j = b.lo; j < b.hi && n < this.MAX_STELLEN; j++) {
            const tb = mb.order[j], ob = tb * 6;
            if (ma.tb[oa + 3] < mb.tb[ob] - E || mb.tb[ob + 3] < ma.tb[oa] - E || ma.tb[oa + 4] < mb.tb[ob + 1] - E || mb.tb[ob + 4] < ma.tb[oa + 1] - E || ma.tb[oa + 5] < mb.tb[ob + 2] - E || mb.tb[ob + 5] < ma.tb[oa + 2] - E) continue;
            this._tri(ma, ta, A); this._tri(mb, tb, B);
            if (!this._triHit(A, B)) continue;
            /* gemeinsamer Quader der beiden Dreiecke: dort liegt die Schnittstelle */
            for (let k = 0; k < 3; k++) {
              const lo = Math.max(ma.tb[oa + k], mb.tb[ob + k]), hi = Math.min(ma.tb[oa + 3 + k], mb.tb[ob + 3 + k]);
              if (lo < mn[k]) mn[k] = lo; if (hi > mx[k]) mx[k] = hi;
              if (hi < mn[k]) mn[k] = hi; if (lo > mx[k]) mx[k] = lo;
            }
            n++;
          }
        }
      } else if (bl || (!al && (a.hi - a.lo) >= (b.hi - b.lo))) { st.push([a.left, b], [a.right, b]); }
      else { st.push([a, b.left], [a, b.right]); }
    }
    return n ? { min: mn, max: mx, n } : null;
  },
  /* Wie pruefe, dazu der Ort der Kollision (ort = null: kein Flächenkontakt, ein Bauteil liegt ganz im anderen). */
  async pruefeMitOrt(ka, kb, box, tol) {
    const r = await this.pruefe(ka, kb, box, tol);
    if (!r) return null;
    r.ort = this.kontakt(this._mesh(ka), this._mesh(kb));
    return r;
  },
  leeren() { this.meshes.clear(); this.daten.clear(); }
};

root.CLASHKERN = C;

/* Als Worker gestartet: Aufträge annehmen. Ablauf wie im IfcEditor:
   {typ:"job", job, tol, daten:[[Schlüssel,{n,tris,tb,tc}]], paare:[[i,Schlüssel A,Schlüssel B,Quader]]}
   → {typ:"ergebnis", job, res:[[i, Ergebnis|null]]} oder {typ:"fehler", msg} */
const istWorker = typeof WorkerGlobalScope !== "undefined" && root instanceof WorkerGlobalScope;
if (istWorker) {
  root.onmessage = async e => {
    const m = e.data;
    try {
      if (m.typ === "job") {
        for (const [k, d] of m.daten) C.daten.set(k, d);
        const res = [];
        for (const [i, ka, kb, box] of m.paare) res.push([i, await C.pruefeMitOrt(ka, kb, box, m.tol)]);
        root.postMessage({ typ: "ergebnis", job: m.job, res });
      }
    } catch (err) { root.postMessage({ typ: "fehler", msg: String(err && err.stack || err) }); }
  };
}
})(typeof self !== "undefined" ? self : globalThis);
