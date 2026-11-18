import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

test('chart history before the session is aggregated per timeframe, paged and never reveals session minutes',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'trade-tf-history-'));process.env.TRADE_REPLAY_DATA_DIR=temp;
  const {db}=await import('../server/store.mjs');const {createApp}=await import('../server/index.mjs');const {server,close}=await createApp();
  try{
    await mkdir(join(temp,'datasets'));
    const start=Date.parse('2025-12-29T00:00Z')/1000;
    const bar=(t,i)=>({time:t,open:1+i/1e5,high:1+i/1e5+0.0002,low:1+i/1e5-0.0002,close:1+i/1e5+0.0001,volume:1,ask:{open:1.0001+i/1e5,high:1.0003+i/1e5,low:0.9999+i/1e5,close:1.0002+i/1e5}});
    // Two annual-style files split at New Year, hourly minutes for 10 days.
    const all=Array.from({length:10*24},(_,i)=>bar(start+i*3600,i));
    const split=Date.parse('2026-01-01T00:00Z')/1000;
    for(const [id,bars] of [['y2025',all.filter(b=>b.time<split)],['y2026',all.filter(b=>b.time>=split)]]){
      const raw=JSON.stringify(bars);
      const d={id,instrumentId:'EURUSD',provider:'Dukascopy',from:bars[0].time,to:bars.at(-1).time+60,hash:createHash('sha256').update(raw).digest('hex')};
      db.prepare('INSERT INTO datasets VALUES (?,?)').run(id,JSON.stringify(d));await writeFile(join(temp,'datasets',id+'.json'),raw);
    }
    await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/api';
    const res=await fetch(base+'/sessions',{method:'POST',body:JSON.stringify({name:'TF history',datasetId:'y2026',initialBalance:50000,start:'2026-01-05T12:00:00Z'})});
    assert.equal(res.status,201);const s=await res.json();
    const get=async q=>{const r=await fetch(base+'/sessions/'+s.id+'/chart-history?'+q);assert.equal(r.status,200);return r.json();};
    const daily=await get('timeframe=1D');
    // Session data starts 2026-01-01, so history is the three days of 2025, fully available.
    assert.deepEqual(daily.bars.map(b=>new Date(b.time*1000).toISOString().slice(0,10)),['2025-12-29','2025-12-30','2025-12-31']);
    assert.equal(daily.complete,true);
    assert.ok(daily.bars.every(b=>b.time<split&&!('ask' in b)));
    assert.equal(daily.bars[0].volume,24);
    const hourly=await get('timeframe=1h&limit=10');
    assert.equal(hourly.bars.length,10);assert.equal(hourly.complete,false);assert.equal(hourly.bars.at(-1).time,split-3600);
    const older=await get('timeframe=1h&limit=1000&before='+hourly.bars[0].time);
    assert.equal(older.complete,true);assert.equal(older.bars.at(-1).time,hourly.bars[0].time-3600);assert.equal(older.bars[0].time,start);
    // A future "before" is clamped to the session's first minute.
    const clamped=await get('timeframe=1h&limit=5&before='+(split+86400*3));assert.equal(clamped.bars.at(-1).time,split-3600);
    assert.equal((await fetch(base+'/sessions/'+s.id+'/chart-history?timeframe=7m')).status,400);
  }finally{await close();db.close();await rm(temp,{recursive:true,force:true});}
});
