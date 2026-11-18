export const DISPLAY_ZONES=[['Europe/Prague','Praha'],['UTC','UTC'],['Europe/London','Londýn'],['America/New_York','New York'],['Asia/Tokyo','Tokio']];
export const validDisplayZone=zone=>DISPLAY_ZONES.some(([id])=>id===zone);
export const zoneLabel=zone=>DISPLAY_ZONES.find(([id])=>id===zone)?.[1] || 'Praha';
export function zoneOptionLabel(zone,time){
  const offset=new Intl.DateTimeFormat('en',{timeZone:zone,timeZoneName:'shortOffset'}).formatToParts(new Date(time*1000)).find(p=>p.type==='timeZoneName').value.replace('GMT','UTC').replace(/^UTC[+-]0$/,'UTC').replace(/^UTC([+-])/,'UTC $1');
  return zone==='UTC'?'UTC':`${offset} – ${zoneLabel(zone)}`;
}
const formats=new Map();
function format(time,zone,options){
  const key=zone+JSON.stringify(options);
  if(!formats.has(key))formats.set(key,new Intl.DateTimeFormat('cs-CZ',{timeZone:zone,...options}));
  return formats.get(key).format(new Date(time*1000));
}
export const displayTimestamp=(time,zone)=>format(time,zone,{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
// Current chart candle for the replay footer: weekday and period in the display zone.
// Daily and longer candles are UTC buckets, so their date is shown in UTC like the chart's date axis.
export const weekdayName=(time,zone)=>format(time,zone,{weekday:'long'});
export function candleRangeLabel(start,end,zone,timeframe){
  const date={day:'2-digit',month:'2-digit',year:'numeric'},clock={hour:'2-digit',minute:'2-digit'};
  if(timeframe==='1D')return `${weekdayName(start,'UTC')} ${format(start,'UTC',date)}`;
  if(['1W','1M'].includes(timeframe))return `${format(start,'UTC',date)} – ${format(end-60,'UTC',date)}`;
  const sameDay=format(start,zone,date)===format(end-60,zone,date);
  return `${weekdayName(start,zone)} ${displayTimestamp(start,zone)} – ${sameDay?format(end,zone,clock):`${weekdayName(end,zone)} ${displayTimestamp(end,zone)}`}`;
}
export function remainingLabel(seconds){
  const minutes=Math.max(0,Math.round(seconds/60)),d=Math.floor(minutes/1440),h=Math.floor(minutes%1440/60),m=minutes%60;
  return [d&&`${d} d`,h&&`${h} h`,(m||(!d&&!h))&&`${m} min`].filter(Boolean).join(' ');
}
export function displayTick(time,type,zone){
  const epoch=typeof time==='number'?time:typeof time==='string'?Date.parse(time)/1000:Date.UTC(time.year,time.month-1,time.day)/1000;
  const options=[{year:'numeric'},{month:'short'},{day:'numeric',month:'numeric'},{hour:'2-digit',minute:'2-digit'},{hour:'2-digit',minute:'2-digit',second:'2-digit'}][type];
  return options?format(epoch,zone,options):null;
}
