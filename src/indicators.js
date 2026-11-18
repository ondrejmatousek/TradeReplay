// Independent implementations of the standard formulas documented by TradingView.
// Inputs contain only the bars revealed by replay; null means insufficient history.
import {normalizeSessionSettings} from './market-sessions.js';
export const INDICATORS={
  sessions:{name:'Sessions',description:'Sydney, Tokyo, London a New York · rámečky · automatický letní čas',overlay:true,defaults:{}},
  sma:{name:'SMA',description:'Jednoduchý klouzavý průměr',overlay:true,defaults:{length:20,source:'close',color:'#42a5f5'}},
  ema:{name:'EMA',description:'Exponenciální klouzavý průměr',overlay:true,defaults:{length:9,source:'close',color:'#ffb74d'}},
  bb:{name:'Bollinger Bands',description:'Průměr a pásma standardní odchylky',overlay:true,defaults:{length:20,multiplier:2,source:'close',color:'#42a5f5'}},
  rsi:{name:'RSI',description:'Relative Strength Index · Wilder RMA',defaults:{length:14,smoothing:14,source:'close',color:'#b28aff'}},
  macd:{name:'MACD',description:'MACD, signální křivka a histogram',defaults:{fast:12,slow:26,signal:9,source:'close',color:'#42a5f5'}},
  atr:{name:'ATR',description:'Average True Range · Wilder RMA',defaults:{length:14,color:'#ef8c9c'}},
  stoch:{name:'Stochastic',description:'Oscilátor %K a %D',defaults:{length:14,smoothing:3,signal:3,color:'#42a5f5'}},
  fixedVolume:{name:'Fixed Range Volume Profile',description:'Objem podle ceny mezi dvěma svíčkami · POC, VAH, VAL',overlay:true,defaults:{rows:24,valueArea:70},
    style:{rowsLayout:'rows',volumeMode:'updown',extendRight:false,widthPercent:40,placement:'left',upColor:'#40b8a1',downColor:'#e77678',showPoc:true,pocColor:'#dfb17b',showValueArea:true,vaColor:'#8eabc8'}},
  cot:{name:'COT',description:'CFTC Commitments of Traders · COT Index, čisté pozice nebo open interest',defaults:{}},
};
export const SOURCES=['close','open','high','low','hl2','hlc3','ohlc4'];
export function oscillatorRange(range,lower=30,upper=70){
  return {minValue:Math.max(0,Math.min(lower,range?.minValue??lower)-4),maxValue:Math.min(100,Math.max(upper,range?.maxValue??upper)+4)};
}
export function normalizeIndicator(raw){
  const definition=INDICATORS[raw?.type];if(!definition)throw new Error('Neznámý indikátor.');
  const result={id:typeof raw.id==='string'?raw.id:crypto.randomUUID(),type:raw.type,visible:raw.visible!==false,...definition.defaults};
  if(raw.type==='sessions')return {...result,...normalizeSessionSettings(raw)};
  if(raw.type==='cot'){
    // View, index lookback (weeks), pair inversion (auto = by the pair's quote currency) and shown groups.
    const mode=['index','net','oi'].includes(raw.mode)?raw.mode:'index';
    const lookback=[26,52,156].includes(Number(raw.lookback))?Number(raw.lookback):52;
    const invert=['auto','yes','no'].includes(raw.invert)?raw.invert:'auto';
    const groups=Object.fromEntries(['commercial','nonCommercial','nonReportable'].map(key=>[key,raw.groups?.[key]!==false]));
    if(!Object.values(groups).some(Boolean))throw new Error('Zobraz aspoň jednu skupinu COT.');
    return {...result,market:typeof raw.market==='string'?raw.market:'',mode,lookback,invert,groups};
  }
  if(raw.type==='fixedVolume'){
    // TradingView FRVP inputs: rows layout (number of rows / ticks per row), volume mode, style.
    const style=definition.style;
    result.rowsLayout=['rows','ticks'].includes(raw.rowsLayout)?raw.rowsLayout:style.rowsLayout;
    const [rowMin,rowMax]=result.rowsLayout==='ticks'?[1,10000]:[5,1000];
    for(const [key,min,max,message] of [['rows',rowMin,rowMax,`Velikost řádku ${rowMin}–${rowMax}.`],['valueArea',1,100,'Oblast hodnoty 1–100 %.'],['widthPercent',5,100,'Šířka profilu 5–100 %.']]){
      const value=Number(raw[key]??result[key]??style[key]);
      if(!Number.isInteger(value)||value<min||value>max)throw Error(message);
      result[key]=value;
    }
    result.volumeMode=['updown','total','delta'].includes(raw.volumeMode)?raw.volumeMode:style.volumeMode;
    result.placement=['left','right'].includes(raw.placement)?raw.placement:style.placement;
    for(const key of ['extendRight','showPoc','showValueArea'])result[key]=typeof raw[key]==='boolean'?raw[key]:style[key];
    for(const key of ['upColor','downColor','pocColor','vaColor'])result[key]=/^#[0-9a-f]{6}$/i.test(raw[key])?raw[key].toLowerCase():style[key];
    if(Number.isSafeInteger(raw.rangeFrom)&&Number.isSafeInteger(raw.rangeTo)&&raw.rangeFrom>0&&raw.rangeFrom<=raw.rangeTo){
      result.rangeFrom=raw.rangeFrom;
      result.rangeTo=raw.rangeTo;
    }
    return result;
  }
  for(const key of Object.keys(definition.defaults)){
    if(key==='source'){if(SOURCES.includes(raw[key]))result[key]=raw[key];}
    else if(key==='color'){if(/^#[0-9a-f]{6}$/i.test(raw[key]))result[key]=raw[key];}
    else if(raw[key]!==undefined){const n=Number(raw[key]);if(!Number.isFinite(n)||n<(key==='multiplier' ? .1 : key==='smoothing'?0:1)||n>(key==='multiplier'?10:500)||(key!=='multiplier'&&!Number.isInteger(n)))throw new Error('Perioda musí být celé číslo 1–500, násobek 0,1–10.');result[key]=n;}
  }
  if(result.type==='stoch' && !result.smoothing)throw new Error('Vyhlazení Stochastic musí být alespoň 1.');
  if(result.type==='macd' && result.fast>=result.slow)throw new Error('Rychlá perioda MACD musí být menší než pomalá.');
  return result;
}
export function sma(values,n){
  const out=[],window=[];let sum=0;
  for(const v of values){if(v===null){out.push(null);continue;}window.push(v);sum+=v;if(window.length>n)sum-=window.shift();out.push(window.length===n?sum/n:null);}return out;
}
export function ema(values,n){let last=null;const alpha=2/(n+1);return values.map(v=>v===null?null:(last=last===null?v:alpha*v+(1-alpha)*last));}
export function rma(values,n){let last=null,sum=0,count=0;return values.map(v=>{if(v===null)return null;if(last===null){sum+=v;if(++count<n)return null;return last=sum/n;}return last=(v+(n-1)*last)/n;});}
function source(bar,key){return key==='hl2'?(bar.high+bar.low)/2:key==='hlc3'?(bar.high+bar.low+bar.close)/3:key==='ohlc4'?(bar.open+bar.high+bar.low+bar.close)/4:bar[key];}
export function calculateIndicator(bars,config){
  const c=normalizeIndicator(config);
  if(['sessions','cot','fixedVolume'].includes(c.type))return [];
  const values=bars.map(b=>source(b,c.source||'close'));
  const plot=(name,data,color=c.color,kind='line')=>({name,data,color,kind});
  if(c.type==='sma'||c.type==='ema')return [plot(INDICATORS[c.type].name,(c.type==='sma'?sma:ema)(values,c.length))];
  if(c.type==='bb'){
    const basis=sma(values,c.length),deviation=values.map((_,i)=>{if(i<c.length-1)return null;let sum=0;for(let j=i-c.length+1;j<=i;j++)sum+=(values[j]-basis[i])**2;return Math.sqrt(sum/c.length)*c.multiplier;});
    return [plot('Basis',basis,'#ffb74d'),plot('Upper',basis.map((v,i)=>v===null?null:v+deviation[i])),plot('Lower',basis.map((v,i)=>v===null?null:v-deviation[i]))];
  }
  if(c.type==='rsi'){
    const changes=values.map((v,i)=>i?v-values[i-1]:null),up=rma(changes.map(v=>v===null?null:Math.max(v,0)),c.length),down=rma(changes.map(v=>v===null?null:Math.max(-v,0)),c.length);
    const rsi=up.map((v,i)=>v===null?null:down[i]===0?100:v===0?0:100-100/(1+v/down[i]));
    return [plot('RSI',rsi),...(c.smoothing?[plot('RSI SMA',sma(rsi,c.smoothing),'#f5cf52')]:[])];
  }
  if(c.type==='macd'){
    const fast=ema(values,c.fast),slow=ema(values,c.slow),macd=fast.map((v,i)=>v-slow[i]),signal=ema(macd,c.signal);
    return [plot('MACD',macd),plot('Signal',signal,'#ffb74d'),plot('Histogram',macd.map((v,i)=>v-signal[i]),c.color,'histogram')];
  }
  if(c.type==='atr')return [plot('ATR',rma(bars.map((b,i)=>i?Math.max(b.high-b.low,Math.abs(b.high-bars[i-1].close),Math.abs(b.low-bars[i-1].close)):b.high-b.low),c.length))];
  const raw=bars.map((b,i)=>{const window=bars.slice(Math.max(0,i-c.length+1),i+1),hi=Math.max(...window.map(b=>b.high)),lo=Math.min(...window.map(b=>b.low));return hi===lo?null:100*(b.close-lo)/(hi-lo);});
  const k=sma(raw,c.smoothing);return [plot('%K',k),plot('%D',sma(k,c.signal),'#ffb74d')];
}
