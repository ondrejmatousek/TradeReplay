import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTemplate, applyTemplate, loadTemplates, saveTemplates, templateSummary, templateLetter } from '../src/indicator-templates.js';
import { TIMEFRAMES, aggregate } from '../src/engine.js';

const memory=()=>{const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};};

test('a template stores indicator settings without ids and without the volume profile',()=>{
  const configs=[{id:'a',type:'ema',visible:true,length:50,source:'close',color:'#ffb74d'},{id:'b',type:'rsi',visible:true,length:14,smoothing:14,source:'close',color:'#b28aff'},{id:'c',type:'fixedVolume',rangeFrom:60,rangeTo:120}];
  const t=createTemplate('  Trend  ',configs);
  assert.equal(t.name,'Trend');assert.equal(t.configs.length,2);assert.ok(t.configs.every(c=>!('id' in c)));
  assert.equal(templateSummary(t),'EMA 50, RSI 14');assert.equal(templateLetter(t.name),'T');
  assert.throws(()=>createTemplate('',configs),/název/);
  assert.throws(()=>createTemplate('Prázdná',[configs[2]]),/žádné indikátory/);
});

test('applying a template replaces indicators with fresh ids and keeps the volume profile',()=>{
  const t=createTemplate('MA',[{type:'sma',length:20}]);
  const current=[{id:'x',type:'rsi'},{id:'p',type:'fixedVolume',rangeFrom:60}];
  const next=applyTemplate(current,t);
  assert.deepEqual(next.map(c=>c.type),['sma','fixedVolume']);
  assert.equal(next[0].length,20);assert.notEqual(next[0].id,undefined);assert.equal(next[1].id,'p');
  assert.notEqual(applyTemplate(current,t)[0].id,next[0].id);
});

test('templates and favourites survive a reload; broken entries are dropped',()=>{
  const storage=memory(),t={...createTemplate('Scalp',[{type:'ema',length:9}]),favorite:true};
  saveTemplates([t,{id:'bad'}],storage);
  const [loaded,...rest]=loadTemplates(storage);
  assert.equal(rest.length,0);assert.equal(loaded.name,'Scalp');assert.equal(loaded.favorite,true);assert.equal(loaded.configs[0].length,9);
  storage.setItem('tradeReplay.indicatorTemplates','{broken');assert.deepEqual(loadTemplates(storage),[]);
});

test('30m timeframe aggregates two 15m buckets',()=>{
  assert.ok(TIMEFRAMES.includes('30m'));
  const bars=Array.from({length:60},(_,i)=>({time:1757030400+i*60,open:1,high:1+i/1000,low:1,close:1,volume:1}));
  const candles=aggregate(bars,59,'30m');
  assert.equal(candles.length,2);assert.equal(candles[1].time-candles[0].time,1800);
});

test('favourite indicators toggle with the star and ignore unknown types',async()=>{
  const {favoriteIndicators,toggleFavoriteIndicator}=await import('../src/indicator-panel.js');
  const storage=memory();
  assert.deepEqual(toggleFavoriteIndicator('ema',storage),['ema']);
  assert.deepEqual(toggleFavoriteIndicator('rsi',storage),['ema','rsi']);
  assert.deepEqual(toggleFavoriteIndicator('ema',storage),['rsi']);
  storage.setItem('tradeReplay.favoriteIndicators',JSON.stringify(['rsi','nope','fixedVolume']));
  assert.deepEqual(favoriteIndicators(storage),['rsi']);
});
