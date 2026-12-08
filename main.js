import { normalizeConfig, importConfig, exportConfig, readStore, writeStore } from './presets.js';
import { chamferKeys,chamferLabels,chamferMax,chamferError,chamferDragDirection,chamferDragProjection,clipProfile,rimRadius,leadSections } from './chamfer.js';
import { alignmentMarks, alignmentMarkMax, markError } from './alignment-mark.js';
import { estimateStrength } from './strength.js';
import { dimensions, dimValue, editDimension, fitLockedOuter, lockedDiameterRange } from './direct-dim.js';
import { renderToothDetail } from './tooth-detail.js';
import { installSvgCamera } from './svg-camera.js';
import { installSectionGrid } from './section-grid.js';
import { installSectionCorners } from './section-corners.js';

const $ = id => document.getElementById(id);
const num = (n, digits = 2) => Number(n).toFixed(digits);
const mm = n => num(n) + ' <small>mm</small>';
const geometryDefaults = Object.freeze({diameter:30,pitch:4,depth:1,bore:0,wall:2.8,length:12,flankDeg:50,clearance:.20,...Object.fromEntries(chamferKeys.map(key=>[key,0]))});
const printDefaults = Object.freeze({material:'PLA',nozzle:.4,lineWidth:.45,layerHeight:.2,wallCount:3,infill:20});
const geoFields = [
  ['diameter','螺纹基准直径','mm',6,150,.1,'以公牙大径为基准，内外牙联动整体移径，Δ 与单边间隙不变'],
  ['pitch','螺距','mm',.8,18,.1,'单头螺纹的螺距即每圈轴向行程'],
  ['depth','大小径差 Δ','mm',.15,10,.05,'Δ = 公牙大径 − 公牙小径 = 2 × 单边牙高；调整基准径时锁定'],
  ['flankDeg','牙侧角','°',15,65,1,'轴向剖面中，牙侧与打印平台平面的夹角，立轴打印'],
];
const fitFields = [
  ['bore','公件通孔','mm',0,149,.1,'沿中心贯穿公件；0 表示实心'],
  ['wall','母环最薄壁厚','mm',.5,20,.1,'母牙牙槽最外缘至母环外壁的径向厚度'],
  ['length','螺纹段长度','mm',2,100,.1,'公件和母环取相同轴向长度'],
  ['clearance','单边径向间隙','mm',0,2,.01,'公母件同相位下的径向间距，非牙侧法向间距'],
];
const chamferFields = chamferKeys.map(key=>[key,chamferLabels[key],'mm',0,10,.01,'45° 等边倒角']);
const geometryFields = [...geoFields,...fitFields,...chamferFields];
const printFields = [
  ['nozzle','喷嘴直径','mm',.15,1.5,.01,'用于检查线宽、层高是否匹配，不直接计入拉脱估算'],
  ['lineWidth','挤出线宽','mm',.15,1.8,.01,'切片器为轮廓采用的名义挤出线宽'],
  ['layerHeight','层高','mm',.04,1.2,.01,'每一打印层的轴向高度'],
  ['wallCount','墙线数','道',1,15,1,'切片器设定的每组周边墙线数'],
  ['infill','填充率','%',0,100,1,'壳层初筛不把填充计为承力材料'],
];
const [, , , minWall, maxWall] = fitFields.find(f=>f[0]==='wall');
let lockedOuter = null;
let geometry = {...geometryDefaults};
let geometryValid = true;
let progress = 0;
let raf = 0;
let target = 1;
let busy = false;
let currentView = 'section';
let scene = null;
let sceneLoading = false;
let sceneError = '';
let activeDimension = '';
let dimensionDrag = null;
let profileScale = 1;

function mountFields(id, fields, defaults) {
  $(id).innerHTML = fields.map(([key,label,unit,min,max,step,tip]) => {
    const factor = key==='depth' ? 2 : 1;
    const shown = key === 'clearance' ? num(defaults[key]) : Number.isFinite(defaults[key]) ? defaults[key]*factor : defaults[key];
    return `<label class="field" for="${key}" title="${tip}"><span>${label}</span><span class="number-box"><input id="${key}" type="number" inputmode="${step === 1 ? 'numeric' : 'decimal'}" value="${shown}" data-measure-factor="${factor}" min="${min*factor}" max="${max*factor}" step="${step*factor}" aria-describedby="${key}-unit"><span id="${key}-unit">${unit}</span></span></label>`;
  }).join('');
}
mountFields('geometry-fields',geoFields,geometryDefaults);
mountFields('fit-fields',fitFields,geometryDefaults);
mountFields('chamfer-fields',chamferFields,geometryDefaults);
mountFields('print-fields',printFields,printDefaults);
const overrides = [
  ['axialStrength','层间拉伸强度','MPa',.1,120,.1,'可选；用实测且同向的打印件参数覆盖示例值'],
  ['shearStrength','有效剪切强度','MPa',.1,120,.1,'可选；用适用于本工况的打印件实测值覆盖示例值'],
];
mountFields('strength-inputs',overrides,{axialStrength:'',shearStrength:''});
$('strength-inputs').append($('infill').closest('label'));

