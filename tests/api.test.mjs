import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep, basename } from 'node:path';
import { createHash } from 'node:crypto';

test('HTTP workflow persists sessions, preserves cursor on TF changes, and forks datasets safely', async () => {
  const temp = await mkdtemp(join(tmpdir(),'trade-replay-test-'));
  process.env.TRADE_REPLAY_DATA_DIR = temp;
  const { db, getSession } = await import('../server/store.mjs');
  const { createApp } = await import('../server/index.mjs');
  const { server, close } = await createApp();
  try {
    await mkdir(join(temp,'datasets'));
    const start = Date.parse('2025-09-01T00:00:00Z')/1000;
    const bars = Array.from({length:100},(_,i) => ({time:start+i*60,open:1.1,high:1.1002,low:1.0998,close:1.1,volume:1,
      ask:{open:1.1001,high:1.1003,low:1.0999,close:1.1001}}));
    for (const id of ['test-a','test-b']) {
      const hash = createHash('sha256').update(JSON.stringify(bars)).digest('hex');
      db.prepare('INSERT INTO datasets VALUES (?,?)').run(id,JSON.stringify({id,source:'test',provider:id,from:start,to:start+6000,hash}));
      await writeFile(join(temp,'datasets',`${id}.json`),JSON.stringify(bars));
    }
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    async function post(path,body) { const res=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); assert.ok(res.ok,await res.clone().text());return res.json(); }
    assert.equal((await (await fetch(base+'/api/health')).json()).status,'ok');
    let s = await post('/api/sessions',{datasetId:'test-a',name:'API test',initialBalance:50000,start:'2025-09-01T00:00:00Z'});
    const id=s.id;
    s=await post(`/api/sessions/${id}/command`,{action:'timeframe',timeframe:'1h'});
    assert.equal(s.cursor,0);
    s=await post(`/api/sessions/${id}/command`,{action:'order',side:'buy',lots:0.1,stopPips:20,targetPips:40});
    s=await post(`/api/sessions/${id}/command`,{action:'advance'});
    assert.equal(s.cursor,1); assert.equal(s.timeframe,'1h'); assert.equal(s.replayTimeframe,'1m');
    s=await post(`/api/sessions/${id}/command`,{action:'replayTimeframe',timeframe:'1h'});
    s=await post(`/api/sessions/${id}/command`,{action:'timeframe',timeframe:'1D'});
    assert.equal(s.cursor,1); assert.equal(s.replayTimeframe,'1h');
    s=await post(`/api/sessions/${id}/command`,{action:'advance'});
    assert.equal(s.cursor,59);
    s=await post(`/api/sessions/${id}/command`,{action:'close',tradeId:s.trades[0].id});
    assert.equal(s.trades[0].status,'closed');
    assert.ok(Math.abs(s.trades[0].pnl+1)<1e-7);
    const fork=await post(`/api/sessions/${id}/fork`,{datasetId:'test-b'});
    assert.notEqual(fork.id,id); assert.equal(fork.cursor,59); assert.equal(fork.trades.length,0);
    assert.equal(getSession(id).datasetId,'test-a'); assert.equal(getSession(id).trades.length,1);
    await post(`/api/sessions/${id}/command`,{action:'notes',notes:'Persistováno'});
    assert.equal(getSession(id).notes,'Persistováno');
    const drawing={id:'plan-a',kind:'position',side:'buy',time:start,endTime:start+3600,entry:1.0995,stop:1.0985,target:1.1015};
    s=await post(`/api/sessions/${id}/command`,{action:'drawings',drawings:[drawing]});
    assert.deepEqual(getSession(id).drawings,[drawing]);
    s=await post(`/api/sessions/${id}/command`,{action:'order',type:'limit',side:'buy',entry:1.0995,stop:1.0985,target:1.1015,riskMode:'usd',riskValue:50,drawingId:'plan-a'});
    assert.equal(s.trades.at(-1).status,'pending'); assert.equal(s.trades.at(-1).drawingId,'plan-a');
    assert.equal(s.trades.at(-1).lots,0.5);
    s=await post(`/api/sessions/${id}/command`,{action:'cancel',tradeId:s.trades.at(-1).id});
    assert.equal(s.trades.at(-1).status,'cancelled');
    const removed=await post(`/api/sessions/${fork.id}/delete`,{});
    assert.equal(removed.deleted,fork.id);
    assert.throws(()=>getSession(fork.id));
    assert.equal((await fetch(base+`/api/sessions/${fork.id}`)).status,404);
    assert.equal(getSession(id).drawings.length,1);
    const external=await fetch(base+'/api/import',{method:'POST',headers:{origin:'https://external.example','Content-Type':'application/json'},body:'{}'});
    assert.equal(external.status,403);
    const bad=await fetch(base+`/api/sessions/${id}/command`,{method:'POST',body:JSON.stringify({action:'order',side:'buy',lots:-1,stopPips:10,targetPips:20})});
    assert.equal(bad.status,400);
  } finally {
    await close(); db.close();
    assert.ok(resolve(temp).startsWith(resolve(tmpdir())+sep) && basename(temp).startsWith('trade-replay-test-'));
    await rm(temp,{recursive:true,force:true});
  }
});
