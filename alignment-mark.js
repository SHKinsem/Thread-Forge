// +X on both +Z rims is the zero-travel assembly index. Open parts have a
// shallow edge notch; a solid male keeps a blind dot to leave the teeth intact.
export function alignmentMarkMax(g) {
  const root=g.diameter/2-g.depth, bore=(g.bore??0)/2;
  const lip=g.wall-Math.max(0,(g.femaleChamfer??0)-g.depth);
  const male=bore>=.6 ? Math.min(2*(root-bore-.25),2*bore) : root-bore-.5;
  return Math.max(0,Math.floor((Math.min(4,male,2*(lip-.25))+1e-9)*10)/10);
}
export function alignmentMarks(g) {
  const max=alignmentMarkMax(g);
  const diameter=g.alignmentMarkDiameter??Math.min(1.4,max);
  if(!Number.isFinite(diameter)||diameter<.8||diameter>max+1e-9) return null;
  const bore=(g.bore??0)/2, outer=g.diameter/2+g.clearance+g.wall;
  return {diameter,depth:.4,male:bore>=.6?bore:g.diameter/2-g.depth-.25-diameter/2,
    maleEdge:bore>=.6,female:outer};
}
export function markError(g) {
  if(g.alignmentMark!==undefined && typeof g.alignmentMark!=='boolean') return '对位点开关无效。';
  if(!g.alignmentMark || alignmentMarks(g))return null;
  const max=alignmentMarkMax(g);
  return max<.8 ? '端面太窄，无法保留对位缺口。请增大壁厚、减小倒角或关闭对位点。'
    : `对位点直径需在 0.8–${max.toFixed(1)} mm 之间；留空采用默认尺寸。`;
}
// Intersection of the notch tool disk with the circular rim disk; its center
// is a distance R from the axis. The male bore uses the complementary area.
export function markPocketArea(marks,piece) {
  const r=marks.diameter/2, full=Math.PI*r*r;
  if(piece==='male'&&!marks.maleEdge)return full;
  const R=marks[piece];
  const inside=R*R*2*Math.asin(r/(2*R))+r*r*Math.acos(r/(2*R))-r*Math.sqrt(R*R-r*r/4);
  return piece==='male'?full-inside:inside;
}
