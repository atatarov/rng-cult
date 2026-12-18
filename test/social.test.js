import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createSocial,ritualRows,avatarUrl} from '../server/social.js';
import {progression} from '../src/progression.js';
const a='100000000000000002', b='100000000000000003', c='100000000000000004';
function adapter(){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(readFileSync(new URL('../migrations/0001_social.sql',import.meta.url),'utf8'));
 const prepare=sql=>({bind(...args){const s=sqlite.prepare(sql);return {run:async()=>s.run(...args),first:async()=>s.get(...args),all:async()=>({results:s.all(...args)})};}});
 return {prepare,batch:async stmts=>{sqlite.exec('BEGIN');try{const results=[];for(const s of stmts)results.push(await s.all());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}},close:()=>sqlite.close()};
}
function sample(){
 return {phase:'finished',ritualId:'r1',winner:5,startedAt:Date.now()+1000,completedAt:Date.now()+2000,round:2,ritualHost:'p1',outcome:null,participantIds:new Set(['p1','p2','p3','guest']),players:new Map([['p1',{discordId:a}],['p2',{discordId:b}],['p3',{discordId:c}],['guest',{}]]),actions:[{playerId:'p2',type:'bless',channel:5},{playerId:'p2',type:'curse',channel:4},{playerId:'p3',type:'curse',channel:5}]};
}
test('server record counts only completed Discord participants; reputation only winner and reported outcome',()=>{
 const r=sample();assert.equal(ritualRows({...r,phase:'spinning'}).length,0);
 const rows=ritualRows(r);assert.equal(rows.length,3);
 assert.equal(rows.find(x=>x.user_id===b).winner_bless,1);
 assert.equal(rows.find(x=>x.user_id===b).winner_curse,0);
 assert.equal(rows.find(x=>x.user_id===a).hosted,1);
 assert.equal(avatarUrl(a,'bad'),null);
 assert.ok(avatarUrl(a,'a'.repeat(32)).startsWith('https://cdn.discordapp.com/avatars/'));
 assert.equal(progression({rituals:10}).level,2);
});
test('SQL persistence, idempotent retry, delayed outcome, private ranks and deletion',async t=>{
 const db=adapter(),social=createSocial(db);t.after(()=>db.close());
 for(const [id,name] of [[a,'Host'],[b,'Bless'],[c,'Curse']])await social.upsert({id,name});
 let r=sample();const rows=ritualRows(r);
 await social.record(rows);await social.record(rows);
 let p=await social.profile(b);assert.equal(p.rituals,1);assert.equal(p.bless,1);assert.equal(p.curse,1);assert.equal(p.bless_hits,0);
 r.outcome='success';await social.record(ritualRows(r));await social.record(rows);
 p=await social.profile(b);assert.equal(p.bless_hits,1);assert.equal(p.bless_resolved,1);assert.equal(p.curse_resolved,0);assert.equal(p.success,0);
 assert.equal((await social.profile(a)).success,1);
 assert.equal((await social.profile(c)).curse_hits,0);assert.equal((await social.profile(c)).curse_resolved,1);
 assert.equal((await social.board()).activity.length,0);
 assert.equal(await social.profile(b,{publicOnly:true}),null);
 await social.visibility(b,true);assert.equal((await social.board()).bless[0].name,'Bless');
 const publicProfile=await social.profile(b,{publicOnly:true});assert.equal(publicProfile.history,undefined);assert.equal(publicProfile.user_id,undefined);
 await social.remove(b);await social.record(ritualRows(r));assert.equal(await social.profile(b),null);assert.equal((await social.board()).activity.length,0);
 // A reset prevents an old ritual from being reinserted by a late outbox retry.
 let previous={...r,ritualId:'old',startedAt:Date.now()-1};await social.reset(a);await social.record(ritualRows(previous));assert.equal((await social.profile(a)).rituals,0);
});
