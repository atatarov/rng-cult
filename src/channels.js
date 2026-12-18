export const DEFAULT_CHANNELS=Array.from({length:12},(_,i)=>i+1);
export function parseChannels(text) {
  const values=[];
  for(const word of String(text).trim().split(/[\s,;]+/).filter(Boolean)){
    const range=word.match(/^(\d+)[-–](\d+)$/);
    if(range){
      const a=Number(range[1]), b=Number(range[2]);
      if(!Number.isInteger(a)||!Number.isInteger(b)||a<1||b>999||a>b||b-a>=30) throw Error('Диапазон: от 1 до 999, не более 30 каналов.');
      for(let i=a;i<=b;i++)values.push(i);
    }else if(/^\d+$/.test(word)){
      const n=Number(word);
      if(!Number.isInteger(n)||n<1||n>999)throw Error('Номер канала должен быть от 1 до 999.');
      values.push(n);
    }else throw Error('Введите номера через запятую, пробел или диапазон 1–12.');
  }
  const unique=[...new Set(values)].sort((a,b)=>a-b);
  if(!unique.length||unique.length>30)throw Error('Введите от 1 до 30 каналов.');
  return unique;
}
