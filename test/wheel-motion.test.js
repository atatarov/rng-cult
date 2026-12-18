import {test} from 'node:test';
import assert from 'node:assert/strict';
import {motionAngle,channelAngle,stopDuration,isRevealed} from '../src/wheel-motion.js';
const equivalent=(a,b)=>Math.abs(Math.sin((a-b)*Math.PI/360))<1e-8;
test('wheels continue smoothly into stopping and land on server-selected sectors',()=>{
  const base={channels:[1,2,5,7,9],previous:7,value:2,spinStartedAt:10000,settleStartedAt:16000,settleMs:2200};
  for(const reverse of [false,true]){
    const args={...base,reverse},d=stopDuration(base.settleMs,reverse);
    const start=motionAngle({...args,phase:'spinning',now:base.settleStartedAt});
    assert.equal(start,motionAngle({...args,phase:'settling',now:base.settleStartedAt}));
    let last=start;
    for(let i=1;i<=10;i++){
      const next=motionAngle({...args,phase:'settling',now:base.settleStartedAt+d*i/10});
      assert.ok(reverse?next<=last:next>=last);
      last=next;
    }
    assert.ok(equivalent(last,channelAngle(base.channels,2)));
    assert.equal(isRevealed('settling',base.settleStartedAt,base.settleMs,reverse,base.settleStartedAt+d-1),false);
    assert.equal(isRevealed('settling',base.settleStartedAt,base.settleMs,reverse,base.settleStartedAt+d),true);
  }
  assert.ok(stopDuration(2200,false)<stopDuration(2200,true));
});
