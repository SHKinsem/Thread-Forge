import {strict as assert} from 'node:assert'
import {estimateStrength} from './strength.js'
const g={diameter:30,pitch:4,depth:1,wall:2.8,length:12,flankDeg:50,clearance:.2}
const print={material:'PLA',lineWidth:.45,layerHeight:.2,wallCount:3,infill:20}
const s=estimateStrength(g,print)
assert.equal(s.count,2)
assert.equal(s.scenarios.length,4)
assert.ok(s.force>0&&s.force<2000)
assert.ok(estimateStrength(g,{...print,material:'PETG'}).force<s.force)
assert.ok(estimateStrength(g,{...print,wallCount:1}).force<s.force)
assert.equal(estimateStrength(g,{...print,infill:80}).force,s.force)
assert.ok(estimateStrength({...g,clearance:.5},print).scenarios[0].force<s.scenarios[0].force)
assert.equal(estimateStrength({...g,clearance:1},print).force,null)
assert.equal(estimateStrength({...g,length:6},print).force,null)
assert.equal(estimateStrength({...g,flankDeg:70},print).force,null)
console.log('strength checks: baseline, material/walls, no credit to infill, clearance, overlap and invalid teeth PASS',s.scenarios)

const solid=estimateStrength({...g,bore:0},print)
assert.deepEqual(solid,s)
const wide=estimateStrength({...g,bore:27},print)
const root=g.diameter/2-g.depth
assert.ok(wide.warnings.some(w=>w.includes('公件牙底到通孔')))
assert.ok(Math.abs(wide.scenarios[2].force-Math.PI*(root**2-13.5**2)*12)<1e-8)
for(const i of [0,1,3]) assert.equal(wide.scenarios[i].force,s.scenarios[i].force)
assert.equal(estimateStrength({...g,bore:10},print).scenarios[2].force,s.scenarios[2].force)
for(const bore of [28,28.1,-1,NaN,Infinity,null]) assert.equal(estimateStrength({...g,bore},print).force,null)
