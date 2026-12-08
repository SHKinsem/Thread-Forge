import {
  assembleWire, cast, draw, genericSweep, getOC, makeBSplineApproximation,
  makeCylinder, makeHelix, makeLine, makeThreePointArc, measureVolume, setOC,
} from 'replicad';
import { alignmentMarks, markError, markPocketVolume } from './alignment-mark.js';
import { chamferError } from './chamfer.js';
import openCascade from 'replicad-opencascadejs/src/replicad_single.js';

const TAU = 2 * Math.PI;
const AUX_RADIUS = 1;
const MAX_TURNS = 16;
let kernel;

function loadKernel() {
  return kernel ||= import('replicad-opencascadejs/src/replicad_single.wasm?url')
    .then(({default: url}) => openCascade({locateFile: () => url}))
    .then(setOC)
    .catch(error => {
      kernel = undefined;
      throw new Error('CAD 核心加载失败。请刷新页面后重试。', {cause:error});
    });
}

export function deriveCad(p) {
  const {diameter, pitch, depth, clearance, wall, length, flankDeg = 45, bore = 0} = p;
  if (![diameter,pitch,depth,clearance,wall,length,flankDeg].every(Number.isFinite)
    || diameter <= 2*depth || pitch <= 0 || depth <= 0 || clearance < 0
    || clearance >= depth || wall <= 0 || length <= 0 || flankDeg <= 0 || flankDeg >= 90) {
    throw new RangeError('参数不能形成可啮合的公母螺纹。');
  }
  if (!Number.isFinite(bore) || bore < 0 || bore >= diameter-2*depth) {
    throw new RangeError('公件通孔直径须为 0（实心）或小于公牙小径的正数。');
  }
  const leadError=chamferError({...p,bore});
  if(leadError) throw new RangeError(leadError.error);
  const dotError=markError({...p,bore});
  if(dotError) throw new RangeError(dotError);
  const crest = .2*pitch;
  const run = depth*Math.tan(flankDeg*Math.PI/180);
  const land = pitch-crest-2*run;
  if (land < .02) {
    throw new RangeError('牙底平段至少需 0.02 mm；请增大螺距、降低牙高或减小牙侧角。');
  }
  if (length/pitch > MAX_TURNS+1e-9) {
    throw new RangeError('单件最多导出 16 圈；请缩短螺纹段或增大螺距。');
  }
  return {...p, bore, R:diameter/2, crest, run, land, outer:diameter/2+clearance+wall};
}

function makeSection(g, offset, z) {
  const {R, pitch:P, depth, run, crest} = g;
  const r1 = R+offset;
  const r0 = r1-depth;
  const half = crest/2;
  // The exact polar profile is piecewise constant-radius arcs and Archimedean spiral flanks.
  const pt = (u,r) => {
    const angle = TAU*(u+z)/P;
    return [r*Math.cos(angle),r*Math.sin(angle),z];
  };
  const arc = (a,b,r) => makeThreePointArc(pt(a,r),pt((a+b)/2,r),pt(b,r));
  const flank = (a,b,rA,rB) => {
    const n = Math.max(6,Math.ceil((b-a)/P*72));
    const points = Array.from({length:n+1}, (_,i) => {
      const t=i/n;
      return pt(a+(b-a)*t,rA+(rB-rA)*t);
    });
    return makeBSplineApproximation(points,{tolerance:1e-7,degMin:3,degMax:8});
  };
  const edges = [
    arc(-half,half,r1), flank(half,half+run,r1,r0),
    arc(half+run,P-half-run,r0), flank(P-half-run,P-half,r0,r1),
  ];
  try { return assembleWire(edges); }
  finally { edges.forEach(e => e.delete()); }
}

function sweep(g, radiusDelta, z0, length) {
  // The straight axial spine advances z. Its right-handed auxiliary helix
  // rotates each horizontal section by +2π per pitch, preserving exact phase.
  const wire = makeSection(g,radiusDelta,z0);
  const edge = makeLine([0,0,z0],[0,0,z0+length]);
  const spine = assembleWire([edge]);
  const auxiliarySpine = makeHelix(g.pitch,length,AUX_RADIUS,[0,0,z0]);
  try { return genericSweep(wire,spine,{auxiliarySpine}); }
  finally {
    for (const handle of [wire,edge,spine,auxiliarySpine]) handle.delete();
  }
}

