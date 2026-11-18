import test from 'node:test';
import assert from 'node:assert/strict';
import {createZip,crc32} from '../src/zip.js';
import {selectExportTrades,tradeRecord,buildReport,buildExportJson,buildReadme,snapshotCandles,exportFileName,formatDuration} from '../src/trade-export.js';

// Reads a STORE-only ZIP back via the central directory.
function readZip(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),decoder=new TextDecoder();
  const end=bytes.length-22;assert.equal(view.getUint32(end,true),0x06054b50);
  const count=view.getUint16(end+10,true);let at=view.getUint32(end+16,true);const files={};
  for(let i=0;i<count;i++){
    assert.equal(view.getUint32(at,true),0x02014b50);
    const size=view.getUint32(at+24,true),nameLength=view.getUint16(at+28,true),offset=view.getUint32(at+42,true),crc=view.getUint32(at+16,true);
    const name=decoder.decode(bytes.subarray(at+46,at+46+nameLength));
    const localName=view.getUint16(offset+26,true),data=bytes.subarray(offset+30+localName,offset+30+localName+size);
    assert.equal(crc32(data),crc,name);
    files[name]=data;at+=46+nameLength;
  }
  return files;
}

test('crc32 matches the reference value',()=>{
  assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);
});

test('createZip stores UTF-8 names and binary data that read back intact',()=>{
  const png=new Uint8Array([137,80,78,71,0,255,1,2]);
  const files=readZip(createZip([{name:'report.md',data:'Obchod č. 1 – ztráta'},{name:'images/001-entry.png',data:png}]));
  assert.equal(new TextDecoder().decode(files['report.md']),'Obchod č. 1 – ztráta');
  assert.deepEqual([...files['images/001-entry.png']],[...png]);
});

test('createZip rejects unsafe and duplicate names',()=>{
  assert.throws(()=>createZip([{name:'../x.md',data:''}]),/Neplatný/);
  assert.throws(()=>createZip([{name:'a.md',data:''},{name:'a.md',data:''}]),/Duplicitní/);
});

const trade=(id,openedAt,closedAt,pnl,extra={})=>({id,side:'buy',type:'market',status:'closed',lots:.5,entry:1.1,requestedEntry:1.1,stop:1.099,target:1.102,exit:pnl<0?1.099:1.102,
  placedAt:openedAt,openedAt,closedAt,pnl,plannedRisk:50,plannedReward:100,reason:pnl<0?'Stop-loss':'Take-profit',...extra});
const closed=[trade('c',3000,3600,100),trade('a',1000,1200,-50),trade('b',2000,2400,-50)];

test('selection numbers trades chronologically and keeps numbers across filters',()=>{
  assert.deepEqual(selectExportTrades(closed).map(x=>[x.no,x.trade.id]),[[1,'a'],[2,'b'],[3,'c']]);
  assert.deepEqual(selectExportTrades(closed,{filter:'losses'}).map(x=>x.no),[1,2]);
  assert.deepEqual(selectExportTrades(closed,{filter:'wins'}).map(x=>x.no),[3]);
  assert.deepEqual(selectExportTrades(closed,{limit:2}).map(x=>x.no),[2,3]);
});

test('trade record links images by trade number and computes R',()=>{
  const r=tradeRecord({trade:closed[1],no:7},{precision:5,zone:'UTC',images:'both'});
  assert.deepEqual(r.images,{entry:'images/007-entry.png',result:'images/007-result.png'});
  assert.equal(r.rMultiple,-1);assert.equal(r.plannedRiskReward,2);assert.equal(r.side,'LONG');assert.equal(r.result,'loss');
  assert.deepEqual(tradeRecord({trade:closed[1],no:7},{images:'entry'}).images,{entry:'images/007-entry.png',result:null});
  assert.equal(tradeRecord({trade:{...closed[1],plannedRisk:undefined},no:1}).rMultiple,null);
});

