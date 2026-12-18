export const TIERS=[
  {name:'Послушник',xp:0},{name:'Адепт',xp:100},{name:'Хранитель судьбы',xp:300},{name:'Высший оракул',xp:750},{name:'Легенда культа',xp:1500}
];
export const xpFor=s=>10*(s.rituals||0)+2*((s.bless||0)+(s.curse||0));
export function progression(s){
  const xp=xpFor(s),level=1+Math.floor(xp/100);
  const title=[...TIERS].reverse().find(t=>xp>=t.xp).name;
  const achievements=[
    {name:'Первый ритуал',description:'Завершить 1 ритуал',value:s.rituals||0,target:1},
    {name:'Постоянный участник',description:'Завершить 10 ритуалов',value:s.rituals||0,target:10},
    {name:'Свет надежды',description:'Наложить 10 благословений',value:s.bless||0,target:10},
    {name:'Тёмный шёпот',description:'Наложить 10 проклятий',value:s.curse||0,target:10},
    {name:'Благословитель',description:'5 успешных заточек на благословлённом вами выпавшем канале',value:s.bless_hits||0,target:5},
    {name:'Вестник несчастий',description:'5 неудачных заточек на проклятом вами выпавшем канале',value:s.curse_hits||0,target:5},
    {name:'Удачливый кузнец',description:'5 указанных успешных собственных заточек',value:s.success||0,target:5}
  ];
  const specialty=(s.bless_hits||0)>=5&&(s.curse_hits||0)>=5?'Арбитр судьбы':(s.bless_hits||0)>=5?'Благословитель':(s.curse_hits||0)>=5?'Вестник несчастий':null;
  return {xp,level,title,specialty,progress:xp%100,achievements};
}
