// Renders PNG images of single trades with an off-screen Lightweight Charts instance.
import {createChart,CandlestickSeries,createSeriesMarkers,LineStyle} from 'lightweight-charts';
import {bucketStart} from './engine.js';
import {chartThemeOptions} from './chart-theme.js';
import {displayTick} from './display-time.js';
import {snapshotCandles,formatTime,entryDecisionTime} from './trade-export.js';

const WIDTH=1200,HEIGHT=700,HEADER=46;
const COLORS={entry:'#4f8fe8',stop:'#e05561',target:'#2fae8f',exit:'#f0a030'};
const THEME={dark:{background:'#101419',text:'#e6edf5',muted:'#9aa7b6'},light:{background:'#ffffff',text:'#17202b',muted:'#5b6776'}};

/**
 * @returns {Promise<{entry?:Blob,result?:Blob}>}
 */
export async function renderTradeImages({bars,trade,no,cursor,timeframe,spec,zone,theme='dark',images='both',sessionLabel}){
  const out={};
  if(images==='none')return out;
  out.entry=await renderOne({bars,trade,no,cursor,timeframe,spec,zone,theme,sessionLabel,mode:'entry'});
  if(images==='both')out.result=await renderOne({bars,trade,no,cursor,timeframe,spec,zone,theme,sessionLabel,mode:'result'});
  return out;
}

async function renderOne({bars,trade,no,cursor,timeframe,spec,zone,theme,sessionLabel,mode}){
  const {candles,timeframe:tf}=snapshotCandles(bars,trade,timeframe,{mode,cursor});
  const host=document.createElement('div');
  host.style.cssText=`position:fixed;left:-${WIDTH*3}px;top:0;width:${WIDTH}px;height:${HEIGHT-HEADER}px;pointer-events:none`;
  host.setAttribute('aria-hidden','true');
  document.body.append(host);
  let chart;
  try{
    chart=createChart(host,{width:WIDTH,height:HEIGHT-HEADER,autoSize:false,
      layout:{fontFamily:'Segoe UI, sans-serif',attributionLogo:false},
      rightPriceScale:{scaleMargins:{top:.08,bottom:.08}},
      timeScale:{timeVisible:true,secondsVisible:false,rightOffset:4,tickMarkFormatter:(t,type)=>displayTick(t,type,zone)},
      crosshair:{mode:2},handleScroll:false,handleScale:false,
      localization:{locale:'cs-CZ',timeFormatter:t=>formatTime(Number(t),zone)}});
    chart.applyOptions(chartThemeOptions(theme));
    const series=chart.addSeries(CandlestickSeries,{upColor:'#40b8a1',downColor:'#e77678',wickUpColor:'#40b8a1',wickDownColor:'#e77678',borderVisible:false,
      priceFormat:{type:'price',precision:spec.precision,minMove:spec.tickSize},lastValueVisible:false,priceLineVisible:false,
      // Keep entry, SL, TP (and exit) inside the price scale even when candles do not reach them.
      autoscaleInfoProvider:original=>{
        const levels=[trade.requestedEntry??trade.entry,trade.initialStop??trade.stop,trade.target,mode==='result'?trade.exit:NaN].filter(Number.isFinite);
        const base=original()?.priceRange;if(!levels.length)return original();
        return {priceRange:{minValue:Math.min(...levels,base?.minValue??Infinity),maxValue:Math.max(...levels,base?.maxValue??-Infinity)}};
      }});
    series.setData(candles);
    const line=(price,color,title,style=LineStyle.Solid)=>Number.isFinite(price)&&series.createPriceLine({price,color,title,lineWidth:2,lineStyle:style,axisLabelVisible:true});
    line(trade.requestedEntry??trade.entry,COLORS.entry,'Vstup');
    // The plan shows the original stop; a stop later moved to entry is marked in the result image.
    line(trade.initialStop??trade.stop,COLORS.stop,'SL',LineStyle.Dashed);
    line(trade.target,COLORS.target,'TP',LineStyle.Dashed);
    const buy=trade.side==='buy',markers=[];
    const at=time=>candles.length?bucketStart(time-1,tf):null;
    if(mode==='result'){
      line(trade.exit,COLORS.exit,'Výstup',LineStyle.Dotted);
      if(Number.isFinite(trade.initialStop)&&trade.stop!==trade.initialStop)line(trade.stop,COLORS.stop,'SL → BE',LineStyle.Dotted);
      if(Number.isFinite(trade.openedAt))markers.push({time:at(trade.openedAt),position:buy?'belowBar':'aboveBar',color:COLORS.entry,shape:buy?'arrowUp':'arrowDown',text:'Vstup'});
      if(Number.isFinite(trade.closedAt))markers.push({time:at(trade.closedAt),position:buy?'aboveBar':'belowBar',color:COLORS.exit,shape:'circle',text:'Výstup'});
    }
    const known=new Set(candles.map(c=>c.time));
    createSeriesMarkers(series,markers.filter(m=>known.has(m.time)).sort((a,b)=>a.time-b.time));
    chart.timeScale().fitContent();
    // Let the chart lay out; background tabs pause animation frames, so a timer is the fallback.
    await new Promise(resolve=>{const timer=setTimeout(resolve,60);requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(timer);resolve();}));});
    const plot=chart.takeScreenshot();
    return await compose(plot,caption({trade,no,tf,zone,sessionLabel,mode,empty:!candles.length}),theme);
  }finally{
    chart?.remove();
    host.remove();
  }
}

function caption({trade,no,tf,zone,sessionLabel,mode,empty}){
  const side=trade.side==='buy'?'LONG':'SHORT';
  const when=formatTime(entryDecisionTime(trade),zone);
  // The entry image must not reveal the outcome.
  const title=mode==='entry'?`#${no} ${side} · vstup ${when}`:`#${no} ${side} · ${when} → ${formatTime(trade.closedAt,zone)} · ${trade.pnl>=0?'+':''}${trade.pnl.toFixed(2)} USD`;
  const subtitle=`${sessionLabel} · ${tf} · ${mode==='entry'?'situace při vstupu (bez budoucích svíček)':'průběh a výsledek'}${empty?' · data pro graf nejsou k dispozici':''}`;
  return {title,subtitle};
}

async function compose(plot,{title,subtitle},theme){
  const colors=THEME[theme]||THEME.dark;
  const canvas=document.createElement('canvas');
  canvas.width=plot.width;canvas.height=plot.height+Math.round(HEADER*plot.width/WIDTH);
  const ctx=canvas.getContext('2d'),scale=plot.width/WIDTH;
  ctx.fillStyle=colors.background;ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.scale(scale,scale);
  ctx.fillStyle=colors.text;ctx.font='600 17px Segoe UI, sans-serif';ctx.fillText(title,14,21);
  ctx.fillStyle=colors.muted;ctx.font='12px Segoe UI, sans-serif';ctx.fillText(subtitle,14,39);
  ctx.setTransform(1,0,0,1,0,0);
  ctx.drawImage(plot,0,canvas.height-plot.height);
  return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Obrázek obchodu se nepodařilo vytvořit.')),'image/png'));
}
