import {DurableObject} from 'cloudflare:workers';
import {createGame} from '../server/game.js';
import {createDiscordAuth} from '../server/discord-auth.js';
import {createSocial,ritualRows} from '../server/social.js';
import {GameTransport} from './transport.js';

const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const authFor=env=>createDiscordAuth({clientId:env.DISCORD_CLIENT_ID,clientSecret:env.DISCORD_CLIENT_SECRET,botToken:env.DISCORD_BOT_TOKEN,signSessions:true});
const allowed=new Set(['create','join','joinActivity','joinQueue','leaveQueue','nextTurn','configureChannels','start','effect','outcome','cancel','leave']);
const socialEvents=new Set(['social:get','social:inspect','social:visibility','social:reset','social:delete','social:enable']);
const MAX_SOCKETS=120;
export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(path==='/health')return json({ok:true,discord:authFor(env).config().enabled,transport:'websocket',social:!!env.DB});
    if(path==='/api/discord/config')return json({...authFor(env).config(),publicOrigin:new URL(request.url).origin});
    if(path==='/ws'||path==='/api/discord/login')return env.GAME.getByName('rng-cult-v1').fetch(request);
    if(path.startsWith('/api/'))return json({error:'Неизвестный API.'},404);
    return env.ASSETS.fetch(request);
  }
};
export class GameHub extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);this.ctx=ctx;this.auth=authFor(env);
    this.transport=new GameTransport();this.social=env.DB?createSocial(env.DB):null;this.pending=new Map();this.retryAt=0;this.flushing=null;
    ctx.blockConcurrencyWhile(async()=>{
      const values=await ctx.storage.get(['rooms','socialOutbox','socialRetryAt']);
      const snapshot=values.get('rooms');
      this.pending=values.get('socialOutbox')||new Map();this.retryAt=values.get('socialRetryAt')||0;
      this.game=createGame(this.transport,{rooms:snapshot||new Map(),externalClock:true,maxRooms:20,onRitual:room=>{
        if(this.social)for(const row of ritualRows(room))this.pending.set(row.user_id+':'+row.ritual_id,row);
      }});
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
  async flushSocial(){
    if(!this.social||!this.pending.size||Date.now()<this.retryAt)return;
    if(this.flushing)return this.flushing;
    this.flushing=(async()=>{
      const batch=[...this.pending.entries()].slice(0,40);
      try{
        await this.social.record(batch.map(([,row])=>row));
        for(const [key,row] of batch){if(this.pending.get(key)===row)this.pending.delete(key);}
        this.retryAt=this.pending.size?Date.now()+1000:0;
      }catch{this.retryAt=Date.now()+30000;}
      await this.ctx.storage.put({socialOutbox:this.pending,socialRetryAt:this.retryAt});
    })().finally(()=>{this.flushing=null;});
    return this.flushing;
  }
  async socialCommand(s,m){
    const profile=s.data.discord?.profile;
    if(!profile||!this.social)return {ok:false,error:'Облачная статистика доступна после входа через Discord и настройки D1.'};
    const now=Date.now();
    if(now-(s.data.lastSocial||0)<700)return {ok:false,error:'Подождите немного.'};
    s.data.lastSocial=now;
    const id=profile.id;
    try{
      if(m.event==='social:inspect'){
        const room=this.game.rooms.get(s.data.room),target=room?.players.get(m.payload?.playerId);
        if(!target?.discordId)return {ok:false,error:'Профиль недоступен.'};
        const result=await this.social.profile(target.discordId,{publicOnly:target.discordId!==id,history:false});
        return {ok:true,profile:result};
      }
      if(m.event==='social:visibility'){
        if(typeof m.payload?.visible!=='boolean')return {ok:false,error:'Неверная настройка.'};
        await this.social.visibility(id,m.payload.visible);
      }else if(m.event==='social:reset'||m.event==='social:delete'){
        // Remove queued events for this user; the DB's stats_since guard prevents delayed replays.
        if(this.flushing)await this.flushing;
        for(const [key,row] of this.pending)if(row.user_id===id)this.pending.delete(key);
        if(m.event==='social:reset')await this.social.reset(id);
        else {await this.social.remove(id);s.data.statsDisabled=true;}
        await this.ctx.storage.put('socialOutbox',this.pending);
      }else if(m.event==='social:enable'){
        await this.social.upsert(profile);s.data.statsDisabled=false;
      }
      const result=await this.social.profile(id),board=await this.social.board();
      return {ok:true,profile:result,board,pending:this.pending.size>0};
    }catch(e){return {ok:false,error:'Статистика временно недоступна. Проверьте D1 или повторите позже.'};}
  }
  async save(){
    const snapshot=new Map([...this.game.rooms].map(([key,{timer,expiry,...room}])=>[key,room]));
    await this.ctx.storage.put({rooms:snapshot,socialOutbox:this.pending,socialRetryAt:this.retryAt});
    await this.flushSocial();
    const deadlines=[];
    for(const room of this.game.rooms.values()){if(room.endsAt)deadlines.push(room.endsAt);if(room.expiryAt)deadlines.push(room.expiryAt);}
    for(const ws of this.ctx.getWebSockets()){
      const data=ws.deserializeAttachment();if(data&&!data.ready&&data.deadline)deadlines.push(data.deadline);
    }
    if(this.pending.size&&this.social)deadlines.push(Math.max(Date.now()+1,this.retryAt||Date.now()+1000));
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
        if(discord&&this.social)try{await this.social.upsert(discord.profile);}catch{}
        ws.serializeAttachment(data);this.transport.attach(ws,data);
        ws.send(JSON.stringify({event:'connect'}));await this.save();
      }catch(e){try{ws.send(JSON.stringify({event:'connect_error',data:e.status?e.message:'Ошибка входа.'}));ws.close(1008,'Authentication failed');}catch{}}
      return;
    }
    const s=this.transport.sockets.sockets.get(saved.id);if(!s)return;
    const now=Date.now();if(now-s.data.rateAt>=10000){s.data.rateAt=now;s.data.rateCount=0;}
    if(++s.data.rateCount>60){ws.close(1008,'Rate limit');return;}
    if((!allowed.has(m.event)&&!socialEvents.has(m.event))||typeof m.id!=='string'||m.id.length>60)return;
    if(socialEvents.has(m.event)){
      const result=await this.socialCommand(s,m);
      try{ws.serializeAttachment({...s.data,joined:s.joined});ws.send(JSON.stringify({ack:m.id,data:result}));}catch{}
      return;
    }
    if(m.event==='start'&&this.pending.size>1500){ws.send(JSON.stringify({ack:m.id,data:{ok:false,error:'Очередь статистики заполнена. Повторите позже.'}}));return;}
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
