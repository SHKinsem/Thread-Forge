import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { importSTEP, makeLine, measureDistanceBetween, measureVolume, setOC, Solid } from 'replicad';
import openCascade from 'replicad-opencascadejs/src/replicad_single.js';
import { deriveCad, buildSolid, exportCad, profileArea } from './cad-worker.js';

const config = {diameter:30,pitch:4,depth:1,clearance:.2,wall:2.8,length:12,flankDeg:50};
const require = createRequire(import.meta.url);
// v0.19 OCCT Emscripten glue references these CJS globals when running in Node.
globalThis.require = require;
globalThis.__dirname = import.meta.dirname;
const wasmBinary = await readFile(require.resolve('replicad-opencascadejs/src/replicad_single.wasm'));
setOC(await openCascade({wasmBinary,print:()=>{}}));

function meshInfo(bytes) {
  const dt = new DataView(bytes);
  const count = dt.getUint32(80,true);
  assert.equal(bytes.byteLength,84+count*50);
  const ids = new Map(), edges = new Map();
  const q = n => Math.round(n*1e5);
  let zMin = Infinity, zMax = -Infinity, volume = 0, axisHits = 0;
  for (let face=0;face<count;face++) {
    const pos = 84 + face*50 + 12;
    const xyz = [0,12,24].map(v => [0,4,8].map(i => dt.getFloat32(pos+v+i,true)));
    const index=xyz.map(([x,y,z]) => {
      assert.ok(Number.isFinite(x+y+z));
      zMin = Math.min(zMin,z);
      zMax = Math.max(zMax,z);
      const key = [q(x),q(y),q(z)].join(',');
      if (!ids.has(key)) ids.set(key,ids.size);
      return ids.get(key);
    });
    const [[ax,ay,az],[bx,by,bz],[cx,cy,cz]]=xyz;
    // Any nondegenerate triangle whose XY projection covers (0,0) obstructs the axis.
    const cross = [ax*by-ay*bx,bx*cy-by*cx,cx*ay-cy*ax];
    if (Math.abs(cross.reduce((a,b)=>a+b,0)) > 1e-9 &&
        (cross.every(c=>c>=-1e-9)||cross.every(c=>c<=1e-9))) axisHits++;
    volume += (ax*(by*cz-bz*cy)+ay*(bz*cx-bx*cz)+az*(bx*cy-by*cx))/6;
    for (let i=0;i<3;i++) {
      const a=index[i], b=index[(i+1)%3];
      assert.notEqual(a,b,'zero-length STL edge');
      const key=a<b?`${a},${b}`:`${b},${a}`;
      const entry=edges.get(key) ?? [0,0];
      entry[0]++;
      entry[1]+=a<b?1:-1;
      edges.set(key,entry);
    }
  }
  assert.ok(edges.size>0 && [...edges.values()].every(([n,w])=>n===2&&w===0),
    'all welded STL edges have two oppositely oriented incident facets');
  return {count,zMin,zMax,volume,axisHits};
}

test('positive root land, positive male core, actual engagement and bounded worker load', () => {
  const p = deriveCad(config);
  assert.equal(p.outer,18);
  assert.equal(p.bore,0);
  assert.equal(deriveCad({...config,bore:0}).bore,0);
  for (const bore of [-1,28,28.1,NaN,Infinity,null,'10'])
    assert.throws(()=>deriveCad({...config,bore}),/通孔/);
  assert.ok(Math.abs(p.land-.8164928148)<1e-8);
  assert.throws(()=>deriveCad({...config,depth:0}));
  assert.throws(()=>deriveCad({...config,depth:2}));
  assert.throws(()=>deriveCad({...config,clearance:1}));
  assert.throws(()=>deriveCad({...config,length:65}));
});

test('produces one closed and helically threaded BRep for each part with expected volume', () => {
  const p = deriveCad(config);
  for (const part of ['male','female']) {
    const solid = buildSolid(p,part);
    const bsplines = solid.faces.filter(f=>f.geomType==='BSPLINE_SURFACE');
    assert.equal(bsplines.length,4);
    const expected=part==='male'?p.length*profileArea(p,0)
      :p.length*(Math.PI*p.outer**2-profileArea(p,p.clearance));
    assert.ok(Math.abs(measureVolume(solid)-expected)<.02);
    solid.delete();
  }
});

