import {randomBytes,createHmac,timingSafeEqual} from 'node:crypto';
const API='https://discord.com/api/v10';
const snowflake=/^\d{17,20}$/;
const validInstance=value=>typeof value==='string'&&value.length<=200&&/^[A-Za-z0-9_-]+$/.test(value);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const authError=(message,status=400)=>Object.assign(new Error(message),{status});
export function createDiscordAuth({clientId='',clientSecret='',botToken='',fetchImpl=globalThis.fetch,now=Date.now,delay=wait,signSessions=false}={}){
  const enabled=Boolean(snowflake.test(clientId)&&clientSecret&&botToken);
  const sessions=new Map();
  const maxSessions=1000, ttl=2*60*60*1000;
  let requests=[];
  const reap=()=>{for(const [token,s] of sessions)if(s.expiresAt<=now())sessions.delete(token);};
  async function request(url,options={}){
    try{return await fetchImpl(url,{...options,signal:AbortSignal.timeout(8000)});}
    catch{throw authError('Discord API недоступен. Попробуйте ещё раз.',503);}
  }
  async function login({code,instanceId}={}){
    if(!enabled)throw authError('Discord не настроен: проверьте три переменные в .env.',503);
    if(typeof code!=='string'||code.length<1||code.length>1024||!validInstance(instanceId))throw authError('Некорректные данные авторизации.');
    reap();requests=requests.filter(t=>now()-t<60000);
    if(requests.length>=90||sessions.size>=maxSessions)throw authError('Слишком много попыток входа. Попробуйте позже.',429);
    requests.push(now());
    const exchange=await request(API+'/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,grant_type:'authorization_code',code})});
    if(!exchange.ok)throw authError('Discord не обменял код авторизации. Проверьте Client ID и Client Secret.',401);
    const token=await exchange.json();
    if(typeof token.access_token!=='string')throw authError('Discord не вернул токен.',502);
    const identity=await request(API+'/users/@me',{headers:{Authorization:'Bearer '+token.access_token}});
    if(!identity.ok)throw authError('Не удалось подтвердить пользователя Discord.',401);
    const user=await identity.json();
    if(!snowflake.test(user.id||'')||typeof user.username!=='string')throw authError('Discord вернул неверный профиль.',502);

    const profile={id:user.id,name:String(user.global_name||user.username).trim().slice(0,24)||'Игрок'};
    if(/^(?:a_)?[a-f0-9]{32}$/.test(user.avatar||''))profile.avatar=user.avatar;
    const session={instanceId,profile,expiresAt:now()+Math.min(ttl,Math.max(1000,(Number(token.expires_in)||7200)*1000))};
    const payload=Buffer.from(JSON.stringify({...session,nonce:randomBytes(16).toString('hex')})).toString('base64url');
    const sessionToken=signSessions?payload+'.'+signature(payload):randomBytes(32).toString('base64url');
    if(!signSessions)sessions.set(sessionToken,session);
    // The short-lived OAuth access token is required by the Discord SDK only. Do not retain it in localStorage.
    return {access_token:token.access_token,sessionToken,profile};
  }
  const signature=payload=>createHmac('sha256',clientSecret).update('rng-cult-session-v1:'+payload).digest('base64url');
  function decodeToken(token){
    if(!signSessions)return sessions.get(token);
    try{
      const [payload,mac,extra]=token.split('.');
      if(!payload||!mac||extra!==undefined)return;
      const expected=Buffer.from(signature(payload)),received=Buffer.from(mac);
      if(received.length!==expected.length||!timingSafeEqual(expected,received))return;
      return JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));
    }catch{}
  }
  async function authenticate(sessionToken){
    if(!enabled||typeof sessionToken!=='string'||sessionToken.length>2048)throw authError('Сессия Discord недоступна. Перезапустите Activity.',401);
    const session=decodeToken(sessionToken);
    if(!session)throw authError('Сессия Discord недоступна. Перезапустите Activity.',401);
    if(session.expiresAt<=now()){sessions.delete(sessionToken);throw authError('Сессия Discord истекла. Перезапустите Activity.',401);}
    for(let i=0;i<3;i++){
      const res=await request(API+'/applications/'+clientId+'/activity-instances/'+encodeURIComponent(session.instanceId),{headers:{Authorization:'Bot '+botToken}});
      if(res.ok){
        const data=await res.json();
        if(data.application_id===clientId&&data.instance_id===session.instanceId&&Array.isArray(data.users)&&data.users.includes(session.profile.id))return {instanceId:session.instanceId,profile:session.profile};
      }else if(res.status!==404){
        throw authError(res.status===401||res.status===403?'Discord отклонил Bot Token. Проверьте токен того же приложения.':'Не удалось проверить Activity в Discord.',503);
      }
      if(i<2)await delay(400*(i+1));
    }
    throw authError('Discord не подтвердил участие в этой Activity. Зайдите в неё снова.',403);
  }
  return {config:()=>({enabled,clientId:enabled?clientId:null}),login,authenticate};
}
export function attachDiscord(app,io,auth){
  app.get('/api/discord/config',(_req,res)=>res.set('Cache-Control','no-store').json(auth.config()));
  app.post('/api/discord/login',async(req,res)=>{
    res.set('Cache-Control','no-store');
    try{res.json(await auth.login(req.body));}
    catch(e){res.status(e.status||502).json({error:e.status?e.message:'Ошибка авторизации Discord.'});}
  });
  io.use(async(socket,next)=>{
    const token=socket.handshake.auth?.activityToken;
    if(token==null)return next();
    try{socket.data.discord=await auth.authenticate(token);next();}
    catch(e){next(new Error(e.status?e.message:'Не удалось проверить Activity.'));}
  });
}
