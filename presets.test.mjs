import test from 'node:test';
import assert from 'node:assert/strict';
import {exportConfig,importConfig,readStore,writeStore,normalizeConfig} from './presets.js';
const schema={diameter:{min:6,max:150},note:{options:['male','female']},optional:{min:.1,max:100,optional:true}};
const value={diameter:37.37,note:'male',optional:null};
test('portable JSON round-trips and rejects wrong version and invalid value',()=>{
  assert.deepEqual(importConfig(exportConfig(value),schema),value);
  assert.throws(()=>importConfig(exportConfig({...value,diameter:'37'}),schema));
  assert.throws(()=>importConfig('{"format":"thread-forge-config","version":2}',schema));
  assert.deepEqual(normalizeConfig({...value,extra:'ignored'},schema),value);
});
test('current configuration and 5 slots survive restart; invalid slots are isolated',()=>{
  const storage={setItem(k,v){this[k]=v;},getItem(k){return this[k]??null;}};
  const verify=config=>{if(config.diameter===7) throw Error('invalid geometry');};
  writeStore(storage,{current:value,slots:[{name:'A',config:value},null,{name:'bad',config:{...value,diameter:7}}]});
  const result=readStore(storage,schema,verify);
  assert.deepEqual(result.current,value);
  assert.equal(result.slots.length,5);
  assert.equal(result.slots[0].name,'A');
  assert.equal(result.slots[2],null);
  assert.equal(readStore(null,schema,verify).current,null);
});

test('older preset files omit the lock; newer ones preserve it',()=>{
  const extended={...schema,lockedOuter:{nullable:true,min:7,max:194}};
  assert.equal(importConfig(exportConfig(value),extended).lockedOuter,null);
  assert.equal(importConfig(exportConfig({...value,lockedOuter:42}),extended).lockedOuter,42);
  assert.throws(()=>importConfig(exportConfig({...value,lockedOuter:0}),extended));
});
