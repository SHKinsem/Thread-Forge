// C is both the axial and radial setback (45°). The male lead is at z=0,
// measured from the major radius; the female lead is at z=L, from the minor radius.
export const oppositeChamfer = {
  maleChamfer:'maleRearChamfer', femaleChamfer:'femaleRearChamfer',
  maleBoreChamfer:'maleBoreRearChamfer', femaleOuterChamfer:'femaleOuterEntryChamfer',
};
export const chamferKeys = [...Object.keys(oppositeChamfer),...Object.values(oppositeChamfer)];
export const chamferAtTop = key=>['femaleChamfer','maleRearChamfer','maleBoreRearChamfer','femaleOuterEntryChamfer'].includes(key);
// Increasing C moves into material. Screen Y runs downwards; inner and
// outer rims grow in opposite radial directions on the same half-section.
export function chamferDragDirection(key,side) {
  const inner = key.startsWith('maleBore') || (key.startsWith('female') && !key.startsWith('femaleOuter'));
  const x = inner ? side : -side;
  const y = chamferAtTop(key) ? 1 : -1;
  return {x,y,cursor:x===y?'nwse-resize':'nesw-resize'};
}
export function chamferDragProjection(dx,dy,{x,y}) {
  return (dx*x+dy*y)/(x*x+y*y);
}
export const chamferLabels = {
  maleChamfer:'公件旋入端外缘倒角',maleRearChamfer:'公件另一端外缘倒角',
  maleBoreChamfer:'公件旋入端通孔口倒角',maleBoreRearChamfer:'公件另一端通孔口倒角',
  femaleChamfer:'母环旋入端内缘倒角',femaleRearChamfer:'母环另一端内缘倒角',
  femaleOuterEntryChamfer:'母环旋入端外缘倒角',femaleOuterChamfer:'母环另一端外缘倒角',
};
export function chamferMax(g,key) {
  const R=g.diameter/2, bore=(g.bore??0)/2;
  const maleRim=R-bore;
  const paired = {
    maleChamfer:'maleBoreChamfer', maleRearChamfer:'maleBoreRearChamfer',
    femaleChamfer:'femaleOuterEntryChamfer',femaleRearChamfer:'femaleOuterChamfer',
    maleBoreChamfer:'maleChamfer',maleBoreRearChamfer:'maleRearChamfer',
    femaleOuterEntryChamfer:'femaleChamfer',femaleOuterChamfer:'femaleRearChamfer',
  }[key];
  const other=g[paired]??0;
  const rim = key.startsWith('maleBore') ? (bore>0?maleRim-Math.max(g.depth,other):0)
    : key.startsWith('male') ? maleRim-other
    : key.startsWith('femaleOuter') ? g.wall-Math.max(0,other-g.depth)
    : g.wall+g.depth-other;
  return Math.max(0,Math.floor((Math.min(10,.4*g.length,rim-.25)+1e-9)*100)/100);
}
export function chamferError(g) {
  for (const key of chamferKeys) {
    const c = g[key]===undefined ? 0 : g[key], max=chamferMax(g,key);
    if (!Number.isFinite(c) || c<0 || (c>0 && c<.01) || c>max+1e-9) return {
      error:max>=.01 ? `${chamferLabels[key]}需为 0，或在 0.01–${max.toFixed(2)} mm 之间。`
        : key.startsWith('maleBore')&&!g.bore ? '公件通孔口倒角需要先设置通孔。'
        : `${chamferLabels[key]}没有足够余量，需设为 0。`,
      keys:[key],
    };
  }
  return null;
}
export function leadRadius(g,r,z,female) {
  const R=g.diameter/2;
  const c=(female?g.femaleChamfer:g.maleChamfer)??0;
  const d=(female?g.femaleRearChamfer:g.maleRearChamfer)??0;
  const relief=Math.max(0,c-(female?g.length-z:z),d-(female?z:g.length-z));
  return relief===0?r:female?Math.max(r,R+g.clearance-g.depth+relief):Math.min(r,R-relief);
}
// Split at both cone shoulders and exact line intersections in axial section.
export function clipProfile(points,g,origin,female) {
  const low=(female?g.femaleRearChamfer:g.maleChamfer)??0;
  const high=(female?g.femaleChamfer:g.maleRearChamfer)??0;
  if(!low&&!high)return points;
  const R=g.diameter/2+(female?g.clearance-g.depth:0);
  const edges=[
    [origin,origin+low,z=>R+(female?1:-1)*(low-(z-origin))],
    [origin+g.length-high,origin+g.length,z=>R+(female?1:-1)*(high-(origin+g.length-z))],
  ].filter(([a,b])=>b>a);
  const result=[points[0]];
  for(let i=1;i<points.length;i++){
    const [a,r]=points[i-1],[b,s]=points[i];
    const radius=z=>r+(s-r)*(z-a)/(b-a);
    const zs=[];
    for(const [lo,hi,line] of edges){
      for(const z of [lo,hi])if(a<z&&z<b)zs.push(z);
      const p=Math.max(a,lo),q=Math.min(b,hi);
      if(q<=p)continue;
      const x=radius(p)-line(p),y=radius(q)-line(q);
      if(x*y<0)zs.push(p+(q-p)*x/(x-y));
    }
    zs.sort((a,b)=>a-b);
    for(const z of zs)result.push([z,radius(z)]);
    result.push(points[i]);
  }
  return result.map(([z,r])=>[z,leadRadius(g,r,z-origin,female)]);
}

export function rimRadius(radius,c,z,inside) {
  return radius+(inside?1:-1)*Math.max(0,(c??0)-z);
}

// A helical lead can expose separate pieces of the cone on a section plane.
// Merge adjacent cone segments without treating the neighboring tooth as a handle.
export function leadSections(points, radiusAt, lo, hi) {
  const segments=[];
  const on=([r,z])=>z>=lo-1e-7&&z<=hi+1e-7&&Math.abs(Math.abs(r)-radiusAt(z))<1e-7;
  for(let i=1;i<points.length;i++) {
    const a=points[i-1], b=points[i];
    if(!on(a)||!on(b)||b[1]-a[1]<1e-8) continue;
    if(segments.at(-1)?.[1]===a) segments.at(-1)[1]=b;
    else segments.push([a,b]);
  }
  return segments;
}
