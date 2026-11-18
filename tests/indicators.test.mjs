import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INDICATORS,normalizeIndicator,calculateIndicator,sma,ema,rma,oscillatorRange } from '../src/indicators.js';
import { aggregate } from '../src/engine.js';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const bars=values=>values.map((close,i)=>({time:1740000000+i*60,open:close,high:close+1,low:close-1,close,volume:100}));
test('RSI visual range expands visible swings while retaining 30/70 levels and extreme values',()=>{
  assert.deepEqual(oscillatorRange({minValue:42,maxValue:58}),{minValue:26,maxValue:74});
  assert.deepEqual(oscillatorRange({minValue:12,maxValue:95}),{minValue:8,maxValue:99});
  assert.deepEqual(oscillatorRange({minValue:0,maxValue:100}),{minValue:0,maxValue:100});
});
test('moving averages use correct seeds and warmup, skipping unavailable values',()=>{
  assert.deepEqual(sma([1,2,3,4],3),[null,null,2,3]);
  assert.deepEqual(ema([1,2,3],3),[1,1.5,2.25]);
  assert.deepEqual(rma([null,1,2,3,4],3),[null,null,null,2,8/3]);
});
test('Bollinger bands use population standard deviation',()=>{
  const p=calculateIndicator(bars([1,2,3]),{type:'bb',length:3,multiplier:2});
  near(p[0].data[2],2);near(p[1].data[2],2+2*Math.sqrt(2/3));near(p[2].data[2],2-2*Math.sqrt(2/3));
  assert.equal(p[0].data[1],null);
});
test('RSI matches the classic Wilder 14-period numerical example',()=>{
  const values=[44.34,44.09,44.15,43.61,44.33,44.83,45.10,45.42,45.84,46.08,45.89,46.03,45.61,46.28,46.28];
  const result=calculateIndicator(bars(values),{type:'rsi',length:14});
  assert.equal(result[0].data[13],null);near(result[0].data[14],70.46413502109705);
  assert.equal(calculateIndicator(bars([1,2,3]),{type:'rsi',length:2})[0].data[2],100);
  assert.equal(calculateIndicator(bars([3,2,1]),{type:'rsi',length:2})[0].data[2],0);
});
test('MACD signal and histogram match separately derived values',()=>{
  const p=calculateIndicator(bars([1,2,3]),{type:'macd',fast:2,slow:3,signal:2});
  near(p[0].data[2],11/36);near(p[1].data[2],13/54);near(p[2].data[2],7/108);
});
test('ATR includes overnight gaps and seeds Wilder average',()=>{
  const b=[{high:11,low:9,close:10},{high:15,low:12,close:14},{high:16,low:12,close:13}];
  const p=calculateIndicator(b,{type:'atr',length:3});near(p[0].data[2],11/3);assert.equal(p[0].data[1],null);
});
test('Stochastic smooths %K then %D, including partial initial windows',()=>{
  const p=calculateIndicator(bars([2,3,4]),{type:'stoch',length:2,smoothing:1,signal:2});
  near(p[0].data[0],50);near(p[0].data[1],200/3);near(p[1].data[1],175/3);
});
test('every indicator uses only revealed replay candles and updates the partial higher candle',()=>{
  const source=bars(Array.from({length:200},(_,i)=>1.1+Math.sin(i/4)*.001));
  const prefix=aggregate(source,98,'5m'),modified=source.map((b,i)=>i>98?{...b,close:999,high:999}:b);
  for(const type of Object.keys(INDICATORS)){
    assert.deepEqual(calculateIndicator(prefix,{type}),calculateIndicator(aggregate(modified,98,'5m'),{type}));
    const full=calculateIndicator(aggregate(source,199,'5m'),{type});
    const prior=calculateIndicator(prefix,{type});
    for(let p=0;p<prior.length;p++)assert.deepEqual(prior[p].data.slice(0,-1),full[p].data.slice(0,prefix.length-1));
  }
});
test('invalid periods are rejected and alternate price sources work',()=>{
  for(const length of [0,-1,501,1.5,NaN])assert.throws(()=>normalizeIndicator({type:'sma',length}));
  assert.throws(()=>normalizeIndicator({type:'macd',fast:26,slow:12}));
  const b=[{time:1,open:1,high:5,low:1,close:3}];near(calculateIndicator(b,{type:'sma',length:1,source:'ohlc4'})[0].data[0],2.5);
});
