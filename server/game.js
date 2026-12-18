import {avatarUrl} from './social.js';
import {drawPair,matchChance,MAX_ATTEMPTS} from './karma.js';
import {DEFAULT_CHANNELS} from '../src/channels.js';
import { randomInt, randomUUID, randomBytes } from 'node:crypto';
const code = () => randomBytes(4).toString('hex').toUpperCase().slice(0,6);
export function createGame(io, {spinMs=6000, pauseMs=1500, settleMs=2200, pick=randomInt, roll=()=>randomInt(2**32)/2**32, rooms=new Map(), externalClock=false, maxRooms=100, onRitual=()=>{}}={}) {
  const fail = msg => { throw new Error(msg); };
  const cleanName = name => String(name || '').trim().slice(0,24);
  const view = r => ({
    code:r.code, activity:!!r.activityInstance, host:r.host, owner:r.owner, turn:r.turn, queue:[...r.queue], ritualHost:r.ritualHost, players:[...r.players.values()].map(({id,name,online,discordId,avatar})=>({id,name,online,avatar:avatarUrl(discordId,avatar)})),
    channels:r.channels, draftChannels:r.draftChannels, phase:r.phase, round:r.round, endsAt:r.endsAt, pair:r.pair, spinFrom:r.spinFrom, spinStartedAt:r.spinStartedAt, settleStartedAt:r.settleStartedAt, spinMs, settleMs, pauseMs, serverNow:Date.now(),
    actions:r.actions, logs:r.logs, ritualId:r.ritualId, outcome:r.outcome,
    startedAt:r.startedAt, winner:r.winner, karma:{maxAttempts:MAX_ATTEMPTS,chance:matchChance(Math.max(2,r.phase==='idle'?r.draftChannels.length:r.channels.length),Math.max(1,r.round+(r.phase==='pause'?1:0)))}, participantIds:[...(r.participantIds||[])]
  });
  const send = r => io.to(r.code).emit('state',view(r));
  const log = (r,text) => {r.logs=[{id:randomUUID(),text},...r.logs].slice(0,35);};
  const timer = (r,ms,fn) => {if(externalClock)return;clearTimeout(r.timer);r.timer=setTimeout(fn,ms);r.timer.unref?.();};
  function beginSpin(r) {
    r.phase='spinning'; r.round++; r.spinFrom=r.pair; r.spinStartedAt=Date.now();r.settleStartedAt=null;r.endsAt=r.spinStartedAt+spinMs;
    send(r); timer(r,spinMs,()=>finishSpin(r));
  }
  function finishSpin(r) {
    if(r.phase!=='spinning') return;
    r.pair=drawPair(r.channels,r.round,{pick,roll});
    r.phase='settling'; r.settleStartedAt=Date.now();r.endsAt=r.settleStartedAt+settleMs;
    send(r);timer(r,settleMs,()=>revealPair(r));
  }
  function revealPair(r){
    if(r.phase!=='settling')return;
    log(r,'Вращение '+r.round+': '+r.pair.join(' / '));
    if(r.pair[0]===r.pair[1]) {
      r.phase='finished';r.winner=r.pair[0];r.endsAt=null;r.completedAt=Date.now();
      log(r,'Оракул выбрал канал №'+r.winner+'!');
      onRitual(r);send(r);
    } else {
      r.phase='pause';r.endsAt=Date.now()+pauseMs; send(r);
      timer(r,pauseMs,()=>beginSpin(r));
    }
  }
  function player(socket) {
    const r=rooms.get(socket.data.room);
    const p=r?.players.get(socket.data.player);
    if(!r||!p||p.socket!==socket.id) fail('Сначала вступите в комнату.');
    return [r,p];
  }
  function host(r,p) { if(r.host!==p.id) fail('Только текущий участник заточки может выполнить это действие.'); }
  function resetRitual(r){
    clearTimeout(r.timer);
    Object.assign(r,{phase:'idle',endsAt:null,ritualId:null,ritualHost:null,pair:null,spinFrom:null,spinStartedAt:null,settleStartedAt:null,actions:[],round:0,winner:null,outcome:null,participantIds:new Set()});
  }
  function leave(socket,explicit=false) {
    const r=rooms.get(socket.data.room),p=r?.players.get(socket.data.player);
    if(!r||!p||p.socket!==socket.id) return;
    p.online=false;p.socket=null;
    if(explicit)r.queue=r.queue.filter(id=>id!==p.id);
    socket.leave(r.code);
    if(![...r.players.values()].some(p=>p.online)){
      clearTimeout(r.timer); clearTimeout(r.expiry);
      if(['spinning','settling','pause'].includes(r.phase))resetRitual(r);
      r.expiryAt=Date.now()+30*60*1000;
      if(!externalClock){r.expiry=setTimeout(()=>rooms.delete(r.code),30*60*1000);r.expiry.unref?.();}
    }
    send(r);
  }
  function join(socket,r,p){
    leave(socket);clearTimeout(r.expiry);r.expiryAt=null;
    if(p.socket && p.socket!==socket.id) {const old=io.sockets.sockets.get(p.socket);old?.leave(r.code);old?.emit('replaced');}
    p.online=true;p.socket=socket.id;if(['spinning','settling','pause'].includes(r.phase))r.participantIds?.add(p.id);socket.data.room=r.code;socket.data.player=p.id;socket.join(r.code);
    send(r);return {code:r.code,id:p.id,token:p.token,state:view(r)};
  }
  function makeRoom(p,activityInstance=null){
    if(rooms.size>=maxRooms)fail('Слишком много комнат. Попробуйте позже.');
    let c;do{c=code();}while(rooms.has(c));
    const r={code:c,activityInstance,host:p.id,owner:p.id,turn:1,queue:[],ritualHost:null,players:new Map([[p.id,p]]),channels:[],draftChannels:[...DEFAULT_CHANNELS],phase:'idle',round:0,endsAt:null,pair:null,actions:[],logs:[],ritualId:null,outcome:null,winner:null};
    rooms.set(c,r);return r;
  }
  io.on('connection',socket=>{
    const route=(event,fn)=>socket.on(event,(payload,cb)=>{
      if(typeof cb!=='function')return;
      try{cb({ok:true,...fn(payload||{})});}catch(e){cb({ok:false,error:e.message});}
    });
    route('create',({name})=>{
      if(socket.data.discord)fail('В Discord используется комната текущей Activity.');
      name=cleanName(name);if(!name)fail('Введите имя.');
      const p={id:randomUUID(),token:randomUUID(),name,online:false};
      return join(socket,makeRoom(p),p);
    });
    route('joinActivity',()=>{
      const verified=socket.data.discord;
      if(!verified)fail('Сначала подтвердите аккаунт и Activity в Discord.');
      const {instanceId,profile}=verified;
      let r=[...rooms.values()].find(r=>r.activityInstance===instanceId);
      let p=r&&[...r.players.values()].find(p=>p.discordId===profile.id);
      if(!p){
        p={id:randomUUID(),token:randomUUID(),discordId:profile.id,name:cleanName(profile.name)||'Игрок',online:false};
        if(!r)r=makeRoom(p,instanceId);
        else{if(r.players.size>=30)fail('Комната заполнена.');r.players.set(p.id,p);log(r,p.name+' присоединился.');}
      }
      p.name=cleanName(profile.name)||p.name;p.avatar=profile.avatar||null;
      return join(socket,r,p);
    });
    route('join',({name,code:c,token})=>{
      if(socket.data.discord)fail('В Discord используется комната текущей Activity.');
      const r=rooms.get(String(c||'').trim().toUpperCase());if(!r||r.activityInstance)fail('Комната не найдена или закрыта.');
      let p=[...r.players.values()].find(p=>p.token===token);
      if(!p){name=cleanName(name);if(!name)fail('Введите имя.');if(r.players.size>=30)fail('Комната заполнена.');
        p={id:randomUUID(),token:randomUUID(),name,online:false};r.players.set(p.id,p);log(r,name+' присоединился.');
      }
      return join(socket,r,p);
    });
    route('joinQueue',()=>{
      const [r,p]=player(socket);
      if(r.host===p.id)fail('Сейчас ваш ход.');
      if(r.queue.includes(p.id))fail('Вы уже в очереди.');
      r.queue.push(p.id);log(r,p.name+' встал в очередь на заточку.');send(r);return {};
    });
    route('leaveQueue',()=>{
      const [r,p]=player(socket);
      if(!r.queue.includes(p.id))fail('Вы не в очереди.');
      r.queue=r.queue.filter(id=>id!==p.id);log(r,p.name+' вышел из очереди.');send(r);return {};
    });
    route('nextTurn',({expectedTurn,skipResult=false})=>{
      const [r,p]=player(socket);
      if(expectedTurn!==r.turn)fail('Ход уже передан.');
      if(!['idle','finished'].includes(r.phase))fail('Дождитесь окончания ритуала.');
      const currentOnline=!!r.players.get(r.host)?.online;
      if(p.id!==r.host&&(currentOnline||(p.id!==r.owner&&!r.queue.includes(p.id))))fail('Только текущий игрок может передать ход, пока он в сети.');
      if(r.phase==='finished'&&!r.outcome&&currentOnline&&!skipResult)fail('Укажите результат заточки или явно пропустите его.');
      const next=r.queue.find(id=>r.players.get(id)?.online);
      if(!next)fail('В очереди нет подключённых игроков.');
      const previous=r.players.get(r.host)?.name||'Игрок';
      r.host=next;r.queue=r.queue.filter(id=>id!==next);r.turn++;
      resetRitual(r);log(r,previous+' → '+r.players.get(next).name+': ход передан.');
      send(r);return {};
    });
    route('configureChannels',({operation,channels})=>{
      const [r,p]=player(socket);host(r,p);
      if(!['idle','finished'].includes(r.phase))fail('Нельзя изменять каналы во время ритуала.');
      if(!['add','remove','replace'].includes(operation)||!Array.isArray(channels)||channels.length>30||channels.some(n=>!Number.isInteger(n)||n<1||n>999))fail('Некорректный список каналов.');
      const current=r.draftChannels;
      const next=operation==='add'?[...current,...channels]:operation==='remove'?current.filter(n=>!channels.includes(n)):channels;
      const unique=[...new Set(next)].sort((a,b)=>a-b);
      if(unique.length>30)fail('Не более 30 каналов.');
      r.draftChannels=unique;send(r);return {};
    });
    route('start',()=>{
      const [r,p]=player(socket);host(r,p);
      if(!['idle','finished'].includes(r.phase))fail('Ритуал уже идёт.');
      if(r.draftChannels.length<2)fail('Укажите не менее двух разных каналов.');
      r.channels=[...r.draftChannels];r.participantIds=new Set([...r.players.values()].filter(p=>p.online).map(p=>p.id));r.round=0;r.pair=null;r.spinFrom=null;r.spinStartedAt=null;r.settleStartedAt=null;r.actions=[];r.winner=null;r.outcome=null;r.ritualHost=p.id;r.ritualId=randomUUID();r.startedAt=Date.now();r.completedAt=null;
      log(r,p.name+' начал ритуал.');beginSpin(r);return {};
    });
    route('effect',({channel,type})=>{
      const [r,p]=player(socket);
      if(p.id===r.host)fail('Участник заточки не может голосовать за себя.');
      if(r.phase!=='spinning'||Date.now()>=r.endsAt)fail('Эффекты доступны только при вращении.');
      if(!r.channels.includes(channel)||!['bless','curse'].includes(type))fail('Неверный эффект.');
      const own=r.actions.filter(a=>a.playerId===p.id&&a.type===type);
      if(own.length>=3)fail('Заряды закончились.');
      if(own.some(a=>a.channel===channel))fail('Вы уже применили этот эффект к каналу.');
      r.actions.push({id:randomUUID(),playerId:p.id,name:p.name,channel,type,round:r.round,at:Date.now()});
      log(r,p.name+(type==='bless'?' благословил ':' проклял ')+'канал №'+channel);
      send(r);return {};
    });
    route('outcome',({value})=>{
      const [r,p]=player(socket);host(r,p);
      if(r.phase!=='finished'||r.outcome||!['success','failure'].includes(value))fail('Результат недоступен.');
      r.outcome=value;log(r,value==='success'?'Заточка удалась!':'Заточка не удалась.');onRitual(r);send(r);return {};
    });
    route('cancel',()=>{
      const [r,p]=player(socket);
      if(p.id!==r.host&&!(p.id===r.owner&&!r.players.get(r.host)?.online))fail('Только текущий игрок может отменить ритуал.');
      if(!['spinning','settling','pause'].includes(r.phase))fail('Ритуал не идёт.');
      resetRitual(r);log(r,'Ритуал отменён.');send(r);return {};
    });
    route('leave',()=>{leave(socket,true);socket.data.room=null;socket.data.player=null;return {};});
    socket.on('disconnect',()=>leave(socket));
  });
  // Cloudflare alarms re-enter this engine after hibernation. The same
  // phase transitions drive both the Node and Durable Object transports.
  function advance(now=Date.now()){
    for(const r of rooms.values()){
      if(r.expiryAt&&r.expiryAt<=now){rooms.delete(r.code);continue;}
      if(!r.endsAt||r.endsAt>now)continue;
      if(r.phase==='spinning')finishSpin(r);
      else if(r.phase==='settling')revealPair(r);
      else if(r.phase==='pause')beginSpin(r);
    }
  }
  return {rooms,advance};
}
