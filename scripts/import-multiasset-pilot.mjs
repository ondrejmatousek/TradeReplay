import '../server/env.mjs';
import { readFile,writeFile } from 'node:fs/promises';
import { INSTRUMENTS } from '../src/instruments.js';
import { importDukascopy } from '../server/importer.mjs';
import { importFuturesOHLC } from '../server/ohlc-import.mjs';
const results=[];
for(const spec of INSTRUMENTS.filter(s=>s.kind==='futures')){
  try{const input=JSON.parse(await readFile(`data/staging/${spec.id}.json`,'utf8'));const d=await importFuturesOHLC(input);results.push({instrument:spec.id,id:d.id,count:d.count,from:d.from,to:d.to});console.log(`${spec.symbol}: uloženo ${d.count} futures svíček`);}catch(e){results.push({instrument:spec.id,error:e.message});console.log(`${spec.symbol}: ${e.message}`);}
}
for(const spec of INSTRUMENTS.filter(s=>s.providerSymbol)){
  try{console.log(`Import ${spec.id}…`);const d=await importDukascopy('2026-11-02','2026-11-04',()=>{},spec.id);results.push({instrument:spec.id,id:d.id,count:d.count,from:d.from,to:d.to});console.log(`${spec.id}: uloženo ${d.count} svíček`);}catch(e){results.push({instrument:spec.id,error:e.message});console.log(`${spec.id}: ${e.message}`);}
}
await writeFile('data/multiasset-import-report.json',JSON.stringify(results,null,2));console.log('Multiasset import dokončen.');
