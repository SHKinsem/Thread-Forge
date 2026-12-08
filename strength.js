// Static, concentric short-duration screening only. MPa = N/mm².
const presets = {
  PLA: { axial: 12, shear: 7, source: 'PLA 示例参数（非材料额定值）' },
  PETG: { axial: 10, shear: 6, source: 'PETG 示例参数（非材料额定值）' },
}
const positive = n => Math.max(0, n);
export function estimateStrength(geometry, print) {
  const {diameter:d, pitch:p, depth:h, clearance:c, wall:t, length:l, flankDeg:a, bore:holeDiameter=0}=geometry;
  const mat=presets[print.material] || presets.PLA;
  const Z=Number(print.axialStrength)>0?Number(print.axialStrength):mat.axial;
  const S=Number(print.shearStrength)>0?Number(print.shearStrength):mat.shear;
  const line=Number(print.lineWidth)||.45;
  const walls=Math.max(1,Math.floor(Number(print.wallCount)||3));
  const infill=Math.min(100,Math.max(0,Number(print.infill)||0));
  const layer=Number(print.layerHeight)||.2;
  const shell=line*walls;
  const root=d/2-h, contactR=root+c, gap=h-c, cavity=d/2+c, outer=cavity+t;
  const m=Math.tan(a*Math.PI/180);
  const crest=.2*p;
  // Shear planes on the mating tooth-tip cylinders, with tooth width from the axial profile.
  const bm=crest+2*gap*m;
  const bf=p-crest-2*c*m;
  // Dedicated geometry provides an end relief of at most one pitch combined in v0.
  const count=Math.floor(positive(l-p)/p+1e-9);
  const validHole=Number.isFinite(holeDiameter) && holeDiameter>=0 && holeDiameter<2*root;
  const useful=validHole && [d,p,h,t,l,line,shell].every(x=>Number.isFinite(x)&&x>0) && root>0 && gap>0 && c>=0 && count>=1 && p-crest-2*h*m>0;
  const warnings=['PLA/PETG 默认值只是演示假设，不是品牌或打印件额定值。填充率记录在参数中，保守壳层估算不把填充计为承力材料。','未校核牙根弯曲、薄环劈裂、蠕变、冲击或装配偏载；不能作为额定载荷。'];
  if (validHole && holeDiameter>0)
    warnings.push('公件按牙底外侧的有效墙线估算，扣除通孔侵占的面积；不额外计入孔边墙线。');
  if (!validHole) warnings.push('公件通孔直径须为 0（实心）或小于公牙小径的正数。');
  if (validHole && holeDiameter>0 && root-holeDiameter/2<2*shell)
    warnings.push('公件牙底到通孔的单边壁厚不足以容纳内外两组设定墙线；请核对切片中的实际墙线。');
  if(t<2*shell)warnings.push('母环最薄处不足以容纳内外两组设定墙线；应在切片预览核对有效墙线。');
  if(h<2*layer||crest<2*layer)warnings.push('牙高或牙顶轴向宽度不足两层，切片可能明显改变实际牙型。');
  if(!useful) {
    warnings.unshift('没有足够的完整承力牙，或几何不满足非重叠要求；不提供拉脱数值。');
    return {scenarios:[],warnings,governing:'无有效估算',force:null,count,material:mat,settings:{line,walls,infill,layer,shell},constants:{axial:Z,shear:S}};
  }
  const section=(r0,r1)=>Math.PI*(r1*r1-r0*r0);
  // Keep the original conservative outer-shell-only assumption. Remove the void
  // from that credited annulus; do not increase strength by assuming new inner walls.
  const maleArea=section(Math.max(positive(root-shell),holeDiameter/2),root);
  const femaleArea=t<=2*shell?section(cavity,outer):
    section(cavity,cavity+shell)+section(outer-shell,outer);
  const candidates=[
    ['公牙剥离',2*Math.PI*contactR*bm*S],
    ['母牙剥离',2*Math.PI*(d/2)*bf*S],
    ['公件根部拉断',maleArea*Z],
    ['母环净截面拉断',femaleArea*Z],
  ];
  // Use one fully loaded thread as a scenario, not as a proven lower bound.
  const scenarios=candidates.map(([name,force])=>({name,force}));
  const critical=scenarios.reduce((a,b)=>a.force<=b.force?a:b);
  return {scenarios,warnings,governing:critical.name,force:critical.force,count,material:mat,settings:{line,walls,infill,layer,shell},constants:{axial:Z,shear:S}};
}
