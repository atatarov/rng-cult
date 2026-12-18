import React,{useEffect,useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {io} from 'socket.io-client';
import {createCloudSocket} from './cloud-socket.js';
import './style.css';
import {parseChannels} from './channels.js';
import {motionAngle,isRevealed} from './wheel-motion.js';
import {wheelGradient} from './wheel-colors.js';
import {connectDiscord,isDiscordActivity} from './discord.js';
import {Avatar,SocialPanel} from './SocialPanel.jsx';
const activityMode=isDiscordActivity();
const cloudSocial=activityMode&&import.meta.env.VITE_CLOUDFLARE==='1';
const socket=import.meta.env.VITE_CLOUDFLARE==='1'?createCloudSocket():io({autoConnect:false,...(activityMode?{transports:['websocket']}:{} )});
const saved=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const readSession=()=>{try{return JSON.parse(sessionStorage.getItem('rng-session'))}catch{return null}};
const storeSession=s=>{try{s?sessionStorage.setItem('rng-session',JSON.stringify(s)):sessionStorage.removeItem('rng-session')}catch{}};
const initialStats={rituals:0,bless:0,curse:0,success:0,failure:0,history:[]};
const initialName=()=>saved('rng-name','');
function ChannelEditor({channels,onChange,disabled}){
  const [text,setText]=useState(''),[error,setError]=useState('');
  function apply(operation){
    try {
      const values=parseChannels(text);
      if(operation==='add'&&new Set([...channels,...values]).size>30)throw Error('Не более 30 каналов.');
      setError('');
      onChange(operation,values,()=>setText(''));
    }catch(e){setError(e.message)}
  }
  return <div className="channel-editor">
    <div className="editor-heading"><strong>Доступные каналы</strong><span>{channels.length} / 30</span></div>
    <div className="editor-chips">{channels.length?channels.map(n=><button type="button" className="editor-chip" key={n} disabled={disabled} onClick={()=>onChange('remove',[n])} aria-label={'Удалить канал '+n} title={'Удалить канал '+n}>#{n}<span aria-hidden="true">×</span></button>):<span className="muted">Список пуст. Добавьте каналы.</span>}</div>
    <form className="editor-entry" onSubmit={e=>{e.preventDefault();apply('add')}}>
      <input aria-label="Номера каналов" value={text} onChange={e=>{setText(e.target.value);setError('')}} placeholder="Например: 3, 5, 17 или 20–25" disabled={disabled}/>
      <button type="submit" className="secondary" disabled={disabled||!text.trim()}>+ Добавить</button>
    </form>
    <div className="editor-tools"><button type="button" className="ghost" disabled={disabled||!text.trim()} onClick={()=>apply('replace')}>Заменить список</button><button type="button" className="ghost" disabled={disabled||!channels.length} onClick={()=>onChange('replace',[])}>Очистить всё</button></div>
    {error&&<p className="editor-error" role="alert">{error}</p>}
    <small>Нажмите ×, чтобы убрать недоступный канал. Для запуска нужно не менее двух каналов.</small>
  </div>
}
function Wheel({channels,state,now,clockOffset,label,reverse=false}){
  const n=channels.length,step=n?360/n:0,side=reverse?1:0;
  const phase=state.phase,value=state.pair?.[side],previous=state.spinFrom?.[side];
  const disc=useRef(null), reduced=useRef(false);
  const moving=phase==='spinning'||phase==='settling';
  const revealed=isRevealed(phase,state.settleStartedAt,state.settleMs,reverse,now)&&value!=null;
  const winning=phase==='finished'&&state.winner===value;
  const effects=channels.map(c=>{const a=state.actions.filter(a=>a.channel===c);return {bless:a.some(x=>x.type==='bless'),curse:a.some(x=>x.type==='curse')}});
  const gradient=wheelGradient(effects);
  useEffect(()=>{
    reduced.current=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame=0;
    const update=()=>{
      const t=Date.now()+clockOffset.current;
      const p=reduced.current&&moving?(isRevealed(phase,state.settleStartedAt,state.settleMs,reverse,t)?'pause':'idle'):phase;
      const angle=motionAngle({channels,previous,value:reduced.current&&moving&&p==='idle'?previous:value,phase:p,spinStartedAt:state.spinStartedAt,settleStartedAt:state.settleStartedAt,settleMs:state.settleMs,reverse,now:t});
      if(disc.current){
        disc.current.style.transform='rotate('+angle+'deg)';
        disc.current.style.setProperty('--counter',(-angle)+'deg');
      }
      if(moving)frame=requestAnimationFrame(update);
    };
    update();return()=>cancelAnimationFrame(frame);
  },[phase,state.spinStartedAt,state.settleStartedAt,state.settleMs,state.round,value,previous,channels.join(','),reverse,moving,clockOffset]);
  return <div className={'wheel-wrap '+(winning?'wheel-winner':'')}><div className={'wheel-shell '+(revealed?'landed':'')}>
    <div className="pointer"/><div className="wheel-rim">
      <div ref={disc} className="wheel-disc" style={{background:gradient}}>
        {channels.map((c,i)=>{const a=i*step*Math.PI/180,fx=effects[i];return <span key={c} className={'wheel-number '+(fx.bless?'number-bless ':'')+(fx.curse?'number-curse':'')} style={{left:(50+37*Math.sin(a))+'%',top:(50-37*Math.cos(a))+'%',fontSize:n>20?'10px':n>12?'13px':undefined}}>{c}</span>})}
      </div>
      <div className="hub">✧</div>
    </div>
  </div><div className="wheel-caption">{label}</div><div className={'drawn '+(revealed?'revealed':'')}>{revealed?value:moving?'···':'—'}</div></div>
}
function EffectFeed({actions,now}){
  const recent=actions.filter(a=>a.at&&now-a.at<2800).slice(-3);
  return <div className="effect-feed" aria-live="polite">{recent.map(a=><div key={a.id||a.playerId+'-'+a.channel+'-'+a.type} className={'effect-toast '+a.type}><span className="effect-symbol">{a.type==='bless'?'✦':'✷'}</span><div><strong>{a.name}</strong><small>{a.type==='bless'?'Благословение':'Проклятие'} · канал №{a.channel}</small></div></div>)}</div>
}
function QueuePanel({state,me,connected,active,onJoin,onLeave,onNext}){
  const current=state.players.find(p=>p.id===state.host);
  const queued=state.queue.map(id=>state.players.find(p=>p.id===id)).filter(Boolean);
  const position=queued.findIndex(p=>p.id===me);
  const next=queued.find(p=>p.online);
  const isCurrent=me===state.host;
  const mayAdvance=!active&&next&&(isCurrent||(!current?.online&&(me===state.owner||position>=0)));
  return <section className="panel queue-panel">
    <div className="queue-current">
      <div className="section-label">ХОД {state.turn}</div>
      <div className="queue-person"><Avatar player={current} host/><div><strong>{current?.name}{isCurrent?' (ты)':''}</strong><small>{current?.online?'Сейчас точится':'Не в сети'}</small></div></div>
    </div>
    <div className="queue-waiting">
      <div className="queue-heading"><h2>Очередь на заточку</h2><span className="count">{queued.length}</span></div>
      <div className="queue-list">{queued.length?queued.map((p,i)=><div className={'queue-item '+(!p.online?'queue-offline':'')+(p.id===me?' queue-self':'')} key={p.id}><span className="queue-number">{i+1}</span><strong>{p.name}{p.id===me?' (ты)':''}</strong><span className={'dot '+(p.online?'online':'')}/></div>):<span className="muted">Пока никто не ждёт.</span>}</div>
    </div>
    <div className="queue-controls">
      {!isCurrent&&(position<0?<button className="secondary" disabled={!connected} onClick={onJoin}>Встать в очередь</button>:<button className="ghost" disabled={!connected} onClick={onLeave}>Выйти из очереди</button>)}
      {isCurrent&&active&&<small>Твой ритуал идёт</small>}
      {mayAdvance&&<button className="primary" disabled={!connected} onClick={onNext}>Передать ход → {next.name}</button>}
      {isCurrent&&!active&&!next&&<small>Ждём желающих</small>}
      {!current?.online&&active&&<small>Передача после завершения ритуала</small>}
    </div>
  </section>
}
function App(){
 const [name,setName]=useState(initialName),[code,setCode]=useState(new URLSearchParams(location.search).get('room')||''),[state,setState]=useState(null),[me,setMe]=useState(null),[error,setError]=useState(''),[connected,setConnected]=useState(false),[busy,setBusy]=useState(false),[selected,setSelected]=useState(null),[now,setNow]=useState(Date.now()),[showStats,setShowStats]=useState(false),[stats,setStats]=useState(()=>saved('rng-stats',initialStats)),[copied,setCopied]=useState(false);
 const session=useRef(activityMode?null:readSession()),clockOffset=useRef(0),discordSession=useRef(null),statsKey=useRef('rng-stats');
 const resetRitualId=useRef(null);
 const [socialData,setSocialData]=useState(null),[socialBusy,setSocialBusy]=useState(false),[socialError,setSocialError]=useState(''),[inspected,setInspected]=useState(undefined);
 const socialBusyRef=useRef(false);
 function socialCommand(event,payload={}){
   if(!socket.connected||socialBusyRef.current)return;
   socialBusyRef.current=true;setSocialBusy(true);setSocialError('');
   socket.timeout(15000).emit(event,payload,(err,res)=>{
     socialBusyRef.current=false;setSocialBusy(false);
     if(err||!res?.ok){setSocialError(res?.error||'Статистика недоступна. Повторите позже.');return;}
     if(event==='social:inspect'){setInspected(res.profile);return;}
     setSocialData(res);
     if(event==='social:delete'||event==='social:reset'){try{localStorage.removeItem(statsKey.current)}catch{};setStats({...initialStats,history:[]});}
   });
 }
 function inspectPlayer(playerId){if(!cloudSocial)return;setInspected(undefined);setShowStats(true);socialCommand('social:inspect',{playerId});}
 useEffect(()=>{
   if(!cloudSocial||!showStats||!connected||!me)return;
   const timer=setTimeout(()=>{if(!socialBusyRef.current)socialCommand('social:get');},900);
   return()=>clearTimeout(timer);
 },[showStats,connected,me,state?.phase,state?.outcome,state?.ritualId]);
 function legalLink(event,path){
   const discord=discordSession.current;
   if(!activityMode||!discord?.publicOrigin||!discord.sdk)return;
   event.preventDefault();
   discord.sdk.commands.openExternalLink({url:new URL(path,discord.publicOrigin).href}).catch(()=>setError('Откройте документ по публичному адресу приложения.'));
 }
 function resetStats(){if(!window.confirm('Удалить локальную статистику этого профиля?'))return;resetRitualId.current=state?.ritualId;try{localStorage.removeItem(statsKey.current)}catch{};setStats({...initialStats,history:[]});}
 const [discordStatus,setDiscordStatus]=useState(activityMode?'connecting':'web');
 const call=(event,payload={},cb)=>{setError('');if(!socket.connected){setError('Нет связи с сервером.');setBusy(false);return;}socket.timeout(4000).emit(event,payload,(err,res)=>{setBusy(false);if(err||!res?.ok){setError(err?'Сервер не ответил.':res?.error||'Ошибка.');return;}cb?.(res);});};
 function accept(res){
   clockOffset.current=(res.state.serverNow||Date.now())-Date.now();
   setMe(res.id);setState(res.state);setCode(res.code);
   if(activityMode){setDiscordStatus('ready');return;}
   session.current={code:res.code,id:res.id,token:res.token,name:res.state.players.find(p=>p.id===res.id)?.name||name.trim()};
   storeSession(session.current);try{localStorage.setItem('rng-name',JSON.stringify(session.current.name))}catch{};history.replaceState(null,'','?room='+res.code);
 }
 useEffect(()=>{
   let cancelled=false;
   function onConnect(){
     if(cancelled)return;
     setConnected(true);
     if(activityMode){
       socket.timeout(6000).emit('joinActivity',{},(err,res)=>{
         if(cancelled)return;
         if(!err&&res?.ok)accept(res);else {setDiscordStatus('error');setError(res?.error||'Не удалось присоединиться к Activity.');}
       });return;
     }
     const s=session.current;
     if(s)socket.timeout(4000).emit('join',{code:s.code,token:s.token,name:s.name},(err,res)=>{
       if(!err&&res?.ok)accept(res);else{storeSession(null);session.current=null;setMe(null);setState(null);setError('Прошлая комната недоступна.');}
     });
   }
   const onDisconnect=()=>setConnected(false);
   const onState=s=>{clockOffset.current=(s.serverNow||Date.now())-Date.now();setState(s)};
   const onConnectError=e=>{if(activityMode){setDiscordStatus('error');setError(e.message||'Нет подключения к Activity.');}};
   const onReplaced=()=>{setError('Эта сессия открыта в другой вкладке.');session.current=null;if(!activityMode)storeSession(null);else{setDiscordStatus('error');socket.disconnect();}setMe(null);setState(null);};
   socket.on('connect',onConnect);socket.on('disconnect',onDisconnect);socket.on('connect_error',onConnectError);socket.on('state',onState);socket.on('replaced',onReplaced);
   if(activityMode){
     connectDiscord().then(result=>{
       if(cancelled){result.sdk.close(1000,'Unmounted');return;}
       discordSession.current=result;statsKey.current='rng-stats-discord-'+result.profile.id;
       setStats(saved(statsKey.current,initialStats));setName(result.profile.name);
       socket.auth={activityToken:result.sessionToken};socket.connect();
     }).catch(e=>{if(!cancelled){setDiscordStatus('error');setError(e.message||'Ошибка Discord.');}});
   }else socket.connect();
   const t=setInterval(()=>setNow(Date.now()+clockOffset.current),100);
   return()=>{cancelled=true;clearInterval(t);socket.off('connect',onConnect);socket.off('disconnect',onDisconnect);socket.off('connect_error',onConnectError);socket.off('state',onState);socket.off('replaced',onReplaced);socket.disconnect();try{discordSession.current?.sdk.close(1000,'Closed')}catch{};discordSession.current=null;};
 },[]);
 useEffect(()=>{
   if(cloudSocial||!state||!me||state.phase!=='finished'||!state.ritualId||state.ritualId===resetRitualId.current||!state.participantIds?.includes(me))return;
   setStats(prev=>{
     const prior=prev.history.find(r=>r.id===state.ritualId);
     if(prior&&prior.outcome===state.outcome)return prev;
     let next={...prev,history:[...prev.history]};
     if(!prior){
       const own=state.actions.filter(a=>a.playerId===me);
       next.rituals++;next.bless+=own.filter(a=>a.type==='bless').length;next.curse+=own.filter(a=>a.type==='curse').length;
       next.history.unshift({id:state.ritualId,channel:state.winner,round:state.round,host:state.ritualHost===me,outcome:state.outcome,date:Date.now()});
     }else next.history=next.history.map(r=>r.id===state.ritualId?{...r,outcome:state.outcome}:r);
     if(state.ritualHost===me&&state.outcome&&!prior?.outcome)next[state.outcome]++;
     try{localStorage.setItem(statsKey.current,JSON.stringify(next))}catch{};return next;
   });
 },[state,me]);
 const isHost=state?.host===me,phase=state?.phase||'idle',spinning=phase==='spinning',settling=phase==='settling',active=spinning||settling||phase==='pause';
 const mine=state?.actions.filter(a=>a.playerId===me)||[];
 const remaining=type=>3-mine.filter(a=>a.type===type).length;
 const draftChannels=state?.draftChannels||[];
 const channels=phase==='idle'?draftChannels:(state?.channels||[]);
 const pick=selected&&channels.includes(selected)?selected:channels[0];
 const effectAllowed=type=>connected&&spinning&&!isHost&&remaining(type)>0&&!mine.some(a=>a.channel===pick&&a.type===type);
 const winnerActions=state?.actions.filter(a=>a.channel===state.winner)||[];
 const blessings=winnerActions.filter(a=>a.type==='bless'),curses=winnerActions.filter(a=>a.type==='curse');
 const time=state?.endsAt?Math.max(0,(state.endsAt-now)/1000):0;
 const currentHost=state?.players.find(p=>p.id===state.host);
 const hostName=currentHost?.name;
 const nextPlayer=state?.queue.map(id=>state.players.find(p=>p.id===id)).find(p=>p?.online);
 const canCancel=isHost||(state?.owner===me&&!currentHost?.online);
 function nextTurn(){
   if(!state)return;
   const unresolved=state.phase==='finished'&&!state.outcome&&currentHost?.online;
   if(unresolved&&!window.confirm('Передать ход без записи результата заточки?'))return;
   call('nextTurn',{expectedTurn:state.turn,skipResult:!!unresolved});
 }
 function enter(event){if(!name.trim()){setError('Введите имя.');return;}setBusy(true);call(event,{name,code},accept);}
 function start(){setSelected(draftChannels[0]);call('start');}
 function configure(operation,channels,cb){call('configureChannels',{operation,channels},cb);}
 function exit(){call('leave',{},()=>{session.current=null;storeSession(null);setState(null);setMe(null);history.replaceState(null,'',location.pathname);});}
 async function share(){if(activityMode){try{await discordSession.current?.sdk.commands.openInviteDialog()}catch{setError('Приглашение недоступно в этом канале. Используйте кнопку «Join Activity» в Discord.')}return;}const url=new URL(location.href);url.searchParams.set('room',state.code);try{await navigator.clipboard.writeText(url.href);setCopied(true);setTimeout(()=>setCopied(false),1800)}catch{setError('Скопируйте адрес из строки браузера.');}}
 return <div className="app">
   <header className="top"><div className="brand"><div className="brandmark">✧</div><div><div className="wordmark">RNG <span>CULT</span></div><div className="tagline">ОРДЕН СЛУЧАЙНОСТИ</div></div></div><div className="top-right">{activityMode&&<span className="discord-mark">DISCORD</span>}<span className={'connection '+(connected?'online':'')}>{connected?'Сервер на связи':'Нет связи'}</span><button className="ghost" onClick={()=>setShowStats(!showStats)}>{showStats?'Закрыть':'Моя статистика'}</button>{state&&me&&!activityMode&&<button className="ghost leave" onClick={exit} disabled={!connected}>Выйти</button>}</div></header>
   {error&&<div className="error" role="alert">{error}{activityMode&&discordStatus==='error'&&<button className="secondary" onClick={()=>location.reload()}>Переподключиться</button>}<button onClick={()=>setError('')} aria-label="Закрыть">×</button></div>}
   {showStats&&cloudSocial&&<SocialPanel data={socialData} busy={socialBusy} error={socialError} onCommand={socialCommand} inspected={inspected} onCloseInspect={()=>setInspected(undefined)}/>}
   {showStats&&!cloudSocial&&<section className="panel stats"><div className="section-label">ЛИЧНАЯ ЛЕТОПИСЬ</div><h2>Твоя статистика</h2><button className="ghost" onClick={resetStats}>Сбросить локальную статистику</button><div className="stats-grid">{[['Ритуалов',stats.rituals],['Благословений',stats.bless],['Проклятий',stats.curse],['Успешных заточек',stats.success],['Неудачных заточек',stats.failure]].map(([l,v])=><div key={l}><strong>{v}</strong><span>{l}</span></div>)}</div><p className="muted">Хранится только в этом браузере. Результаты заточек указывает сам игрок.</p>{stats.history.slice(0,5).map(r=><div className="history" key={r.id}>Канал №{r.channel} · {r.round} вр. <span>{r.outcome==='success'?'Успех':r.outcome==='failure'?'Неудача':'Без результата'}</span></div>)}</section>}
   {activityMode&&(!state||!me)?<main className="lobby discord-lobby"><div className="lobby-art"><div className="sigil"><span>✦</span><b>✧</b></div></div><div className="section-label">DISCORD ACTIVITY</div><h1>{discordStatus==='error'?'Ритуал недоступен':'Входим в ритуал'}</h1><p>{discordStatus==='error'?'Проверьте настройки приложения и запустите Activity снова.':'Подтверждаем аккаунт Discord и подключаемся к общей комнате.'}</p>{discordStatus==='error'?<button className="primary" onClick={()=>location.reload()}>Повторить подключение</button>:<div className="discord-loader" role="status" aria-label="Подключение"/>}</main>:!state||!me?<main className="lobby"><div className="lobby-art"><div className="sigil"><span>✦</span><i/><b>✧</b></div></div><div className="section-label">МУЛЬТИПЛЕЕРНЫЙ РИТУАЛ</div><h1>Да будет<br/>милостив рандом.</h1><p>Два колеса. Один счастливый канал. И друзья, которые могут всё испортить.</p><div className="panel lobby-form"><label>Твоё имя<input maxLength={24} value={name} onChange={e=>setName(e.target.value)} placeholder="Имя игрока"/></label><button className="primary" disabled={!connected||busy} onClick={()=>enter('create')}>Создать ритуал <span>→</span></button><div className="or">или присоединиться</div><div className="join-line"><input aria-label="Код комнаты" placeholder="КОД КОМНАТЫ" value={code} maxLength={6} onChange={e=>setCode(e.target.value.toUpperCase())}/><button className="secondary" disabled={!connected||busy||code.length!==6} onClick={()=>enter('join')}>Войти</button></div></div><p className="footnote">Шуточный ритуал. Не влияет на реальную вероятность заточки.</p></main>:
   <main className="room">
    <div className="room-head"><div><div className="section-label">{activityMode?"DISCORD ACTIVITY":"КОМНАТА "+state.code}</div><h1>Ритуал заточки</h1><p>В центре ритуала: <strong>{hostName}</strong></p></div><button className="secondary" onClick={share}>{copied?'Ссылка скопирована':'Пригласить друзей ↗'}</button></div>
    <QueuePanel state={state} me={me} connected={connected} active={active} onJoin={()=>call('joinQueue')} onLeave={()=>call('leaveQueue')} onNext={nextTurn}/>
    <div className="layout"><div className="main-col">
      <section className="panel arena">
        <div className="arena-top"><span className={'phase '+phase}>{spinning?'● ВРАЩЕНИЕ':settling?'◉ ОСТАНОВКА':phase==='pause'?'● ПАУЗА':phase==='finished'?'✦ ВЕРДИКТ':'◈ ОЖИДАНИЕ'}</span><span className="round">{state.round?'Раунд '+state.round:'Подготовка'}</span>{active&&<strong className="timer">{time.toFixed(1)} с</strong>}</div>
        {active&&<div className={'karma '+(state.karma.chance===1?'karma-guaranteed':'')}><div className="karma-title"><span>✦ Карма судьбы</span><strong>{Math.round(state.karma.chance*1000)/10}%</strong></div><div className="karma-track" role="progressbar" aria-label="Шанс совпадения колёс" aria-valuenow={Math.round(state.karma.chance*100)} aria-valuemin={0} aria-valuemax={100}><div style={{width:state.karma.chance*100+'%'}}/></div><small>{state.karma.chance===1?'Совпадение гарантировано.':phase==='pause'?'Шанс совпадения в следующем вращении':'Шанс совпадения в этом вращении'} · Максимум {state.karma.maxAttempts} попыток</small></div>}
        <div className="wheel-stage"><div className="wheel-grid"><Wheel channels={channels} state={state} now={now} clockOffset={clockOffset} label="КОЛЕСО СУДЬБЫ"/><div className={'versus '+(phase==='finished'?'matched':'')}>{phase==='finished'?'=':'✧'}</div><Wheel channels={channels} state={state} now={now} clockOffset={clockOffset} reverse label="КОЛЕСО УДАЧИ"/></div>{active&&<EffectFeed actions={state.actions} now={now}/>}</div>
        {active&&<div className="time-track"><div style={{width:Math.min(100,time/((spinning?state.spinMs:settling?state.settleMs:state.pauseMs)/1000)*100)+'%'}}/></div>}
        {phase==='idle'&&<div className="arena-bottom">{isHost?<><ChannelEditor channels={draftChannels} onChange={configure} disabled={!connected}/><button className="primary" disabled={!connected||draftChannels.length<2} onClick={start}>✦ Начать ритуал</button></>:<p className="muted">Ожидание запуска от {hostName}.</p>}</div>}
        {active&&<div className="arena-bottom"><p>{spinning?'Колёса вращаются. Судьба ещё не определена.':settling?'Колёса останавливаются. Эффекты заблокированы.':'Совпадения нет. Карма усилилась.'}</p>{canCancel&&<button className="ghost" disabled={!connected} onClick={()=>call('cancel')}>Отменить ритуал</button>}</div>}
        {phase==='finished'&&<div className="verdict" key={state.ritualId}><div className="verdict-emblem" aria-hidden="true">✦</div><span className="section-label">ВЕРДИКТ ОРАКУЛА</span><h2>Канал №{state.winner}</h2><p>{blessings.length===0&&curses.length===0?'Забытый богами':blessings.length===curses.length?'Поле битвы богов':curses.length===0?'Освящённый':blessings.length===0?'Проклятый':blessings.length>curses.length?'Благословенная судьба':'Зловещее предзнаменование'}</p><div className="verdict-grid"><div className="bless-box"><strong>✦ {blessings.length}</strong><span>Благословения</span>{blessings.map(a=><small key={a.playerId}>{a.name}</small>)}</div><div className="curse-box"><strong>✷ {curses.length}</strong><span>Проклятия</span>{curses.map(a=><small key={a.playerId}>{a.name}</small>)}</div></div><p className="muted">{curses.length?'Этот канал проклят участниками ритуала. ':''}Эффекты не влияют на вероятность заточки в игре.</p>{state.outcome?<div className={'outcome '+state.outcome}>{state.outcome==='success'?'✦ Заточка удалась!':'✷ Заточка не удалась.'}</div>:isHost?<><p>Как прошла заточка?</p><div className="outcome-buttons"><button className="bless-button" disabled={!connected} onClick={()=>call('outcome',{value:'success'})}>Успех</button><button className="curse-button" disabled={!connected} onClick={()=>call('outcome',{value:'failure'})}>Неудача</button></div></>:<p className="muted">Ожидаем результат заточки от {hostName}.</p>}{isHost&&nextPlayer&&<button className="primary verdict-next" disabled={!connected} onClick={nextTurn}>Передать ход → {nextPlayer.name}</button>}{isHost&&<div className="new-ritual"><ChannelEditor channels={draftChannels} onChange={configure} disabled={!connected}/><button className="secondary" disabled={!connected||draftChannels.length<2} onClick={start}>Новый ритуал</button></div>}</div>}
      </section>
      <section className="panel influence"><div className="panel-heading"><h2>Вмешательство судьбы</h2><span className="muted">{isHost?'Режим заточки':spinning?'Можно влиять':'Только во время вращения'}</span></div>
        <div className="channel-grid">{channels.map(c=>{const a=state.actions.filter(a=>a.channel===c);return <button className={'channel '+(pick===c?'selected ':'')+(a.some(x=>x.type==='bless')?'channel-blessed ':'')+(a.some(x=>x.type==='curse')?'channel-cursed':'')} key={c} onClick={()=>setSelected(c)} disabled={isHost||!spinning}><strong>#{c}</strong><small><span className="gold">✦ {a.filter(a=>a.type==='bless').length}</span><span className="rose">✷ {a.filter(a=>a.type==='curse').length}</span></small></button>})}</div>
        {!isHost&&<><p className="target">Выбран канал {pick==null?'—':'№'+pick}</p><div className="actions"><button className="bless-button" disabled={!effectAllowed('bless')} onClick={()=>call('effect',{type:'bless',channel:pick})}><span>✦ Благословить</span><small>{remaining('bless')} / 3</small></button><button className="curse-button" disabled={!effectAllowed('curse')} onClick={()=>call('effect',{type:'curse',channel:pick})}><span>✷ Проклясть</span><small>{remaining('curse')} / 3</small></button></div><p className="muted small">По 3 заряда на весь ритуал. Один эффект каждого вида на канал.</p></>}
        {isHost&&<p className="muted">Здесь появятся эффекты других участников. Сам игрок не голосует.</p>}
      </section>
    </div><aside className="side"><section className="panel participants"><div className="panel-heading"><h2>Круг ритуала</h2><span className="count">{state.players.filter(p=>p.online).length}</span></div>{state.players.map(p=><div className="participant" key={p.id}><Avatar player={p} host={p.id===state.host}/><div>{cloudSocial?<button className="profile-name" onClick={()=>inspectPlayer(p.id)}>{p.name}{p.id===me?' (ты)':''}</button>:<strong>{p.name}{p.id===me?' (ты)':''}</strong>}<small>{p.id===state.owner?'Создатель · ':''}{p.id===state.host?'Участник заточки':state.queue.includes(p.id)?'В очереди №'+(state.queue.indexOf(p.id)+1):'Наблюдатель'}</small></div><span className={'dot '+(p.online?'online':'')}/></div>)}<button className="ghost full" onClick={share}>{activityMode?'Пригласить в Activity':copied?'Скопировано':'Скопировать приглашение'}</button></section>
    <section className="panel activity"><div className="panel-heading"><h2>Летопись</h2><span className="muted">LIVE</span></div>{state.logs.length?state.logs.map(l=><div key={l.id} className="log"><span>✧</span>{l.text}</div>):<p className="muted">Событий пока нет.</p>}</section></aside>
    </div><footer>RNG Cult · v1.0 · Для развлечения, не предсказание реального RNG</footer>
   </main>}
 <nav className="legal-links" aria-label="Документы"><a href="/privacy" target="_blank" rel="noopener noreferrer" onClick={e=>legalLink(e,"/privacy")}>Privacy Policy</a><a href="/terms" target="_blank" rel="noopener noreferrer" onClick={e=>legalLink(e,"/terms")}>Terms of Service</a></nav>
 </div>
}
createRoot(document.getElementById('root')).render(<App/>);
