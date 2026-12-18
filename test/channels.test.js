import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseChannels} from '../src/channels.js';
test('parses nonconsecutive channels, ranges and duplicate numbers',()=>{
  assert.deepEqual(parseChannels('8,1, 2; 5 7-9'),[1,2,5,7,8,9]);
  assert.deepEqual(parseChannels('20–22'),[20,21,22]);
  assert.deepEqual(parseChannels('17'),[17]);
});
test('rejects invalid numbers and ranges',()=>{
  for(const s of ['','0','1000','4-2','1-31','0-2','999-1000','a','999999999999999999-999999999999999999']) assert.throws(()=>parseChannels(s));
});