test('report, JSON and README reference every image and escape Markdown',()=>{
  const session={name:'Test *session*',description:'Jen trend',notes:'',initialBalance:10000};
  const analytics={closed,balance:10000,profit:0,wins:1,losses:2,breakeven:0,winRate:33.33,payoff:2,profitFactor:1,drawdown:100,drawdownPercent:1};
  const options={filter:'all',limit:0,images:'both'};
  const records=selectExportTrades(closed).map(x=>tradeRecord(x,{zone:'UTC',images:'both'}));
  const ctx={session,instrumentLabel:'EUR/USD',datasetLabel:'Dukascopy',timeframe:'15m',zone:'UTC',analytics,records,options};
  const report=buildReport(ctx);
  assert.match(report,/^# Test \\\*session\\\* – export obchodů/);
  for(const no of ['001','002','003'])for(const kind of ['entry','result'])assert.ok(report.includes(`(images/${no}-${kind}.png)`));
  assert.match(report,/## Obchod 2 · LONG/);assert.match(report,/Jen trend/);
  const json=JSON.parse(buildExportJson(ctx));
  assert.equal(json.trades.length,3);assert.equal(json.trades[2].images.result,'images/003-result.png');assert.equal(json.statistics.closedTrades,3);
  const many=Array.from({length:11},(_,i)=>({images:{entry:'e',result:'r'},no:i}));
  assert.match(buildReadme({records:many,options}),/asi 20 obrázků/);
  assert.doesNotMatch(buildReadme({records:records,options}),/asi 20 obrázků/);
});

test('entry snapshot never contains minutes after the order was placed',()=>{
  const bars=Array.from({length:600},(_,i)=>({time:i*60,open:1,high:1+i/1e4,low:1,close:1}));
  const t=trade('x',300*60,400*60,10);
  const entry=snapshotCandles(bars,t,'5m',{mode:'entry',cursor:599});
  assert.ok(entry.candles.length>0);
  assert.ok(entry.candles.at(-1).time<300*60,'last candle starts before entry');
  assert.equal(entry.candles.at(-1).high,1+299/1e4,'no high from the entry minute or later');
  const result=snapshotCandles(bars,t,'5m',{mode:'result',cursor:450,after:15});
  assert.ok(result.candles.at(-1).time>=400*60);
  assert.ok(result.candles.at(-1).high<=1+450/1e4,'never past the replay cursor');
  assert.ok(snapshotCandles(bars,t,'5m',{mode:'entry',before:10}).candles.length<=10);
});

test('file name and duration formatting',()=>{
  assert.equal(exportFileName('Můj test: EUR/USD',new Date('2026-11-18T10:00:00Z')),'Muj-test-EUR-USD-export-2026-11-18.zip');
  assert.equal(formatDuration(75*60),'1 h 15 min');assert.equal(formatDuration(0),'0 min');assert.equal(formatDuration(26*3600),'1 d 2 h');
});

test('limit and legacy trades: entry image stops at the decision, not the fill',()=>{
  const bars=Array.from({length:600},(_,i)=>({time:i*60,open:1,high:1+i/1e4,low:1,close:1}));
  const limit=trade('l',350*60,400*60,10,{type:'limit',placedAt:300*60});
  assert.equal(snapshotCandles(bars,limit,'1m',{mode:'entry'}).candles.at(-1).time,299*60);
  const legacy=trade('o',350*60,400*60,10,{type:'limit',placedAt:undefined});
  assert.equal(snapshotCandles(bars,legacy,'1m',{mode:'entry'}).candles.at(-1).time,348*60);
  assert.equal(tradeRecord({trade:legacy,no:1}).entryImageApproximate,true);
  assert.deepEqual(snapshotCandles(bars,limit,'1m',{mode:'entry',cursor:-1}).candles,[]);
  assert.ok(snapshotCandles(bars,limit,'1D',{mode:'result'}).candles.length>=1);
});

test('report shows the plan and entry image before the outcome; README follows image choice',()=>{
  const records=selectExportTrades(closed).map(x=>tradeRecord(x,{zone:'UTC',images:'entry'}));
  const ctx={session:{name:'S',description:'# nadpis',initialBalance:1000},instrumentLabel:'EUR/USD',datasetLabel:'D',timeframe:'15m',zone:'UTC',
    analytics:{closed,balance:1000,profit:0,wins:1,losses:2,breakeven:0,winRate:null,payoff:null,profitFactor:null,drawdown:0,drawdownPercent:0},records,options:{filter:'all',images:'entry'}};
  const report=buildReport(ctx),section=report.slice(report.indexOf('## Obchod 1'),report.indexOf('## Obchod 2'));
  assert.ok(section.indexOf('Plán při vstupu')<section.indexOf('images/001-entry.png'));
  assert.ok(section.indexOf('images/001-entry.png')<section.indexOf('### Výsledek'));
  assert.doesNotMatch(section.slice(0,section.indexOf('### Výsledek')),/\$-|Stop-loss\)|-\$/);
  assert.match(report,/^> # nadpis$/m);
  const readme=buildReadme(ctx);
  assert.match(readme,/NNN-entry/);assert.doesNotMatch(readme,/NNN-result/);
  assert.match(buildReadme({...ctx,records:records.map(r=>({...r,images:{entry:null,result:null}})),options:{images:'none'}}),/bez obrázků/);
});
