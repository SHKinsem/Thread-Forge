// Axial section of one nominal, synchronised pitch. Horizontal = radial / build
// plane; vertical = thread axis. A single px/mm factor is used in both directions.
const f = n => Number(n.toFixed(3));
const point = ([x,y]) => `${f(x)} ${f(y)}`;
const outline = p => 'M '+p.map(point).join(' L ');
const path = (p,cls) => `<path class="${cls}" d="${outline(p)}"/>`;
const circle = (x,y,r,cls) => `<circle class="${cls}" cx="${f(x)}" cy="${f(y)}" r="${r}"/>`;
const text = (x,y,content,cls,anchor='start') => `<text x="${f(x)}" y="${f(y)}" class="${cls}" text-anchor="${anchor}">${content}</text>`;
const fmt = n => n.toFixed(2);
function chip(x,y,w,name,value) {
  return `<rect class="td-chip" x="${x}" y="${y}" width="${w}" height="47" rx="5"/>`+text(x+9,y+16,name,'td-key')+text(x+9,y+37,value,'td-value');
}
// Arrowheads point at the two measured faces. For a close fit, arrows sit
// outside the gap: the gap itself is never enlarged for legibility.
function span(x1,x2,y) {
  const gap=x2-x1;
  const p=(pts)=>path(pts,'td-dim');
  if(gap < 24) return p([[x1-15,y],[x2+15,y]])+p([[x1-5,y-3],[x1,y],[x1-5,y+3]])+p([[x2+5,y-3],[x2,y],[x2+5,y+3]]);
  return p([[x1,y],[x2,y]])+p([[x1+6,y-3],[x1,y],[x1+6,y+3]])+p([[x2-6,y-3],[x2,y],[x2-6,y+3]]);
}
export function renderToothDetail(svg,g,activeKey='') {
  if(!svg||!g) return;
  const {pitch:P,depth:H,flankDeg:A,clearance:C}=g;
  if(![P,H,A,C].every(Number.isFinite)||P<=0||H<=0||C<0)return;
  const rad=A*Math.PI/180,run=H*Math.tan(rad),s=Math.min(236/P,189/(H+C));
  const z=204,rr=288-(H+C)*s/2,rc=rr+H*s,dr=C*s;
  const top=z-P*s/2,bot=z+P*s/2,ct=z-P*s*.1,cb=z+P*s*.1;
  const ft=ct-run*s,fb=cb+run*s;
  const m=[[rr,top],[rr,ft],[rc,ct],[rc,cb],[rr,fb],[rr,bot]],female=m.map(([x,y])=>[x+dr,y]);
  const left=126,right=436;
  const rootPoint=[rr,(top+ft)/2],crestPoint=[rc,z+Math.min(13,(cb-z)*.65)];
  const group=(key,label,body) => `<g class="td-ref ${activeKey===key?'td-active':''}" data-tooth-field="${key}" role="button" tabindex="0" aria-label="编辑${label}"><title>编辑${label}</title>${body}</g>`;
  const activeLine=(k,p)=>activeKey===k?path(p,'td-lit'):'';
  const t=36, ax=rr+t*Math.cos(rad),ay=ft+t*Math.sin(rad),am=[rr+t*Math.cos(rad/2),ft+t*Math.sin(rad/2)];
  const emph=activeLine('depth',[m[2],m[3]])+activeLine('depth',[m[0],m[1]])+activeLine('flankDeg',[m[1],m[2]])+activeLine('flankDeg',[m[3],m[4]])+activeLine('clearance',[m[2],m[3]])+activeLine('clearance',[female[2],female[3]]);
  svg.setAttribute('viewBox','0 0 600 400');
  svg.setAttribute('preserveAspectRatio','xMidYMid meet');
  svg.setAttribute('role','group');
  svg.setAttribute('aria-labelledby','td-title td-desc');
  svg.classList.add('tooth-detail-svg');
  svg.innerHTML=`<title id="td-title">单牙轴向剖面与尺寸</title><desc id="td-desc">水平为打印平台的径向，竖直为螺纹轴向。蓝色为公牙，紫色为母牙，按同一比例放大。选择标注可编辑尺寸。</desc>
  <defs><pattern id="td-m" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(38)"><rect width="8" height="8" fill="#19333a"/><path d="M0 0V8" stroke="#2c5058" stroke-width="1.3"/></pattern><pattern id="td-f" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-38)"><rect width="8" height="8" fill="#332d3b"/><path d="M0 0V8" stroke="#514356" stroke-width="1.3"/></pattern></defs>
  <g class="td-sheet">
  ${text(22,31,'DETAIL 01  /  AXIAL','td-code')}${text(578,31,'等比例局部剖面','td-caption','end')}
  <path d="${outline([[left,top],...m,[left,bot]])} Z" fill="url(#td-m)" class="td-solid"/>
  <path d="${outline([[right,top],...female,[right,bot]])} Z" fill="url(#td-f)" class="td-solid"/>
  ${path(m,'td-male')}${path(female,'td-female')}${emph}
  ${path([rootPoint,[rr-17,58],[177,58]],'td-leader')}${circle(...rootPoint,2.6,'td-point')}${text(170,62,'牙根','td-note','end')}
  ${path([crestPoint,[rc-16,z+13],[178,z+13]],'td-leader')}${circle(...crestPoint,2.6,'td-point')}${text(172,z+17,'牙顶','td-note','end')}
  ${group('pitch','螺距',path([[left-3,top],[62,top]],'td-ext')+path([[left-3,bot],[62,bot]],'td-ext')+path([[70,top],[70,bot]],'td-dim')+path([[67,top+6],[70,top],[73,top+6]],'td-dim')+path([[67,bot-6],[70,bot],[73,bot-6]],'td-dim')+chip(16,180,101,'螺距 P',fmt(P)+' mm'))}
  ${group('flankDeg','牙侧角',path([[rr-13,ft],[Math.min(right,rr+95),ft]],'td-datum')+`<path class="td-dim" d="M ${point([rr+t,ft])} A ${t} ${t} 0 0 1 ${point([ax,ay])}"/>`+path([am,[right+6,98],[455,98]],'td-leader')+chip(455,74,126,'牙侧角 α',f(A)+'°')+text(458,138,'虚线：水平打印平台','td-caption'))}
  ${group('clearance','单边径向间隙',span(rc,rc+dr,z)+path([[rc+dr/2,z],[right+7,207],[455,207]],'td-leader')+chip(455,183,126,'径向间隙 c',fmt(C)+' mm'))}
  ${group('depth','牙高',path([[rr,bot+3],[rr,349]],'td-ext')+path([[rc,cb+4],[rc,349]],'td-ext')+span(rr,rc,342)+path([[(rr+rc)/2,344],[(rr+rc)/2,352]],'td-leader')+chip(Math.round((rr+rc)/2)-56,352,112,'牙高 H',fmt(H)+' mm'))}
  </g>`;
}