function readFields(fields) {
  const values = {};
  for (const [k,label,,min,max,step] of fields) {
    const field = $(k);
    const factor=Number(field.dataset.measureFactor)||1;
    const n = field.valueAsNumber/factor;
    const invalid = !Number.isFinite(n) || n < min || n > max
      || (step === 1 && !Number.isInteger(n) && k !== 'flankDeg');
    field.setAttribute('aria-invalid',String(invalid));
    if (!invalid) values[k] = n;
    else if (!values.error) values.error = `${label}需在 ${min*factor}–${max*factor} 之间${step === 1 && k !== 'flankDeg' ? '且为整数' : ''}。`;
  }
  return values;
}
function rootWidth(g) { return .8 * g.pitch - 2 * g.depth * Math.tan(g.flankDeg * Math.PI / 180); }
function readGeometry() {
  const g = readFields(geometryFields);
  if (g.error) return g;
  const input=$('alignment-diameter');
  return resolveGeometry({...g,alignmentMark:$('alignment-mark').checked,
    alignmentMarkDiameter:input.validity.badInput?NaN:input.value===''?null:input.valueAsNumber});
}
function validateGeometry(g) {
  for(const [key,label,,min,max] of geometryFields) {
    if(!Number.isFinite(g[key]) || g[key]<min || g[key]>max) return {error:`${label}需在 ${min}–${max} 之间。`,keys:[key]};
  }
  if (g.diameter / 2 - g.depth <= 0) return {error:'牙高必须小于公牙大径的一半。',keys:['diameter','depth']};
  if (g.bore >= g.diameter-2*g.depth) return {error:'通孔必须小于公牙小径（牙根径）。',keys:['bore','diameter','depth']};
  if (rootWidth(g) < .02) return {error:'牙底平段须至少 0.02 mm。增大螺距、降低牙高或减小牙侧角。',keys:['pitch','depth','flankDeg']};
  if (g.length/g.pitch > 16) return {error:'当前最多支持 16 圈螺纹。缩短螺纹段或增大螺距。',keys:['length','pitch']};
  if (g.clearance >= g.depth) return {error:'径向间隙必须小于牙高，否则牙型不能啮合。',keys:['clearance','depth']};
  const markIssue=markError(g);
  return chamferError(g) ?? (markIssue ? {error:markIssue} : g);
}
function resolveGeometry(g) {
  const constrained = fitLockedOuter(g,lockedOuter,minWall,maxWall);
  if (!constrained) return {error:`母环外径已锁定，壁厚需在 ${minWall}–${maxWall} mm 之间。`,keys:['diameter','clearance']};
  return validateGeometry(constrained);
}
function syncOuterLock() {
  const locked = lockedOuter !== null, button = $('outer-lock');
  button.setAttribute('aria-pressed',String(locked));
  button.textContent = locked ? '解锁' : '锁定';
  button.disabled = !locked && !geometryValid;
  $('wall').readOnly = locked;
  $('outer-value').textContent = num(locked ? lockedOuter : dimValue(geometry,'femaleOuter'));
}
function renderGeometry() {
  const next = readGeometry();
  geometryValid = !next.error;
  if (geometryValid) {
    geometry = next;
    if (lockedOuter !== null) $('wall').value = Number(geometry.wall.toFixed(6));
  }
  else next.keys?.forEach(k => $(k).setAttribute('aria-invalid','true'));
  $('geometry-error').textContent = next.error ? next.error + ' 剖视保留上一组有效参数。' : '';
  $('geometry-error').hidden = geometryValid;
  syncOuterLock();
  const markNote=$('alignment-note');
  const enabled=$('alignment-mark').checked, input=$('alignment-diameter');
  const marks=geometryValid && enabled ? alignmentMarks(geometry) : null;
  $('alignment-size').hidden=!enabled;
  markNote.hidden=!enabled;
  const max=alignmentMarkMax(geometry);
  input.placeholder=marks ? marks.diameter.toFixed(1) : '自动';
  input.max=String(Math.max(.8,max));
  input.setAttribute('aria-invalid',String(enabled && !geometryValid && /对位/.test(next.error)));
  markNote.textContent=marks ? `深 ${marks.depth.toFixed(1)} mm · 上限 Ø${max.toFixed(1)} mm` : '';
  $('diametric').textContent = geometryValid ? num(2 * geometry.clearance) : '—';
  syncExportButtons();
  renderMotion();
  renderPrint();
  saveWorking();
}