function oneValidSolid(shape) {
  const oc = getOC();
  const e = oc.TopAbs_ShapeEnum;
  const explorer = new oc.TopExp_Explorer_2(shape.wrapped,e.TopAbs_SOLID,e.TopAbs_SHAPE);
  try {
    if (!explorer.More()) throw new Error('CAD 核心未生成封闭实体。');
    const wrapped = explorer.Current();
    let result;
    try { result = cast(wrapped); }
    finally { wrapped.delete(); }
    explorer.Next();
    const check = new oc.BRepCheck_Analyzer(result.wrapped,true,false);
    try {
      if (explorer.More() || !check.IsValid_2()) {
        result.delete();
        throw new Error('CAD 核心未生成单个有效实体。请调整牙型参数。');
      }
      return result;
    } finally { check.delete(); }
  } finally { explorer.delete(); }
}

export function profileArea(g, offset) {
  const R = g.R+offset;
  const r = R-g.depth;
  // Mean of r² along a linear flank: (R²+Rr+r²)/3.
  return Math.PI/g.pitch*(g.crest*R*R+g.land*r*r+2*g.run*(R*R+R*r+r*r)/3);
}

// Use one boolean build and a micron-scale tolerance for nearly tangent helical faces.
function chamferCut(solid,tool) {
  const oc=getOC(), cut=new oc.BRepAlgoAPI_Cut_1(), args=new oc.TopTools_ListOfShape_1(), tools=new oc.TopTools_ListOfShape_1(), progress=new oc.Message_ProgressRange_1();
  let shape;
  try{
    args.Append_1(solid.wrapped); tools.Append_1(tool.wrapped);
    cut.SetArguments(args);cut.SetTools(tools);
    cut.SetFuzzyValue(0.000005);
    cut.Build(progress);
    if(!cut.IsDone())throw new Error('倒角布尔运算失败，未导出。');
    shape=cut.Shape();
    return cast(shape);
  }finally{shape?.delete();progress.delete();tools.delete();args.delete();cut.delete();}
}
function detailedVolume(solid) {
  const oc=getOC(), props=new oc.GProp_GProps_1();
  try {
    oc.BRepGProp.VolumeProperties_2(solid.wrapped,props,1e-7,true,false);
    return props.Mass();
  } finally {props.delete();}
}

function trimLead(solid,g,female,c,opposite=false) {
  const eps=.02, lip=g.R+g.clearance-g.depth;
  const points=female
    ? [[0,g.length-c-eps],[lip-eps,g.length-c-eps],[lip+c+eps,g.length+eps],[0,g.length+eps]]
    : [[g.R-c-eps,-eps],[g.R+eps,c+eps],[g.R+1,c+eps],[g.R+1,-eps]];
  if(opposite)for(const p of points)p[1]=g.length-p[1];
  const pen=draw(points[0]);
  points.slice(1).forEach(p=>pen.lineTo(p));
  const sketch=pen.close().sketchOnPlane('XZ');
  let cutter, result, out;
  try {
    cutter=sketch.revolve([0,0,1]);
    result=chamferCut(solid,cutter);
    out=oneValidSolid(result);
    const remove=measureVolume(solid)-measureVolume(out);
    const limit=Math.PI*(female?g.outer**2:g.R**2)*(c+eps);
    if(!Number.isFinite(remove)||remove<=1e-8||remove>limit) {
      out.delete();throw new Error('未能生成有效入口倒角。');
    }
    return out;
  } finally { cutter?.delete();result?.delete(); }
}

