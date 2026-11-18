import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bucketStart, bucketEnd, aggregate, validateCandles, openTrade, closeTrade, processBar, advance, balance, floating, prepareOrder, cancelOrder } from '../src/engine.js';
import { validateDrawings } from '../src/drawing-model.js';

const minute = (time, o = 1.1, h = 1.101, l = 1.099, c = 1.1005) => ({ time, open:o, high:h, low:l, close:c, volume:10,
  ask: { open:o+0.0002, high:h+0.0002, low:l+0.0002, close:c+0.0002 } });
const session = () => ({ initialBalance:50000, cursor:0, startCursor:0, trades:[] });

test('partial higher candles never include future source minutes', () => {
  const bars = [minute(0),minute(60,1.1,2,0.1,1.9),minute(120,1.9,3,0.01,2)];
  const partial = aggregate(bars,0,'1h');
  assert.equal(partial[0].high,1.101);
  assert.equal(partial[0].close,1.1005);
  assert.equal(aggregate(bars,1,'1h')[0].high,2);
  assert.equal(aggregate(bars,2,'2m').length,2);
});
test('calendar monthly and Monday weekly boundaries use UTC', () => {
  const t = Date.parse('2025-09-21T23:59:00Z')/1000;
  assert.equal(new Date(bucketStart(t,'1W')*1000).toISOString(),'2025-09-15T00:00:00.000Z');
  assert.equal(new Date(bucketEnd(t,'1M')*1000).toISOString(),'2025-10-01T00:00:00.000Z');
  assert.equal(bucketStart(179,'2m'),120);
});
test('BID/ASK validation rejects duplicates, broken ranges and crossed closing quotes', () => {
  assert.equal(validateCandles([minute(0),minute(60)]).length,2);
  assert.throws(() => validateCandles([minute(0),minute(0)]));
  assert.throws(() => validateCandles([minute(0,1.1,1,1.09,1.1)]));
  const crossed = minute(0); crossed.ask.close = 1.1;
  assert.throws(() => validateCandles([crossed]));
});
test('long enters ASK, exits BID; spread is a loss at unchanged prices', () => {
  const s = session(), b = minute(0);
  openTrade(s,b,{side:'buy',lots:1,stopPips:20,targetPips:40},'long');
  assert.equal(s.trades[0].entry,b.ask.close);
  assert.ok(Math.abs(floating(s,b)+20)<1e-7);
  closeTrade(s,b,'long');
  assert.ok(Math.abs(balance(s)-49980)<1e-7);
});
test('short enters BID and closes at ASK', () => {
  const s = session(), b = minute(0);
  openTrade(s,b,{side:'sell',lots:1,stopPips:20,targetPips:40},'short');
  closeTrade(s,b,'short');
  assert.ok(Math.abs(s.trades[0].pnl+20)<1e-7);
});
test('both targets within one minute take SL first; gap stops use worse open', () => {
  const s = session();
  openTrade(s,minute(0),{side:'buy',lots:1,stopPips:20,targetPips:20},'a');
  processBar(s,minute(60,1.1005,1.11,1.09,1.1));
  assert.equal(s.trades[0].reason,'Stop-loss');
  assert.ok(Math.abs(s.trades[0].pnl+200)<1e-7);
  openTrade(s,minute(120),{side:'buy',lots:1,stopPips:20,targetPips:20},'b');
  processBar(s,minute(180,1.09,1.091,1.089,1.09));
  assert.equal(s.trades[1].exit,1.09);
  assert.equal(s.trades[1].reason,'SL · gap');
});
test('short SL is checked against ASK, not BID', () => {
  const s = session();
  openTrade(s,minute(0),{side:'sell',lots:1,stopPips:10,targetPips:20},'s');
  processBar(s,minute(60,1.1005,1.1014,1.1,1.1008));
  assert.equal(s.trades[0].reason,'Stop-loss');
});
test('higher timeframe steps evaluate intermediate minutes and never skip stop hits', () => {
  const s = session(), bars = Array.from({length:11},(_,i)=>minute(i*60,1.1005,1.101,1.1,1.1005));
  bars[2] = minute(120,1.1005,1.101,1.095,1.1005);
  openTrade(s,bars[0],{side:'buy',lots:1,stopPips:20,targetPips:40},'a');
  advance(s,bars,'5m');
  assert.equal(s.cursor,4);
  assert.equal(s.trades[0].closedAt,180);
  assert.equal(s.trades[0].reason,'Stop-loss');
  advance(s,bars,'5m'); assert.equal(s.cursor,9);
  advance(s,bars,'5m'); assert.equal(s.cursor,10);
});
test('replay advances through market closures and ends without looping', () => {
  const s = session(), bars = [minute(0),minute(86400),minute(86460)];
  advance(s,bars,'1m',100); assert.equal(s.cursor,2);
  assert.throws(() => advance(s,bars,'invalid'));
});
test('invalid volume, negative targets and a stop inside spread cannot open a trade', () => {
  for (const bad of [{lots:0}, {stopPips:-1}, {stopPips:1}, {side:'long'}]) {
    const s=session(); assert.throws(() => openTrade(s,minute(0),{side:'buy',lots:1,stopPips:20,targetPips:40,...bad},'a'));
    assert.equal(s.trades.length,0);
  }
});

