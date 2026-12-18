import React,{useState} from 'react';
export function Avatar({player,host=false}){
  return <div className={'avatar '+(host?'host-icon':'')}>{player?.avatar?<img src={player.avatar} alt="" loading="lazy" onError={e=>{e.currentTarget.style.display='none';}}/>:null}<span>{player?.name?.slice(0,1).toUpperCase()||'?'}</span></div>;
}
const number=v=>Number(v||0).toLocaleString('ru-RU');
const rate=(a,b)=>b?Math.round(a/b*100)+'%':'—';
function Metrics({profile}){
  return <><div className="stats-grid social-metrics">{[['Ритуалов',profile.rituals],['Своих ритуалов',profile.hosted],['Благословений',profile.bless],['Проклятий',profile.curse],['Успехов',profile.success],['Неудач',profile.failure]].map(([label,v])=><div key={label}><strong>{number(v)}</strong><span>{label}</span></div>)}</div>
    <div className="reputation-grid"><div className="rep bless-box"><strong>✦ {profile.bless_hits} / {profile.bless_resolved}</strong><span>Благословитель · {rate(profile.bless_hits,profile.bless_resolved)}</span><small>Успехи после эффекта на выпавшем канале</small></div><div className="rep curse-box"><strong>✷ {profile.curse_hits} / {profile.curse_resolved}</strong><span>Проклинатель · {rate(profile.curse_hits,profile.curse_resolved)}</span><small>Неудачи после эффекта на выпавшем канале</small></div></div></>;
}
function Identity({profile}){
  return <div className="profile-identity"><Avatar player={profile}/><div><h2>{profile.name}</h2><span className="gold">{profile.title} · Ур. {profile.level}</span>{profile.specialty&&<small className="specialty-title">{profile.specialty}</small>}</div><div className="xp-total"><strong>{number(profile.xp)} XP</strong><small>До уровня: {100-profile.progress}</small></div></div>;
}
export function SocialPanel({data,busy,error,onCommand,inspected,onCloseInspect}){
  const [tab,setTab]=useState('profile'),[category,setCategory]=useState('activity');
  const profile=data?.profile,board=data?.board?.[category]||[];
  const ask=(event,text)=>{if(window.confirm(text))onCommand(event);};
  return <section className="panel stats social-panel">
    <div className="panel-heading"><h2>Летопись культа</h2><button className="ghost" onClick={()=>onCommand('social:get')} disabled={busy}>↻ Обновить</button></div>
    <div className="social-tabs"><button className={tab==='profile'?'selected':''} onClick={()=>{setTab('profile');onCloseInspect();}}>Мой профиль</button><button className={tab==='rank'?'selected':''} onClick={()=>{setTab('rank');onCloseInspect();}}>Рейтинги</button></div>
    {error&&<p className="editor-error">{error}</p>}
    {busy&&!data&&<p className="muted">Загружаем статистику…</p>}
    {data?.pending&&<p className="muted">Часть новых результатов ещё сохраняется. Обновите через несколько секунд.</p>}
    {inspected!==undefined?<div className="inspect-profile"><button className="ghost" onClick={onCloseInspect}>← Назад</button>{inspected?<><Identity profile={inspected}/><Metrics profile={inspected}/></>:<p className="muted">Этот профиль скрыт или ещё не создан.</p>}</div>:tab==='profile'?profile?<><Identity profile={profile}/><div className="xp-track" role="progressbar" aria-valuenow={profile.progress} aria-valuemin={0} aria-valuemax={100}><div style={{width:profile.progress+'%'}}/></div><Metrics profile={profile}/>
      <h3>Достижения</h3><div className="achievements-grid">{profile.achievements.map(a=><div key={a.name} className={'achievement '+(a.value>=a.target?'unlocked':'')}><div><strong>{a.value>=a.target?'✦ ': '◇ '}{a.name}</strong><small>{a.description}</small></div><span>{Math.min(a.value,a.target)}/{a.target}</span></div>)}</div>
      <h3>Последние ритуалы</h3>{profile.history?.length?profile.history.map(r=><div className="history" key={r.ritual_id}><span>Канал №{r.channel} · {r.rounds} вр. {r.hosted?'· свой ритуал':''}</span><span>{r.outcome==='success'?'Успех':r.outcome==='failure'?'Неудача':'Нет результата'}</span></div>):<p className="muted">Пока нет завершённых ритуалов.</p>}
      <div className="social-privacy"><label className="privacy-toggle"><input type="checkbox" checked={profile.visible} disabled={busy} onChange={e=>onCommand('social:visibility',{visible:e.target.checked})}/> Показывать профиль, имя, аватар и показатели в рейтингах</label><p className="muted">Облачная статистика привязана к Discord ID. Публичное участие добровольное. История ритуалов остаётся личной.</p><div className="actions"><button className="ghost" disabled={busy} onClick={()=>ask('social:reset','Сбросить всю облачную статистику? Это действие необратимо.')}>Сбросить статистику</button><button className="ghost danger-text" disabled={busy} onClick={()=>ask('social:delete','Удалить сохранённый профиль и статистику? При новом входе профиль может создаться заново.')}>Удалить профиль</button></div></div>
      </>:data?<><p>Облачный профиль не создан или был удалён.</p><button className="primary" disabled={busy} onClick={()=>onCommand('social:enable')}>Создать профиль</button></>:null
    :<><div className="social-tabs rank-tabs">{[['activity','Активность'],['bless','Благословители'],['curse','Проклинатели']].map(([key,label])=><button key={key} className={category===key?'selected':''} onClick={()=>setCategory(key)}>{label}</button>)}</div>
      {board.length?board.map((r,i)=><div className="rank-row" key={i}><span className="rank-number">{i+1}</span><Avatar player={r}/><div className="rank-name"><strong>{r.name}</strong><small>{r.title} · Ур. {r.level}{r.specialty?" · "+r.specialty:""}</small></div><div className="rank-score"><strong>{category==='activity'?r.rituals:category==='bless'?r.bless_hits:r.curse_hits}</strong><small>{category==='activity'?'ритуалов':category==='bless'?r.bless_resolved+' с исходом':r.curse_resolved+' с исходом'}</small></div></div>):<p className="muted">Пока в этом рейтинге нет участников. Включите видимость профиля и завершите ритуал.</p>}
      <p className="muted">Рейтинг основан на действиях игры и вручную отмеченных исходах. Он не доказывает влияние на настоящую заточку.</p></>}
  </section>;
}
