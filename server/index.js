import express from 'express';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {fileURLToPath} from 'node:url';
import {createGame} from './game.js';
import {createDiscordAuth,attachDiscord} from './discord-auth.js';
try{process.loadEnvFile?.();}catch(e){if(e.code!=='ENOENT')throw e;}
const app=express(), server=createServer(app),io=new Server(server,{maxHttpBufferSize:16*1024});
app.use(express.json({limit:'8kb'}));
const auth=createDiscordAuth({clientId:process.env.DISCORD_CLIENT_ID,clientSecret:process.env.DISCORD_CLIENT_SECRET,botToken:process.env.DISCORD_BOT_TOKEN});
attachDiscord(app,io,auth);
createGame(io);
const dist=fileURLToPath(new URL('../dist',import.meta.url));
app.use(express.static(dist));
app.get('/health',(_req,res)=>res.json({ok:true,discord:auth.config().enabled}));
app.use('/api',(_req,res)=>res.status(404).json({error:'Неизвестный API.'}));
app.get(/.*/,(_req,res)=>res.sendFile(dist+'/index.html'));
const port=Number(process.env.PORT)||3001;
server.listen(port,'0.0.0.0',()=>console.log('RNG Cult: http://localhost:'+port+' | Discord: '+(auth.config().enabled?'configured':'web mode')));
