import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candleSnap } from '../src/drawing-magnet.js';
import { ChartDrawings } from '../src/chart-drawings.js';

const candles=[{time:60,open:100,high:110,low:90,close:105},{time:120,open:105,high:115,low:95,close:110}];
test('Shift locks a draft trend line horizontally and release restores free drawing',()=>{
  const editor=Object.create(ChartDrawings.prototype);editor.draft={kind:'line',time:60,price:100,endTime:60,endPrice:100};editor.render=()=>{};editor.point=()=>({time:180,price:120});
  editor.pointerMove({shiftKey:true});assert.equal(editor.draft.endPrice,100);assert.equal(editor.draft.endTime,180);
  editor.pointerMove({shiftKey:false});assert.equal(editor.draft.endPrice,120);
});
test('Shift locks either endpoint of an existing line to the opposite endpoint price',()=>{
  for(const handle of ['start','end']){
    const d={kind:'line',time:60,price:100,endTime:180,endPrice:120},editor=Object.create(ChartDrawings.prototype);
    Object.assign(editor,{drag:{handle,original:{...d},start:{time:60,price:100}},selection:()=>d,point:()=>({time:240,price:150}),onSelect:()=>{},render:()=>{}});
    editor.pointerMove({shiftKey:true});assert.equal(d.price,d.endPrice);
    editor.pointerMove({shiftKey:false});assert.equal(handle==='start'?d.price:d.endPrice,150);
  }
});
test('the finishing click with Shift persists a horizontal trend line',()=>{
  const editor=Object.create(ChartDrawings.prototype);Object.assign(editor,{tool:'line',draft:{id:'test',kind:'line',time:60,price:100,endTime:120,endPrice:115},drawings:[],point:()=>({time:240,price:150}),setTool:()=>{},commit:()=>{},render:()=>{}});
  editor.pointerDown({button:0,shiftKey:true,target:{closest:()=>null},preventDefault(){},stopPropagation(){}});
  assert.equal(editor.drawings[0].endPrice,100);assert.equal(editor.drawings[0].endTime,240);
});
test('entry handle moves entry price and start time, keeps SL/TP and cannot cross the end',()=>{
  const original={kind:'position',side:'buy',time:120,endTime:360,entry:100,stop:90,target:120};
  const d=structuredClone(original),editor=Object.create(ChartDrawings.prototype);
  Object.assign(editor,{drag:{handle:'entry',original,start:{price:100,time:120}},selection:()=>d,onSelect:()=>{},render:()=>{},instrumentSpec:{tickSize:0.01,precision:2}});
  for(const [time,expected] of [[60,60],[240,240],[420,300]]){
    editor.point=()=>({time,price:105});editor.pointerMove({});
    assert.deepEqual(d,{...original,entry:105,time:expected});
  }
});
test('magnet chooses the nearest OHLC in screen space, including neighbouring candles',()=>{
  const snap=candleSnap(candles,0,19,84,i=>i*20,p=>200-p);
  assert.deepEqual(snap,{index:1,price:115,x:20,y:85});
  assert.equal(candleSnap(candles,0,0,30,i=>i*20,p=>200-p),null);
  assert.equal(candleSnap(candles,20,400,85,i=>i*20,p=>200-p),null);
});
test('moving a setup grabbed away from entry snaps its entry exactly and preserves SL/TP distances',()=>{
  const original={id:'position',kind:'position',side:'buy',time:60,endTime:180,entry:100,stop:90,target:120};
  const d=structuredClone(original);
  const editor=Object.create(ChartDrawings.prototype);
  Object.assign(editor,{magnet:true,data:candles,timeframe:'1m',container:{getBoundingClientRect:()=>({left:0,top:0,width:500,height:400})},
    chart:{timeScale:()=>({coordinateToLogical:x=>x/20,logicalToCoordinate:i=>i*20})},
    series:{coordinateToPrice:y=>200-y,priceToCoordinate:p=>200-p},
    drag:{handle:'move',start:{x:0,y:95,price:105,time:60},original},selection:()=>d,onSelect:()=>{},render:()=>{}});
  // Cursor starts 5 price units above entry; moved anchor is close to 115.
  editor.pointerMove({clientX:20,clientY:81});
  assert.equal(d.entry,115);assert.equal(d.stop,105);assert.equal(d.target,135);
  assert.equal(d.time,120);assert.equal(d.endTime,240);
  assert.equal(editor.snapPoint.price,115);
});
test('disabled magnet preserves the unsnapped drag position',()=>{
  const editor=Object.create(ChartDrawings.prototype);
  Object.assign(editor,{magnet:false,data:candles,timeframe:'1m',container:{getBoundingClientRect:()=>({left:0,top:0,width:500,height:400})},
    chart:{timeScale:()=>({coordinateToLogical:x=>x/20,logicalToCoordinate:i=>i*20})},
    series:{coordinateToPrice:y=>200-y,priceToCoordinate:p=>200-p}});
  const point=editor.point({clientX:19,clientY:84});
  assert.equal(point.price,116);assert.equal(point.snapped,false);
});

