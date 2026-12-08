import {strict as a} from 'node:assert';
import {editDimension as e,dimValue as v, fitLockedOuter, lockedDiameterRange} from './direct-dim.js';
const g={diameter:30,depth:1,wall:2.8,clearance:.2,pitch:4,flankDeg:50,length:12};
const near=(x,y)=>a.ok(Math.abs(x-y)<1e-6,`${x} ≠ ${y}`);
const aa=e(g,'maleMajor',30.4);
near(v(aa,'maleMajor'),30.4); near(v(aa,'maleMinor'),28.4); near(aa.depth,1); near(aa.clearance,.2); near(v(aa,'femaleOuter'),36.4);
const bb=e(g,'maleMinor',28.3);
near(bb.diameter,30.3); near(bb.depth,1);
const cc=e(g,'femaleOuter',37);
near(cc.wall,3.3); near(cc.clearance,.2);
const dd=e(g,'femaleInner',28.6);
near(dd.clearance,.3); near(dd.wall,2.7); near(v(dd,'femaleOuter'),36);
near(e(g,'flankDeg',55).flankDeg,55);
a.equal(e(g,'depth',NaN),null);
near(v(e(g,'bore',12),'bore'),12);
console.log('Four derived dimensions, linked fields, tooth edit, invalid value: PASS');

const locked=v(g,'femaleOuter');
const fixed=fitLockedOuter(e(g,'maleMajor',32),locked,.5,20);
near(fixed.wall,1.8);
near(v(fixed,'femaleOuter'),locked);
near(fixed.clearance,.2);
near(fixed.depth,1);
const movedClearance=fitLockedOuter(e(fixed,'clearance',.45),locked,.5,20);
near(movedClearance.wall,1.55);
near(v(movedClearance,'femaleOuter'),locked);
const [small,large]=lockedDiameterRange(g,locked,.5,20);
near(small,-4.4); near(large,34.6);
near(fitLockedOuter(e(g,'maleMajor',large),locked,.5,20).wall,.5);
a.equal(fitLockedOuter(e(g,'maleMajor',large+.01),locked,.5,20),null);
a.equal(fitLockedOuter(g,null,.5,20),g);

import {chamferDragDirection, chamferDragProjection} from './chamfer.js';
const chamferDirections = {
  maleChamfer:[-1,-1], maleRearChamfer:[-1,1],
  maleBoreChamfer:[1,-1], maleBoreRearChamfer:[1,1],
  femaleChamfer:[1,1], femaleRearChamfer:[1,-1],
  femaleOuterChamfer:[-1,-1], femaleOuterEntryChamfer:[-1,1],
};
for (const [key,[rightX,y]] of Object.entries(chamferDirections)) {
  for (const side of [-1,1]) {
    const x=rightX*side;
    a.deepEqual(chamferDragDirection(key,side),{x,y,cursor:x===y?'nwse-resize':'nesw-resize'});
    const d={x:x*5,y:y*5};
    near(chamferDragProjection(d.x*2,d.y*2,d),2);
    near(chamferDragProjection(-d.x*2,-d.y*2,d),-2);
    near(chamferDragProjection(d.y,-d.x,d),0);
  }
}
