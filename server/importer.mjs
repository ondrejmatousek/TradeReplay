import { instrument,conversionInstrument } from '../src/instruments.js';
import { getHistoricalRates } from 'dukascopy-node';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import { validateCandles } from '../src/engine.js';
import { datasetsDir, rawDir as rawRoot, insertDataset, datasets } from './store.mjs';
import { importRange, isExpectedClosedDay, DAY_MS as dayMs } from './import-range.mjs';

export const importStatus = { running: false, progress: 0, message: '', error: null, datasetId: null };
export async function atomicJson(path, value) {
  const temp = `${path}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(value));
  // Windows readers/antivirus can briefly hold the destination without FILE_SHARE_DELETE.
  // Keep the previous complete file visible and retry the atomic replacement.
  for(let attempt=0;;attempt++){
    try{await rename(temp,path);break;}
    catch(error){if(!['EPERM','EACCES','EBUSY'].includes(error.code)||attempt>=8)throw error;await delay(Math.min(100*2**attempt,1000));}
  }
}

export async function importDukascopy(from, to, report = () => {}, instrumentId = 'EURUSD', options = {}) {
  const spec=instrument(instrumentId);if(!spec.providerSymbol)throw new Error('Tento instrument není u Dukascopy. Pro futures použij import burzovních OHLC.');
  const { start, end, today, partial } = importRange(from,to);
  const existing = !partial && datasets().find(d => d.source === 'dukascopy' && (d.instrumentId||d.symbol)==spec.id && d.requestedFrom === from && d.requestedTo === to && !d.partial);
  if (existing) { report(100, 'Dataset už je uložený.'); return existing; }
  const rawDir = join(rawRoot, 'dukascopy', spec.id);
  await mkdir(rawDir, { recursive: true });
  await mkdir(datasetsDir, { recursive: true });
  const bars = [], emptyDays = [];
  let unmatchedBid = 0, unmatchedAsk = 0;
  const total = Math.ceil((end - start) / dayMs);
  let completed=0,nextDay=0;
  async function importDay(i) {
    const date = new Date(start + i * dayMs).toISOString().slice(0, 10);
    const next = new Date(start + (i + 1) * dayMs).toISOString().slice(0, 10);
    const mutableDay = Date.parse(date) >= today;
    const sides = [];
    for (const priceType of ['bid', 'ask']) {
      const path = join(rawDir, `${date}-${priceType}.json`);
      let data;
      try {
        if (mutableDay) throw Object.assign(new Error('Aktuální den znovu načteme.'),{code:'ENOENT'});
        data = JSON.parse(await readFile(path, 'utf8'));
      }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        data = await getHistoricalRates({ instrument: spec.providerSymbol, dates: { from: date, to: mutableDay ? new Date(end).toISOString() : next }, timeframe: 'm1', priceType,
          format: 'json', volumes: true, ignoreFlats: true, batchSize: 2, pauseBetweenBatchesMs: 500,
          retryCount: 3, pauseBetweenRetriesMs: 1500, failAfterRetryCount: true });
        if (typeof data === 'string') data = JSON.parse(data);
        if (!Array.isArray(data)) throw new Error('Neočekávaný formát Dukascopy.');
        if (!options.allowEmptyTradingDays && !mutableDay && !data.length && !isExpectedClosedDay(date)) throw new Error(`Chybí celý obchodní den ${date}. Import nebyl zveřejněn.`);
        // Today's response is a snapshot, never a permanent day cache.
        // An empty trading day from the last 3 days may still arrive at Dukascopy: not cached.
        if (!mutableDay && (data.length || isExpectedClosedDay(date) || today - Date.parse(date) > 3 * dayMs)) await atomicJson(path, data);
      }
      if (!Array.isArray(data)) throw new Error(`Neplatná uložená data ${date}.`);
      if (!options.allowEmptyTradingDays && !mutableDay && !data.length && !isExpectedClosedDay(date)) throw new Error(`Chybí celý obchodní den ${date}. Import nebyl zveřejněn.`);
      data = data.filter(b => b.timestamp >= start && b.timestamp + 60000 <= end);
      if (new Set(data.map(b => b.timestamp)).size !== data.length) throw new Error(`Duplicitní kotace ${date} ${priceType}.`);
      sides.push(data);
    }
    const [bid, ask] = sides;
    if (!bid.length && !ask.length) emptyDays.push({ date, expectedClosure: isExpectedClosedDay(date), partial: mutableDay });
    const asks = new Map(ask.map(b => [b.timestamp,b]));
    let joined = 0;
    for (const b of bid) {
      const a = asks.get(b.timestamp); if (!a) continue;
      bars.push({ time:b.timestamp/1000, open:b.open, high:b.high, low:b.low, close:b.close, volume:b.volume || 0,
        ask:{ open:a.open,high:a.high,low:a.low,close:a.close } });
      joined++;
    }
    unmatchedBid += bid.length - joined; unmatchedAsk += ask.length - joined;
    completed++;
    report(Math.floor(completed / total * 95), `Stahuji ${spec.id} ${date} · BID + ASK (${completed}/${total})`);
  }
  const workers=Array.from({length:Math.min(total,Math.max(1,Math.min(8,options.concurrency||1)))},async()=>{while(nextDay<total){const i=nextDay++;await importDay(i);}});
  // Drain all workers before returning an error, so a retry cannot race unfinished cache writes.
  const results=await Promise.allSettled(workers);
  const failure=results.find(r=>r.status==='rejected');if(failure)throw failure.reason;
  report(96, 'Kontroluji časové značky, BID/ASK a cenové rozsahy…');
  bars.sort((a,b) => a.time - b.time);
  validateCandles(bars);
  let unmatchedConversion=0;
  if(spec.quote!=='USD' && spec.base!=='USD'){
    const ref=instrument(conversionInstrument(spec.quote));
    const conversion=await importDukascopy(from,to,(p,m)=>report(96,m),ref.id,options);
    const fx=JSON.parse(await readFile(join(datasetsDir,conversion.id+'.json'),'utf8'));let cursor=0;
    for(const b of bars){while(cursor+1<fx.length && fx[cursor+1].time<=b.time)cursor++;
      const q=fx[cursor];if(q.time>b.time || b.time-q.time>3600){b.missingConversion=true;unmatchedConversion++;continue;}
      b.usdConversion=ref.base==='USD'?{bid:1/q.ask.close,ask:1/q.close,time:q.time}:{bid:q.close,ask:q.ask.close,time:q.time};
    }
    for(let i=bars.length-1;i>=0;i--)if(bars[i].missingConversion)bars.splice(i,1);
    validateCandles(bars);
  }
  const gaps = [];
  for (let i = 1; i < bars.length; i++) {
    const minutes = (bars[i].time - bars[i-1].time) / 60 - 1;
    if (minutes > 0) gaps.push({ after: bars[i-1].time, before: bars[i].time, minutes });
  }
  const content = JSON.stringify(bars);
  const hash = createHash('sha256').update(content).digest('hex');
  const id = `dukascopy-${spec.id.toLowerCase()}-${from}-${to}-${hash.slice(0, 12)}`;
  const metadata = { id, source: 'dukascopy', provider: 'Dukascopy', symbol:spec.id,instrumentId:spec.id,label:spec.label,kind:spec.kind,quoteCurrency:spec.quote,pointValue:spec.pointValue,quantityStep:spec.quantityStep,tickSize:spec.tickSize, baseTimeframe: '1m',
    requestedFrom: from, requestedTo: to, from: bars[0].time, to: bars.at(-1).time + 60, count: bars.length,
    hash, unmatchedConversion, importedAt: new Date().toISOString(), timezone: 'UTC', aggregation: 'UTC · týden od pondělí',
    priceType: 'bid+ask', unmatchedBid, unmatchedAsk, emptyDays:emptyDays.sort((a,b)=>a.date.localeCompare(b.date)), partial,
    coverageStatus:emptyDays.some(d=>!d.expectedClosure&&!d.partial)||unmatchedBid||unmatchedAsk||unmatchedConversion?'available-with-gaps':'validated-available',
    snapshotCutoff: end / 1000, gaps, version: 1 };
  await atomicJson(join(datasetsDir, `${id}.json`), bars);
  insertDataset(metadata);
  report(100, `Uloženo ${bars.length.toLocaleString('cs-CZ')} minutových svíček.`);
  return metadata;
}

export function startImport(from, to, instrumentId='EURUSD') {
  const spec=instrument(instrumentId);if(!spec.providerSymbol)throw new Error('Futures vyžadují samostatný burzovní zdroj.');
  if (importStatus.running) throw new Error('Jeden import už probíhá.');
  Object.assign(importStatus, { running: true, progress: 0, message: 'Připravuji import…', error: null, datasetId: null });
  importDukascopy(from, to, (progress, message) => Object.assign(importStatus, { progress, message }),instrumentId)
    .then(d => { importStatus.datasetId = d.id; })
    .catch(e => { importStatus.error = e.message; importStatus.message = 'Import se nezdařil. Uložená data zůstávají zachovaná.'; })
    .finally(() => { importStatus.running = false; });
}