function toneRisk(g, print) {
  const a = g.flankDeg;
  const info = a < 45
    ? ['warn','悬垂偏陡','牙侧角小于 45°，应优先打样检查朝下牙侧。']
    : a <= 55
      ? ['ok','候选打印区','45–55° 是立轴打印的起点，不保证免支撑。']
      : ['ok','牙侧较竖','牙侧更接近竖直，但仍需切片核对整件。'];
  if (!print.error && (print.layerHeight > .8 * print.nozzle || print.lineWidth < .75 * print.nozzle || print.lineWidth > 1.6 * print.nozzle)) {
    info[2] += ' 当前线宽／层高与喷嘴的比例也值得核对。';
  }
  return info;
}
function renderPrint() {
  const p = {...readFields(printFields),material:$('material').value};
  for (const [key,label,,min,max] of overrides) {
    const field = $(key);
    const n = field.valueAsNumber;
    const invalid = field.validity.badInput || (field.value !== '' && (!Number.isFinite(n) || n < min || n > max));
    field.setAttribute('aria-invalid',String(invalid));
    if (invalid) p.error ||= label + '需在 ' + min + '–' + max + ' MPa 之间。';
    else if (Number.isFinite(n)) p[key] = n;
  }
  $('shell-width').textContent = p.error ? '' : '墙线总宽 ' + num(p.lineWidth * p.wallCount) + ' mm。';
  const [riskState,riskTitle,riskText] = toneRisk(geometry,p);
  const risk = $('print-risk');
  risk.className = 'print-risk '+riskState;
  risk.replaceChildren();
  const cap = document.createElement('div');
  cap.textContent = riskTitle;
  const copy = document.createElement('p');
  copy.textContent = riskText;
  risk.append(cap,copy);
  const mode = $('strength-mode');
  const box = $('strength-breakdown');
  box.replaceChildren();
  if (p.error || !geometryValid) {
    $('strength-force').textContent = '—';
    mode.textContent = p.error || '几何参数无效，暂停估算。';
    return;
  }
  const relief=['maleChamfer','femaleChamfer','maleRearChamfer','femaleRearChamfer'].reduce((sum,key)=>sum+geometry[key],0);
  const result = estimateStrength({...geometry,length:geometry.length-relief},p);
  if(geometry.alignmentMark)result.warnings.push('对位凹点的局部应力未校核。');
  if(relief)result.warnings.push('完整牙长度已扣除入口倒角；未校核倒角局部强度。');
  if(chamferKeys.some(key=>/Bore|Outer/.test(key)&&geometry[key]))result.warnings.push('未校核通孔口或母环外缘倒角处削薄后的局部强度。');
  const defaults = estimateStrength(geometry,{...p,axialStrength:undefined,shearStrength:undefined}).constants;
  if (defaults) {
    $('axialStrength').placeholder = defaults.axial;
    $('shearStrength').placeholder = defaults.shear;
  }
  if (result.constants) {
    const constants = document.createElement('p');
    constants.textContent = '估算输入：层间拉伸 ' + result.constants.axial +
      ' MPa，剪切 ' + result.constants.shear + ' MPa。留空使用材料示例；可填入同向打印试样实测值。';
    box.append(constants);
  }
  $('strength-force').innerHTML = Number.isFinite(result.force)
    ? '≈ ' + Math.round(result.force).toLocaleString('zh-CN') + ' <small>N</small>' : '—';
  mode.textContent = Number.isFinite(result.force)
    ? result.governing + ' 控制 · 非额定载荷' : result.governing;
  if (result.scenarios.length) {
    const rows = document.createElement('dl');
    rows.className = 'mode-rows';
    for (const s of result.scenarios) {
      const term = document.createElement('dt'), value = document.createElement('dd');
      term.textContent = s.name;
      value.textContent = '≈ ' + Math.round(s.force).toLocaleString('zh-CN') + ' N';
      rows.append(term,value);
    }
    const meta = document.createElement('p');
    meta.textContent = '模型：满旋合、同轴静拉、仅一完整牙承载的情景。' +
      (Number.isFinite(result.count) ? '保守计得完整牙约 ' + result.count + ' 圈。' : '');
    box.append(rows,meta);
  }
  for (const warning of result.warnings) {
    const line = document.createElement('p');
    line.textContent = warning;
    box.append(line);
  }
}