test('AP242 STEP has closed solid BRep and smooth helical faces, not triangulated faces', async () => {
  const files=exportCad(config,'stp','both');
  assert.equal(files.length,2);
  for (const file of files) {
    const body=await file.blob.text();
    assert.match(body,/ISO-10303-21;/);
    assert.match(body,/AP242_MANAGED_MODEL_BASED_3D_ENGINEERING/);
    assert.match(body,/MANIFOLD_SOLID_BREP/);
    assert.match(body,/B_SPLINE_SURFACE_WITH_KNOTS/);
    assert.doesNotMatch(body,/TESSELLATED|FACETED_BREP/);
    if (process.env.THREAD_CAD_QA_DIR)
      await writeFile(join(process.env.THREAD_CAD_QA_DIR,file.name),body);
  }
});

test('binary STL exports manifold meshes in mm with positive volume and correct length', async () => {
  const p = deriveCad(config);
  const files=exportCad(config,'stl','both');
  assert.equal(files.length,2);
  for (const file of files) {
    const bytes = await file.blob.arrayBuffer();
    const {count,zMin,zMax,volume,axisHits}=meshInfo(bytes);
    assert.equal(axisHits>0,file.name.includes('Male'));
    assert.ok(count>1000);
    assert.ok(Math.abs(zMin)<.002);
    assert.ok(Math.abs(zMax-p.length)<.002);
    const expected=file.name.includes('Male')?p.length*profileArea(p,0)
      :p.length*(Math.PI*p.outer**2-profileArea(p,p.clearance));
    assert.ok(volume/expected>.995 && volume/expected<1.005);
    if (process.env.THREAD_CAD_QA_DIR)
      await writeFile(join(process.env.THREAD_CAD_QA_DIR,file.name),new Uint8Array(bytes));
  }
});

