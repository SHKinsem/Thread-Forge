export const dimensions = {
  maleMajor:{name:'螺纹基准直径',unit:'mm',hint:'以公牙大径为基准。公母牙联动，大小径差 Δ、壁厚、间隙、通孔保持不变。'},
  maleMinor:{name:'牙根径',unit:'mm',hint:'由基准直径减去 Δ 得出。'},
  bore:{name:'公件通孔',unit:'mm',hint:'沿公件中心贯通，填 0 保留实心。'},
  maleChamfer:{name:'公件入口倒角',unit:'mm',hint:'45° 等边倒角，设为 0 取消。'},
  femaleChamfer:{name:'母环入口倒角',unit:'mm',hint:'45° 等边倒角，设为 0 取消。'},
  maleBoreChamfer:{name:'公件通孔口倒角',unit:'mm',hint:'45° 等边倒角，作用于旋入端通孔口，仅在通孔存在时可用。'},
  femaleOuterChamfer:{name:'母环外缘倒角',unit:'mm',hint:'45° 等边倒角，作用于母环的反入口端外缘。'},
  femaleOuter:{name:'母环外径',unit:'mm',hint:'只改母环最薄壁厚，不改牙面配合。'},
  femaleInner:{name:'母牙最小孔径',unit:'mm',hint:'保持母环外径；单边间隙和壁厚随之调整。'},
  pitch:{name:'螺距',unit:'mm',hint:'单头螺纹每转一圈的轴向行程。'},
  depth:{name:'牙高',unit:'mm',hint:'从公牙牙根到牙顶的径向距离。'},
  flankDeg:{name:'牙侧角',unit:'°',hint:'剖面牙侧与打印平台平面的夹角。'},
  length:{name:'螺纹段高度',unit:'mm',hint:'以底面为基准；首版公件和母环共用轴向高度。'},
  clearance:{name:'单边径向间隙',unit:'mm',hint:'公母件同相位下的单边径向距离。'},
}
const snap=n=>Math.round(n*1e7)/1e7;
export function dimValue(g,key){
  switch(key){
    case 'maleMajor':return g.diameter;
    case 'maleMinor':return g.diameter-2*g.depth;
    case 'femaleOuter':return g.diameter+2*(g.clearance+g.wall);
    case 'femaleInner':return g.diameter-2*g.depth+2*g.clearance;
    default:return g[key];
  }
}
// For a fixed envelope, the radial wall is the dependent dimension.
export function fitLockedOuter(g, outer, minWall, maxWall) {
  if (outer === null) return g;
  const wall = (outer - g.diameter) / 2 - g.clearance;
  if (wall < minWall - 1e-9 || wall > maxWall + 1e-9) return null;
  return {...g,wall:Math.min(maxWall, Math.max(minWall,wall))};
}
export function lockedDiameterRange(g, outer, minWall, maxWall) {
  return [outer - 2 * (g.clearance + maxWall), outer - 2 * (g.clearance + minWall)];
}
export function editDimension(g,key,value){
  if(!dimensions[key]||!Number.isFinite(value)||value<0)return null;
  switch(key){
    case 'maleMajor':return {...g,diameter:value};
    case 'bore':return value===0?{...g,bore:0,maleBoreChamfer:0}:{...g,bore:value};
    case 'maleMinor':return {...g,diameter:snap(value+2*g.depth)};
    case 'femaleOuter':return {...g,wall:snap((value-g.diameter)/2-g.clearance)};
    case 'femaleInner':{
      const clearance=snap((value-dimValue(g,'maleMinor'))/2);
      return {...g,clearance,wall:snap(g.wall+g.clearance-clearance)};
    }
    default:return {...g,[key]:value};
  }
}
