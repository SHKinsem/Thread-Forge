// +X on both +Z rims is the zero-travel assembly index. Open parts have a
// shallow edge notch; a solid male keeps a blind dot to leave the teeth intact.
export function alignmentMarkMax(g) {
  const root=Math.min(g.diameter/2-g.depth,g.diameter/2-(g.maleRearChamfer??0)), bore=(g.bore??0)/2;
  const lip=g.wall-Math.max(0,(g.femaleChamfer??0)-g.depth);
  const male=bore>=.6 ? Math.min(2*(root-bore-.25),2*bore) : root-bore-.5;
  return Math.max(0,Math.floor((Math.min(4,male,2*(lip-.25))+1e-9)*10)/10);
}
export function alignmentMarks(g) {
  const max=alignmentMarkMax(g);
  const diameter=g.alignmentMarkDiameter??Math.min(1.4,max);
  if(!Number.isFinite(diameter)||diameter<.8||diameter>max+1e-9) return null;
  const bore=(g.bore??0)/2, outer=g.diameter/2+g.clearance+g.wall;
  if (diameter/2 <= Math.max(g.femaleOuterEntryChamfer??0,bore>=.6?g.maleBoreRearChamfer??0:0)+.04) return null;
  const root=Math.min(g.diameter/2-g.depth,g.diameter/2-(g.maleRearChamfer??0));
  return {diameter,depth:.4,male:bore>=.6?bore:root-.25-diameter/2,
    maleEdge:bore>=.6,female:outer};
}
export function markError(g) {
  if(g.alignmentMark!==undefined && typeof g.alignmentMark!=='boolean') return '对位点开关无效。';
  if(!g.alignmentMark || alignmentMarks(g))return null;
  const max=alignmentMarkMax(g);
  const diameter=g.alignmentMarkDiameter??Math.min(1.4,max);
  if(Number.isFinite(diameter)&&diameter>=.8&&diameter<=max)
    return '倒角遮住了对位缺口。请调大对位点、减小同一圈边上的倒角，或关闭对位点。';
  return max<.8 ? '端面太窄，无法保留对位缺口。请增大壁厚、减小倒角或关闭对位点。'
    : `对位点直径需在 0.8–${max.toFixed(1)} mm 之间；留空采用默认尺寸。`;
}
// Intersection of the notch tool disk with the circular rim disk; its center
// is a distance R from the axis. The male bore uses the complementary area.
export function markPocketArea(marks,piece,rimRadius=marks[piece]) {
  const r=marks.diameter/2, full=Math.PI*r*r;
  if(piece==='male'&&!marks.maleEdge)return full;
  const d=marks[piece], R=rimRadius;
  let inside;
  if(R>=d+r)inside=full;
  else if(d>=R+r)inside=0;
  else {
    const ca=(d*d+R*R-r*r)/(2*d*R), cb=(d*d+r*r-R*R)/(2*d*r);
    inside=R*R*Math.acos(ca)+r*r*Math.acos(cb)-d*R*Math.sqrt(Math.max(0,1-ca*ca));
  }
  return piece==='male'?full-inside:inside;
}
export function markPocketVolume(marks,g,piece) {
  const female=piece==='female';
  const c=female?g.femaleOuterEntryChamfer:g.maleBoreRearChamfer;
  if(!c||(!female&&!marks.maleEdge))return markPocketArea(marks,piece)*marks.depth;
  const sign=female?-1:1;
  const t=Math.min(c,marks.depth), n=64;
  let sum=0;
  for(let i=0;i<=n;i++){
    const R=marks[piece]+sign*(c-i*t/n);
    sum+=markPocketArea(marks,piece,R)*(i===0||i===n?1:i%2?4:2);
  }
  return sum*t/(3*n)+markPocketArea(marks,piece)*(marks.depth-t);
}