test('hollow male: exact cylindrical through bore survives STEP round-trip; unchanged female', async () => {
  const p=deriveCad({...config,bore:20});
  const files=exportCad(p,'stp','both');
  const axis=makeLine([0,0,-1],[0,0,p.length+1]);
  try {
    for (const {name,blob} of files) {
      const male=name.includes('Male');
      assert.equal(name.includes('-B20'),male);
      const body=await blob.text();
      assert.equal((body.match(/= MANIFOLD_SOLID_BREP\(/g)||[]).length,1);
      const s=await importSTEP(blob);
      try {
        assert.ok(s instanceof Solid,'one imported solid');
        const expected=male?profileArea(p,0)-Math.PI*(p.bore/2)**2
          :Math.PI*p.outer**2-profileArea(p,p.clearance);
        assert.ok(Math.abs(measureVolume(s)-expected*p.length)<.02);
        const radialDistance=measureDistanceBetween(axis,s);
        assert.ok(Math.abs(radialDistance-(male?p.bore/2:p.R-p.depth+p.clearance))<.002);
        if (male) {
          const surfaces=s.faces;
          try {
            assert.equal(surfaces.filter(f=>f.geomType==='CYLINDRE').length,1);
            const planes=surfaces.filter(f=>f.geomType==='PLANE');
            assert.equal(planes.length,2);
            for (const plane of planes) {
              const holes=plane.clone().innerWires();
              try {assert.equal(holes.length,1);}
              finally {holes.forEach(w=>w.delete());}
            }
          } finally {surfaces.forEach(f=>f.delete());}
        }
        if (male && process.env.THREAD_CAD_QA_DIR)
          await writeFile(join(process.env.THREAD_CAD_QA_DIR,name),body);
      } finally {s.delete();}
    }
  } finally {axis.delete();}
});

test('hollow STL has a clear axis, closed orientable walls and the expected net material', async () => {
  const p=deriveCad({...config,bore:26});
  const [{name,blob}]=exportCad(p,'stl','male');
  const bytes=await blob.arrayBuffer();
  const {axisHits,volume,zMin,zMax}=meshInfo(bytes);
  assert.equal(axisHits,0);
  assert.ok(Math.abs(zMin)<.002 && Math.abs(zMax-p.length)<.002);
  const expected=p.length*(profileArea(p,0)-Math.PI*(p.bore/2)**2);
  assert.ok(Math.abs(volume/expected-1)<.01);
  if (process.env.THREAD_CAD_QA_DIR)
    await writeFile(join(process.env.THREAD_CAD_QA_DIR,name),new Uint8Array(bytes));
});

test('both lead-ins export actual conical faces and watertight STL',async()=>{
  const changed={...config,maleChamfer:.8,femaleChamfer:1.25,bore:12};
  const g=deriveCad(changed), original=deriveCad({...changed,maleChamfer:0,femaleChamfer:0});
  assert.throws(()=>deriveCad({...changed,femaleChamfer:4}),/倒角/);
  for (const piece of ['male','female']) {
    const a=buildSolid(original,piece), b=buildSolid(g,piece);
    assert.ok(measureVolume(a)-measureVolume(b)>1);
    assert.ok(b.faces.some(f=>f.geomType==='CONE'));
    const step=await b.blobSTEP().text();
    assert.match(step,/CONICAL_SURFACE/);
    const restored=await importSTEP(new Blob([step]));
    assert.ok(Math.abs(measureVolume(restored)-measureVolume(b))<.03);
    const mesh=meshInfo(await b.blobSTL({binary:true,tolerance:.025,angularTolerance:.18}).arrayBuffer());
    assert.ok(Math.abs(mesh.zMin)<.002 && Math.abs(mesh.zMax-g.length)<.002);
    assert.equal(mesh.axisHits,0);
    [a,b,restored].forEach(o=>o.delete());
  }
});

test('adjustable index marks cut opposed edge notches in the same radial direction',async()=>{
  const {alignmentMarks,markPocketArea}=await import('./alignment-mark.js');
  const source={...config,diameter:59,pitch:3,depth:.8,bore:55,clearance:.5,wall:1,length:6};
  const legacy=deriveCad(source);
  const g=deriveCad({...source,alignmentMark:true,alignmentMarkDiameter:1.2});
  assert.throws(()=>deriveCad({...source,alignmentMark:true,alignmentMarkDiameter:1.6}),/直径/);
  assert.throws(()=>deriveCad({...source,wall:.5,alignmentMark:true}),/端面太窄/);
  const mark=alignmentMarks(g);
  assert.equal(mark.diameter,1.2);
  assert.equal(mark.male,27.5);
  assert.equal(mark.female,31);
  for(const name of ['male','female']) {
    const b=buildSolid(legacy,name), a=buildSolid(g,name);
    const expected=markPocketArea(mark,name)*mark.depth;
    assert.ok(Math.abs(measureVolume(b)-measureVolume(a)-expected)<.003);
    const floor=a.faces.find(f=>f.geomType==='PLANE' && Math.abs(f.center.z-(g.length-mark.depth))<1e-5);
    assert.ok(floor,'end-face notch floor exists');
    assert.ok(Math.abs(floor.center.y)<1e-5,'notch bisector lies on +X ray');
    assert.ok(name==='male'?floor.center.x>mark.male:floor.center.x<mark.female);
    const step=await a.blobSTEP().text();
    assert.match(step,/MANIFOLD_SOLID_BREP/);
    const restored=await importSTEP(new Blob([step]));
    assert.ok(Math.abs(measureVolume(restored)-measureVolume(a))<.03);
    const mesh=meshInfo(await a.blobSTL({binary:true,tolerance:.025,angularTolerance:.18}).arrayBuffer());
    assert.ok(Math.abs(mesh.zMax-g.length)<.002);
    assert.equal(mesh.axisHits,0);
    b.delete();a.delete();restored.delete();
  }
});
test('solid male uses a top face dot and does not cut the teeth',async()=>{
  const {alignmentMarks,markPocketArea}=await import('./alignment-mark.js');
  const g=deriveCad({...config,alignmentMark:true,alignmentMarkDiameter:2});
  const mark=alignmentMarks(g);
  assert.equal(mark.maleEdge,false);
  const s=buildSolid(g,'male');
  const nominal=g.length*profileArea(g,0);
  assert.ok(Math.abs(nominal-measureVolume(s)-markPocketArea(mark,'male')*mark.depth)<.03);
  s.delete();
});

test('circular end edges have independent conical cuts and keep the alignment face', async () => {
  const source={...config,diameter:59,pitch:3,depth:.8,bore:55,clearance:.5,wall:1,length:6,
    maleChamfer:.8,femaleChamfer:.6,alignmentMark:true,alignmentMarkDiameter:1.2};
  const copy={...source,maleBoreChamfer:.45,femaleOuterChamfer:.55};
  const g=deriveCad(copy), base=deriveCad(source);
  assert.throws(()=>deriveCad({...copy,bore:0}),/通孔口倒角/);
  assert.throws(()=>deriveCad({...copy,maleBoreChamfer:1}),/倒角/);
  assert.throws(()=>deriveCad({...copy,femaleOuterChamfer:.8}),/外缘倒角/);
  for(const piece of ['male','female']){
    const male=piece==='male';
    const plain=buildSolid(base,piece), changed=buildSolid(g,piece);
    const r=male?g.bore/2:g.outer, c=male?g.maleBoreChamfer:g.femaleOuterChamfer;
    const expected=Math.PI*c*c*(r+(male?1:-1)*c/3);
    assert.ok(Math.abs(measureVolume(plain)-measureVolume(changed)-expected)<.025);
    const step=await changed.blobSTEP().text();
    assert.ok((step.match(/CONICAL_SURFACE/g)||[]).length>=2,'entry and rim are both conical surfaces');
    const restored=await importSTEP(new Blob([step]));
    assert.ok(Math.abs(measureVolume(restored)-measureVolume(changed))<.03);
    const mesh=meshInfo(await changed.blobSTL({binary:true,tolerance:.025,angularTolerance:.18}).arrayBuffer());
    assert.ok(Math.abs(mesh.zMin)<.002 && Math.abs(mesh.zMax-g.length)<.002);
    assert.equal(mesh.axisHits,0);
    [plain,changed,restored].forEach(s=>s.delete());
  }
});

test('all eight chamfers coexist with index marks and export separately on both ends',async()=>{
  const cfg={...config,diameter:59,pitch:3,depth:.8,bore:55,clearance:.5,wall:1,length:6,
    maleChamfer:.45,maleRearChamfer:.55,maleBoreChamfer:.25,maleBoreRearChamfer:.3,
    femaleChamfer:.6,femaleRearChamfer:.65,femaleOuterChamfer:.35,femaleOuterEntryChamfer:.4,
    alignmentMark:true,alignmentMarkDiameter:1.2};
  assert.throws(()=>deriveCad({...cfg,femaleOuterEntryChamfer:.7}),/对位缺口/);
  assert.throws(()=>deriveCad({...cfg,femaleChamfer:1.4}),/倒角/);
  const g=deriveCad(cfg);
  for(const part of ['male','female']){
    const s=buildSolid(g,part);
    const cones=s.faces.filter(f=>f.geomType==='CONE');
    assert.ok(cones.filter(f=>f.center.z<1).length>=2);
    assert.ok(cones.filter(f=>f.center.z>5).length>=2);
    const step=await s.blobSTEP().text();
    const restored=await importSTEP(new Blob([step]));
    assert.ok(Math.abs(measureVolume(restored)-measureVolume(s))<.03);
    const mesh=meshInfo(await s.blobSTL({binary:true,tolerance:.025,angularTolerance:.18}).arrayBuffer());
    assert.equal(mesh.axisHits,0);
    assert.ok(Math.abs(mesh.zMin)<.002&&Math.abs(mesh.zMax-6)<.002);
    [s,restored].forEach(o=>o.delete());
  }
});
