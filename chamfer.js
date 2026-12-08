// C is both the axial and radial setback (45°). The male lead is at z=0,
// measured from the major radius; the female lead is at z=L, from the minor radius.
export const chamferKeys = ['maleChamfer','femaleChamfer'];
export const chamferLabels = {maleChamfer:'公件入口倒角',femaleChamfer:'母环入口倒角'};
export function chamferMax(g,key) {
  const rim = key==='maleChamfer' ? (g.diameter-(g.bore??0))/2 : g.wall+g.depth;
  return Math.max(0,Math.floor((Math.min(10,.4*g.length,rim-.25)+1e-9)*100)/100);
}
export function chamferError(g) {
  for (const key of chamferKeys) {
    const c = g[key]===undefined ? 0 : g[key], max=chamferMax(g,key);
    if (!Number.isFinite(c) || c<0 || (c>0 && c<.01) || c>max+1e-9) return {error:`${chamferLabels[key]}需为 0，或在 0.01–${max.toFixed(2)} mm 之间。`,keys:[key]};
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
