import { alignmentMarks } from './alignment-mark.js';
import { leadRadius,rimRadius } from './chamfer.js';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
const TAU = 2 * Math.PI;
const mod=(x,m)=>((x%m)+m)%m;
function radius(g,z,theta) {
  const {diameter:D,pitch:P,depth:H,flankDeg:A}=g;
  const d=Math.abs(mod(z-P*theta/TAU+P/2,P)-P/2)-.1*P;
  return D/2-Math.min(H,Math.max(0,d)/Math.tan(A*Math.PI/180));
}
function helicalGeometry(g,female,quality=144) {
  const slices=Math.max(14,Math.min(quality===144?320:56,Math.ceil(g.length/(quality===144?.095:.22))));
  const mark=g.alignmentMark ? alignmentMarks(g) : null;
  const edge=mark&&(female||mark.maleEdge), edgeR=edge?mark[female?'female':'male']:0;
  const angles=Array.from({length:quality},(_,i)=>i*TAU/quality);
  const layers=Array.from({length:slices+1},(_,i)=>({z:i*g.length/slices,trim:false}));
  const rimC=(female?g.femaleOuterChamfer:g.maleBoreChamfer)??0;
  const leadC=(female?g.femaleChamfer:g.maleChamfer)??0;
  const rimTop=(female?g.femaleOuterEntryChamfer:g.maleBoreRearChamfer)??0;
  const leadOpp=(female?g.femaleRearChamfer:g.maleRearChamfer)??0;
  const rim=(r,z,inside)=>rimRadius(r,rimC,z,inside)+rimRadius(0,rimTop,g.length-z,inside);
  for(const z of [rimC,g.length-rimTop,female?g.length-leadC:leadC,female?leadOpp:g.length-leadOpp])
    if(z>0&&z<g.length&&!layers.some(row=>Math.abs(row.z-z)<1e-8))layers.push({z,trim:false});
  layers.sort((a,b)=>a.z-b.z);
  if(edge) {
    // Sample the open circular notch on both sides of +X. Duplicate the
    // shoulder row to show the little floor instead of sloping it away.
    const aMax=2*Math.asin(mark.diameter/(4*edgeR));
    for(let i=1;i<=12;i++)angles.push(i*aMax/12,TAU-i*aMax/12);
    angles.sort((a,b)=>a-b);
    const shoulder=g.length-mark.depth;
    const n=layers.findIndex(row=>row.z>=shoulder);
    layers.splice(n,0,{z:shoulder,trim:false},{z:shoulder,trim:true});
    for(let j=n+2;j<layers.length;j++)layers[j].trim=true;
  }
  const sides=angles.length, rows=layers.length-1;
  function notchedRadius(r,a,trim,inner) {
    if(!edge||!trim||(female?inner:!inner))return r;
    const side=(mark.diameter/2)**2-(edgeR*Math.sin(a))**2;
    if(Math.cos(a)<=0||side<0)return r;
    const mid=edgeR*Math.cos(a),d=Math.sqrt(side);
    if(mid-d>r||mid+d<r)return r;
    return female?mid-d:mid+d;
  }
  const pts=[],faces=[];
  const annular=female||g.bore>0;
  function surface(inner) {
    const base=pts.length/3;
    for(let j=0;j<=rows;j++){
      const {z,trim}=layers[j];
      for(let i=0;i<sides;i++){
        const a=angles[i];
        const originalR=female?(inner?leadRadius(g,radius(g,z,a)+g.clearance,z,true):rim(g.diameter/2+g.clearance+g.wall,z,false)):(inner?rim(g.bore/2,z,true):leadRadius(g,radius(g,z,a),z,false));
        const r=notchedRadius(originalR,a,trim,inner);
        pts.push(r*Math.cos(a),r*Math.sin(a),z);
      }
    }
    for(let j=0;j<rows;j++)for(let i=0;i<sides;i++){
      let a=base+j*sides+i,b=base+j*sides+(i+1)%sides,c=a+sides,d=b+sides;
      if(inner)faces.push(a,c,b,b,c,d);else faces.push(a,b,c,b,d,c);
    }
    return base;
  }
  const outer=surface(false), inner=annular?surface(true):null;
  function markedCap(row,z) {
    const contour=[], bore=[], pocket=[], idx=[];
    const point=index => new T.Vector2(pts[3*index],pts[3*index+1]);
    for(let i=0;i<sides;i++) {
      const n=outer+row*sides+i;contour.push(point(n));idx.push(n);
    }
    if(annular) for(let i=0;i<sides;i++) {
      const n=inner+row*sides+(sides-1-i);bore.push(point(n));idx.push(n);
    }
    const n=28, x=mark[female?'female':'male'], r=mark.diameter/2;
    const rim=pts.length/3;
    for(let i=0;i<n;i++) {
      const a=-TAU*i/n,v=new T.Vector2(x+r*Math.cos(a),r*Math.sin(a));
      idx.push(pts.length/3);pocket.push(v);pts.push(v.x,v.y,z);
    }
    for(const tri of T.ShapeUtils.triangulateShape(contour,annular?[bore,pocket]:[pocket])) {
      const [a,b,c]=tri.map(i=>idx[i]);
      if((pts[3*b]-pts[3*a])*(pts[3*c+1]-pts[3*a+1])-(pts[3*b+1]-pts[3*a+1])*(pts[3*c]-pts[3*a])>0)faces.push(a,b,c);
      else faces.push(a,c,b);
    }
    const floor=pts.length/3;
    for(const v of pocket)pts.push(v.x,v.y,z-mark.depth);
    const center=pts.length/3;pts.push(x,0,z-mark.depth);
    for(let i=0;i<n;i++){
      const j=(i+1)%n,a=rim+i,b=rim+j,c=floor+i,d=floor+j;
      faces.push(a,c,d,a,d,b,center,d,c);
    }
  }
  for(const [z,row,isTop] of [[0,0,false],[g.length,rows,true]]){
    if(isTop&&mark&&!edge){markedCap(row,z);continue;}
    const center=pts.length/3;
    if(!annular)pts.push(0,0,z);
    for(let i=0;i<sides;i++){
      const j=(i+1)%sides,a=outer+row*sides+i,b=outer+row*sides+j;
      if(annular){
        const c=inner+row*sides+i,d=inner+row*sides+j;
        if(isTop)faces.push(a,b,c,b,d,c);else faces.push(a,c,b,b,c,d);
      } else {
        if(isTop)faces.push(center,a,b);else faces.push(center,b,a);
      }
    }
  }
  const mesh=new T.BufferGeometry();
  mesh.setAttribute('position',new T.Float32BufferAttribute(pts,3));
  mesh.setIndex(faces);
  mesh.computeVertexNormals();
  return mesh;
}
function makeGLScene(el){
  const scene=new T.Scene();
  const camera=new T.PerspectiveCamera(37,1,.1,10000);
  camera.up.set(0,0,1);
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
  renderer.setClearColor(0x101821,0);
  el.replaceChildren(renderer.domElement);
  renderer.domElement.setAttribute('aria-label','公母螺纹三维预览，可拖动旋转');
  renderer.domElement.style.cssText='width:100%;height:100%;display:block;touch-action:none';
  const orbit=new OrbitControls(camera,renderer.domElement);
  orbit.enablePan=false;
  orbit.minDistance=6;
  orbit.addEventListener('change',render);
  scene.add(new T.HemisphereLight(0xeafdff,0x6c432a,2));
  for(const [intensity,color,pos] of [[2.1,0xffe6cb,[20,20,50]],[1.6,0xa1d8ff,[-40,20,-10]],[1,0xffffff,[20,-30,10]]]){
    const light=new T.DirectionalLight(color,intensity);light.position.set(...pos);scene.add(light);
  }
  const male=new T.Mesh(new T.BufferGeometry(),new T.MeshStandardMaterial({color:0x7acddf,roughness:.48,metalness:.24}));
  const female=new T.Mesh(new T.BufferGeometry(),new T.MeshStandardMaterial({color:0xcbb6da,roughness:.56,metalness:.22}));
  scene.add(male,female);
  let key='';
  function render(){if(el.hidden||!el.clientWidth||!el.clientHeight)return;renderer.render(scene,camera);}
  function resize(){
    const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;
    camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h,false);render();
  }
  const observer=new ResizeObserver(resize);observer.observe(el);
  function update(g,travelMm){
    const id=JSON.stringify(g);
    if(id!==key){
      const first=!key;
      key=id; male.geometry.dispose();female.geometry.dispose();
      male.geometry=helicalGeometry(g,false); female.geometry=helicalGeometry(g,true);
      const d=Math.max(g.diameter+2*(g.wall+g.clearance),g.length*2.3);
      if(first){camera.position.set(d*1.65,-d*1.75,d*1.5);orbit.target.set(0,0,g.length*.65);orbit.update();}
    }
    male.position.z=travelMm;
    male.rotation.z=TAU*travelMm/g.pitch;
    render();
  }
  function dispose(){observer.disconnect();orbit.dispose();male.geometry.dispose();female.geometry.dispose();male.material.dispose();female.material.dispose();renderer.dispose();renderer.domElement.remove();}
  return {update,render,dispose};
}

