import {defineConfig} from 'vite';
export default defineConfig(({mode})=>({define:{'import.meta.env.VITE_CLOUDFLARE':JSON.stringify(mode==='cloudflare'?'1':'0')},server:{proxy:{'/socket.io':{target:'http://localhost:3001',ws:true},'/api':{target:'http://localhost:3001'}}}}));