// r = r(z - Pθ/2π); left and right intersections of the cut differ by π.
// Clockwise/counter-clockwise appearance depends on viewing the axis from ±z.
// θ is positive CCW when viewed from +z; a positive rotation means outward translation.
function profileRadius(g,u) {
  const p = g.pitch;
  const crestHalf = .1 * p;
  const run = g.depth * Math.tan(g.flankDeg * Math.PI / 180);
  const phase = Math.abs(((u + p/2) % p + p) % p - p/2);
  const height = g.depth * (1 - Math.max(0,Math.min(1,(phase - crestHalf) / run)));
  return g.diameter/2 - g.depth + height;
}
function profilePoints(g,z0,z1,phaseShift) {
  const crest = .1*g.pitch;
  const shoulder = crest + g.depth * Math.tan(g.flankDeg * Math.PI / 180);
  const points = [z0,z1];
  for (let i = Math.floor((z0-phaseShift)/g.pitch)-1; i <= Math.ceil((z1-phaseShift)/g.pitch)+1; i++) {
    const center = i*g.pitch+phaseShift;
    for (const offset of [-shoulder,-crest,crest,shoulder]) {
      const z = center + offset;
      if (z > z0 + 1e-7 && z < z1 - 1e-7) points.push(z);
    }
  }
  return points.sort((a,b) => a-b).map(z => [z,profileRadius(g,z-phaseShift)]);
}
const section = $('section-objects');
const playIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m7 4 9 6-9 6z"/></svg>';
const pauseIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4v12m6-12v12"/></svg>';
function renderMotion() {
  const g = geometry;
  // Extra axial separation after the overlap reaches zero makes the through-hole visible.
  const fullTravel = g.length + .55*g.pitch;
  const travel = dimensionDrag?.moved ? Math.min(dimensionDrag.travel,fullTravel) : progress * fullTravel;
  const turns = travel / g.pitch;
  const overlap = Math.max(0,g.length - travel);
  $('angle').textContent = Math.round(turns*360).toLocaleString('zh-CN') + '°';
  $('travel').innerHTML = mm(travel);
  $('overlap').innerHTML = mm(overlap);
  const scrub = $('scrub');
  scrub.value = Math.round(progress*1000);
  scrub.style.setProperty('--fill',100*progress + '%');
  scrub.setAttribute('aria-valuetext',num(turns) + ' 圈，旋出 ' + num(travel) + ' 毫米');
  $('animate').innerHTML = raf ? pauseIcon + '暂停' : playIcon + (progress > .999 ? '播放旋入' : progress < .001 ? '播放旋出' : target === 1 ? '继续旋出' : '继续旋入');
  $('animate').dataset.state = raf ? 'pause' : 'play';

  const r = g.diameter/2, out = r+g.clearance+g.wall;
  const scale = dimensionDrag?.scale ?? Math.min(340/(2*out),284/(g.length+fullTravel));
  profileScale = scale;
  const cx = 300, base = 337;
  const X = q => cx+q*scale;
  const Y = z => base-z*scale;
  const pt = (q,z) => num(X(q))+','+num(Y(z));
  const makePoly = pts => pts.map(([q,z]) => pt(q,z)).join(' ');
  const femaleProfile = side => {
    const p=profilePoints(g,0,g.length,side===1?0:g.pitch/2).map(([z,q])=>[z,q+g.clearance]);
    return clipProfile(p,g,0,true);
  };
  const circular = (side,z,r,low,high,inner)=>[
    [side*rimRadius(r,low,0,inner),z],
    ...(low>0?[[side*r,z+low]]:[]),
    ...(high>0?[[side*r,z+g.length-high]]:[]),
    [side*rimRadius(r,high,0,inner),z+g.length],
  ];
  const outside = side=>circular(side,0,out,g.femaleOuterChamfer,g.femaleOuterEntryChamfer,false);
  const boreEdge = side=>circular(side,travel,g.bore/2,g.maleBoreChamfer,g.maleBoreRearChamfer,true);
  const femaleHalf = side => {
    const cut = femaleProfile(side).map(([z,q])=>[side*q,z]);
    return [...outside(side),...cut.reverse()];
  };
  const theta = 2*Math.PI*turns;
  const maleHalf = side => {
    const thetaCut = side === 1 ? 0 : Math.PI;
    const phase = ((thetaCut-theta)/(2*Math.PI))*g.pitch + travel;
    const p=profilePoints(g,travel,travel+g.length,phase);
    return clipProfile(p,g,travel,false).map(([z,q])=>[side*q,z]);
  };
  const male = [...maleHalf(1),...maleHalf(-1).reverse()];
  const maleCut = g.bore > 0
    ? [-1,1].map(side=>`<polygon points="${makePoly([...maleHalf(side),...boreEdge(side).reverse()])}" class="part male-part"/>`).join('')
    : `<polygon points="${makePoly(male)}" class="part male-part"/>`;
  const y0 = Y(0), yMale = Y(travel+g.length);
  const arcTop = Math.max(34, yMale-21);
  const datum = `<path class="center-line" d="M${cx} 30V${y0+45}"/><path class="datum-line" d="M${X(-out)-24} ${y0}H${X(out)+24}"/>`;
  const left = maleHalf(-1), maleRight=maleHalf(1), right = femaleProfile(1).map(([z,q])=>[q,z]);
  const onOutline=(key,side,tag,points,focusable=false,tone='')=>{
    const name=dimensions[key].name,axis=key==='length'?'length':'diameter';
    const fixed=key==='femaleOuter' && lockedOuter!==null;
    return `<g role="button" tabindex="${focusable?0:-1}" aria-label="${fixed ? name+'已锁定' : '调整'+name}" class="dim-outline ${fixed?'dimension-locked':''} ${axis==='length'?'axial-edge':''} ${tone|| (key.startsWith('female')?'female-dim':'male-dim')} ${activeDimension===key?'active':''}" data-thread-dim="${key}" data-side="${side}" data-outline="${tag}" data-dim-axis="${axis}">
      <title>${name}：${fixed ? '已锁定' : '拖动调整，双击输入'}</title>
      <polyline class="dim-outline-hit" points="${makePoly(points)}"/>
      <polyline class="dim-outline-highlight" points="${makePoly(points)}"/>
    </g>`;
  };
  const zM=travel+g.length;
  const fTop=q=>q*femaleProfile(q).at(-1)[1];
  const outlines=[
    ...[-1,1].map(side=>onOutline('femaleOuter',side,side<0?'left-outer':'right-outer',outside(side),side<0)),
    onOutline('maleMajor',-1,'male-flank',left,true),
    onOutline('femaleInner',1,'female-flank',right,true),
    ...(g.bore>0?[-1,1].map(side=>onOutline('bore',side,side<0?'left-bore':'right-bore',boreEdge(side),side<0)):[]),
    ...[-1,1].map(side=>onOutline('length',1,side<0?'left-top-ring':'right-top-ring',[outside(side).at(-1),[fTop(side),g.length]],side<0,'female-dim')),
    ...(g.bore>0?[left,maleRight].map((e,j)=>onOutline('length',1,'top-male-'+j,[[e.at(-1)[0],zM],boreEdge(j===0?-1:1).at(-1)])):
      [onOutline('length',1,'top-male',[[left.at(-1)[0],zM],[maleRight.at(-1)[0],zM]])]),
  ].join('');
  const controls=[];
  function handles(key,side,corner,segments) {
    const show=(id,[r,z],end,label,focusable)=>controls.push({
      id,key,side,x:X(r),y:Y(z),end:end?[X(end[0]),Y(end[1])]:null,focusable,
      active:activeDimension===key,
      label:`${chamferLabels[key]}${label}；当前 ${num(g[key])} 毫米 · 拖动调整，双击或按 Enter 输入`,
    });
    const id=key+'-'+side;
    show(id,corner,null,'',side===1);
    segments.forEach(([a,b],i)=>show(id+'-edge-'+i,a,b,'斜边',false));
  }
  for(const side of [-1,1]){
    const male=side===1?maleRight:left;
    const female=femaleProfile(side).map(([z,r])=>[side*r,z]);
    const leads=[
      ['maleChamfer',male,travel,r,1,false],
      ['maleRearChamfer',male,zM,r,1,true],
      ['femaleRearChamfer',female,0,r+g.clearance-g.depth,-1,false],
      ['femaleChamfer',female,g.length,r+g.clearance-g.depth,-1,true],
    ];
    for(const [key,profile,zEnd,R,sign,top] of leads){
      const c=g[key];
      const edge=z=>R-sign*(c-Math.abs(z-zEnd));
      handles(key,side,top?profile.at(-1):profile[0],
        c>0?leadSections(profile,edge,top?zEnd-c:zEnd,top?zEnd:zEnd+c):[]);
    }
    const outer=outside(side);
    handles('femaleOuterChamfer',side,outer[0],g.femaleOuterChamfer>0?[outer.slice(0,2)]:[]);
    handles('femaleOuterEntryChamfer',side,outer.at(-1),g.femaleOuterEntryChamfer>0?[outer.slice(-2)]:[]);
    if(g.bore>0){
      const inner=boreEdge(side);
      handles('maleBoreChamfer',side,inner[0],g.maleBoreChamfer>0?[inner.slice(0,2)]:[]);
      handles('maleBoreRearChamfer',side,inner.at(-1),g.maleBoreRearChamfer>0?[inner.slice(-2)]:[]);
    }
  }
  section.innerHTML = sectionGrid.markup({scale,cx,base}) + datum +
    `<polygon points="${makePoly(femaleHalf(-1))}" class="part female-part"/><polygon points="${makePoly(femaleHalf(1))}" class="part female-part"/>
     ${maleCut}
     <path class="center-line on-part" d="M${cx} ${Y(travel)-2}V${Y(travel+g.length)+2}"/>
     ${outlines}
     ${travel > 0.05 ? `<path class="rot-arrow" d="M${cx-18} ${arcTop+3}a18 6 0 1 1 36 0l-5.5 -2.5m5.5 2.5 1.5 -5.5"/>` : ''}`;
  sectionCorners.render(controls);
  if(currentView==='tooth') renderToothDetail($('tooth-svg'),g,activeDimension);
  if (currentView === '3d' && scene) {
    try {
      scene.update(g,travel);
      scene.render?.();
    } catch (e) {
      sceneError = '3D 预览不可用：' + (e?.message || '图形初始化失败');
      scene.dispose?.();
      scene = null;
      void setView('section');
    }
  }
}
async function setView(view) {
  closeDimension(false);
  currentView = view;
  const is3d = view === '3d';
  $('view-section').setAttribute('aria-pressed',String(view==='section'));
  $('view-tooth').setAttribute('aria-pressed',String(view==='tooth'));
  $('view-3d').setAttribute('aria-pressed',String(is3d));
  $('scene3d').hidden = !is3d;
  $('section-svg').style.visibility = view==='section' ? 'visible' : 'hidden';
  $('tooth-svg').toggleAttribute('hidden',view!=='tooth');
  $('section-svg').parentElement.dataset.view=view;
  const note = $('scene-note');
  note.hidden = !is3d && !sceneError;
  note.textContent = is3d ? '名义牙型预览 · 非导出网格' : sceneError;
  if (is3d && !scene && !sceneLoading) {
    sceneError = '';
    sceneLoading = true;
    note.textContent = '正在载入 3D 预览…';
    try {
      const {makeScene} = await import('./scene.js');
      if (currentView === '3d') {
        scene = makeScene($('scene3d'));
        note.textContent = '名义牙型预览 · 非导出网格';
      }
    } catch (e) {
      sceneError = '3D 预览不可用，仍可使用剖面。';
      await setView('section');
    } finally {
      sceneLoading = false;
    }
  }
  renderMotion();
}
$('view-3d').addEventListener('click',()=>setView('3d'));
$('view-section').addEventListener('click',()=>setView('section'));
$('view-tooth').addEventListener('click',()=>setView('tooth'));
function stopAnimation() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}
const dimensionForm=$('direct-dim-form');
const dimensionInput=$('direct-dim-value');
const dimensionError=$('direct-dim-error');
function closeDimension(repaint=true){
  activeDimension=''; dimensionForm.hidden=true;dimensionError.hidden=true;
  if(repaint)renderMotion();
}
function showDimension(key, focus=true){
  if(!dimensions[key])return;
  stopAnimation(); activeDimension=key;
  $('direct-dim-label').textContent=dimensions[key].name;
  $('direct-dim-unit').textContent=dimensions[key].unit;
  const lockedEdge = key === 'femaleOuter' && lockedOuter !== null;
  $('direct-dim-hint').textContent=lockedEdge ? '外径已锁定。到左侧解锁后再修改。'
    : key === 'maleMajor' && lockedOuter !== null ? '母环外径不变，壁厚自动补偿。' : dimensions[key].hint;
  dimensionInput.readOnly=lockedEdge;
  dimensionForm.querySelector('[type=submit]').disabled=lockedEdge;
  dimensionInput.value=chamferKeys.includes(key) ? String(dimValue(geometry,key)) : num(dimValue(geometry,key));
  dimensionForm.hidden=false;dimensionError.hidden=true;
  renderMotion();
  if(focus){dimensionInput.focus();dimensionInput.select();}
}
function applyDimension(key,value,base=geometry) {
  const candidate=editDimension(base,key,value);
  const next=lockedOuter !== null && key === 'femaleOuter' ? {error:'母环外径已锁定。'}
    : candidate ? resolveGeometry(candidate) : {error:'请输入有效的尺寸。'};
  if(next.error){dimensionError.textContent=next.error;dimensionError.hidden=false;return false;}
  for(const [name] of geometryFields) $(name).value=lockedOuter!==null ? next[name]*(Number($(name).dataset.measureFactor)||1) : Number((next[name]*(Number($(name).dataset.measureFactor)||1)).toFixed(6));
  dimensionError.hidden=true; renderGeometry(); return true;
}
dimensionForm.addEventListener('submit',event=>{
  event.preventDefault();
  if(activeDimension&&applyDimension(activeDimension,dimensionInput.valueAsNumber))closeDimension();
});
$('direct-dim-cancel').addEventListener('click',()=>closeDimension());
dimensionForm.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();closeDimension();}});
const sectionSvg=$('section-svg');
const sectionCorners=installSectionCorners(sectionSvg);
const sectionGrid=installSectionGrid(sectionSvg,{onChange:()=>renderMotion()});
const dragValue=$('direct-dim-live');
const svgCameras=['section-svg','tooth-svg'].map(id=>installSvgCamera($(id),{wheelOverlay:id==='section-svg'?sectionCorners.layer:null,onClearInteraction:()=>{if(activeDimension)closeDimension();}}));
function updateDragValue(e,d,valid){
  const name=dimensions[d.key].name, value=dimValue(geometry,d.key);
  const direct=d.axis==='chamfer'?'C ':d.key==='length'?'':'Ø ';
  dragValue.textContent=`${name} · ${direct}${num(value)} mm${valid?'':' · 已到限制'}`;
  const box=sectionSvg.parentElement.getBoundingClientRect();
  dragValue.hidden=false;
  const x=Math.min(box.width-dragValue.offsetWidth-8,Math.max(8,e.clientX-box.left+15));
  const y=Math.min(box.height-dragValue.offsetHeight-8,Math.max(30,e.clientY-box.top-35));
  dragValue.style.left=x+'px';
  dragValue.style.top=y+'px';
}
sectionSvg.parentElement.addEventListener('pointerdown',e=>{
  const handle=e.target.closest('[data-thread-dim]');
  if(!handle||e.button!==0||dimensionDrag)return;
  const tr=sectionSvg.getScreenCTM(); if(!tr)return;
  const key=handle.dataset.threadDim;
  const axis=handle.dataset.dimAxis||'diameter';
  const side=Number(handle.dataset.side);
  const direction=axis==='chamfer'?chamferDragDirection(key,side):null;
  const diagonal=direction?{
    x:profileScale*(tr.a*direction.x+tr.c*direction.y),
    y:profileScale*(tr.b*direction.x+tr.d*direction.y),
    cursor:direction.cursor,
  }:null;
  dimensionDrag={pointer:e.pointerId,key,axis,base:{...geometry},startX:e.clientX,startY:e.clientY,scale:profileScale,
    screenScale:axis!=='diameter'?Math.hypot(tr.c,tr.d):Math.hypot(tr.a,tr.b),
    side,diagonal,moved:false,travel:progress*(geometry.length+.55*geometry.pitch)};
});
sectionSvg.parentElement.addEventListener('pointermove',e=>{
  const d=dimensionDrag;
  if(!d||d.pointer!==e.pointerId)return;
  const dx=e.clientX-d.startX,dy=e.clientY-d.startY;
  const chamferDelta=d.diagonal?chamferDragProjection(dx,dy,d.diagonal):null;
  const delta=d.axis==='length'?-dy:dx;
  const projected=d.diagonal?chamferDelta*Math.hypot(d.diagonal.x,d.diagonal.y):delta;
  if(!d.moved&&Math.abs(projected)<3)return;
  if(!d.moved){
    d.moved=true;
    stopAnimation();closeDimension(false);activeDimension=d.key;
    sectionSvg.setPointerCapture(e.pointerId);
    if(d.diagonal)sectionSvg.parentElement.style.setProperty('--chamfer-drag-cursor',d.diagonal.cursor);
  }
  e.preventDefault();
  const raw=dimValue(d.base,d.key)+(chamferDelta??((d.axis==='diameter'?2*d.side:1)*delta/(d.scale*d.screenScale)));
  const requested=sectionGrid.snap(Math.round(raw*100)/100,d.axis);
  let next=d.axis==='chamfer' ? Math.max(0,Math.min(chamferMax(d.base,d.key),requested)) : requested;
  if (lockedOuter !== null && ['maleMajor','maleMinor'].includes(d.key)) {
    const offset=d.key==='maleMinor' ? 2*d.base.depth : 0;
    const [min,max]=lockedDiameterRange(d.base,lockedOuter,minWall,maxWall);
    next=Math.max(Math.max(geoFields[0][3],min)-offset,Math.min(Math.min(geoFields[0][4],max)-offset,requested));
  }
  const valid=applyDimension(d.key,next,d.base);
  updateDragValue(e,d,valid && Math.abs(next-requested)<1e-8);
});
function finishDrag(e){
  const d=dimensionDrag;
  if(!d||d.pointer!==e.pointerId)return;
  dimensionDrag=null;
  if(d.diagonal)sectionSvg.parentElement.style.removeProperty('--chamfer-drag-cursor');
  if(sectionSvg.hasPointerCapture(e.pointerId))sectionSvg.releasePointerCapture(e.pointerId);
  if(d.moved){
    progress=Math.max(0,Math.min(1,d.travel/(geometry.length+.55*geometry.pitch)));
    dragValue.hidden=true;closeDimension(false);renderMotion();
  }
}
window.addEventListener('pointerup',finishDrag);
window.addEventListener('pointercancel',finishDrag);
sectionSvg.addEventListener('lostpointercapture',finishDrag);
sectionSvg.parentElement.addEventListener('dblclick',e=>{
  const handle=e.target.closest('[data-thread-dim]');
  if(handle){e.preventDefault();showDimension(handle.dataset.threadDim);}
});
sectionSvg.parentElement.addEventListener('keydown',e=>{
  const handle=e.target.closest('[data-thread-dim]');
  if(handle&&['Enter',' '].includes(e.key)){e.preventDefault();showDimension(handle.dataset.threadDim);}
});
$('tooth-svg').addEventListener('dblclick',e=>{
  const field=e.target.closest('[data-tooth-field]');
  if(field)showDimension(field.dataset.toothField);
});
$('tooth-svg').addEventListener('keydown',e=>{
  const field=e.target.closest('[data-tooth-field]');
  if(field&&['Enter',' '].includes(e.key)){e.preventDefault();showDimension(field.dataset.toothField);}
});
for(const [key] of geometryFields){
  $(key).addEventListener('focus',()=>{if(currentView==='tooth'&&!dimensionDrag){closeDimension(false);activeDimension=key;renderMotion();}});
}
$('animate').addEventListener('click',() => {
  closeDimension(false);
  if (raf) {
    stopAnimation();
    renderMotion();
    return;
  }
  if (progress > .999) target = 0;
  if (progress < .001) target = 1;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    progress = target;
    renderMotion();
    return;
  }
  const start = performance.now();
  const from = progress;
  const duration = Math.max(260,Math.min(6800,850 * Math.abs(target-from) * (geometry.length/geometry.pitch+.55)));
  const frame = now => {
    const t = Math.min(1,(now-start)/duration);
    progress = Math.min(1,Math.max(0,from+(target-from)*t));
    raf = t < 1 ? requestAnimationFrame(frame) : 0;
    renderMotion();
  };
  raf = requestAnimationFrame(frame);
  renderMotion();
});
$('scrub').addEventListener('input',event => {
  stopAnimation();
  progress = Number(event.target.value)/1000;
  target = progress > .5 ? 0 : 1;
  renderMotion();
});
for (const [key] of geometryFields) $(key).addEventListener('input',()=>{
  if(key==='bore'&&$(key).valueAsNumber===0)for(const k of ['maleBoreChamfer','maleBoreRearChamfer'])$(k).value='0';
  renderGeometry();
});
for (const [key] of [...printFields,...overrides]) $(key).addEventListener('input',()=>{renderPrint();saveWorking();});
$('alignment-mark').addEventListener('change',renderGeometry);
$('alignment-diameter').addEventListener('input',renderGeometry);
$('material').addEventListener('change',()=>{renderPrint();saveWorking();});
$('part').addEventListener('change',saveWorking);
$('outer-lock').addEventListener('click',()=>{
  if(lockedOuter===null && !geometryValid) return;
  lockedOuter=lockedOuter===null ? dimValue(geometry,'femaleOuter') : null;
  closeDimension(false);
  renderGeometry();
});
$('reset').addEventListener('click',() => {
  lockedOuter=null;
  $('alignment-mark').checked=false;
  $('alignment-diameter').value='';
  closeDimension(false);
  svgCameras.forEach(camera=>camera.reset());
  stopAnimation();
  target = 1;
  progress = 0;
  for (const [key,value] of Object.entries({...geometryDefaults,...printDefaults})) $(key).value = key === 'clearance' ? num(value) : value*(Number($(key).dataset.measureFactor)||1);
  for (const [key] of overrides) $(key).value = '';
  if (!busy) {
    $('export-status').textContent = '';
    delete $('export-status').dataset.state;
  }
  renderGeometry();
});
function syncExportButtons() {
  $('export-stl').disabled = $('export-step').disabled = busy || !geometryValid;
  $('part').disabled = busy;
}
function download(blob,name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url),30000);
}
// Uncompressed ZIP: a pair stays one browser download, with independent models inside.
async function zipFiles(files) {
  const table = Uint32Array.from({length:256},(_,i) => {
    let n = i;
    for (let bit=0;bit<8;bit++) n = n&1 ? 0xedb88320 ^ (n>>>1) : n>>>1;
    return n>>>0;
  });
  let offset = 0, dirSize = 0;
  const pieces=[], directory=[], enc=new TextEncoder();
  for (const file of files) {
    const name=enc.encode(file.name), data=new Uint8Array(await file.blob.arrayBuffer());
    let crc=0xffffffff;
    for (const byte of data) crc=table[(crc^byte)&255]^(crc>>>8);
    crc=(crc^0xffffffff)>>>0;
    const local=new DataView(new ArrayBuffer(30));
    local.setUint32(0,0x04034b50,true); local.setUint16(4,20,true); local.setUint16(6,0x800,true);
    local.setUint16(12,33,true); local.setUint32(14,crc,true); local.setUint32(18,data.length,true);
    local.setUint32(22,data.length,true); local.setUint16(26,name.length,true);
    const central=new DataView(new ArrayBuffer(46));
    central.setUint32(0,0x02014b50,true); central.setUint16(4,20,true); central.setUint16(6,20,true);
    central.setUint16(8,0x800,true); central.setUint16(14,33,true); central.setUint32(16,crc,true);
    central.setUint32(20,data.length,true); central.setUint32(24,data.length,true);
    central.setUint16(28,name.length,true); central.setUint32(42,offset,true);
    pieces.push(local.buffer,name,data);
    directory.push(central.buffer,name);
    offset+=30+name.length+data.length;
    dirSize+=46+name.length;
  }
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true); end.setUint16(8,files.length,true); end.setUint16(10,files.length,true);
  end.setUint32(12,dirSize,true); end.setUint32(16,offset,true);
  return new Blob([...pieces,...directory,end.buffer],{type:'application/zip'});
}
async function exportFormat(format) {
  if (busy || !geometryValid) return;
  busy = true;
  const selected = $('part').value;
  const snapshot = {...geometry};
  const status = $('export-status');
  status.textContent = '正在生成 ' + (format === 'stp' ? 'STEP' : 'STL') + '…';
  status.dataset.state='busy';
  syncExportButtons();
  try {
    const {buildFiles} = await import('./cad.js');
    const files = await buildFiles(snapshot,format,selected);
    if (!files?.length) throw new Error('没有生成可下载的模型。');
    if (files.length === 1) download(files[0].blob,files[0].name);
    else download(await zipFiles(files),'thread-forge-' + (format==='stp' ? 'step' : 'stl') + '.zip');
    status.textContent = files.length === 1 ? '已发起下载：' + files[0].name : '已发起 ZIP 下载：公、母件为两个独立模型。';
    status.dataset.state = 'done';
  } catch (e) {
    status.textContent = '导出失败：' + (e?.message || '未知错误');
    status.dataset.state = 'error';
  } finally {
    busy = false;
    syncExportButtons();
  }
}
$('export-stl').addEventListener('click',()=>exportFormat('stl'));
$('export-step').addEventListener('click',()=>exportFormat('stp'));
$('help-open').onclick=()=>$('help-dialog').showModal();
$('help-close').onclick=()=>$('help-dialog').close();
const presetDialog = $('presets-dialog');
const presetStatus = $('presets-status');
const presetFields = [...geometryFields,...printFields,...overrides];
const presetSchema = Object.fromEntries(presetFields.map(([key,, ,min,max,step])=>[key,{
  min,max,integer:step===1&&key!=='flankDeg',
  optional:overrides.some(([k])=>k===key)
}]));
for (const key of chamferKeys) presetSchema[key].defaultValue=0;
presetSchema.alignmentMark={options:[true,false],defaultValue:false};
presetSchema.alignmentMarkDiameter={nullable:true,min:.8,max:4};
presetSchema.lockedOuter={nullable:true,min:7,max:194};
for(const key of ['material','part']) presetSchema[key]={options:Array.from($(key).options, o=>o.value)};
function readConfig() {
  return normalizeConfig(Object.fromEntries([
    ...presetFields.map(([key])=>{const el=$(key);return [key,key==='wall' && lockedOuter!==null ? geometry.wall : el.value===''?null:el.valueAsNumber/(Number(el.dataset.measureFactor)||1)];}),
    ['lockedOuter',lockedOuter],
    ['alignmentMark',$('alignment-mark').checked],
    ['alignmentMarkDiameter',$('alignment-diameter').value===''?null:$('alignment-diameter').valueAsNumber],
    ...['material','part'].map(key=>[key,$(key).value])
  ]),presetSchema);
}
function verifyConfig(config) {
  const next=validateGeometry({...config});
  if(next.error) throw Error(next.error);
  if(config.lockedOuter!==null && Math.abs(dimValue(config,'femaleOuter')-config.lockedOuter)>1e-7) throw Error('锁定外径与配置中的尺寸不一致。');
  return config;
}
let browserStorage = null;
try { browserStorage = window.localStorage; } catch {}
let storageBroken = !browserStorage;
let presets = readStore(browserStorage,presetSchema,verifyConfig);
let priorCurrent = JSON.stringify(presets.current);
function persistPresets() {
  try { writeStore(browserStorage,presets); storageBroken=false; return true; }
  catch { storageBroken=true; return false; }
}
function saveWorking() {
  if(!geometryValid) return;
  try {
    const value = verifyConfig(readConfig());
    const json=JSON.stringify(value);
    if(json === priorCurrent) return;
    presets.current=value; priorCurrent=json; persistPresets();
  } catch { /* Retain the last complete valid configuration. */ }
}
function applyConfig(config) {
  verifyConfig(config);
  lockedOuter=config.lockedOuter;
  $('alignment-mark').checked=config.alignmentMark;
  $('alignment-diameter').value=config.alignmentMarkDiameter??'';
  stopAnimation();
  closeDimension(false);
  progress=0;target=1;
  $('scrub').value='0';
  for(const [key] of presetFields) $(key).value=config[key]===null?'':config[key]*(Number($(key).dataset.measureFactor)||1);
  for(const key of ['material','part']) $(key).value=config[key];
  renderGeometry();
}
function makePresetButton(text,onClick,disabled=false) {
  const button=document.createElement('button');button.type='button';button.textContent=text;button.disabled=disabled;button.onclick=onClick;return button;
}
function showPresetRows() {
  const list=$('presets-list');
  list.replaceChildren();
  presets.slots.forEach((slot,i)=>{
    const row=document.createElement('li');const label=document.createElement('label');const input=document.createElement('input');
    label.textContent=String(i+1).padStart(2,'0');input.maxLength=32;
    input.setAttribute('aria-label','配置槽 '+(i+1)+' 的名称');input.placeholder='空配置槽';
    input.value=slot?.name??'';label.append(input);
    const save=makePresetButton(slot?'覆盖':'保存',()=>{
      try{
        const config=verifyConfig(readConfig());
        presets.slots[i]={name:input.value.trim()||('配置 '+(i+1)),config};
        const ok=persistPresets();showPresetRows();
        presetStatus.textContent=ok?'已保存配置 '+(i+1)+'。':'仅在本次页面内保存；请导出 JSON。';
      }catch(e){presetStatus.textContent=e.message;}
    });
    const load=makePresetButton('加载',()=>{applyConfig(slot.config);presetStatus.textContent='已加载：'+slot.name+'。';},!slot);
    row.append(label,save,load);list.append(row);
  });
}
$('presets-open').onclick=()=>{showPresetRows();presetStatus.textContent=storageBroken?'无法写入浏览器存储，可导出 JSON。':'';presetDialog.showModal();};
$('presets-close').onclick=()=>presetDialog.close();
$('presets-export').onclick=()=>{try {
  download(new Blob([exportConfig(verifyConfig(readConfig()))],{type:'application/json'}),'thread-forge-config.json');
  presetStatus.textContent='已发起 JSON 下载。';
} catch(e) {presetStatus.textContent=e.message;}};
$('presets-import').onclick=()=>$('presets-file').click();
$('presets-file').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';
  if(!file) return;
  try {
    if(file.size>65536) throw Error('JSON 配置超出 64 KiB。');
    applyConfig(importConfig(await file.text(),presetSchema));
    presetStatus.textContent='已加载到当前工作区，未覆盖任何配置槽。';
  }catch(err){presetStatus.textContent='未导入：'+err.message;}
};
if(presets.current) applyConfig(presets.current);
else renderGeometry();
