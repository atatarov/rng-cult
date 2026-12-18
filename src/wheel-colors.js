// Alternate warm and cool shades. The last sector must also differ from the first.
export const PALETTE=['#514366','#754a36','#355b62','#6c3e55','#40516e','#71613b','#36574c','#65445c'];
export const DIVIDER='#17131e';
export function baseSectorColors(count){
  const result=Array.from({length:count},(_,i)=>PALETTE[i%PALETTE.length]);
  if(count>1&&result[count-1]===result[0]){
    result[count-1]=PALETTE.find(c=>c!==result[0]&&c!==result[count-2]);
  }
  return result;
}
export function wheelGradient(effects){
  const count=effects.length;
  if(!count)return '#302b3e';
  const colors=baseSectorColors(count);
  if(count===1)return colors[0];
  const step=360/count, gap=Math.min(.85,step*.055);
  const stops=effects.flatMap((fx,i)=>{
    const from=i*step,to=(i+1)*step,mid=(from+to)/2;
    const segment=(color,start,end)=>color+' '+start+'deg '+end+'deg';
    const fill=fx.bless&&fx.curse
      ?[segment('#a47839',from+gap,mid),segment('#a3435b',mid,to-gap)]
      :[segment(fx.bless?'#a47839':fx.curse?'#a3435b':colors[i],from+gap,to-gap)];
    return [segment(DIVIDER,from,from+gap),...fill,segment(DIVIDER,to-gap,to)];
  });
  return 'conic-gradient(from '+(-step/2)+'deg,'+stops.join(',')+')';
}
