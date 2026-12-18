import fs from 'node:fs';
const d=JSON.parse(fs.readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
if(d.d1_databases?.[0]?.database_id==='00000000-0000-0000-0000-000000000000'){console.error('Сначала создайте D1 и выполните npm run d1:configure -- <database_id>.');process.exit(1);}
