import {test} from 'node:test';
import assert from 'node:assert/strict';
import {matchChance,drawPair,MAX_ATTEMPTS} from '../server/karma.js';
test('karma increases 15 percentage points and guarantees match by turn six',()=>{
  const values=Array.from({length:6},(_,i)=>Math.round(matchChance(8,i+1)*1000)/10);
  assert.deepEqual(values,[12.5,27.5,42.5,57.5,72.5,100]);
  for(let n=2;n<=30;n++){
    const channels=Array.from({length:n},(_,i)=>i*2+1);
    assert.equal(matchChance(n,1),1/n);
    assert.equal(matchChance(n,MAX_ATTEMPTS),1);
    const forced=drawPair(channels,6,{pick:()=>n-1,roll:()=>.999999});
    assert.deepEqual(forced,[channels[n-1],channels[n-1]]);
  }
});
test('all channels can win and all nonmatching pairs remain possible after removing channels',()=>{
  const channels=[1,2,5,7,10,12,16,19];
  for(let i=0;i<channels.length;i++){
    assert.deepEqual(drawPair(channels,1,{pick:()=>i,roll:()=>0}),[channels[i],channels[i]]);
    const seen=new Set();
    for(let j=0;j<channels.length-1;j++){
      let k=0;
      const [a,b]=drawPair(channels,1,{pick:()=>k++?j:i,roll:()=>.99});
      assert.equal(a,channels[i]);assert.notEqual(a,b);seen.add(b);
    }
    assert.equal(seen.size,channels.length-1);
  }
});