function makeCanvasScene(el) {
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d',{alpha:true});
  if(!ctx)throw new Error('Canvas 2D 不可用');
  canvas.style.cssText='width:100%;height:100%;display:block;touch-action:none;cursor:grab';
  canvas.setAttribute('aria-label','公母螺纹三维预览，可拖动旋转');
  el.replaceChildren(canvas);
  let g, dis=0, yaw=-.65, tilt=.60, zoom=1, models=[],key='',drag=null;
  const shade=Array.from({length:2},(_,id)=>Array.from({length:20},(_,i)=>{
    const c=id===0?[122,205,223]:[203,182,218];
    const k=.53+.58*i/19;
    return 'rgb('+c.map(x=>Math.min(255,Math.round(x*k))).join(',')+')';
  }));
  function render(){
    if(!g||el.hidden||!el.clientWidth||!el.clientHeight)return;
    const W=el.clientWidth,H=el.clientHeight;
    const dpr=Math.min(window.devicePixelRatio||1,2);
    if(canvas.width!==Math.round(W*dpr)||canvas.height!==Math.round(H*dpr)){canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H);
    const cw=Math.cos(yaw),sw=Math.sin(yaw),ct=Math.cos(tilt),st=Math.sin(tilt);
    const sx=W*.5,sy=H*.51,span=Math.max(g.diameter+2*(g.wall+g.clearance),2*g.length+.55*g.pitch);
    const scale=Math.min(W,H)*.70*zoom/span,Zc=g.length*.82;
    const camR=4*span, frame=[];
    for(let id=0;id<models.length;id++){
      const mesh=models[id], A=mesh.attributes.position.array,I=mesh.index.array;
      const rot=id===0?TAU*dis/g.pitch:0,c=Math.cos(rot),s=Math.sin(rot),lift=id===0?dis:0;
      const P=new Float32Array(A.length);
      for(let j=0;j<A.length;j+=3){
        const x=c*A[j]-s*A[j+1],y=s*A[j]+c*A[j+1],z=A[j+2]+lift-Zc;
        const xx=cw*x-sw*y,yy=sw*x+cw*y,up=ct*z-st*yy,dep=ct*yy+st*z;
        const p=camR/(camR-dep)*scale;
        P[j]=sx+xx*p;P[j+1]=sy-up*p;P[j+2]=dep;
      }
      for(let j=0;j<I.length;j+=3){
        const a=3*I[j],b=3*I[j+1],c=3*I[j+2];
        const ux=P[b]-P[a],uy=P[b+1]-P[a+1],vx=P[c]-P[a],vy=P[c+1]-P[a+1];
        const area=ux*vy-uy*vx;
        if(area<.08)continue;
        const uz=(P[b+2]-P[a+2])*scale,vz=(P[c+2]-P[a+2])*scale;
        const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,L=Math.hypot(nx,ny,area);
        const light=Math.max(0,Math.min(19,Math.round(10+9*(.70*area+.25*nx-.46*ny)/L)));
        frame.push([P[a+2]+P[b+2]+P[c+2],P,a,b,c,shade[id][light]]);
      }
    }
    frame.sort((a,b)=>a[0]-b[0]);
    ctx.lineWidth=.46;ctx.lineJoin='round';
    for(const [,p,a,b,c,color] of frame){ctx.beginPath();ctx.moveTo(p[a],p[a+1]);ctx.lineTo(p[b],p[b+1]);ctx.lineTo(p[c],p[c+1]);ctx.closePath();ctx.fillStyle=color;ctx.strokeStyle=color;ctx.fill();ctx.stroke();}
  }
  const ros=new ResizeObserver(render);ros.observe(el);
  canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY];canvas.style.cursor='grabbing';});
  canvas.addEventListener('pointermove',e=>{if(!drag)return;yaw+=(e.clientX-drag[0])*.012;tilt=Math.max(-1.35,Math.min(1.35,tilt+(e.clientY-drag[1])*.008));drag=[e.clientX,e.clientY];render();});
  const stop=()=>{drag=null;canvas.style.cursor='grab';};
  canvas.addEventListener('pointerup',stop);canvas.addEventListener('pointercancel',stop);
  canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=Math.max(.55,Math.min(2.7,zoom*Math.exp(-e.deltaY*.0013)));render();},{passive:false});
  return {
    update(shape,travel) {const next=JSON.stringify(shape);g=shape;dis=travel;
      if(next!==key){key=next;for(const m of models)m.dispose();models=[helicalGeometry(g,false,72),helicalGeometry(g,true,72)];}
      render();
    },
    render,dispose(){ros.disconnect();for(const m of models)m.dispose();canvas.remove();}
  };
}
export function makeScene(el){
  const probe=document.createElement('canvas');
  const gl=probe.getContext('webgl2');
  if(gl){
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    try{return makeGLScene(el);}catch{}
  }
  return makeCanvasScene(el);
}
