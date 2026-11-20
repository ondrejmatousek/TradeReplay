import '../server/env.mjs';
import { importDukascopy } from '../server/importer.mjs';

const tomorrow = new Date(Math.floor(Date.now()/86400000)*86400000+86400000).toISOString().slice(0,10);
try {
  const dataset = await importDukascopy(process.argv[2] || '2025-09-01',process.argv[3] || tomorrow,(p,m) => console.log(`${p}% ${m}`));
  console.log(JSON.stringify({ id:dataset.id,count:dataset.count,first:new Date(dataset.from*1000).toISOString(),
    lastClosedMinute:new Date((dataset.to-60)*1000).toISOString(),availableThrough:new Date(dataset.to*1000).toISOString(),
    requestedThrough:new Date(dataset.snapshotCutoff*1000).toISOString(),unmatchedBid:dataset.unmatchedBid,unmatchedAsk:dataset.unmatchedAsk }));
} catch(e) { console.error(e.message); process.exitCode = 1; }
