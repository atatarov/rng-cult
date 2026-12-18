import {randomInt} from 'node:crypto';
export const MAX_ATTEMPTS=6;
export const KARMA_STEP=0.15;
export function matchChance(channelCount,round=1){
  if(!Number.isInteger(channelCount)||channelCount<2)throw new Error('At least two channels are required.');
  if(round>=MAX_ATTEMPTS)return 1;
  return Math.min(1,1/channelCount+Math.max(0,round-1)*KARMA_STEP);
}
export function drawPair(channels,round,{pick=randomInt,roll=()=>randomInt(2**32)/2**32}={}){
  const n=channels.length, chance=matchChance(n,round), first=pick(n);
  // One uniform channel, then a match decision independent of its identity.
  // On failure select uniformly from all other channels.
  const second=chance===1||roll()<chance?first:(first+1+pick(n-1))%n;
  return [channels[first],channels[second]];
}
