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

test('completed Discord rituals emit authoritative records, late outcome updates, cancellation emits none',async()=>{
  const {ritualRows}=await import('../server/social.js');
  const t=new GameTransport(),records=[];
  const g=createGame(t,{externalClock:true,spinMs:5,settleMs:5,pick:()=>0,roll:()=>0,onRitual:r=>records.push(ritualRows(r))});
  const a=attach(t,'a',{discord:{instanceId:'test',profile:{id:'100000000000000002',name:'Host'}}});
  const b=attach(t,'b',{discord:{instanceId:'test',profile:{id:'100000000000000003',name:'Friend'}}});
  await req(a.socket,'joinActivity');await req(b.socket,'joinActivity');
  await req(a.socket,'configureChannels',{operation:'replace',channels:[2,5]});
  await req(a.socket,'start');await req(a.socket,'cancel');assert.equal(records.length,0);
  await req(a.socket,'start');await req(b.socket,'effect',{type:'bless',channel:2});
  g.advance(Date.now()+1000);g.advance(Date.now()+1000);
  assert.equal(records.length,1);assert.equal(records[0].length,2);
  assert.equal(records[0].find(x=>x.user_id==='100000000000000003').winner_bless,1);
  await req(a.socket,'outcome',{value:'success'});
  assert.equal(records.length,2);assert.equal(records[0][0].ritual_id,records[1][0].ritual_id);assert.equal(records[1][0].outcome,'success');
});
