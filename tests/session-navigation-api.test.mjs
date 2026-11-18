import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
test('Go to HTTP command moves forward through actual minutes and rejects unknown sessions without mutation',async()=>{
  const root=await mkdtemp(join(tmpdir(),'tradereplay-market-session-'));process.env.TRADE_REPLAY_DATA_DIR=root;
  const {db,getSession}=await import('../server/store.mjs'),{createApp}=await import('../server/index.mjs');const app=await createApp();
  try{
    await mkdir(join(root,'datasets'));const start=Date.parse('2026-03-09T07:30:00Z')/1000;
    const bars=Array.from({length:90},(_,i)=>({time:start+i*60,open:1.1,high:1.101,low:i===10?1.09:1.0999,close:1.1,volume:1,ask:{open:1.1001,high:1.1011,low:i===10?1.0901:1.1,close:1.1001}}));
    const data=JSON.stringify(bars),hash=createHash('sha256').update(data).digest('hex');await writeFile(join(root,'datasets','test.json'),data);
    db.prepare('INSERT INTO datasets VALUES (?,?)').run('test',JSON.stringify({id:'test',symbol:'EURUSD',from:start,to:start+90*60,hash}));
    await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${app.server.address().port}/api`;
    const post=async(path,body)=>{const r=await fetch(url+path,{method:'POST',body:JSON.stringify(body)});assert.ok(r.ok,await r.clone().text());return r.json();};
    let s=await post('/sessions',{name:'Go to',datasetId:'test',initialBalance:50000,start:new Date(start*1000).toISOString()});
    s=await post(`/sessions/${s.id}/command`,{action:'order',side:'buy',lots:1,stop:1.0981,target:1.1041});
    s=await post(`/sessions/${s.id}/command`,{action:'goToSession',market:'london'});
    assert.equal(bars[s.cursor].time,Date.parse('2026-03-09T08:00:00Z')/1000);assert.equal(s.trades[0].status,'closed');assert.equal(s.trades[0].closedAt,start+11*60);
    const overview=await(await fetch(url+`/sessions/${s.id}/overview`)).json();assert.equal(overview.session.id,s.id);assert.equal(overview.snapshot.currentTime,bars[s.cursor].time+60);assert.equal(overview.snapshot.startTime,start+60);assert.equal(overview.snapshot.endTime,start+90*60);assert.equal(overview.snapshot.floating,0);assert.ok(!('bars' in overview));
    const edited=await post(`/sessions/${s.id}/command`,{action:'metadata',name:'Renamed',description:'Trading rules'});assert.equal(edited.name,'Renamed');assert.equal(edited.description,'Trading rules');assert.deepEqual(edited.trades,s.trades);assert.equal(edited.cursor,s.cursor);
    const badName=await fetch(url+`/sessions/${s.id}/command`,{method:'POST',body:JSON.stringify({action:'metadata',name:'  '})});assert.equal(badName.status,400);assert.equal(getSession(s.id).name,'Renamed');
    const invalid=await fetch(url+`/sessions/${s.id}/command`,{method:'POST',body:JSON.stringify({action:'goToSession',market:'bad'})});assert.equal(invalid.status,400);assert.equal(getSession(s.id).cursor,s.cursor);
  }finally{await app.close();db.close();await rm(root,{recursive:true,force:true});}
});
