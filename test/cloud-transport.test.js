import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GameTransport} from '../cloudflare/transport.js';
import {createGame} from '../server/game.js';
const req=(s,event,data={})=>new Promise(resolve=>s.dispatch(event,data,resolve));
const attach=(transport,id,data={})=>{
  const events=[];
  const socket=transport.attach({send:m=>events.push(JSON.parse(m))},{id,...data});
  return {socket,events};
};
test('cloud transport shares gameplay and reconstructs room after hibernation',async()=>{
  let t=new GameTransport(),g=createGame(t,{externalClock:true,spinMs:5,settleMs:5,pick:()=>0,roll:()=>0});
  let a=attach(t,'a'),b=attach(t,'b');
  const A=await req(a.socket,'create',{name:'Host'});
  const B=await req(b.socket,'join',{code:A.code,name:'Friend'});
  assert.equal(B.state.players.length,2);
  await req(a.socket,'configureChannels',{operation:'replace',channels:[2,5,8]});
  await req(a.socket,'start');
  assert.equal((await req(b.socket,'effect',{type:'bless',channel:2})).ok,true);
  const state=structuredClone(g.rooms),aData=structuredClone(a.socket.data),bData=structuredClone(b.socket.data);
  t=new GameTransport();g=createGame(t,{rooms:state,externalClock:true,spinMs:5,settleMs:5,pick:()=>0,roll:()=>0});
  a=attach(t,'a',aData);b=attach(t,'b',bData);
  g.advance(Date.now()+1000);
  assert.equal(a.events.at(-1).data.phase,'settling');
  g.advance(Date.now()+1000);
  assert.equal(b.events.at(-1).data.winner,2);
  assert.equal(b.events.at(-1).data.actions.length,1);
  assert.equal((await req(a.socket,'outcome',{value:'success'})).ok,true);
});
