const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const mod=(n,m)=>((n%m)+m)%m;
export const stopDuration=(settleMs,reverse)=>reverse?settleMs:Math.round(settleMs*.58);
export function channelAngle(channels,value){
  const i=channels.indexOf(value);
  return i<0||!channels.length?0:-i*360/channels.length;
}
export function motionAngle({channels,previous,value,phase,spinStartedAt,settleStartedAt,settleMs=2200,reverse=false,now}){
  const origin=channelAngle(channels,previous), target=channelAngle(channels,value);
  const direction=reverse?-1:1, speed=reverse?.28:.32;
  if(phase==='spinning')return origin+direction*speed*Math.max(0,now-spinStartedAt);
  if(phase!=='settling')return target;
  const start=origin+direction*speed*Math.max(0,settleStartedAt-spinStartedAt);
  const duration=Math.max(1,stopDuration(settleMs,reverse));
  const progress=clamp((now-settleStartedAt)/duration,0,1);
  // Continue in the same direction. At least one sufficient-length arc keeps the easing gradual.
  let distance=mod(direction*(target-start),360);
  const minimum=speed*duration/3;
  while(distance<minimum)distance+=360;
  const curve=1-(1-progress)**3;
  return start+direction*distance*curve;
}
export function isRevealed(phase,settleStartedAt,settleMs,reverse,now){
  if(phase==='spinning'||phase==='idle')return false;
  return phase!=='settling'||now>=settleStartedAt+stopDuration(settleMs,reverse);
}
