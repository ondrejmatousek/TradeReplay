import test from 'node:test';
import assert from 'node:assert/strict';
import {fixedRangeVolumeProfile} from '../src/volume-profile.js';
import {cotTimeline,reportAvailability} from '../src/cot-indicator.js';

test('fixed range allocates revealed volume once, includes zero-range bars and ignores later minutes',()=>{
  const bars=[
    {time:60,low:1,high:3,open:1,close:3,volume:20},
    {time:120,low:2,high:2,open:2,close:2,volume:30},
    {time:180,low:1,high:20,open:20,close:1,volume:1000}
  ];
  const config={rangeFrom:60,rangeTo:180,rows:2,valueArea:70};
  const profile=fixedRangeVolumeProfile(bars,1,config,.01);
  assert.equal(profile.total,50);
  assert.equal(profile.to,120);
  assert.deepEqual(profile.bins.map(bin=>bin.up),[10,40]);
  assert.equal(profile.poc,1);
  assert.equal(profile.low,1);
  assert.equal(profile.high,1);
  assert.equal(fixedRangeVolumeProfile(bars,2,{...config,rangeTo:120},.01).total,50);
});

test('COT shares revealed candle timestamps and never shows a report before its availability',()=>{
  const time=day=>Date.parse(day+'T00:00:00Z')/1000;
  const earlier={date:'2025-09-23',availableAt:reportAvailability('2025-09-23')};
  const delayed={date:'2025-09-30',availableAt:reportAvailability('2025-09-30')};
  assert.equal(delayed.availableAt,time('2025-11-20'));
  const reports=[earlier,delayed];
  const bars=['2025-11-17','2025-11-19','2025-11-24','2025-12-01'].map(date=>({time:time(date)}));
  assert.deepEqual(cotTimeline(bars,reports),[
    {time:bars[0].time,report:earlier},
    {time:bars[2].time,report:delayed},
    {time:bars[3].time,report:delayed}
  ]);
  assert.deepEqual(cotTimeline(bars.slice(0,2),reports).map(point=>point.report),[earlier,earlier]);
  assert.deepEqual(cotTimeline([{time:time('2025-09-24')}],reports),[]);
});

test('profile overlay draws above candles, keeps a range preview and hit-tests its box',async()=>{
  const {VolumeProfileOverlay}=await import('../src/volume-profile.js');
  let attached;
  const series={attachPrimitive:p=>{attached=p;},detachPrimitive(){}};
  const overlay=new VolumeProfileOverlay({},series,5);
  assert.equal(attached,overlay);
  assert.equal(overlay.paneViews()[0].zOrder(),'top');
  assert.equal(overlay.paneViews()[0].renderer(),null);
  overlay.setPreview({time:60,price:1.1});
  assert.ok(overlay.paneViews()[0].renderer());
  overlay.bounds={left:10,right:60,top:20,bottom:80};
  assert.equal(overlay.hit(30,50),true);
  assert.equal(overlay.hit(70,50),false);
});

test('profile overlay selection flag requests a redraw',async()=>{
  const {VolumeProfileOverlay}=await import('../src/volume-profile.js');
  const overlay=new VolumeProfileOverlay({},{attachPrimitive(){},detachPrimitive(){}},5);
  let updates=0;overlay.attached({requestUpdate:()=>updates++});
  overlay.setSelected(true);
  assert.equal(overlay.selected,true);
  assert.equal(updates,1);
});

test('FRVP ticks-per-row layout uses a fixed price step and settings normalize with defaults',async()=>{
  const {normalizeIndicator}=await import('../src/indicators.js');
  const bars=[{time:60,low:1,high:1.1,open:1,close:1.1,volume:10}];
  const profile=fixedRangeVolumeProfile(bars,0,{rangeFrom:60,rangeTo:60,rows:2,rowsLayout:'ticks',valueArea:70},.01);
  assert.equal(profile.bins.length,5);
  const config=normalizeIndicator({type:'fixedVolume',rows:240,volumeMode:'delta',extendRight:true,upColor:'#ABCDEF'});
  assert.equal(config.rows,240);assert.equal(config.volumeMode,'delta');assert.equal(config.extendRight,true);
  assert.equal(config.upColor,'#abcdef');assert.equal(config.placement,'left');assert.equal(config.showPoc,true);
  assert.throws(()=>normalizeIndicator({type:'fixedVolume',rows:2000}));
  assert.equal(normalizeIndicator({type:'fixedVolume',rowsLayout:'ticks',rows:2000}).rows,2000);
});

