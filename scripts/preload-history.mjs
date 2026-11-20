import '../server/env.mjs';
// Independent later-year lane. The main history job reuses these immutable datasets.
import {INSTRUMENTS} from '../src/instruments.js';
import {importDukascopy,atomicJson} from '../server/importer.mjs';
import {historyPlan} from '../server/history-plan.mjs';
import {dataRoot,db} from '../server/store.mjs';
import {open,unlink,statfs} from 'node:fs/promises';
import {join} from 'node:path';
const firstYear=Number(process.argv[2]);if(!Number.isInteger(firstYear)||firstYear<2004||firstYear>new Date().getUTCFullYear())throw new Error('Zadej počáteční rok.');
const lockPath=join(dataRoot,'history-preload.lock'),lock=await open(lockPath,'wx');await lock.writeFile(String(process.pid));
const state={status:'running',pid:process.pid,completed:[],errors:[]};
try{
  for(const range of historyPlan().ranges.filter(r=>Number(r.from.slice(0,4))>=firstYear))for(const spec of INSTRUMENTS.filter(s=>s.providerSymbol)){
    const disk=await statfs(dataRoot);if(disk.bavail*disk.bsize<10*1024**3)throw new Error('Méně než 10 GB volného místa.');
    state.current={instrument:spec.id,...range};await atomicJson(join(dataRoot,'history-preload-status.json'),state);
    try{const d=await importDukascopy(range.from,range.to,()=>{},spec.id,{concurrency:8,allowEmptyTradingDays:true});state.completed.push({instrument:spec.id,...range,datasetId:d.id,count:d.count});console.log(`ULOŽENO ${spec.id} ${range.from}: ${d.count}`);}catch(error){state.errors.push({instrument:spec.id,...range,error:error.message});}
  }
  state.status=state.errors.length?'finished-with-errors':'finished';state.current=null;
}catch(error){state.status='failed';state.error=error.message;process.exitCode=1;}finally{await atomicJson(join(dataRoot,'history-preload-status.json'),state);await lock.close();await unlink(lockPath);db.close();}
