import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { instrument,validTick } from '../src/instruments.js';
import { validateCandles } from '../src/engine.js';
import { dataRoot,db } from './store.mjs';
import { atomicJson } from './importer.mjs';

// Trade OHLC are kept separate from Dukascopy BID/ASK. Zero-spread execution is
// an explicit simulation model, not fabricated exchange bid/ask history.
export async function importFuturesOHLC({instrumentId,bars,provider='CSV',sourceSymbol,notice=''}){
  const spec=instrument(instrumentId);
  if(spec.kind!=='futures')throw new Error('Tento import je určen pro futures, nikoliv CFD.');
  if(!['CSV','TradingView'].includes(provider))throw new Error('Neplatný poskytovatel.');
  if(sourceSymbol!==spec.tradingViewSymbol)throw new Error(`Vyžadován zdrojový symbol ${spec.tradingViewSymbol}. CFD nelze importovat jako futures.`);
  if(!Array.isArray(bars)||bars.length<2||bars.length>200000)throw new Error('Import musí mít 2–200 000 minutových svíček.');
  const cutoff=Math.floor(Date.now()/60000)*60;
  const normalized=bars.map(b=>({time:Number(b.time??b.t),open:Number(b.open??b.o),high:Number(b.high??b.h),low:Number(b.low??b.l),close:Number(b.close??b.c),volume:Number(b.volume??b.v??0)})).filter(b=>b.time+60<=cutoff).sort((a,b)=>a.time-b.time);
  for(const b of normalized){if(![b.open,b.high,b.low,b.close].every(p=>validTick(p,spec)))throw new Error(`Cena mimo burzovní tick ${spec.tickSize}. Zkontroluj symbol a úpravu kontraktů.`);if(!Number.isFinite(b.volume)||b.volume<0)throw new Error('Neplatný objem.');b.ask={open:b.open,high:b.high,low:b.low,close:b.close};}
  validateCandles(normalized);if(normalized.length<2)throw new Error('Nedostatek uzavřených svíček.');
  const content=JSON.stringify(normalized),hash=createHash('sha256').update(content).digest('hex'),id=`${provider.toLowerCase()}-${spec.id.toLowerCase()}-${hash.slice(0,20)}`;
  const gaps=[];for(let i=1;i<normalized.length;i++){const minutes=(normalized[i].time-normalized[i-1].time)/60-1;if(minutes>0)gaps.push({after:normalized[i-1].time,before:normalized[i].time,minutes});}
  const metadata={id,source:provider.toLowerCase(),provider,symbol:spec.id,instrumentId:spec.id,label:spec.label,kind:'futures',baseTimeframe:'1m',sourceSymbol,continuous:true,priceType:'trade-ohlc',executionModel:'OHLC obchodů · nulový spread · bez komise/slippage',notice:String(notice).slice(0,2000),from:normalized[0].time,to:normalized.at(-1).time+60,count:normalized.length,hash,timezone:'UTC',aggregation:'UTC',gaps,unmatchedBid:0,unmatchedAsk:0,importedAt:new Date().toISOString(),partial:false,version:2};
  await mkdir(join(dataRoot,'datasets'),{recursive:true});await atomicJson(join(dataRoot,'datasets',id+'.json'),normalized);
  db.prepare('INSERT OR IGNORE INTO datasets(id,metadata) VALUES (?,?)').run(id,JSON.stringify(metadata));return metadata;
}
