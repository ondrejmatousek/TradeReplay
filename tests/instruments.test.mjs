import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instrument, INSTRUMENTS, roundPrice } from '../src/instruments.js';
import { prepareOrder, pnl, openTrade, closeTrade } from '../src/engine.js';
import { parseOHLCFile } from '../src/instrument-ui.js';

const session=id=>({instrumentId:id,initialBalance:50000,trades:[]});
const bar=(price,usdConversion)=>({time:0,open:price,high:price,low:price,close:price,ask:{open:price,high:price,low:price,close:price},usdConversion});
const order=(id,entry,stop,target,riskValue=500)=>prepareOrder(session(id),bar(entry),{side:'buy',stop,target,riskMode:'usd',riskValue});

test('catalog separates Nasdaq CFD and futures and contains all 28 forex pairs',()=>{
  assert.equal(INSTRUMENTS.filter(s=>s.kind==='forex').length,28);
  assert.equal(new Set(INSTRUMENTS.map(s=>s.id)).size,INSTRUMENTS.length);
  assert.equal(instrument('US100').kind,'cfd');
  assert.equal(instrument('NQ1').kind,'futures');
  assert.equal(instrument('US500').kind,'cfd');
  assert.equal(instrument('ES1').pointValue,50);
  assert.throws(()=>instrument('UNKNOWN'));
});
test('Nasdaq CFD and NQ use different point values and whole quantities',()=>{
  const nq=order('NQ1',20000,19980,20040);
  const cfd=order('US100',20000,19980,20040);
  assert.equal(nq.lots,1);assert.equal(nq.plannedRisk,400);
  assert.equal(cfd.lots,25);assert.equal(cfd.plannedRisk,500);
  assert.equal(pnl(nq,20001),20);assert.equal(pnl(cfd,20001),25);
  assert.throws(()=>order('NQ1',20000,19980.1,20040));
  assert.throws(()=>order('NQ1',20000,19980,20040,100));
  assert.throws(()=>prepareOrder(session('NQ1'),bar(20000),{side:'buy',stop:19980,target:20040,lots:.5}));
});
test('gold spot, micro gold and Euro FX have correct contract multipliers',()=>{
  const xau=order('XAUUSD',2000,1990,2020),mgc=order('MGC1',2000,1990,2020);
  assert.equal(xau.lots,.5);assert.equal(mgc.lots,5);
  assert.equal(pnl(xau,2001),50);assert.equal(pnl(mgc,2001),50);
  const euro=order('6E1',1.1,1.098,1.104);
  assert.equal(euro.lots,2);assert.ok(Math.abs(euro.plannedRisk-500)<1e-7);
  assert.throws(()=>order('6E1',1.1,1.09801,1.104));
  assert.equal(roundPrice(2000.14,instrument('MGC1')),2000.1);
});
test('USD-base forex converts quote-currency P/L at the exit price',()=>{
  const s=session('USDJPY');openTrade(s,bar(150),{side:'buy',lots:1,stop:149,target:152},'jpy');
  closeTrade(s,bar(151),'jpy');assert.ok(Math.abs(s.trades[0].pnl-100000/151)<1e-7);
  const o=order('USDJPY',150,149,152,1000);
  assert.ok(o.plannedRisk<=1000);assert.ok(o.plannedRisk>990);
});
test('cross forex requires historical USD conversion and uses correct conversion side',()=>{
  const trade={instrumentId:'EURJPY',entry:150,side:'buy',lots:1};
  assert.throws(()=>pnl(trade,151));
  assert.equal(pnl(trade,151,bar(151,{bid:.006,ask:.007})),600);
  assert.equal(pnl(trade,149,bar(149,{bid:.006,ask:.007})),-700);
  const s=session('EURJPY');
  const o=prepareOrder(s,bar(150,{bid:.006,ask:.007}),{side:'buy',stop:149,target:152,riskMode:'usd',riskValue:500});
  assert.ok(o.plannedRisk<=500);assert.equal(o.lots,.71);
});
test('legacy EUR/USD trades retain their historical multiplier',()=>{
  assert.ok(Math.abs(pnl({entry:1.1,side:'buy',lots:1},1.101)-100)<1e-7);
});
test('CSV import reads TradingView OHLC timestamps and rejects ambiguous local times',()=>{
  const parsed=parseOHLCFile('time,open,high,low,close,Volume\n2026-11-03T10:00:00Z,20000,20001,19999,20000.25,10');
  assert.equal(parsed[0].time,Date.parse('2026-11-03T10:00:00Z')/1000);assert.equal(parsed[0].volume,10);
  assert.throws(()=>parseOHLCFile('time,open,high,low,close\n2026-11-03T10:00:00,1,2,1,2'));
});
