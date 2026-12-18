import fs from 'node:fs';
const id=process.argv[2];
if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id||'')||/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(id)){
  console.error('Укажите настоящий database_id из вывода wrangler d1 create (UUID).');process.exit(1);
}
const p=new URL('../wrangler.jsonc',import.meta.url),config=JSON.parse(fs.readFileSync(p,'utf8'));
config.d1_databases[0].database_id=id;fs.writeFileSync(p,JSON.stringify(config,null,2)+'\n');console.log('D1 binding DB configured.');