test('risk sizing uses the actual market quote and floors lots without exceeding the USD budget', () => {
  const order=prepareOrder(session(),minute(0),{side:'buy',type:'market',entry:99,stop:1.0987,target:1.1047,riskMode:'usd',riskValue:101});
  assert.equal(order.entry,1.1007);assert.equal(order.lots,0.5);
  assert.ok(order.plannedRisk<=101);assert.ok(Math.abs(order.plannedRisk-100)<1e-7);
  assert.throws(()=>prepareOrder(session(),minute(0),{side:'buy',stop:1.0987,target:1.1047,riskMode:'usd',riskValue:1}));
});
test('percentage risk is based on current equity including existing floating losses', () => {
  const s=session(),bar=minute(0);openTrade(s,bar,{side:'buy',lots:1,stopPips:20,targetPips:40},'old');
  const order=prepareOrder(s,bar,{side:'buy',stop:1.0987,target:1.1047,riskMode:'percent',riskValue:1});
  assert.ok(Math.abs(order.riskBudget-499.8)<1e-7);assert.equal(order.lots,2.49);
  assert.ok(order.plannedRisk<=order.riskBudget);
});
test('limit orders wait for the correct BID/ASK side and do not alter account equity before entry', () => {
  const s=session(),b=minute(0);
  openTrade(s,b,{side:'buy',type:'limit',entry:1.1,stop:1.098,target:1.104,riskMode:'usd',riskValue:100},'limit');
  assert.equal(s.trades[0].status,'pending');assert.equal(floating(s,b),0);assert.equal(balance(s),50000);
  processBar(s,minute(60,1.1005,1.101,1.0999,1.1005)); // BID touches 1.1; ASK stays above.
  assert.equal(s.trades[0].status,'pending');
  processBar(s,minute(120,1.1005,1.101,1.0997,1.1005));
  assert.equal(s.trades[0].status,'open');assert.equal(s.trades[0].entry,1.1);assert.equal(s.trades[0].openedAt,180);
});
test('sell limit triggers on BID and pending orders can be cancelled without P/L', () => {
  const s=session();
  const input={side:'sell',type:'limit',entry:1.1015,stop:1.1035,target:1.0975,riskMode:'usd',riskValue:100};
  openTrade(s,minute(0),input,'a');
  processBar(s,minute(60,1.1005,1.1014,1.1002,1.1007));assert.equal(s.trades[0].status,'pending');
  processBar(s,minute(120,1.1005,1.1016,1.1002,1.1007));assert.equal(s.trades[0].status,'open');
  openTrade(s,minute(180),input,'b');cancelOrder(s,minute(180),'b');
  processBar(s,minute(240,1.102,1.104,1.1,1.101));assert.equal(s.trades[1].status,'cancelled');
  assert.equal(s.trades[1].pnl,undefined);
});
test('an intraminute limit fill cannot receive TP from an extreme that may predate entry', () => {
  const s=session();
  openTrade(s,minute(0),{side:'buy',type:'limit',entry:1.1,stop:1.098,target:1.102,riskMode:'usd',riskValue:100},'a');
  processBar(s,minute(60,1.101,1.104,1.099,1.101));
  assert.equal(s.trades[0].status,'open');
  processBar(s,minute(120,1.101,1.104,1.1,1.103));assert.equal(s.trades[0].reason,'Take-profit');
});
test('entry-minute SL is conservative and gap fills improve the entry without increasing lot size', () => {
  const input={side:'buy',type:'limit',entry:1.1,stop:1.098,target:1.104,riskMode:'usd',riskValue:100};
  const s=session();openTrade(s,minute(0),input,'a');
  processBar(s,minute(60,1.101,1.105,1.097,1.1));assert.equal(s.trades[0].reason,'Stop-loss · minuta vstupu');
  const gap=session();openTrade(gap,minute(0),input,'g');
  processBar(gap,minute(60,1.099,1.101,1.0985,1.1));
  assert.ok(Math.abs(gap.trades[0].entry-1.0992)<1e-7);assert.equal(gap.trades[0].lots,0.5);
});
test('wrong-side limits and invalid risk inputs are rejected', () => {
  const good={side:'buy',type:'limit',entry:1.1,stop:1.098,target:1.104,riskMode:'usd',riskValue:100};
  for(const bad of [{entry:1.101},{stop:1.102},{target:1.09},{riskValue:0},{riskValue:50001},{riskMode:'unknown'}]) {
    assert.throws(()=>prepareOrder(session(),minute(0),{...good,...bad}));
  }
});
test('drawing validation preserves price/time anchors and rejects invalid geometry and duplicate IDs', () => {
  const d={id:'long-plan',kind:'position',side:'buy',time:1756684800,endTime:1756688400,entry:1.1,stop:1.098,target:1.104};
  assert.deepEqual(validateDrawings([d]),[d]);
  assert.throws(()=>validateDrawings([d,d]));assert.throws(()=>validateDrawings([{...d,stop:1.102}]));
  assert.throws(()=>validateDrawings([{...d,time:NaN}]));
});