test('one click Long/Short places a 1:1 setup and SL/TP edges drag independently',async()=>{
  const {positionAt}=await import('../src/chart-drawings.js');
  const long=positionAt({time:600,price:100},'buy',5,'1m');
  assert.deepEqual([long.stop,long.entry,long.target],[95,100,105]);
  const short=positionAt({time:600,price:100},'sell',5,'1m');
  assert.deepEqual([short.target,short.entry,short.stop],[95,100,110-5]);
  const editor=Object.create(ChartDrawings.prototype);
  const d={id:'p',kind:'position',side:'buy',time:60,endTime:600,entry:100,stop:95,target:105};
  Object.assign(editor,{drawings:[d],selected:'p',instrumentSpec:{tickSize:0.01,precision:2},render:()=>{},onSelect:()=>{},magnet:false});
  editor.drag={id:'p',handle:'target',start:{time:60,price:105},original:structuredClone(d)};
  editor.point=()=>({time:60,price:112});editor.pointerMove({});
  assert.deepEqual([d.stop,d.entry,d.target],[95,100,112]);
  editor.drag={id:'p',handle:'stop',start:{time:60,price:95},original:structuredClone(d)};
  editor.point=()=>({time:60,price:97});editor.pointerMove({});
  assert.deepEqual([d.stop,d.entry,d.target],[97,100,112]);
  // Entry moves on its own and stays strictly between SL and TP.
  editor.drag={id:'p',handle:'entry',start:{time:60,price:100},original:structuredClone(d)};
  editor.point=()=>({time:120,price:200});editor.pointerMove({});
  assert.deepEqual([d.stop,d.entry,d.target,d.time],[97,111.99,112,120]);
});

test('Shift keeps the price while moving a setup entry or a whole drawing (horizontal only)',async()=>{
  const editor=Object.create(ChartDrawings.prototype);
  const d={id:'p',kind:'position',side:'buy',time:60,endTime:600,entry:100,stop:95,target:105};
  Object.assign(editor,{drawings:[d],selected:'p',instrumentSpec:{tickSize:0.01,precision:2},render:()=>{},onSelect:()=>{},magnet:false});
  editor.drag={id:'p',handle:'entry',start:{time:60,price:100},original:structuredClone(d)};
  editor.point=()=>({time:240,price:103});editor.pointerMove({shiftKey:true});
  assert.deepEqual([d.entry,d.time],[100,240]);
  editor.pointerMove({shiftKey:false});assert.equal(d.entry,103);
  const line={id:'l',kind:'line',time:60,endTime:300,price:100,endPrice:110};
  Object.assign(editor,{drawings:[line],selected:'l',x:()=>null,container:{getBoundingClientRect:()=>({left:0,top:0})},series:{priceToCoordinate:()=>null}});
  editor.drag={id:'l',handle:'move',start:{time:60,price:100,x:0,y:0},original:structuredClone(line)};
  editor.point=()=>({time:180,price:120});editor.pointerMove({shiftKey:true});
  assert.deepEqual([line.time,line.endTime,line.price,line.endPrice],[180,420,100,110]);
});

test('price-axis label setting is stored with the drawing and lists the right prices',async()=>{
  const {validateDrawings}=await import('../src/drawing-model.js');
  const {axisPrices}=await import('../src/chart-drawings.js');
  const [h,l]=validateDrawings([{id:'h',kind:'horizontal',time:60,price:1.1,axisLabel:true},{id:'l',kind:'line',time:60,endTime:120,price:1.1,endPrice:1.2,axisLabel:'yes'}]);
  assert.equal(h.axisLabel,true);assert.equal('axisLabel' in l,false);
  assert.deepEqual(axisPrices({kind:'position',entry:1,stop:0.9,target:1.2}).map(x=>x.price),[1.2,1,0.9]);
  assert.deepEqual(axisPrices({kind:'line',price:1.1,endPrice:1.2}).map(x=>x.price),[1.1,1.2]);
});

test('trendline style, extension and stats survive validation',async()=>{
  const {validateDrawings}=await import('../src/drawing-model.js');
  const {extendSegment,lineStats,strokeAttrs}=await import('../src/chart-drawings.js');
  const [d]=validateDrawings([{id:'a',kind:'line',time:60,endTime:3660,price:1.1,endPrice:1.1011,color:'#FF0000',width:3,lineStyle:'dashed',extend:'right',middlePoint:true,stats:'values',statsPosition:'left',alwaysStats:true,bogus:1}]);
  assert.deepEqual({color:d.color,width:d.width,lineStyle:d.lineStyle,extend:d.extend,middlePoint:d.middlePoint,stats:d.stats,statsPosition:d.statsPosition,alwaysStats:d.alwaysStats,bogus:d.bogus},
    {color:'#ff0000',width:3,lineStyle:'dashed',extend:'right',middlePoint:true,stats:'values',statsPosition:'left',alwaysStats:true,bogus:undefined});
  const [plain]=validateDrawings([{id:'b',kind:'line',time:60,endTime:120,price:1,endPrice:2,width:9,extend:'none',statsPosition:'right'}]);
  assert.deepEqual(Object.keys(plain).sort(),['endPrice','endTime','id','kind','price','time']);
  assert.deepEqual(extendSegment(10,10,20,20,'right',100),[10,10,100,100]);
  assert.deepEqual(extendSegment(10,10,20,20,'both',100),[0,0,100,100]);
  assert.match(strokeAttrs(d),/stroke="#ff0000" style="stroke-width:3" stroke-dasharray/);
  assert.match(lineStats(d,{precision:5,pip:.0001,tickSize:.00001},12),/^\+0\.00110 \(\+0\.10 %\) · .* · 12 svíček, 1h$/);
});
