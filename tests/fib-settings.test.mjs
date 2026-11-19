import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultFibLevels,fibStyle,fibLevels,fibLabel,fibSettings,FIB_LEVEL_COUNT} from '../src/fib-settings.js';
import {validateDrawings} from '../src/drawing-model.js';
import {shapeMarkup} from '../src/drawing-shapes.js';

const base={id:'f1',kind:'fib',time:1000,endTime:2000,price:1.0,endPrice:2.0};

test('default levels match TradingView: 24 levels, 11 enabled for retracement',()=>{
  const levels=defaultFibLevels('fib');
  assert.equal(levels.length,FIB_LEVEL_COUNT);
  assert.deepEqual(levels.filter(l=>l.enabled).map(l=>l.value),[0,0.236,0.382,0.5,0.618,0.786,1,1.618,2.618,3.618,4.236]);
  assert.deepEqual(fibLevels(base).map(l=>l.level),[0,0.236,0.382,0.5,0.618,0.786,1,1.618,2.618,3.618,4.236]);
});

test('custom levels, one colour and reverse change the drawn levels',()=>{
  const levels=defaultFibLevels('fib').map((l,i)=>i===11?{...l,enabled:true}:i===1?{...l,value:0.25}:l);
  const d={...base,levels,oneColor:'#123456'};
  const out=fibLevels(d);
  assert.ok(out.some(l=>l.level===1.272));assert.ok(out.some(l=>l.level===0.25));
  assert.ok(out.every(l=>l.color==='#123456'));
  assert.equal(fibLevels({...base,reverse:true}).find(l=>l.level===0).price,1.0);
  assert.equal(fibLevels({...base,reverse:true}).find(l=>l.level===1).price,2.0);
  assert.equal(fibLevels({...base,kind:'fibext',price3:1.5,reverse:true}).find(l=>l.level===1).price,0.5);
});

test('validation keeps only non-default settings and rejects invalid levels',()=>{
  const [plain]=validateDrawings([{...base,levels:defaultFibLevels('fib'),extend:'none',background:true,opacity:8,showLevels:'values',fontSize:10}]);
  assert.deepEqual(Object.keys(plain).sort(),['endPrice','endTime','id','kind','price','time']);
  const [custom]=validateDrawings([{...base,extend:'right',background:false,opacity:40,reverse:true,showPrices:false,showLevels:'percent',labelAlign:'right',labelPosition:'bottom',fontSize:14,oneColor:'#ABCDEF'}]);
  assert.deepEqual({extend:custom.extend,background:custom.background,opacity:custom.opacity,reverse:custom.reverse,showPrices:custom.showPrices,showLevels:custom.showLevels,labelAlign:custom.labelAlign,labelPosition:custom.labelPosition,fontSize:custom.fontSize,oneColor:custom.oneColor},
    {extend:'right',background:false,opacity:40,reverse:true,showPrices:false,showLevels:'percent',labelAlign:'right',labelPosition:'bottom',fontSize:14,oneColor:'#abcdef'});
  assert.throws(()=>validateDrawings([{...base,levels:defaultFibLevels('fib').slice(1)}]),/24 úrovní/);
  assert.throws(()=>validateDrawings([{...base,levels:defaultFibLevels('fib').map((l,i)=>i?l:{...l,value:'x'})}]),/číslo/);
  assert.throws(()=>validateDrawings([{...base,levels:defaultFibLevels('fib').map((l,i)=>i?l:{...l,color:'red'})}]),/barva/);
  assert.deepEqual(fibStyle({kind:'line',extend:'bogus',fontSize:13}),{});
});

test('labels show values, percent and prices as configured',()=>{
  const s=fibSettings(base);
  assert.equal(fibLabel(0.618,1.2345,s,4),'0.618 (1.2345)');
  assert.equal(fibLabel(0.618,1.2345,{...s,showLevels:'percent'},4),'61.8% (1.2345)');
  assert.equal(fibLabel(0.618,1.2345,{...s,showLevels:'hidden'},4),'1.2345');
  assert.equal(fibLabel(0.618,1.2345,{...s,showLevels:'hidden',showPrices:false},4),'');
});

test('rendering honours extend, background, font size and label alignment',()=>{
  const ctx={x:100,endX:200,x3:null,y:300,y2:100,y3:null,attrs:'data-drawing="f1"',width:800,height:400,spec:{precision:2},barSpacing:6,
    priceY:p=>400-p*150};
  const plain=shapeMarkup(base,ctx).markup;
  assert.match(plain,/<rect /);assert.match(plain,/font-size:10px/);
  const custom=shapeMarkup({...base,extend:'both',background:false,fontSize:16,labelAlign:'right'},ctx).markup;
  assert.doesNotMatch(custom,/<rect /);assert.match(custom,/font-size:16px/);
  assert.match(custom,/x1="0" x2="800"/);assert.match(custom,/text-anchor="end"/);
});

test('legacy drawings without fib fields render as before; extension renders from the third point',()=>{
  const ctx={x:100,endX:200,x3:250,y:300,y2:100,y3:200,attrs:'data-drawing="f1"',width:800,height:400,spec:{precision:2},barSpacing:6,priceY:p=>400-p*150};
  const legacy=shapeMarkup(base,{...ctx,x3:null,y3:null}).markup;
  assert.match(legacy,/>0\.618 \(1\.38\)</);assert.match(legacy,/fill="#4caf5014"/);
  const ext=shapeMarkup({...base,kind:'fibext',time3:2500,price3:1.5},ctx).markup;
  assert.match(ext,/x1="250"/);assert.match(ext,/>1 \(2\.50\)</);assert.doesNotMatch(ext,/>0\.236 /);
  const below=shapeMarkup({...base,labelPosition:'bottom',extend:'left'},{...ctx,x3:null,y3:null}).markup;
  assert.match(below,/x1="0" x2="200"/);
});
