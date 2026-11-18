import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sessionAnalytics} from '../src/session-analytics.js';
import {sessionDashboardTemplate} from '../src/session-dashboard.js';
const ts=s=>Date.parse(s)/1000;
const trade=(pnl,time,status='closed')=>({pnl,closedAt:ts(time),status});
test('session analytics sort exits, include break-even, exclude pending/open/cancelled and future trades',()=>{
  const s={initialBalance:50000,trades:[trade(1000,'2026-10-02Z'),trade(-500,'2026-10-01Z'),trade(0,'2026-10-03Z'),trade(999,'2026-10-01Z','pending'),trade(999,'2026-10-01Z','open'),trade(999,'2026-10-01Z','cancelled'),trade(9000,'2026-12-01Z')]};
  const a=sessionAnalytics(s,{startTime:ts('2026-09-30Z'),currentTime:ts('2026-10-04Z'),floating:-100});
  assert.equal(a.profit,500);assert.equal(a.balance,50500);assert.equal(a.equity,50400);assert.equal(a.closed.length,3);assert.ok(Math.abs(a.winRate-100/3)<1e-10);assert.equal(a.payoff,2);assert.equal(a.drawdown,500);assert.equal(a.drawdownPercent,1);assert.equal(a.open,1);assert.equal(a.pending,1);assert.deepEqual(a.monthly,[{key:'2026-10',profit:1000,loss:-500}]);assert.deepEqual(a.curve.map(v=>v.value),[50000,49500,50500,50500,50500]);
});
test('calendar periods follow Prague DST and local Monday/month boundary, not machine time',()=>{
  const s={initialBalance:10000,trades:[trade(10,'2026-03-29T21:59Z'),trade(20,'2026-03-29T22:01Z'),trade(30,'2026-03-31T22:01Z')]};
  const snapshot={startTime:ts('2026-03-29T20:00Z'),currentTime:ts('2026-04-01T10:00Z')};
  const prague=sessionAnalytics(s,snapshot,'Europe/Prague'),utc=sessionAnalytics(s,snapshot,'UTC');
  assert.equal(prague.weekProfit,50);assert.equal(prague.monthProfit,30);assert.equal(prague.dayProfit,30);assert.equal(utc.weekProfit,30);assert.equal(utc.monthProfit,0);
  assert.deepEqual(prague.daily.map(d=>d.key),['2026-03-29','2026-03-30','2026-04-01']);
  const winter=sessionAnalytics({initialBalance:100,trades:[trade(1,'2026-10-25T22:30Z'),trade(2,'2026-10-25T23:30Z')]},{startTime:ts('2026-10-24Z'),currentTime:ts('2026-10-26T12:00Z')},'Europe/Prague');
  assert.equal(winter.weekProfit,2);assert.equal(winter.dayProfit,2);
});
test('empty and one-sided journals render without invented ratios, NaN, Infinity or unsafe descriptions',()=>{
  const s={id:'s',name:'<script>',initialBalance:50000,trades:[],description:'<img src=x onerror=alert(1)>'};
  const snapshot={startTime:ts('2026-01-01Z'),currentTime:ts('2026-01-01Z'),endTime:ts('2026-12-31Z'),dataset:{label:'EUR/USD',provider:'Dukascopy'}};
  const a=sessionAnalytics(s,snapshot);assert.equal(a.winRate,null);assert.equal(a.payoff,null);assert.equal(a.profit,0);
  const html=sessionDashboardTemplate({session:s,snapshot,allSessions:[s],zone:'Europe/Prague',icon:()=>''});
  assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;img'));assert.ok(!/NaN|Infinity/.test(html));assert.ok(html.includes('Přejít do grafu'));
  assert.equal(sessionAnalytics({...s,trades:[trade(50,'2026-01-01Z')]},snapshot).payoff,null);
});
