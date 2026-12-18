// Socket.IO-shaped client for native WebSockets on Cloudflare. The game UI
// uses the same event/ack interface in both deployments.
export function createCloudSocket(){
  const handlers=new Map(),pending=new Map();
  let ws=null,retry=null,manual=false,tries=0,sequence=0;
  const socket={connected:false,auth:{},
    on(event,fn){if(!handlers.has(event))handlers.set(event,new Set());handlers.get(event).add(fn);return socket;},
    off(event,fn){handlers.get(event)?.delete(fn);return socket;},
    connect(){manual=false;if(ws&&ws.readyState<2)return socket;clearTimeout(retry);
      let url=new URL('/ws',location.href);url.protocol=url.protocol==='https:'?'wss:':'ws:';
      const current=new WebSocket(url);ws=current;
      current.onopen=()=>{if(ws===current)current.send(JSON.stringify({event:'hello',token:socket.auth.activityToken??null}));};
      current.onmessage=e=>{
        if(ws!==current)return;let m;try{m=JSON.parse(e.data);}catch{return;}
        if(m.ack){const p=pending.get(m.ack);if(p){clearTimeout(p.timer);pending.delete(m.ack);p.cb(null,m.data);}return;}
        if(m.event==='connect'){socket.connected=true;tries=0;}
        if(m.event==='connect_error'){manual=true;dispatch('connect_error',new Error(m.data));return;}
        dispatch(m.event,m.data);
      };
      current.onerror=()=>{if(ws===current&&!socket.connected)dispatch('connect_error',new Error('Не удалось подключиться к серверу.'));};
      current.onclose=e=>{
        if(ws!==current)return;ws=null;
        const was=socket.connected;socket.connected=false;
        for(const [id,p] of pending){clearTimeout(p.timer);p.cb(new Error('Disconnected'));pending.delete(id);}
        if(was)dispatch('disconnect');
        else if(!manual)dispatch('connect_error',new Error('Сервер отклонил соединение.'));
        if(!manual&&e.code!==1008){retry=setTimeout(()=>socket.connect(),Math.min(10000,500*2**Math.min(tries++,5)));}
      };
      return socket;
    },
    disconnect(){manual=true;clearTimeout(retry);if(ws)ws.close();return socket;},
    timeout(ms){return {emit(event,payload,cb){
      if(!socket.connected||ws?.readyState!==1){cb(new Error('Disconnected'));return;}
      const id=String(++sequence);
      const timer=setTimeout(()=>{pending.delete(id);cb(new Error('Timeout'));},ms);
      pending.set(id,{timer,cb});
      try{ws.send(JSON.stringify({event,payload,id}));}catch(e){clearTimeout(timer);pending.delete(id);cb(e);}
    }};}
  };
  function dispatch(event,data){for(const fn of handlers.get(event)||[])fn(data);}
  return socket;
}
