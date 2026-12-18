import {test} from 'node:test';
import assert from 'node:assert/strict';
import {baseSectorColors,wheelGradient,DIVIDER} from '../src/wheel-colors.js';
test('every adjacent base sector has a different color, including wraparound',()=>{
  for(let n=2;n<=30;n++){
    const colors=baseSectorColors(n);
    for(let i=0;i<n;i++)assert.notEqual(colors[i],colors[(i+1)%n]);
  }
});
test('divider exists on both sides of each sector even if all effects have identical colors',()=>{
  for(const n of [2,7,8,9,13,30]){
    const gradient=wheelGradient(Array.from({length:n},()=>({bless:true,curse:true})));
    assert.equal(gradient.split(DIVIDER).length-1,n*2);
    assert.equal(gradient.split('#a47839').length-1,n);
    assert.equal(gradient.split('#a3435b').length-1,n);
    assert.ok(!gradient.includes('NaN'));
  }
});
