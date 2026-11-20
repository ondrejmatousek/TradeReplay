import {Worker} from 'node:worker_threads';
import {getDataset,getBars,datasetSummaries,dataRoot,datasetsDir} from './store.mjs';
import {TIMEFRAMES} from '../src/engine.js';
import {datasetInstrument} from '../src/instruments.js';
const cache=new Map();
export function sessionData(session){
  if(!session.sourceDatasets)return {metadata:getDataset(session.datasetId),bars:getBars(session.datasetId)};
  const key=JSON.stringify([session.sourceDatasets,session.rangeStart,session.rangeEnd]);
  if(cache.has(key))return cache.get(key);
  const unique=new Map();
  for(const source of session.sourceDatasets){
    const metadata=getDataset(source.id);
    if(metadata.hash!==source.hash)throw new Error('Zdrojová data session byla změněna.');
    for(const bar of getBars(source.id))if(bar.time>=session.rangeStart-7*86400&&bar.time+60<=session.rangeEnd&&!unique.has(bar.time))unique.set(bar.time,bar);
  }
  const bars=[...unique.values()].sort((a,b)=>a.time-b.time);
  const metadata={...getDataset(session.datasetId),from:bars[0]?.time,to:session.rangeEnd,count:bars.length};
  const result={metadata,bars};cache.set(key,result);
  if(cache.size>2)cache.delete(cache.keys().next().value);
  return result;
}

export function chartHistory(session){
  const {metadata,bars}=sessionData(session);
  const before=bars[0]?.time;
  if(before===undefined)return [];
  const from=before-42*86400;
  const instrumentId=datasetInstrument(metadata).id;
  const sources=datasetSummaries().filter(source=>source.from<before&&source.to>from
    &&datasetInstrument(source).id===instrumentId
    &&source.provider===metadata.provider&&source.priceType===metadata.priceType);
  const history=new Map();
  for(const source of sources){
    const candles=getBars(source.id);
    let low=0,high=candles.length;
    while(low<high){
      const middle=(low+high)>>>1;
      if(candles[middle].time<before)low=middle+1;
      else high=middle;
    }
    for(let i=low-1;i>=0&&candles[i].time>=from;i--){
      const {time,open,high,low,close,volume}=candles[i];
      if(!history.has(time))history.set(time,{time,open,high,low,close,volume});
    }
  }
  return [...history.values()].sort((a,b)=>a.time-b.time);
}

// History before the replay start, already aggregated to the chart timeframe so that
// 1D/1W charts get months or years of context without shipping millions of minutes.
// The newest bucket may be partial; the client merges it with the session minutes.
const MAX_HISTORY_FILES=4,MAX_HISTORY_LIMIT=3000;
// Aggregation runs in a worker thread (server/aggregate-worker.mjs) so a cold minute file never
// blocks replay commands. User requests go first; warming the disk cache waits in the background.
const results=new Map(),urgent=[],background=[],pending=new Map();
let worker=null,running=false,nextId=0;
function startWorker(){
  worker=new Worker(new URL('./aggregate-worker.mjs',import.meta.url),{workerData:{dataRoot,datasetsDir}});
  worker.unref();
  worker.on('message',({id,candles,error})=>{
    const task=pending.get(id);pending.delete(id);running=false;
    if(error)task?.reject(new Error(error));else task?.resolve(candles);
    pump();
  });
  worker.on('error',error=>{for(const task of pending.values())task.reject(error);pending.clear();worker=null;running=false;pump();});
  return worker;
}
function pump(){
  if(running)return;
  const task=urgent.shift()||background.shift();if(!task)return;
  running=true;pending.set(task.message.id,task);(worker||startWorker()).postMessage(task.message);
}
function run(message,priority){return new Promise((resolve,reject)=>{(priority?urgent:background).push({message:{...message,id:++nextId},resolve,reject});pump();});}
async function sourceCandles(source,timeframe,before,tail){
  const key=`${source.id}:${source.hash}:${timeframe}:${before>=source.to?'all':before}:${tail}`;
  if(results.has(key))return results.get(key);
  const candles=await run({source:{id:source.id,hash:source.hash,to:source.to},timeframe,before,tail},true);
  results.set(key,candles);if(results.size>300)results.delete(results.keys().next().value);
  return candles;
}
export async function stopAggregateWorker(){
  const current=worker;worker=null;urgent.length=0;background.length=0;
  for(const task of pending.values())task.reject(new Error('Server se ukončuje.'));pending.clear();running=false;
  await current?.terminate();
}
// After a start, precompute higher-timeframe candles of every file (newest first) into the disk cache.
export function warmAggregates(timeframes=['1D','4h','1W','1h','1M']){
  const sources=[...datasetSummaries()].sort((a,b)=>b.to-a.to);
  for(const source of sources)for(const timeframe of timeframes)
    run({source:{id:source.id,hash:source.hash,to:source.to},timeframe,before:Infinity,tail:0},false).catch(()=>{});
  return sources.length*timeframes.length;
}

export async function timeframeHistory(session,{timeframe,before,limit=1000}){
  if(!TIMEFRAMES.includes(timeframe))throw new Error('Neplatný timeframe.');
  limit=Math.min(MAX_HISTORY_LIMIT,Math.max(1,Math.floor(Number(limit)||1000)));
  const {metadata,bars}=sessionData(session);
  const first=bars[0]?.time;
  if(first===undefined)return {bars:[],complete:true};
  // Never reveal anything at or after the first minute the session already holds.
  let covered=Number.isFinite(Number(before))?Math.min(Number(before),first):first;
  const instrumentId=datasetInstrument(metadata).id;
  const sources=datasetSummaries().filter(source=>datasetInstrument(source).id===instrumentId
    &&source.provider===metadata.provider&&source.priceType===metadata.priceType);
  const chunks=[];let count=0,files=0,exhausted=false;
  while(count<=limit){
    if(files>=MAX_HISTORY_FILES)break;
    const candidates=sources.filter(source=>source.from<covered);
    if(!candidates.length){exhausted=true;break;}
    // Prefer one file that reaches the boundary (the longest back); after a data gap the latest file.
    const covering=candidates.filter(source=>source.to>=covered).sort((a,b)=>a.from-b.from);
    const source=covering[0]||candidates.sort((a,b)=>b.to-a.to)[0];
    // Only the newest limit+2 candles of a file can end up in the answer (one may merge, one is dropped).
    const candles=await sourceCandles(source,timeframe,covered,limit+2);
    chunks.unshift(candles);count+=candles.length;covered=source.from;files++;
  }
  const merged=[];
  for(const candles of chunks)for(const candle of candles){
    const last=merged.at(-1);
    // Buckets that straddle two files (e.g. a week over New Year) are combined.
    if(last?.time===candle.time){last.high=Math.max(last.high,candle.high);last.low=Math.min(last.low,candle.low);last.close=candle.close;last.volume+=candle.volume;}
    else merged.push({...candle});
  }
  // The oldest bucket can be cut by the file boundary; drop it unless no older data exists.
  if(!exhausted&&merged.length)merged.shift();
  const result=merged.slice(-limit);
  return {bars:result,complete:exhausted&&result.length===merged.length};
}
