import '../server/env.mjs';
import assert from 'node:assert/strict';
import {createReadStream} from 'node:fs';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {dataRoot,datasets,db,datasetsDir} from '../server/store.mjs';
import {INSTRUMENTS} from '../src/instruments.js';
import {historyPlan} from '../server/history-plan.mjs';

const state=JSON.parse(await readFile(join(dataRoot,'history-import-status.json'),'utf8'));
const plan=historyPlan(),specs=INSTRUMENTS.filter(s=>s.providerSymbol),catalog=new Map(datasets().map(d=>[d.id,d]));
const rows=new Map(state.completed.map(d=>[`${d.instrument}:${d.from}:${d.to}`,d]));
const result={requestedFrom:plan.from,requestedTo:plan.to,verifiedAt:new Date().toISOString(),datasets:0,bars:0,bytes:0,instruments:[]};
try{
  for(const spec of specs){const summary={instrument:spec.id,bars:0,from:Infinity,to:0,unexpectedEmptyDays:[],unmatchedBid:0,unmatchedAsk:0,unmatchedConversion:0};
    for(const range of plan.ranges){
      const record=rows.get(`${spec.id}:${range.from}:${range.to}`);assert.ok(record,`Chybí ${spec.id} ${range.from}`);
      const d=catalog.get(record.datasetId);assert.ok(d,`Chybí metadata ${record.datasetId}`);
      assert.equal(d.instrumentId,spec.id);assert.equal(d.count,record.count);assert.equal(d.requestedFrom,range.from);assert.equal(d.requestedTo,range.to);
      const hash=createHash('sha256');let bytes=0;
      for await(const chunk of createReadStream(join(datasetsDir,d.id+'.json'))){hash.update(chunk);bytes+=chunk.length;}
      assert.equal(hash.digest('hex'),d.hash,`Nesouhlasí obsah ${d.id}`);
      result.datasets++;result.bars+=d.count;result.bytes+=bytes;summary.bars+=d.count;summary.from=Math.min(summary.from,d.from);summary.to=Math.max(summary.to,d.to);
      summary.unexpectedEmptyDays.push(...(d.emptyDays||[]).filter(e=>!e.expectedClosure&&!e.partial).map(e=>e.date));
      for(const key of ['unmatchedBid','unmatchedAsk','unmatchedConversion'])summary[key]+=d[key]||0;
    }
    result.instruments.push(summary);console.log(`OVĚŘENO ${spec.id}: ${summary.bars.toLocaleString('cs-CZ')} minut`);
  }
  assert.equal(result.datasets,specs.length*plan.ranges.length);
  await writeFile(join(dataRoot,'history-audit.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({datasets:result.datasets,bars:result.bars,bytes:result.bytes}));
}finally{db.close();}
