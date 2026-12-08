// Both marks are cut in the +Z end face on the +X radial direction in the
// zero-travel assembly. Radial bands exclude the helical contour and any lead-in.
export function alignmentMarks(g) {
  const edge=.25, depth=.4;
  const R=g.diameter/2, root=R-g.depth;
  const maleBand=root-(g.bore??0)/2;
  const femaleTrim=Math.max(0,(g.femaleChamfer??0)-g.depth);
  const cavity=R+g.clearance+femaleTrim;
  const femaleBand=g.wall-femaleTrim;
  const diameter=Math.floor((Math.min(1.4,maleBand-2*edge,femaleBand-2*edge)+1e-9)*10)/10;
  if(!Number.isFinite(diameter)||diameter<.9) return null;
  return {diameter,depth,male:root-edge-diameter/2,female:cavity+edge+diameter/2};
}
export function markError(g) {
  if(g.alignmentMark!==undefined && typeof g.alignmentMark!=='boolean') return '对位点开关无效。';
  return g.alignmentMark&&!alignmentMarks(g) ? '端面太窄，无法保留可打印的对位点。请增大有效壁厚、减小倒角或关闭对位点。' : null;
}
