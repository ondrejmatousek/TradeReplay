import '../server/env.mjs';
import assert from 'node:assert/strict';
import { datasets, getBars } from '../server/store.mjs';
import { TIMEFRAMES, aggregate, validateCandles } from '../src/engine.js';

const reports = [];
for (const dataset of datasets()) {
  const bars = getBars(dataset.id); // Includes stored checksum verification.
  validateCandles(bars);
  assert.equal(bars.length,dataset.count);
  const timeframes = {};
  for (const tf of TIMEFRAMES) {
    const result = aggregate(bars,bars.length-1,tf);
    assert.equal(result[0].open,bars[0].open);
    assert.equal(result.at(-1).close,bars.at(-1).close);
    assert.equal(result.reduce((max,b)=>Math.max(max,b.high),-Infinity),bars.reduce((max,b)=>Math.max(max,b.high),-Infinity));
    timeframes[tf] = result.length;
  }
  reports.push({ id:dataset.id, count:bars.length, from:new Date(dataset.from*1000).toISOString(),
    toExclusive:new Date(dataset.to*1000).toISOString(), gaps:dataset.gaps.length,
    unmatchedBid:dataset.unmatchedBid, unmatchedAsk:dataset.unmatchedAsk, timeframes });
}
assert.ok(reports.length,'Žádný uložený dataset. Spusť npm run data:pilot.');
console.log(JSON.stringify(reports,null,2));
