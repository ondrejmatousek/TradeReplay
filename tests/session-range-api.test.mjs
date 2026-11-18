import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {planSessionRange} from '../src/session-data.js';

test('custom ranges stitch annual files, deduplicate minutes, persist and stop every replay path at the end',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'trade-range-'));process.env.TRADE_REPLAY_DATA_DIR=temp;
  const {db,getSession}=await import('../server/store.mjs');const {createApp}=await import('../server/index.mjs');const {server,close}=await createApp();
  try{
    await mkdir(join(temp,'datasets'));
    const start=Date.parse('2025-12-31T23:00Z')/1000;
    const bar=i=>({time:start+i*60,open:1.1,high:1.1002,low:1.0998,close:1.1,volume:1,ask:{open:1.1001,high:1.1003,low:1.0999,close:1.1001}});
    const metadata=[];
    for(const [id,from,to] of [['old',0,65],['new',60,180]]){
      const bars=Array.from({length:to-from},(_,i)=>bar(from+i)),raw=JSON.stringify(bars);
      const d={id,instrumentId:'EURUSD',provider:'Dukascopy',from:bars[0].time,to:bars.at(-1).time+60,hash:createHash('sha256').update(raw).digest('hex')};metadata.push(d);
      db.prepare('INSERT INTO datasets VALUES (?,?)').run(id,JSON.stringify(d));await writeFile(join(temp,'datasets',id+'.json'),raw);
    }
    assert.deepEqual(planSessionRange(metadata,'EURUSD',start+30*60,start+90*60).map(d=>d.id),['old','new']);
    assert.throws(()=>planSessionRange(metadata,'NQ',start,start+600));
    assert.throws(()=>planSessionRange(metadata,'EURUSD',start,start));
    assert.throws(()=>planSessionRange(metadata,'EURUSD',start,start+181*60));
    await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/api';
    async function post(path,body){const res=await fetch(base+path,{method:'POST',body:JSON.stringify(body)});assert.equal(res.status,200+(path==='/sessions'?1:0),await res.clone().text());return res.json();}
    const nextYear=await post('/sessions',{name:'New year chart history',datasetId:'new',initialBalance:50000,start:'2026-01-01T00:00:00Z'});
    const historyResponse=await fetch(base+'/sessions/'+nextYear.id+'/chart-history');
    assert.equal(historyResponse.status,200);
    const chartBars=await historyResponse.json();
    assert.deepEqual(chartBars.map(b=>b.time),Array.from({length:60},(_,i)=>start+i*60));
    assert.ok(chartBars.every(b=>!('ask' in b)));
    assert.equal(getSession(nextYear.id).cursor,nextYear.cursor);
    let s=await post('/sessions',{name:'Cross-year custom',instrumentId:'EURUSD',initialBalance:50000,start:new Date((start+30*60)*1000).toISOString(),end:new Date((start+90*60)*1000).toISOString()});const id=s.id;
    const data=await (await fetch(base+'/sessions/'+id+'/data')).json();assert.equal(data.bars.length,90);assert.equal(new Set(data.bars.map(b=>b.time)).size,90);assert.equal(data.bars.at(-1).time+60,s.rangeEnd);
    s=await post('/sessions/'+id+'/command',{action:'replayTimeframe',timeframe:'1D'});
    s=await post('/sessions/'+id+'/command',{action:'advance',steps:10});assert.equal(s.cursor,89);
    s=await post('/sessions/'+id+'/command',{action:'advance',steps:10});assert.equal(s.cursor,89);
    assert.equal(getSession(id).rangeEnd,start+90*60);
    const overview=await (await fetch(base+'/sessions/'+id+'/overview')).json();assert.equal(overview.snapshot.endTime,start+90*60);assert.equal(overview.snapshot.currentTime,overview.snapshot.endTime);
    const order=await fetch(base+'/sessions/'+id+'/command',{method:'POST',body:JSON.stringify({action:'order',side:'buy',lots:.1,stopPips:20,targetPips:40})});assert.equal(order.status,400);
    const go=await fetch(base+'/sessions/'+id+'/command',{method:'POST',body:JSON.stringify({action:'goToSession',market:'london'})});assert.equal(go.status,400);assert.equal(getSession(id).cursor,89);
    const bad=await fetch(base+'/sessions',{method:'POST',body:JSON.stringify({name:'Bad',instrumentId:'EURUSD',initialBalance:50000,start:'2026-01-01T00:00Z',end:'2025-12-31T00:00Z'})});assert.equal(bad.status,400);
  }finally{await close();db.close();await rm(temp,{recursive:true,force:true});}
});
