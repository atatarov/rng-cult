import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {io as client} from 'socket.io-client';
import {createDiscordAuth,attachDiscord} from '../server/discord-auth.js';
import {createGame} from '../server/game.js';
const appId='100000000000000001', aId='100000000000000002', bId='100000000000000003', cId='100000000000000004';
function mockAuth(options={}){
  return createDiscordAuth({clientId:appId,clientSecret:'test-secret',botToken:'test-bot',delay:async()=>{},...options,fetchImpl:async(url,options)=>{
    if(url.endsWith('/oauth2/token')){
      assert.equal(options.method,'POST');
      assert.equal(options.body.get('client_secret'),'test-secret');
      assert.equal(options.body.get('grant_type'),'authorization_code');
      assert.equal(options.body.get('client_id'),appId);
      return Response.json({access_token:options.body.get('code'),expires_in:3600});
    }
    if(url.endsWith('/users/@me')){
      const id=options.headers.Authorization.replace('Bearer ','');
      return Response.json({id,username:'test-user',global_name:'Player '+id.slice(-1)});
    }
    assert.equal(options.headers.Authorization,'Bot test-bot');
    const instance_id=url.split('/').at(-1);
    const users=instance_id==='room-1'?[aId,bId]:instance_id==='room-2'?[cId]:[];
    return Response.json({application_id:appId,instance_id,users});
  }});
}
const req=(s,event,data={})=>new Promise(resolve=>s.emit(event,data,resolve));
test('Discord auth requires config, exchanges code and verifies participant identity',async()=>{
  const disabled=createDiscordAuth();
  assert.deepEqual(disabled.config(),{enabled:false,clientId:null});
  await assert.rejects(disabled.login({}),{status:503});
  const auth=mockAuth();
  assert.deepEqual(auth.config(),{enabled:true,clientId:appId});
  const a=await auth.login({code:aId,instanceId:'room-1'});
  assert.equal(a.profile.id,aId);
  assert.notEqual(a.sessionToken,a.access_token);
  const verified=await auth.authenticate(a.sessionToken);
  assert.deepEqual(verified,{instanceId:'room-1',profile:a.profile});
  await assert.rejects(auth.authenticate('fake'),{status:401});
  const forged=await auth.login({code:aId,instanceId:'room-2'});
  await assert.rejects(auth.authenticate(forged.sessionToken),{status:403});
});
test('Discord players join the same private instance, reconnect by account, and cannot spoof rooms',async t=>{
  const app=express(),http=createServer(app),io=new Server(http);
  app.use(express.json());attachDiscord(app,io,mockAuth());createGame(io);
  await new Promise(r=>http.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+http.address().port, sockets=[];
  t.after(()=>{sockets.forEach(s=>s.close());io.close();});
  async function login(code,instanceId){
    const res=await fetch(url+'/api/discord/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,instanceId})});
    assert.equal(res.status,200);return res.json();
  }
  async function connect(token){
    const s=client(url,{autoConnect:false,auth:token?{activityToken:token}:{},reconnection:false});
    sockets.push(s);
    await new Promise((resolve,reject)=>{s.once('connect',resolve);s.once('connect_error',reject);s.connect();});
    return s;
  }
  const al=await login(aId,'room-1'),bl=await login(bId,'room-1'),cl=await login(cId,'room-2');
  const a=await connect(al.sessionToken), b=await connect(bl.sessionToken), c=await connect(cl.sessionToken), guest=await connect();
  const A=await req(a,'joinActivity'),B=await req(b,'joinActivity',{instanceId:'room-2',name:'Fake'}),C=await req(c,'joinActivity');
  assert.equal(A.ok,true);assert.equal(B.ok,true);assert.equal(C.ok,true);
  assert.equal(A.code,B.code);assert.notEqual(A.code,C.code);
  assert.equal(B.state.activity,true);assert.equal(B.state.players.length,2);
  assert.equal(B.state.players.find(p=>p.id===B.id).name,'Player 3');
  assert.equal(JSON.stringify(B.state).includes(bId),false);
  assert.equal((await req(guest,'join',{code:A.code,name:'Guest'})).ok,false);
  assert.equal((await req(guest,'joinActivity',{instanceId:'room-1'})).ok,false);
  assert.equal((await req(a,'create',{name:'Guest'})).ok,false);
  a.close();
  const a2=await connect(al.sessionToken),A2=await req(a2,'joinActivity');
  assert.equal(A2.id,A.id);assert.equal(A2.code,A.code);assert.equal(A2.state.players.length,2);
  const forged=await login(aId,'room-2');
  await assert.rejects(connect(forged.sessionToken),/не подтвердил участие/);
});

test('signed Cloudflare session survives recreation and rejects tampering',async()=>{
 const a=mockAuth({signSessions:true}),b=mockAuth({signSessions:true});
 const token=await a.login({code:aId,instanceId:'room-1'});
 assert.equal((await b.authenticate(token.sessionToken)).profile.id,aId);
 await assert.rejects(b.authenticate(token.sessionToken+'x'),{status:401});
});