function trimCircularRim(solid,r,c,inside,top=null) {
  const e=Math.min(.02,r/4);
  const points=inside
    ? [[0,-e],[r+c+e,-e],[r-e,c+e],[0,c+e]]
    : [[r-c-e,-e],[r+e,c+e],[r+1,c+e],[r+1,-e]];
  if(top!==null)for(const p of points)p[1]=top-p[1];
  const pen=draw(points[0]);
  points.slice(1).forEach(p=>pen.lineTo(p));
  let cutter, result;
  try {
    cutter=pen.close().sketchOnPlane('XZ').revolve([0,0,1]);
    result=chamferCut(solid,cutter);
    const out=oneValidSolid(result);
    const expected=Math.PI*c*c*(r+(inside?1:-1)*c/3);
    const actual=measureVolume(solid)-measureVolume(out);
    if(!Number.isFinite(actual)||actual<=1e-9||Math.abs(actual-expected)>Math.max(.001,expected*.008)){
      out.delete();throw new Error('端面倒角未形成预期的完整圆锥面，已停止导出。');
    }
    return out;
  } finally {cutter?.delete();result?.delete();}
}

function cutAlignmentMark(solid,g,piece) {
  const marks=alignmentMarks(g);
  const eps=.03, r=marks.diameter/2;
  const cutter=makeCylinder(r,marks.depth+eps,[marks[piece],0,g.length-marks.depth]);
  let cut;
  try {
    cut=chamferCut(solid,cutter);
    const out=oneValidSolid(cut);
    const expected=markPocketVolume(marks,g,piece);
    const rim=piece==='male'?(marks.maleEdge&&g.maleBoreRearChamfer):g.femaleOuterEntryChamfer;
    const volume=rim?detailedVolume:measureVolume;
    const removed=volume(solid)-volume(out);
    const faces=out.faces;
    const hasFloor=faces.some(face=>face.geomType==='PLANE'
      &&Math.abs(face.center.z-(g.length-marks.depth))<1e-5);
    faces.forEach(face=>face.delete());
    // Integrating a sub-mm notch across cylinder/cone intersections has
    // more numerical error than a cylindrical notch, especially on thin rings.
    if (!hasFloor || !Number.isFinite(removed) || removed<=0 ||
        Math.abs(removed-expected)>Math.max(rim?.008:.002,expected*(rim?.065:.015))) {
      out.delete();throw new Error('未能生成完整对位凹点，未导出。');
    }
    return out;
  } finally {cutter.delete();cut?.delete();}
}

export function buildSolid(g, part) {
  if (part !== 'male' && part !== 'female') throw new Error('请选择公件或母件。');
  const female = part === 'female';
  let result, stock, bore;
  try {
    if (female) {
      // Extend the constant-phase bore slightly past each face to avoid
      // coincident sweep cap / annulus cap during subtraction.
      const overcut = g.pitch/13;
      stock = makeCylinder(g.outer,g.length);
      bore = sweep(g,g.clearance,-overcut,g.length+2*overcut);
      result = stock.cut(bore);
    } else if (g.bore > 0) {
      // Subtract a real coaxial cylinder extended beyond both sweep caps.
      const overcut = g.pitch/13;
      stock = sweep(g,0,0,g.length);
      bore = makeCylinder(g.bore/2,g.length+2*overcut,[0,0,-overcut]);
      result = stock.cut(bore);
    } else {
      result = sweep(g,0,0,g.length);
    }
    const solid = oneValidSolid(result);
    if (!female && g.bore > 0) {
      // Volume alone cannot reveal a missing hole smaller than its tolerance.
      const faces = solid.faces;
      try {
        if (!faces.some(f => f.geomType === 'CYLINDRE')) {
          solid.delete();
          throw new Error('通孔低于建模内核的有效精度；请增大通孔直径。');
        }
      } finally { faces.forEach(f => f.delete()); }
    }
    const actual = measureVolume(solid);
    const nominal = g.length*(female ? Math.PI*g.outer**2-profileArea(g,g.clearance)
      : profileArea(g,0)-Math.PI*((g.bore ?? 0)/2)**2);
    const removed = g.length*(female ? profileArea(g,g.clearance)
      : Math.PI*g.R**2-profileArea(g,0));
    // Reject a silent kernel fallback to untouched stock, or a malformed sweep.
    const tolerance = Math.min(removed*.01,Math.max(.02,nominal*2e-4));
    if (!Number.isFinite(actual) || actual <= 0 || Math.abs(actual-nominal)>tolerance) {
      solid.delete();
      throw new Error('生成模型的体积与理论牙型不符，已停止导出。请调整牙型参数。');
    }
    const lead=female?g.femaleChamfer:g.maleChamfer;
    const rear=female?g.femaleRearChamfer:g.maleRearChamfer;
    const rim=female?g.femaleOuterChamfer:g.maleBoreChamfer;
    const top=female?g.femaleOuterEntryChamfer:g.maleBoreRearChamfer;
    let finished=solid;
    const apply=cut=>{
      const previous=finished;
      finished=cut(previous);
      previous.delete();
    };
    try {
      if(lead)apply(s=>trimLead(s,g,female,lead));
      if(rear)apply(s=>trimLead(s,g,female,rear,true));
      if(rim)apply(s=>trimCircularRim(s,female?g.outer:g.bore/2,rim,!female));
      if(top)apply(s=>trimCircularRim(s,female?g.outer:g.bore/2,top,!female,g.length));
      if(!g.alignmentMark) return finished;
      const marked=cutAlignmentMark(finished,g,part);
      finished.delete();
      return marked;
    } catch(error) { finished.delete();throw error; }
  } finally {
    for (const handle of [result,stock,bore]) handle?.delete();
  }
}

