export function isDiscordActivity(location=window.location){
  const params=new URLSearchParams(location.search);
  return location.hostname.endsWith('.discordsays.com')||params.has('frame_id')||params.has('instance_id');
}
function timeout(promise,ms,message){
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(message)),ms);})]).finally(()=>clearTimeout(timer));
}
export async function connectDiscord(){
  const configRes=await fetch('/api/discord/config',{cache:'no-store'});
  const config=await configRes.json();
  if(!config.enabled||!config.clientId)throw new Error('Для Activity настройте DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET и DISCORD_BOT_TOKEN в .env.');
  const {DiscordSDK}=await import('@discord/embedded-app-sdk');
  const sdk=new DiscordSDK(config.clientId);
  try{
    await timeout(sdk.ready(),15000,'Discord SDK не ответил. Откройте игру через меню Activities.');
    const {code}=await timeout(sdk.commands.authorize({client_id:config.clientId,response_type:'code',state:crypto.randomUUID(),prompt:'none',scope:['identify','applications.commands']}),90000,'Авторизация Discord не завершена.');
    const res=await fetch('/api/discord/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,instanceId:sdk.instanceId})});
    const result=await res.json();
    if(!res.ok)throw new Error(result.error||'Вход через Discord не удался.');
    const auth=await timeout(sdk.commands.authenticate({access_token:result.access_token}),15000,'Discord не закончил аутентификацию.');
    if(!auth||auth.user?.id!==result.profile.id)throw new Error('Discord не подтвердил игровой профиль.');
    return {sdk,profile:result.profile,sessionToken:result.sessionToken,publicOrigin:config.publicOrigin};
  }catch(e){try{sdk.close(1000,'Authentication failed');}catch{};throw e;}
}
