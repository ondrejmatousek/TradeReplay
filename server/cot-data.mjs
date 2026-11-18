import { INSTRUMENTS } from '../src/instruments.js';
import { COT_GROUPS, reportAvailability } from '../src/cot-indicator.js';

const origin='https://delightful-ground-010f3d910.5.azurestaticapps.net';
const aliases={
  US100:['NDX'],NQ1:['NDX'],MNQ1:['NDX'],US500:['SPX'],ES1:['SPX'],MES1:['SPX'],
  GC1:['XAUUSD'],MGC1:['XAUUSD'],XAGUSD:['SILVER'],'6E1':['EURUSD','EUR']
};
const supported=new Set(INSTRUMENTS.map(spec=>spec.id));
const cache=new Map();

function read(path,ttl){
  const existing=cache.get(path);
  if(existing?.expires>Date.now())return existing.request;
  const request=(async()=>{
    const response=await fetch(origin+path,{signal:AbortSignal.timeout(12000),redirect:'error'});
    if(!response.ok)throw Error('COT snapshot HTTP '+response.status);
    return response.json();
  })();
  cache.set(path,{request,expires:Date.now()+ttl});
  request.catch(()=>{if(cache.get(path)?.request===request)cache.delete(path);});
  if(cache.size>64)cache.delete(cache.keys().next().value);
  return request;
}

export async function loadCotData(instrumentId){
  if(!supported.has(instrumentId))return {markets:[]};
  const [assetId,onlyMarket]=aliases[instrumentId]||[instrumentId];
  const manifest=await read('/data/manifest.json',300000);
  const asset=manifest.assets.find(item=>item.key===assetId);
  const choices=(asset?.cot?.markets||[]).filter(market=>!onlyMarket||market.key===onlyMarket);
  // Use a currency's own futures by default; DXY is offered as a separate proxy.
  choices.sort((a,b)=>Number(a.key==='USD')-Number(b.key==='USD'));
  const markets=await Promise.all(choices.map(async market=>{
    const path=manifest.contracts[market.contractCode]?.files?.['52'];
    if(!/^\/data\/cot\/[A-Za-z0-9_-]+\.[a-f0-9]{20}\.json$/.test(path))return null;
    const payload=await read(path,86400000);
    if(payload.contractCode!==market.contractCode||!Array.isArray(payload.reports))throw Error('Neplatný COT snapshot.');
    const reports=payload.reports.flatMap(row=>{
      if(!/^\d{4}-\d{2}-\d{2}$/.test(row.date))return [];
      const values=Object.fromEntries(COT_GROUPS.map(({key})=>[key,row[key]?.net]));
      if(!Object.values(values).every(Number.isSafeInteger))return [];
      const availableAt=reportAvailability(row.date,row.availableAt);
      const openInterest=Number.isSafeInteger(row.openInterest)?row.openInterest:null;
      return Number.isFinite(availableAt)?[{date:row.date,availableAt,openInterest,...values}]:[];
    }).sort((a,b)=>a.availableAt-b.availableAt||a.date.localeCompare(b.date));
    return {key:market.key,name:market.name,code:market.contractCode,reports};
  }));
  return {markets:markets.filter(market=>market?.reports.length)};
}
