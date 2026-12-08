import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
// Browser imports stylesheet via Vite; run the real module independent of CSS layout here.
const source=(await readFile(new URL('./section-grid.js',import.meta.url),'utf8')).replace("import './section-grid.css';", '');
const {installSectionGrid}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
function harness() {
  const storage=new Map(), cls={add(){},remove(){}};
  globalThis.localStorage = {getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  globalThis.Option=class {};
  globalThis.MutationObserver=globalThis.ResizeObserver=class{observe(){} disconnect(){}};
  const fixture=() => {
    const menu={add(){},addEventListener:(k,h)=>{menu[k]=h;}},toggle={lastElementChild:{},setAttribute(){},addEventListener:(k,h)=>{toggle[k]=h;}};
    const stage={classList:cls,append(){}},bar={setAttribute(){},querySelector:q=>q==='select'?menu:toggle,remove(){}};
    globalThis.document={createElement:()=>bar};
    let zoom=1;
    const svg={closest:()=>stage,querySelector:()=>null,getScreenCTM:()=>({a:zoom,d:zoom,e:0,f:0}),
      getBoundingClientRect:()=>({left:0,right:600,top:0,bottom:430,width:600,height:430})};
    let changes=0;
    const api=installSectionGrid(svg,{onChange:()=>changes++});
    return {api,menu,toggle,changes:()=>changes,zoom:n=>zoom=n};
  };
  return fixture;
}
test('radial, axial, signed, finer spacing, free drag, persistence and reset',()=>{
  const make=harness(),h=make();
  assert.equal(h.changes(),0);
  assert.deepEqual(h.api.settings,{spacing:.5,enabled:true});
  assert.equal(h.api.snap(7.74,'diameter'),8);
  assert.equal(h.api.snap(7.74,'length'),7.5);
  h.menu.value='.1';h.menu.change();
  assert.equal(h.api.snap(.35,'length'),.4);
  assert.equal(h.api.snap(-.35,'length'),-.4);
  assert.equal(h.api.snap(.3,'diameter'),.4);
  h.toggle.click();
  assert.equal(h.api.snap(4.83459,'diameter'),4.83459);
  assert.deepEqual(make().api.settings,{spacing:.1,enabled:false});
  h.api.reset();
  assert.deepEqual(make().api.settings,{spacing:.5,enabled:true});
  assert.equal(h.changes(),3);
});
test('lattice is physical, registered to origin and decimated when crowded',()=>{
  const h=harness()(),params={scale:10,cx:300,base:337};
  // At nominal zoom a selected .5mm grid is 5px; every second line is drawn.
  const low=h.api.markup(params);
  assert.match(low,/pointer-events="none"/);
  assert.match(low,/M300 0V430/);
  assert.match(low,/M0 337H600/);
  assert.match(low,/M310 0V430/);
  assert.doesNotMatch(low,/M305 0V430/);
  assert.match(h.menu.title,/每 2 格/);
  h.zoom(2);
  const high=h.api.markup({...params,cx:150,base:137});
  assert.match(high,/M155 0V215/);
  assert.match(high,/M0 142H300/);
  assert.doesNotMatch(h.menu.title,/每 2 格/);
  assert.equal(h.api.snap(.74,'length'),.5);
});
