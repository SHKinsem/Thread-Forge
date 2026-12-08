// C is both the axial and radial setback (45°). The male lead is at z=0,
// measured from the major radius; the female lead is at z=L, from the minor radius.
export const chamferKeys = ['maleChamfer','femaleChamfer','maleBoreChamfer','femaleOuterChamfer'];
export const chamferLabels = {maleChamfer:'公件入口倒角',femaleChamfer:'母环入口倒角',maleBoreChamfer:'公件通孔口倒角',femaleOuterChamfer:'母环外缘倒角'};
export function chamferMax(g,key) {
  const R=g.diameter/2, bore=(g.bore??0)/2;
  const maleRim=R-bore;
  const boreCut=g.maleBoreChamfer??0;
  const maleLead=g.maleChamfer??0;
  const rim = {
    maleChamfer:maleRim-boreCut,
    femaleChamfer:g.wall+g.depth,
    maleBoreChamfer:bore>0 ? maleRim-Math.max(g.depth,maleLead) : 0,
    femaleOuterChamfer:g.wall,
  }[key]??0;
  return Math.max(0,Math.floor((Math.min(10,.4*g.length,rim-.25)+1e-9)*100)/100);
}
export function chamferError(g) {
  for (const key of chamferKeys) {
    const c = g[key]===undefined ? 0 : g[key], max=chamferMax(g,key);
    if (!Number.isFinite(c) || c<0 || (c>0 && c<.01) || c>max+1e-9) return {
      error:max>=.01 ? `${chamferLabels[key]}需为 0，或在 0.01–${max.toFixed(2)} mm 之间。`
        : key==='maleBoreChamfer'&&!g.bore ? '公件通孔口倒角需要先设置通孔。'
        : `${chamferLabels[key]}没有足够余量，需设为 0。`,
      keys:[key],
    };
  }
  return null;
}
export function leadRadius(g,r,z,female) {
  const c = (female ? g.femaleChamfer : g.maleChamfer) ?? 0;
  if (c===0) return r;
  const R=g.diameter/2;
  return female ? Math.max(r,R+g.clearance-g.depth+c-(g.length-z))
    : Math.min(r,R-c+z);
}
// Break each linear tooth segment exactly where it crosses the cone in axial section.
export function clipProfile(points,g,origin,female) {
  const c=(female ? g.femaleChamfer : g.maleChamfer) ?? 0;
  if (!c) return points;
  const edge = z=>female ? g.diameter/2+g.clearance-g.depth+c-g.length+z : g.diameter/2-c+z-origin;
  const result=[];
  let last;
  for (const [z,r] of points) {
    const delta=r-edge(z);
    if(last && delta*last.delta<0) {
      const f=last.delta/(last.delta-delta);
      const cross=last.z+(z-last.z)*f;
      result.push([cross,edge(cross)]);
    }
    result.push([z,leadRadius(g,r,z-origin,female)]);
    last={z,delta};
  }
  return result;
}

// Ring and bore at the z=0 face; the orientation leaves the alignment marks
// on the opposite (z=L) face independent of these chamfers.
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