function checkFile(file, format) {
  if (!(file instanceof Blob) || file.size < (format === 'stp' ? 2048 : 84)) {
    throw new Error('CAD 核心未生成可下载的模型。');
  }
}

export function exportCad(params, format, part) {
  if (format !== 'stp' && format !== 'stl') throw new Error('不支持的导出格式。');
  if (!['male','female','both'].includes(part)) throw new Error('请选择导出零件。');
  const g = deriveCad(params);
  const stem = 'ThreadLab';
  const descriptor = `D${g.diameter}-P${g.pitch}-L${g.length}`;
  return (part === 'both' ? ['male','female'] : [part]).map(piece => {
    const solid = buildSolid(g,piece);
    try {
      const label = piece === 'male' ? 'Male' : 'Female';
      const blob = format === 'stp' ? solid.blobSTEP()
        : solid.blobSTL({binary:true,tolerance:.025,angularTolerance:.18});
      checkFile(blob,format);
      const holeLabel = piece === 'male' && g.bore > 0 ? `-B${g.bore}` : '';
      const lead=piece==='male'?g.maleChamfer:g.femaleChamfer;
      const leadLabel=lead?`-C${lead}`:'';
      const rim=piece==='male'?g.maleBoreChamfer:g.femaleOuterChamfer;
      const rimLabel=rim?`-${piece==='male'?'BoreC':'RimC'}${rim}`:'';
      const rear=piece==='male'?g.maleRearChamfer:g.femaleRearChamfer;
      const top=piece==='male'?g.maleBoreRearChamfer:g.femaleOuterEntryChamfer;
      const otherLabel=(rear?`-RearC${rear}`:'')+(top?`-TopRimC${top}`:'');
      return {name:`${stem}-${label}-${descriptor}${holeLabel}${leadLabel}${rimLabel}${otherLabel}${g.alignmentMark?'-Mark'+alignmentMarks(g).diameter:''}.${format}`,blob};
    } finally { solid.delete(); }
  });
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({data}) => {
    const {id, params, format, part} = data;
    try {
      await loadKernel();
      self.postMessage({id,files:exportCad(params,format,part)});
    } catch (error) {
      const message = typeof error?.message === 'string' && error.message
        ? (/^[\x00-\x7F]+$/.test(error.message)
          ? 'CAD 核心无法为这组参数生成实体。试试缩短螺纹段，或放宽牙型尺寸。'
          : error.message)
        : 'CAD 核心无法为这组参数生成实体。试试缩短螺纹段，或放宽牙型尺寸。';
      self.postMessage({id,error:message});
    }
  };
}
