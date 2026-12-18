// Small transport adapter: keeps the existing game engine shared with Socket.IO.
export class GameTransport {
  constructor(){this.sockets={sockets:new Map()};this.connection=null;}
  on(event,fn){if(event==='connection')this.connection=fn;}
  to(room){return {emit:(event,data)=>{for(const socket of this.sockets.sockets.values())if(socket.data.room===room&&socket.joined===room)socket.emit(event,data);}};}
  attach(ws,data){
    const handlers=new Map();
    const socket={id:data.id,data,joined:data.room||null,ws,
      on:(event,fn)=>handlers.set(event,fn),
      join:room=>{socket.joined=room;},
      leave:room=>{if(socket.joined===room)socket.joined=null;},
      emit:(event,value)=>{try{ws.send(JSON.stringify({event,data:value}));}catch{}},
      dispatch:(event,payload,cb)=>handlers.get(event)?.(payload,cb),
      disconnected:()=>handlers.get('disconnect')?.()
    };
    this.sockets.sockets.set(socket.id,socket);this.connection?.(socket);return socket;
  }
}
