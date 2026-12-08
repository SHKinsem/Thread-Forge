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
      }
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
        button.dataset.side=side;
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
