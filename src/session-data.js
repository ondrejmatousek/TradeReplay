import {datasetInstrument} from './instruments.js';
export const sessionInputTime=value=>Date.parse(value+'Z')/1000;

export function sessionDatasets(datasets,instrumentId){
  return datasets.filter(d=>datasetInstrument(d).id===instrumentId&&d.to-d.from>=120)
    .sort((a,b)=>a.from-b.from||(b.to-b.from)-(a.to-a.from)||String(b.importedAt||'').localeCompare(String(a.importedAt||'')));
}
export function historyBounds(datasets){
  if(!datasets.length)throw new Error('Pro instrument nejsou uložená data.');
  return {from:Math.min(...datasets.map(d=>d.from)),to:Math.max(...datasets.map(d=>d.to-120))};
}
export function resolveSessionStart(datasets,time,preferredId){
  const bounds=historyBounds(datasets);
  if(!Number.isFinite(time)||time<bounds.from||time>bounds.to)throw new Error('Začátek replay musí být v dostupné historii instrumentu.');
  const preferred=datasets.find(d=>d.id===preferredId);
  const covering=datasets.filter(d=>time>=d.from&&time<=d.to-120);
  covering.sort((a,b)=>Number(b.id===preferredId)-Number(a.id===preferredId)
    ||Number(b.provider===preferred?.provider)-Number(a.provider===preferred?.provider)
    ||(b.to-b.from)-(a.to-a.from));
  if(covering.length)return {dataset:covering[0],start:time,shifted:false};
  // A holiday/weekend can lie between two annual files. Move visibly to the next opening.
  const next=datasets.filter(d=>d.from>time&&d.from-time<=7*86400).sort((a,b)=>a.from-b.from)[0];
  if(next)return {dataset:next,start:next.from,shifted:true};
  throw new Error('Pro tento čas chybí data pro replay. Vyber jiné datum nebo doplň historii.');
}

// Default start for a new session: a recent week (or the chosen dataset's period), never the
// very first minute of the history so the chart has context before it, aligned to a weekday 00:00 UTC.
export function defaultSessionStart(selected,bounds,last){
  const DAY=86400;
  let start=selected?selected.from:last-14*DAY;
  start=Math.max(start,Math.min(bounds.from+30*DAY,last-7*DAY),bounds.from);
  const day=Math.floor(start/DAY)*DAY,weekday=new Date(day*1000).getUTCDay();
  const aligned=day+(weekday===6?2:weekday===0?1:0)*DAY;
  return aligned>=bounds.from&&aligned<last-DAY?aligned:start;
}

export function planSessionRange(datasets,instrumentId,start,end,preferredId){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)throw new Error('Konec session musí být později než začátek.');
  const available=sessionDatasets(datasets,instrumentId),preferred=available.find(d=>d.id===preferredId);
  const providers=[...new Set(available.map(d=>d.provider))].sort((a,b)=>Number(b===(preferred?.provider||'Dukascopy'))-Number(a===(preferred?.provider||'Dukascopy')));
  for(const provider of providers){
    const feed=available.filter(d=>d.provider===provider);
    if(start<Math.min(...feed.map(d=>d.from))||end>Math.max(...feed.map(d=>d.to)))continue;
    const selected=[];let covered=start;
    while(covered<end){
      const candidates=feed.filter(d=>d.to>covered&&d.from<=covered+7*86400).sort((a,b)=>Number(b.from<=covered)-Number(a.from<=covered)||b.to-a.to);
      const next=candidates[0];if(!next)break;
      selected.push(next);covered=next.to;
    }
    if(covered>=end)return selected;
  }
  throw new Error('Pro vybrané období nejsou dostupná data jednoho zdroje. Zkontroluj začátek a konec v dostupné historii.');
}
