import {DurableObject} from 'cloudflare:workers';
import {createGame} from '../server/game.js';
import {createDiscordAuth} from '../server/discord-auth.js';
import {GameTransport} from './transport.js';

const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const authFor=env=>createDiscordAuth({clientId:env.DISCORD_CLIENT_ID,clientSecret:env.DISCORD_CLIENT_SECRET,botToken:env.DISCORD_BOT_TOKEN,signSessions:true});
const allowed=new Set(['create','join','joinActivity','joinQueue','leaveQueue','nextTurn','configureChannels','start','effect','outcome','cancel','leave']);
const MAX_SOCKETS=120;
export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(path==='/health')return json({ok:true,discord:authFor(env).config().enabled,transport:'websocket'});
    if(path==='/api/discord/config')return json({...authFor(env).config(),publicOrigin:new URL(request.url).origin});
    if(path==='/ws'||path==='/api/discord/login')return env.GAME.getByName('rng-cult-v1').fetch(request);
    if(path.startsWith('/api/'))return json({error:'Неизвестный API.'},404);
    return env.ASSETS.fetch(request);
  }
};
export class GameHub extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);this.ctx=ctx;this.auth=authFor(env);
    this.transport=new GameTransport();
    ctx.blockConcurrencyWhile(async()=>{
      const snapshot=await ctx.storage.get('rooms');
      this.game=createGame(this.transport,{rooms:snapshot||new Map(),externalClock:true,maxRooms:20});
      // Reconstruct connection metadata and room subscriptions after hibernation.
      for(const ws of ctx.getWebSockets()){
        const data=ws.deserializeAttachment();
        if(data?.id&&data.ready){const s=this.transport.attach(ws,data);s.joined=data.joined||null;}
      }
      // A deployment or abrupt socket loss can leave stale presence in storage.
      for(const room of this.game.rooms.values()){
        for(const player of room.players.values()){
          if(player.online&&!this.transport.sockets.sockets.has(player.socket)){
            player.online=false;player.socket=null;
          }
        }
        if(![...room.players.values()].some(p=>p.online)){
          room.expiryAt??=Date.now()+30*60*1000;
          if(['spinning','settling','pause'].includes(room.phase)){room.phase='idle';room.endsAt=null;room.ritualId=null;room.winner=null;room.actions=[];room.round=0;room.pair=null;room.outcome=null;room.ritualHost=null;room.participantIds=new Set();}
        }
      }
    });
  }
  async save(){
    const snapshot=new Map([...this.game.rooms].map(([key,{timer,expiry,...room}])=>[key,room]));
    const deadlines=[];
    for(const room of snapshot.values()){if(room.endsAt)deadlines.push(room.endsAt);if(room.expiryAt)deadlines.push(room.expiryAt);}
    for(const ws of this.ctx.getWebSockets()){
      const data=ws.deserializeAttachment();if(data&&!data.ready&&data.deadline)deadlines.push(data.deadline);
    }
    await this.ctx.storage.put('rooms',snapshot);
    if(deadlines.length)await this.ctx.storage.setAlarm(Math.max(Date.now()+1,Math.min(...deadlines)));
    else await this.ctx.storage.deleteAlarm();
  }
  async fetch(request){
    const path=new URL(request.url).pathname;
    if(path==='/api/discord/login'){
      if(request.method!=='POST')return json({error:'Method not allowed'},405);
      const n=Number(request.headers.get('content-length')||0);if(n>8192)return json({error:'Request too large'},413);
      // Persist the coarse global rate limit across hibernation.
      const window=Math.floor(Date.now()/60000),rate=await this.ctx.storage.get('loginRate')||{};
      if(rate.window===window&&rate.count>=60)return json({error:'Слишком много попыток входа.'},429);
      await this.ctx.storage.put('loginRate',{window,count:rate.window===window?rate.count+1:1});
      try{
        const body=await request.text();if(body.length>8192)return json({error:'Request too large'},413);
        return json(await this.auth.login(JSON.parse(body)));
      }catch(e){return json({error:e.status?e.message:'Ошибка авторизации Discord.'},e.status||400);}
    }
    if(path!=='/ws'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return json({error:'WebSocket required'},426);
    if(this.ctx.getWebSockets().length>=MAX_SOCKETS)return json({error:'Сервер заполнен.'},503);
    const [client,server]=Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({id:crypto.randomUUID(),ready:false,deadline:Date.now()+15000});
    await this.save();
    return new Response(null,{status:101,webSocket:client});
  }
  async webSocketMessage(ws,message){
    const saved=ws.deserializeAttachment();
    if(!saved||typeof message!=='string'||message.length>8192){ws.close(1008,'Invalid message');return;}
    let m;try{m=JSON.parse(message);}catch{ws.close(1008,'Invalid JSON');return;}
    if(!m||typeof m!=='object')return;
    if(!saved.ready){
      if(m.event!=='hello'||saved.authenticating||Date.now()>saved.deadline){ws.close(1008,'Authentication required');return;}
      ws.serializeAttachment({...saved,authenticating:true});
      try{
        const discord=m.token==null?null:await this.auth.authenticate(m.token);
        if(!this.ctx.getWebSockets().includes(ws)||ws.readyState!==1)return;
        const data={id:saved.id,ready:true,discord,room:null,player:null,rateAt:Date.now(),rateCount:0};
        ws.serializeAttachment(data);this.transport.attach(ws,data);
        ws.send(JSON.stringify({event:'connect'}));await this.save();
      }catch(e){try{ws.send(JSON.stringify({event:'connect_error',data:e.status?e.message:'Ошибка входа.'}));ws.close(1008,'Authentication failed');}catch{}}
      return;
    }
    const s=this.transport.sockets.sockets.get(saved.id);if(!s)return;
    const now=Date.now();if(now-s.data.rateAt>=10000){s.data.rateAt=now;s.data.rateCount=0;}
    if(++s.data.rateCount>60){ws.close(1008,'Rate limit');return;}
    if(!allowed.has(m.event)||typeof m.id!=='string'||m.id.length>60)return;
    this.game.advance(now);
    s.dispatch(m.event,m.payload,result=>{try{ws.send(JSON.stringify({ack:m.id,data:result}));}catch{}});
    // A replacement may change another socket's subscription.
    for(const socket of this.transport.sockets.sockets.values())socket.ws.serializeAttachment({...socket.data,joined:socket.joined});
    await this.save();
  }
  async webSocketClose(ws,code){
    const data=ws.deserializeAttachment();const s=this.transport.sockets.sockets.get(data?.id);
    if(s){s.disconnected();this.transport.sockets.sockets.delete(s.id);}
    try{if(code>=1000&&code<5000&&![1004,1005,1006,1015].includes(code))ws.close(code);else ws.close();}catch{}
    await this.save();
  }
  async webSocketError(ws){await this.webSocketClose(ws,1011);}
  async alarm(){
    this.game.advance();
    for(const ws of this.ctx.getWebSockets()){
      const data=ws.deserializeAttachment();
      if(data&&!data.ready&&data.deadline&&data.deadline<=Date.now()){ws.serializeAttachment({...data,deadline:null});try{ws.close(1008,'Authentication timeout');}catch{}}
    }
    await this.save();
  }
}
