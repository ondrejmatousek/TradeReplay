import {test} from 'node:test';
import assert from 'node:assert/strict';
import {marketLocalTime,sessionWindows,sessionBoxes,nextMarketSession,normalizeSessionSettings} from '../src/market-sessions.js';
import {goToMarketSession,openTrade} from '../src/engine.js';
import {normalizeIndicator,calculateIndicator} from '../src/indicators.js';
const t=value=>Date.parse(value)/1000;
const iso=value=>new Date(value*1000).toISOString();
const minute=(time,close=1.1,low=close-.0001,high=close+.0001)=>({time:t(time),open:close,high,low,close,volume:1,ask:{open:close+.0001,high:high+.0001,low:low+.0001,close:close+.0001}});

test('London and New York track independent spring and autumn DST transitions',()=>{
  for(const [date,london,ny]of [['2026-03-06',8,13],['2026-03-09',8,12],['2026-03-30',7,12],['2026-10-23',7,12],['2026-10-26',8,12],['2026-11-02',8,13]]){
    assert.equal(iso(marketLocalTime(date,'08:00','Europe/London')),`${date}T0${london}:00:00.000Z`);
    assert.equal(iso(marketLocalTime(date,'08:00','America/New_York')),`${date}T${ny}:00:00.000Z`);
  }
});
test('Sydney follows southern-hemisphere DST and Tokyo never changes its offset',()=>{
  assert.equal(iso(marketLocalTime('2026-04-03','08:00','Australia/Sydney')),'2026-04-02T21:00:00.000Z');
  assert.equal(iso(marketLocalTime('2026-04-06','08:00','Australia/Sydney')),'2026-04-05T22:00:00.000Z');
  assert.equal(iso(marketLocalTime('2026-10-05','08:00','Australia/Sydney')),'2026-10-04T21:00:00.000Z');
  for(const date of ['2016-11-04','2026-03-09','2026-10-26'])assert.equal(iso(marketLocalTime(date,'09:00','Asia/Tokyo')),`${date}T00:00:00.000Z`);
});
test('local weekdays allow Sunday UTC Sydney but exclude a local Saturday',()=>{
  const windows=sessionWindows(t('2026-10-04T20:00Z'),t('2026-10-05T08:00Z'));
  assert.ok(windows.some(w=>w.id==='sydney'&&w.start===t('2026-10-04T21:00Z')&&w.date==='2026-10-05'));
  assert.equal(sessionWindows(t('2026-10-03T10:00Z'),t('2026-10-03T11:00Z')).length,0);
});
test('boxes use only revealed 1m highs and lows, clipping the current session before future extremes',()=>{
  const bars=[minute('2026-03-09T08:00Z',1.1,1.09,1.11),minute('2026-03-09T08:01Z',5,.1,10)];
  const box=sessionBoxes(bars,0).find(b=>b.id==='london');assert.equal(box.high,1.11);assert.equal(box.low,1.09);assert.equal(box.lastTime,bars[0].time);assert.equal(box.partial,true);
  assert.equal(sessionBoxes(bars,1).find(b=>b.id==='london').high,10);
});
test('editable local hours support overnight sessions and reject invalid/duplicate settings',()=>{
  const config=normalizeSessionSettings({markets:[{id:'london',start:'22:00',end:'06:00'}]});
  const window=sessionWindows(t('2026-03-09T20:00Z'),t('2026-03-10T07:00Z'),config).find(w=>w.id==='london');assert.equal(window.end-window.start,8*3600);
  assert.throws(()=>normalizeSessionSettings({markets:[{id:'london',start:'25:00'}]}));
  assert.throws(()=>normalizeSessionSettings({markets:[{id:'tokyo'},{id:'tokyo'}]}));
  assert.throws(()=>normalizeSessionSettings({opacity:90}));
  const indicator=normalizeIndicator({type:'sessions'});assert.equal(indicator.markets.length,4);assert.deepEqual(calculateIndicator([],indicator),[]);
});
test('Go to skips missing/closed days and evaluates every intervening minute for stop loss',()=>{
  const bars=[minute('2026-03-06T07:00Z'),minute('2026-03-06T07:01Z',1.1,1.09,1.101),minute('2026-03-09T08:00Z')];
  const s={initialBalance:50000,trades:[],cursor:0};openTrade(s,bars[0],{side:'buy',lots:1,stop:1.0981,target:1.1041},'test');
  const next=nextMarketSession(bars,0,'london');assert.equal(next.time,bars[2].time);
  goToMarketSession(s,bars,'london');assert.equal(s.cursor,2);assert.equal(s.trades[0].status,'closed');assert.equal(s.trades[0].closedAt,bars[1].time+60);
  assert.throws(()=>nextMarketSession(bars,2,'london'));assert.throws(()=>nextMarketSession(bars,0,'invalid'));
});
test('Go to at the exact opening reveals its first minute instead of skipping a full day',()=>{
  const bars=[minute('2026-03-09T07:59Z'),minute('2026-03-09T08:00Z')];assert.equal(nextMarketSession(bars,0,'london').cursor,1);
});
