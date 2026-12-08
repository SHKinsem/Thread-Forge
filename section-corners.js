import {chamferDragDirection} from './chamfer.js';

// Section affordances stay in screen space so wheel zoom never scales their paint.
export function installSectionCorners(svg) {
  const layer = document.createElement('div');
  layer.className = 'section-corner-layer';
  const controls = new Map();
  svg.parentElement.append(layer);
  let targets = [];
  const projected = (matrix,[x,y]) => new DOMPoint(x,y).matrixTransform(matrix);
  function place() {
    if (!targets.length) return;
    const matrix = svg.getScreenCTM();
    const frame = layer.getBoundingClientRect(), clip = svg.getBoundingClientRect();
    const sx = frame.width / layer.clientWidth, sy = frame.height / layer.clientHeight;
    const corners=[];
    for (const {id,x,y,end} of targets) {
      const button = controls.get(id);
      const a = matrix && projected(matrix,[x,y]);
      const b = (a && end && projected(matrix,end)) || a;
      button.hidden = !a || !sx || !sy || Math.max(a.x,b.x)<clip.left || Math.min(a.x,b.x)>clip.right
        || Math.max(a.y,b.y)<clip.top || Math.min(a.y,b.y)>clip.bottom;
      if (button.hidden) continue;
      button.style.left = ((a.x+b.x)/2-frame.left)/sx + 'px';
      button.style.top = ((a.y+b.y)/2-frame.top)/sy + 'px';
      if (end) {
        const dx=(b.x-a.x)/sx, dy=(b.y-a.y)/sy;
        button.style.width = Math.hypot(dx,dy)+'px';
        button.style.setProperty('--slope',Math.atan2(dy,dx)+'rad');
      } else corners.push({button,x:(a.x-frame.left)/sx,y:(a.y-frame.top)/sy});
    }
    // Adjacent rims can be closer than the touch target width on thin walls.
    // Partition overlapping hit areas at their bisector, not DOM paint order.
    for (const {button,x,y} of corners) {
      const w=button.offsetWidth, h=button.offsetHeight;
      let poly=[[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]];
      for(const other of corners){
        const dx=other.x-x,dy=other.y-y,d2=dx*dx+dy*dy;
        if(d2<1e-6||Math.abs(dx)>=w||Math.abs(dy)>=h)continue;
        const dist=([u,v])=>dx*u+dy*v-d2/2;
        const next=[];
        for(let i=0;i<poly.length;i++){
          const a=poly[i],b=poly[(i+1)%poly.length],da=dist(a),db=dist(b);
          if(da<=0)next.push(a);
          if((da<0&&db>0)||(da>0&&db<0)){
            const t=da/(da-db);
            next.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
          }
        }
        poly=next;
      }
      button.style.clipPath='polygon('+poly.map(([u,v])=>(u+w/2)+'px '+(v+h/2)+'px').join(',')+')';
    }
  }
  new ResizeObserver(place).observe(svg);
  new MutationObserver(place).observe(svg,{attributes:true,attributeFilter:['viewBox']});
  return {layer, render(next) {
    targets = next;
    const seen = new Set();
    for (const {id,key,side,label,active,end,focusable} of next) {
      seen.add(id);
      let button=controls.get(id);
      if(!button){
        button=document.createElement('button');
        button.type='button';
        button.className=end?'section-corner section-bevel-edge':'section-corner';
        button.dataset.threadDim=key;
        button.dataset.dimAxis='chamfer';
        button.style.setProperty('--chamfer-cursor',chamferDragDirection(key,side).cursor);
        button.dataset.side=side;
        button.dataset.tone=key.startsWith('female')?'female':'male';
        button.tabIndex=focusable?0:-1;
        layer.append(button);
        controls.set(id,button);
      }
      button.setAttribute('aria-label',label);
      button.classList.toggle('active',active);
    }
    for(const [id,button] of controls){
      if(!seen.has(id)){button.remove();controls.delete(id);}
    }
    place();
  }};
}
