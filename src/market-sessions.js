export const MARKET_SESSIONS=[
  {id:'sydney',name:'Sydney',zone:'Australia/Sydney',start:'08:00',end:'17:00'},
  {id:'tokyo',name:'Tokyo',zone:'Asia/Tokyo',start:'09:00',end:'18:00'},
  {id:'london',name:'London',zone:'Europe/London',start:'08:00',end:'17:00'},
  {id:'newyork',name:'New York',zone:'America/New_York',start:'08:00',end:'17:00'},
];
const day=86400,formatters=new Map(),conversions=new Map();
const minutes=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
export function normalizeSessionSettings(raw={}){
  const opacity=raw.opacity===undefined?3:Number(raw.opacity);
  if(!Number.isFinite(opacity)||opacity<0||opacity>20)throw new Error('Výplň seancí musí být 0–20 %.');
  const input=raw.markets??[];
  if(!Array.isArray(input)||input.some(m=>!MARKET_SESSIONS.some(s=>s.id===m.id))||new Set(input.map(m=>m.id)).size!==input.length)throw new Error('Neplatný seznam seancí.');
  const markets=MARKET_SESSIONS.map(def=>{const m=input.find(m=>m.id===def.id)||{};const start=m.start??def.start,end=m.end??def.end;
    if(![start,end].every(t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||start===end)throw new Error('Zadej rozdílné časy začátku a konce HH:mm.');
    return {id:def.id,enabled:m.enabled!==false,start,end};});
  return {color:/^#[0-9a-f]{6}$/i.test(raw.color)?raw.color:'#93a9bf',opacity,markets};
}
// Convert civil time in the market's IANA zone, never a fixed UTC offset.
// Sessions are Mon–Fri; their standard opens avoid ambiguous Sunday transition hours.
export function marketLocalTime(date,time,zone){
  const key=`${date}:${time}:${zone}`;if(conversions.has(key))return conversions.get(key);
  if(!formatters.has(zone))formatters.set(zone,new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));
  const target=Date.parse(`${date}T${time}:00Z`)/1000;let guess=target;
  for(let i=0;i<4;i++){
    const parts=Object.fromEntries(formatters.get(zone).formatToParts(new Date(guess*1000)).map(p=>[p.type,p.value]));
    const civil=Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second)/1000,delta=target-civil;
    if(!delta){if(conversions.size>16000)conversions.clear();conversions.set(key,guess);return guess;}guess+=delta;
  }
  throw new Error('Zvolený místní čas neexistuje kvůli přechodu času.');
}
export function sessionWindows(from,to,settings={}){
  const config=normalizeSessionSettings(settings),windows=[];
  for(let d=Math.floor(from/day)*day-2*day;d<=Math.floor(to/day)*day+day;d+=day){
    const civil=new Date(d*1000);if([0,6].includes(civil.getUTCDay()))continue;
    const date=civil.toISOString().slice(0,10);
    for(const m of config.markets.filter(m=>m.enabled)){
      const def=MARKET_SESSIONS.find(s=>s.id===m.id);
      const start=marketLocalTime(date,m.start,def.zone),endDate=new Date((d+(minutes(m.end)<=minutes(m.start)?day:0))*1000).toISOString().slice(0,10);
      const end=marketLocalTime(endDate,m.end,def.zone);
      if(start<to&&end>from)windows.push({id:m.id,name:def.name,zone:def.zone,date,start,end});
    }
  }
  return windows.sort((a,b)=>a.start-b.start);
}
export function lowerBar(bars,time){let lo=0,hi=bars.length;while(lo<hi){const mid=(lo+hi)>>>1;if(bars[mid].time<time)lo=mid+1;else hi=mid;}return lo;}
export function sessionBoxes(bars,cursor,settings={}){
  if(cursor<0||!bars[cursor])return [];
  const asOf=bars[cursor].time+60,result=[];
  for(const window of sessionWindows(bars[0].time,asOf,settings)){
    const first=lowerBar(bars,window.start),last=Math.min(cursor+1,lowerBar(bars,window.end));
    if(first>=last)continue;let high=-Infinity,low=Infinity;
    for(let i=first;i<last;i++){high=Math.max(high,bars[i].high);low=Math.min(low,bars[i].low);}
    result.push({...window,firstTime:bars[first].time,lastTime:bars[last-1].time,high,low,partial:window.end>asOf});
  }
  return result;
}
export function nextMarketSession(bars,cursor,id,settings={}){
  if(!MARKET_SESSIONS.some(s=>s.id===id))throw new Error('Neznámá obchodní seance.');
  const current=bars[cursor];if(!current)throw new Error('Chybí aktuální svíčka.');
  const config=normalizeSessionSettings(settings);config.markets.forEach(m=>m.enabled=m.id===id);
  const after=current.time+60;
  // Search the next two weeks with actual data, including holidays/weekends.
  for(const window of sessionWindows(after,Math.min(after+14*day,bars.at(-1).time+60),config)){
    if(window.start<after)continue;
    const target=lowerBar(bars,window.start);
    if(target>cursor&&target<bars.length&&bars[target].time<window.end)return {...window,cursor:target,time:bars[target].time};
  }
  throw new Error('Další tato seance není v následujících 14 dnech uloženého datasetu dostupná.');
}
