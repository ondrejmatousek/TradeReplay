import '../server/env.mjs';
import {open,readFile,unlink,statfs} from 'node:fs/promises';
import {join} from 'node:path';
import {INSTRUMENTS} from '../src/instruments.js';
import {dataRoot,db,datasets} from '../server/store.mjs';
import {atomicJson,importDukascopy} from '../server/importer.mjs';
import {historyPlan} from '../server/history-plan.mjs';

const lockPath=join(dataRoot,'history-import.lock');let lock;
try{lock=await open(lockPath,'wx');await lock.writeFile(String(process.pid));}catch{throw new Error('Import historie už běží nebo zůstal zámek po pádu. Zkontroluj PID v data/history-import.lock.');}
const path=join(dataRoot,'history-import-status.json'),plan=historyPlan();
let previous;try{previous=JSON.parse(await readFile(path,'utf8'));}catch{}
const state={status:'running',pid:process.pid,startedAt:new Date().toISOString(),requestedFrom:plan.from,requestedTo:plan.to,completed:[],errors:[],futures:INSTRUMENTS.filter(s=>s.kind==='futures').map(s=>({instrument:s.id,status:'source-limited',requestedFrom:plan.from,availableFrom:'2026-10-25',reason:'Ověřený TradingView 1m feed nevrací požadovanou starší historii. Vyžaduje jiný burzovní zdroj.',...(s.id==='MNQ1'||s.id==='MES1'?{listingDate:'2019-05-06'}:{})}))};
// Only reuse immutable successful chunks. Today's snapshot is fetched again on a new run.
const completed=new Map((previous?.completed||[]).filter(x=>x.from>=plan.from&&x.to<=plan.to&&x.to<=new Date().toISOString().slice(0,10)).map(x=>[`${x.instrument}:${x.from}:${x.to}`,x]));
let saveQueue=Promise.resolve();
const save=()=>{saveQueue=saveQueue.catch(()=>{}).then(()=>atomicJson(path,{...state,updatedAt:new Date().toISOString()}));return saveQueue;};
try{
  await save();
  for(const range of plan.ranges){
    for(const spec of INSTRUMENTS.filter(s=>s.providerSymbol)){
      const key=`${spec.id}:${range.from}:${range.to}`,cached=completed.get(key);
      if(cached&&datasets().some(d=>d.id===cached.datasetId)){state.completed.push(cached);continue;}
      const disk=await statfs(dataRoot);if(disk.bavail*disk.bsize<10*1024**3)throw new Error('Zbývá méně než 10 GB. Import byl bezpečně zastaven.');
      state.current={instrument:spec.id,...range,progress:0,message:'Připravuji import'};await save();let last=Date.now();
      try{
        const d=await importDukascopy(range.from,range.to,(progress,message)=>{state.current={instrument:spec.id,...range,progress,message};if(Date.now()-last>3000){last=Date.now();console.log(`${spec.id} ${range.from}: ${progress}% ${message}`);void save().catch(error=>console.error('Stav importu: '+error.message));}},spec.id,{concurrency:8,allowEmptyTradingDays:true});
        const result={instrument:spec.id,...range,datasetId:d.id,count:d.count,actualFrom:d.from,actualTo:d.to,coverageStatus:d.coverageStatus,unexpectedEmptyDays:d.emptyDays.filter(e=>!e.expectedClosure&&!e.partial).map(e=>e.date)};
        state.completed.push(result);console.log(`ULOŽENO ${spec.id} ${range.from}–${range.to}: ${d.count} minut`);
      }catch(error){state.errors.push({instrument:spec.id,...range,error:error.message});console.error(`CHYBA ${spec.id}: ${error.message}`);}
      await save();
    }
  }
  state.status=state.errors.length?'finished-with-errors':'dukascopy-finished-futures-source-limited';state.current=null;state.finishedAt=new Date().toISOString();await save();
}catch(error){state.status='failed';state.error=error.message;await save();process.exitCode=1;}
finally{await lock.close();await unlink(lockPath);db.close();}
