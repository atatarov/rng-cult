import {progression} from '../src/progression.js';
export function avatarUrl(id,hash){
  return /^\d{17,20}$/.test(id||'')&&/^(?:a_)?[a-f0-9]{32}$/.test(hash||'')?'https://cdn.discordapp.com/avatars/'+id+'/'+hash+'.png?size=64':null;
}
// The server's completed room state, never client-supplied statistics.
export function ritualRows(room,now=Date.now()){
  if(room.phase!=='finished'||!room.ritualId||!room.winner)return [];
  return [...(room.participantIds||[])].flatMap(id=>{
    const p=room.players.get(id);if(!p?.discordId)return [];
    const own=room.actions.filter(a=>a.playerId===id);
    return [{user_id:p.discordId,ritual_id:room.ritualId,started_at:room.startedAt||now,completed_at:room.completedAt||now,channel:room.winner,rounds:room.round,hosted:Number(room.ritualHost===id),bless:own.filter(a=>a.type==='bless').length,curse:own.filter(a=>a.type==='curse').length,winner_bless:Number(own.some(a=>a.channel===room.winner&&a.type==='bless')),winner_curse:Number(own.some(a=>a.channel===room.winner&&a.type==='curse')),outcome:room.outcome||null}];
  });
}
const aggregate=`COUNT(r.ritual_id) rituals,
 COALESCE(SUM(r.hosted),0) hosted,COALESCE(SUM(r.bless),0) bless,COALESCE(SUM(r.curse),0) curse,
 COALESCE(SUM(CASE WHEN r.hosted=1 AND r.outcome='success' THEN 1 ELSE 0 END),0) success,
 COALESCE(SUM(CASE WHEN r.hosted=1 AND r.outcome='failure' THEN 1 ELSE 0 END),0) failure,
 COALESCE(SUM(CASE WHEN r.winner_bless=1 AND r.outcome IS NOT NULL THEN 1 ELSE 0 END),0) bless_resolved,
 COALESCE(SUM(CASE WHEN r.winner_curse=1 AND r.outcome IS NOT NULL THEN 1 ELSE 0 END),0) curse_resolved,
 COALESCE(SUM(CASE WHEN r.winner_bless=1 AND r.outcome='success' THEN 1 ELSE 0 END),0) bless_hits,
 COALESCE(SUM(CASE WHEN r.winner_curse=1 AND r.outcome='failure' THEN 1 ELSE 0 END),0) curse_hits`;
const rowShape=r=>r?{...r,visible:!!r.visible,avatar:avatarUrl(r.user_id,r.avatar),...progression(r)}:null;
export function createSocial(db){
  const stmt=(sql,...args)=>db.prepare(sql).bind(...args);
  let boardCache=null;
  return {
    async upsert(profile){
      await stmt(`INSERT INTO profiles(user_id,name,avatar,stats_since,updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET name=excluded.name,avatar=excluded.avatar,updated_at=excluded.updated_at`,profile.id,profile.name,profile.avatar||null,Date.now(),Date.now()).run();boardCache=null;
    },
    async record(rows){
      if(!rows.length)return;
      const sql=`INSERT INTO ritual_stats(user_id,ritual_id,started_at,completed_at,channel,rounds,hosted,bless,curse,winner_bless,winner_curse,outcome)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,? FROM profiles WHERE user_id=? AND stats_since<=?
      ON CONFLICT(user_id,ritual_id) DO UPDATE SET outcome=COALESCE(excluded.outcome,ritual_stats.outcome)`;
      // D1 batch is atomic; replays are idempotent and a late outcome never changes a finished ritual's counters.
      for(let i=0;i<rows.length;i+=40)await db.batch(rows.slice(i,i+40).map(r=>stmt(sql,r.user_id,r.ritual_id,r.started_at,r.completed_at,r.channel,r.rounds,r.hosted,r.bless,r.curse,r.winner_bless,r.winner_curse,r.outcome,r.user_id,r.started_at)));
      boardCache=null;
    },
    async profile(id,{publicOnly=false,history=true}={}){
      const r=await stmt(`SELECT p.user_id,p.name,p.avatar,p.visible,${aggregate} FROM profiles p LEFT JOIN ritual_stats r ON r.user_id=p.user_id WHERE p.user_id=? ${publicOnly?'AND p.visible=1':''} GROUP BY p.user_id`,id).first();
      if(!r)return null;
      const shaped=rowShape(r);
      if(history&&!publicOnly)shaped.history=(await stmt('SELECT ritual_id,channel,rounds,hosted,outcome,completed_at FROM ritual_stats WHERE user_id=? ORDER BY completed_at DESC LIMIT 10',id).all()).results;
      delete shaped.user_id;return shaped;
    },
    async board(){
      if(boardCache&&Date.now()-boardCache.time<15000)return boardCache.data;
      // Only explicitly public accounts qualify. Each list is limited to 20.
      const fields={activity:'rituals DESC',bless:'bless_hits DESC, bless_resolved DESC',curse:'curse_hits DESC, curse_resolved DESC'};
      const statements=Object.values(fields).map(order=>stmt(`SELECT p.user_id,p.name,p.avatar,p.visible,${aggregate} FROM profiles p JOIN ritual_stats r ON r.user_id=p.user_id WHERE p.visible=1 GROUP BY p.user_id HAVING rituals>0 ORDER BY ${order},p.user_id ASC LIMIT 20`));
      const results=await db.batch(statements);
      const data=Object.fromEntries(Object.keys(fields).map((field,i)=>[field,results[i].results.map(row=>{const s=rowShape(row);delete s.user_id;delete s.achievements;return s;})]));
      boardCache={time:Date.now(),data};return data;
    },
    async visibility(id,visible){await stmt('UPDATE profiles SET visible=? WHERE user_id=?',Number(visible),id).run();boardCache=null;},
    async reset(id){await db.batch([stmt('DELETE FROM ritual_stats WHERE user_id=?',id),stmt('UPDATE profiles SET visible=0,stats_since=? WHERE user_id=?',Date.now(),id)]);boardCache=null;},
    async remove(id){await db.batch([stmt('DELETE FROM ritual_stats WHERE user_id=?',id),stmt('DELETE FROM profiles WHERE user_id=?',id)]);boardCache=null;}
  };
}