test('profile handles: corners resize, body moves',async()=>{
  const {VolumeProfileOverlay}=await import('../src/volume-profile.js');
  const overlay=new VolumeProfileOverlay({},{attachPrimitive(){},detachPrimitive(){}},5);
  overlay.bounds={left:10,right:110,barsLeft:10,barsRight:50,top:20,bottom:80};
  assert.equal(overlay.handleAt(11,21),'left');
  assert.equal(overlay.handleAt(109,79),'right');
  assert.equal(overlay.handleAt(60,50),'move');
  assert.equal(overlay.handleAt(200,50),null);
});

test('COT release: Friday 20:30 UTC after the Tuesday position date, Monday in a US holiday week',async()=>{
  const {reportAvailability,isUsFederalHoliday}=await import('../src/cot-indicator.js');
  const iso=date=>new Date(reportAvailability(date)*1000).toISOString();
  assert.equal(iso('2026-11-03'),'2026-11-06T20:30:00.000Z');
  assert.equal(iso('2026-11-24'),'2026-11-30T20:30:00.000Z'); // Thanksgiving
  assert.equal(iso('2026-06-30'),'2026-07-06T20:30:00.000Z'); // 4 July observed on Friday 3 July
  assert.equal(iso('1999-03-02'),'1999-03-16T00:00:00.000Z'); // before the weekly schedule
  const t=date=>Date.parse(date+'T00:00:00Z')/1000;
  assert.equal(isUsFederalHoliday(t('2026-09-07')),true);assert.equal(isUsFederalHoliday(t('2026-09-08')),false);
  assert.equal(isUsFederalHoliday(t('2020-06-19')),false);assert.equal(isUsFederalHoliday(t('2021-06-18')),true);
});

test('COT index uses only the trailing reports; net and OI views; inversion against the pair',async()=>{
  const {cotValues,cotInvertsPair}=await import('../src/cot-indicator.js');
  const row=(n,oi=100)=>({date:'2026-01-0'+n,commercial:n*10,nonCommercial:-n*10,nonReportable:n,openInterest:oi*n});
  const reports=[row(1),row(2),row(3),row(2)];
  const index=cotValues(reports,{mode:'index',lookback:3});
  assert.deepEqual(index.map(r=>r.values.commercial),[50,100,100,0]);
  // the first values never change when later reports are added
  assert.deepEqual(cotValues(reports.slice(0,2),{mode:'index',lookback:3}).map(r=>r.values.commercial),[50,100]);
  assert.deepEqual(cotValues(reports,{mode:'index',lookback:3,invert:true}).map(r=>r.values.commercial),[50,0,0,100]);
  assert.deepEqual(cotValues(reports,{mode:'net',invert:true}).map(r=>r.values.nonCommercial),[10,20,30,20]);
  assert.deepEqual(cotValues(reports,{mode:'oi'}).map(r=>r.values.openInterest),[100,200,300,200]);
  assert.equal(cotInvertsPair('USDJPY','JPY'),true);assert.equal(cotInvertsPair('EURUSD','EUR'),false);
  assert.equal(cotInvertsPair('EURUSD','USD'),true);assert.equal(cotInvertsPair('XAUUSD','GOLD'),false);
});

test('COT settings are validated with safe defaults',async()=>{
  const {normalizeIndicator}=await import('../src/indicators.js');
  const c=normalizeIndicator({type:'cot',mode:'bad',lookback:'156',invert:'x'});
  assert.deepEqual({mode:c.mode,lookback:c.lookback,invert:c.invert},{mode:'index',lookback:156,invert:'auto'});
  assert.deepEqual(c.groups,{commercial:true,nonCommercial:true,nonReportable:true});
  assert.throws(()=>normalizeIndicator({type:'cot',groups:{commercial:false,nonCommercial:false,nonReportable:false}}),/aspoň jednu/);
});
