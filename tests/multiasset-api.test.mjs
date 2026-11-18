import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('futures import validates source identity and sessions use dataset instrument for orders',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'tradereplay-multiasset-'));
  process.env.TRADE_REPLAY_DATA_DIR=temp;
  const {db}=await import('../server/store.mjs');
  const {createApp}=await import('../server/index.mjs');
  const app=await createApp();
  try{
    await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
    const base=`http://127.0.0.1:${app.server.address().port}/api`;
    const post=async(path,body,status=(path==='/import/ohlc'||path==='/sessions'||path.endsWith('/fork')?201:200))=>{const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(r.status,status,await r.clone().text());return r.json();};
    const time=Date.parse('2026-11-02T10:00:00Z')/1000;
    const bars=Array.from({length:10},(_,i)=>({time:time+i*60,open:20000,high:20001,low:19999,close:20000,volume:10}));
    const data={instrumentId:'NQ1',sourceSymbol:'CME_MINI:NQ1!',provider:'CSV',bars};
    await post('/import/ohlc',{...data,sourceSymbol:'US100'},400);
    await post('/import/ohlc',{...data,instrumentId:'US100'},400);
    await post('/import/ohlc',{...data,bars:[bars[0],bars[0]]},400);
    const d=await post('/import/ohlc',data);
    assert.equal(d.priceType,'trade-ohlc');assert.equal(d.instrumentId,'NQ1');
    let s=await post('/sessions',{datasetId:d.id,instrumentId:'US100',name:'NQ test',initialBalance:50000,start:new Date(time*1000).toISOString()});
    assert.equal(s.instrumentId,'NQ1');
    s=await post(`/sessions/${s.id}/command`,{action:'order',side:'buy',stop:19980,target:20040,riskMode:'usd',riskValue:500});
    assert.equal(s.trades[0].lots,1);assert.equal(s.trades[0].pointValue,20);
    await post(`/sessions/${s.id}/command`,{action:'order',side:'buy',stop:19980,target:20040,lots:.5},400);
    const mgc=await post('/import/ohlc',{instrumentId:'MGC1',sourceSymbol:'COMEX:MGC1!',bars:bars.map(b=>({...b,open:2000,high:2001,low:1999,close:2000}))});
    s=await post(`/sessions/${s.id}/command`,{action:'drawings',drawings:[{id:'a',kind:'position',side:'buy',time,endTime:time+300,entry:20000,stop:19980,target:20040}]});
    const fork=await post(`/sessions/${s.id}/fork`,{datasetId:mgc.id});
    assert.equal(fork.instrumentId,'MGC1');assert.deepEqual(fork.trades,[]);assert.deepEqual(fork.drawings,[]);
  }finally{await app.close();db.close();await rm(temp,{recursive:true,force:true});}
});
