import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChartDrawings, axisPrices } from '../src/chart-drawings.js';
import { validateDrawings, pointCount } from '../src/drawing-model.js';
import { instrument } from '../src/instruments.js';
import { fibLevels, measureText, shapeMarkup, drawingName } from '../src/drawing-shapes.js';

const spec=instrument('EURUSD');
const editorAt=(tool,points)=>{
  const editor=Object.create(ChartDrawings.prototype);let i=0;
  Object.assign(editor,{tool,drawings:[],draft:null,keepDrawing:false,locked:false,hidden:false,render:()=>{},setTool:t=>{editor.tool=t;},commit:()=>{},openSettings:()=>{editor.opened=true;},point:()=>points[Math.min(i,points.length-1)]});
  const click=()=>{editor.pointerDown({button:0,target:{closest:()=>null},preventDefault(){},stopPropagation(){}});i++;};
  return {editor,click};
};

test('new TradingView tools validate on the server with their own points',()=>{
  const base={time:60,price:1.1};
  const drawings=[
    {id:'a',kind:'vertical',...base},{id:'b',kind:'cross',...base},{id:'c',kind:'hray',...base},
    {id:'d',kind:'fib',...base,endTime:120,endPrice:1.2},{id:'e',kind:'measure',...base,endTime:120,endPrice:1.0},
    {id:'f',kind:'channel',...base,endTime:120,endPrice:1.2,time3:90,price3:1.05},
    {id:'g',kind:'text',...base,text:'  Support  '},{id:'h',kind:'arrowUp',...base},
  ];
  const valid=validateDrawings(drawings);
  assert.equal(valid.length,drawings.length);
  assert.equal(valid.find(d=>d.id==='g').text,'Support');
  assert.deepEqual(Object.keys(valid.find(d=>d.id==='f')).sort(),['endPrice','endTime','id','kind','price','price3','time','time3']);
  assert.equal(pointCount('triangle'),3);assert.equal(pointCount('priceLabel'),1);
  assert.throws(()=>validateDrawings([{id:'x',kind:'channel',...base,endTime:120,endPrice:1.2}]),/Neplatná cena nebo čas/);
  assert.throws(()=>validateDrawings([{id:'x',kind:'text',...base,text:''}]),/Text nákresu/);
  assert.throws(()=>validateDrawings([{id:'x',kind:'brush',...base}]),/Neplatný nákres/);
});

test('Fibonacci retracement has 0 at the second point and 1 at the first; extension starts at the third',()=>{
  const fib=fibLevels({kind:'fib',price:1.0,endPrice:2.0});
  assert.equal(fib.find(l=>l.level===0).price,2.0);assert.equal(fib.find(l=>l.level===1).price,1.0);
  assert.equal(fib.find(l=>l.level===0.5).price,1.5);
  const ext=fibLevels({kind:'fibext',price:1.0,endPrice:2.0,price3:1.5});
  assert.equal(ext.find(l=>l.level===0).price,1.5);assert.equal(ext.find(l=>l.level===1).price,2.5);
});

test('measuring tools describe price change, bars and time span',()=>{
  const d={kind:'measure',time:0,endTime:7200,price:1.1,endPrice:1.1011};
  const [priceText,timeText]=measureText(d,spec,8);
  assert.match(priceText,/^\+0\.00110 \(\+0\.10 %\)/);assert.match(priceText,/11(\.0)? pip/);
  assert.equal(timeText,'8 svíček · 2h');
  assert.deepEqual(measureText({...d,kind:'dateRange'},spec,8),['8 svíček · 2h']);
});

test('one-click tools are placed immediately; text opens its settings',()=>{
  for(const tool of ['vertical','cross','hray','arrowUp','priceLabel']){
    const {editor,click}=editorAt(tool,[{time:60,price:1.1}]);click();
    assert.equal(editor.drawings.length,1);assert.equal(editor.drawings[0].kind,tool);assert.equal(editor.tool,'select');
  }
  const {editor,click}=editorAt('text',[{time:60,price:1.1}]);click();
  assert.equal(editor.drawings[0].text,'Text');assert.equal(editor.opened,true);
});

test('ray and extended line are trend lines with preset extension',()=>{
  for(const [tool,extend] of [['ray','right'],['extended','both']]){
    const {editor,click}=editorAt(tool,[{time:60,price:1.1},{time:120,price:1.2}]);click();click();
    assert.equal(editor.drawings[0].kind,'line');assert.equal(editor.drawings[0].extend,extend);
    assert.equal(drawingName(editor.drawings[0]),tool==='ray'?'Paprsek':'Prodloužená čára');
  }
});

test('three-point tools need a third click and moving drags all three points',()=>{
  const {editor,click}=editorAt('channel',[{time:60,price:1.1},{time:120,price:1.2},{time:90,price:1.0}]);
  click();click();
  assert.equal(editor.drawings.length,0);assert.equal(editor.draft.stage3,true);
  click();
  const d=editor.drawings[0];
  assert.deepEqual({time3:d.time3,price3:d.price3,stage3:d.stage3},{time3:90,price3:1.0,stage3:undefined});
  const moved=structuredClone(d),drag=Object.create(ChartDrawings.prototype);
  Object.assign(drag,{container:{getBoundingClientRect:()=>({left:0,top:0})},x:()=>null,series:{priceToCoordinate:()=>null},drag:{handle:'move',original:structuredClone(d),start:{time:60,price:1.1}},selection:()=>moved,point:()=>({time:120,price:1.15}),
    onSelect:()=>{},render:()=>{},roundPrice:v=>Math.round(v*1e5)/1e5});
  drag.pointerMove({});
  assert.equal(moved.time3,150);assert.equal(moved.price3,1.05);
  assert.deepEqual(axisPrices(d).map(l=>l.price),[1.1,1.2,1.0]);
});

test('shapes render with handles only while selected',()=>{
  const ctx={x:10,endX:110,x3:60,y:50,y2:150,y3:120,attrs:'data-drawing="t"',width:500,height:300,spec,barSpacing:10,selected:true,draft:false,priceY:p=>300-p*100};
  const tri=shapeMarkup({kind:'triangle'},ctx);
  assert.match(tri.markup,/<polygon data-drawing="t" points="10,50 110,150 60,120"/);
  assert.deepEqual(tri.handles.map(h=>h[2]),['start','end','third']);
  const text=shapeMarkup({kind:'text',text:'<b>'},ctx);
  assert.match(text.markup,/&lt;b&gt;/);
  assert.deepEqual(shapeMarkup({kind:'triangle'},{...ctx,selected:false}).handles,[]);
});
