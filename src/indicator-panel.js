import { instrument } from './instruments.js';
import { LineSeries,HistogramSeries,LineType } from 'lightweight-charts';
import { INDICATORS,SOURCES,normalizeIndicator,calculateIndicator,oscillatorRange } from './indicators.js';
import {MARKET_SESSIONS} from './market-sessions.js';
import {bucketEnd,bucketStart} from './engine.js';
import {openObjectSettings} from './settings-dialog.js';
import {fixedRangeVolumeProfile,VolumeProfileOverlay} from './volume-profile.js';
import {COT_GROUPS,COT_MODES,cotTimeline,cotValues,cotInvertsPair} from './cot-indicator.js';
const fields={length:'Perioda',fast:'Rychlá perioda',slow:'Pomalá perioda',signal:'Signální perioda',smoothing:'Vyhlazení SMA',multiplier:'Standardní odchylka',source:'Zdroj',color:'Barva',rows:'Počet cenových řádků',valueArea:'Oblast hodnoty (%)'};
const contracts=new Intl.NumberFormat('cs-CZ');
// Favourite indicator types (star in the Indikátory dialog), shared by all sessions in this browser.
const FAVORITES_KEY='tradeReplay.favoriteIndicators';
export function favoriteIndicators(storage=globalThis.localStorage){
  try{const list=JSON.parse(storage?.getItem(FAVORITES_KEY)||'[]');return Array.isArray(list)?list.filter(type=>INDICATORS[type]&&type!=='fixedVolume'):[];}catch{return [];}
}
export function toggleFavoriteIndicator(type,storage=globalThis.localStorage){
  const list=favoriteIndicators(storage),next=list.includes(type)?list.filter(t=>t!==type):[...list,type];
  try{storage?.setItem(FAVORITES_KEY,JSON.stringify(next));}catch{}
  return next;
}
export class IndicatorPanel {
  constructor({chart,container,candles,sessionId,onPause,onLayout,onRangePick,onProfileSelect,onHistory,loadCot,loadChartHistory,onCotHistoryMessage,volumeLabel,spec=instrument()}){
    this.history=[];Object.assign(this,{chart,container,candles,onPause,onLayout,onRangePick,onProfileSelect,onHistory,loadCot,loadChartHistory,onCotHistoryMessage,volumeLabel,spec});this.key=`tradeReplay.indicators.${sessionId}`;this.configs=[];this.series=[];this.bars=[];
    try{const saved=JSON.parse(localStorage.getItem(this.key)||'[]');if(Array.isArray(saved))this.configs=saved.slice(0,12).flatMap(c=>{try{return [normalizeIndicator(c)];}catch{return [];}});}catch{}
    this.savedConfigs=JSON.stringify(this.configs);
    this.legend=document.createElement('div');this.legend.className='indicator-legend';container.append(this.legend);
    try{this.legendCollapsed=localStorage.getItem('tradeReplay.legendCollapsed')==='1';}catch{this.legendCollapsed=false;}
    this.paneHeaders=document.createElement('div');this.paneHeaders.className='indicator-pane-headers';container.append(this.paneHeaders);
    this.positionHeaders=()=>{
      const origin=container.getBoundingClientRect();
      for(const {element,pane} of this.headers||[]){const target=pane.getHTMLElement();if(target)element.style.top=`${target.getBoundingClientRect().top-origin.top+8}px`;}
    };
    this.scheduleHeaders=()=>{cancelAnimationFrame(this.headerFrame);this.headerFrame=requestAnimationFrame(this.positionHeaders);};
    this.headerObserver=new ResizeObserver(()=>{this.scheduleHeaders();this.onLayout?.();});
    this.headerObserver.observe(container);container.addEventListener('pointermove',this.scheduleHeaders);
    // Lightweight Charts suppresses a second click inside its double-click
    // window, even when the pointer has moved to another candle.
    this.rangeDown=e=>{
      if(e.isPrimary&&e.button===0&&chart.chartElement().contains(e.target))
        this.rangePointer={id:e.pointerId,x:e.clientX,y:e.clientY};
    };
    this.rangeUp=e=>{
      const pointer=this.rangePointer;
      if(pointer?.id!==e.pointerId)return;
      this.rangePointer=null;
      if(Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)>8)return;
      if(this.volumeSelection){this.pickVolumeCandle(e);return;}
      // A plain click on the profile selects it (Delete removes it); elsewhere deselects.
      const point=this.panePoint(e);
      this.selectProfile(!!point&&!!this.volumeOverlay?.hit(point.x,point.y));
    };
    // After the first click a line follows the pointer to the second point (TradingView style).
    this.rangeMove=e=>{
      const selection=this.volumeSelection;
      if(!selection?.anchor||!this.volumeOverlay)return;
      const point=this.panePoint(e);
      if(!point)return;
      const scale=this.chart.timeScale(),logical=scale.coordinateToLogical(point.x);
      const x=logical===null?point.x:scale.logicalToCoordinate(Math.round(logical))??point.x;
      this.volumeOverlay.setPreview({...selection.anchor,x,y:point.y});
    };
    this.profileDblclick=e=>{
      // Quick clicks of a drawing tool (or on a drawing) land on the overlay; they are not a profile double-click.
      if(this.volumeSelection||e.target.closest?.('.drawing-overlay'))return;
      const point=this.panePoint(e),config=this.configs.find(item=>item.type==='fixedVolume'&&item.visible);
      if(point&&config&&this.volumeOverlay?.hit(point.x,point.y))this.openVolumeSettings(config.id);
    };
    // A selected profile is edited like a TradingView drawing: corners/edges change the range, the body moves it.
    this.profileDragStart=e=>{
      // An active drawing tool takes priority over editing the profile.
      if(!this.profileSelected||this.volumeSelection||!e.isPrimary||e.button!==0||!this.context||container.querySelector('.drawing-mode'))return;
      const point=this.panePoint(e),handle=point&&this.volumeOverlay?.handleAt(point.x,point.y);
      const config=this.configs.find(item=>item.type==='fixedVolume'&&item.visible&&item.rangeFrom);
      if(!handle||!config)return;
      e.preventDefault();e.stopPropagation();
      const scale=this.chart.timeScale(),timeframe=this.context.timeframe;
      this.profileDrag={handle,pointerId:e.pointerId,id:config.id,original:structuredClone(config),start:Math.round(scale.coordinateToLogical(point.x)??0),
        fromIndex:scale.timeToIndex(bucketStart(config.rangeFrom,timeframe),true),toIndex:scale.timeToIndex(bucketStart(config.rangeTo,timeframe),true),moved:false};
      container.setPointerCapture?.(e.pointerId);
      container.classList.add(handle==='move'?'dragging-profile':'resizing-profile');
    };
    this.profileDragMove=e=>{
      const drag=this.profileDrag;
      if(drag?.pointerId!==e.pointerId)return this.profileHover(e);
      const bounds=this.chart.chartElement().getBoundingClientRect();
      const x=e.clientX-bounds.left-this.chart.priceScale('left',0).width();
      const index=Math.round(this.chart.timeScale().coordinateToLogical(x)??drag.start);
      const config=this.configs.find(item=>item.id===drag.id);if(!config)return;
      const {source,cursor,timeframe}=this.context,last=this.candles.data().length-1;
      const time=i=>this.candles.dataByIndex(Math.max(0,Math.min(last,i)))?.time;
      let fromIndex=drag.fromIndex,toIndex=drag.toIndex;
      if(drag.handle==='left')fromIndex=Math.min(index,toIndex);
      else if(drag.handle==='right')toIndex=Math.max(index,fromIndex);
      else{const delta=Math.max(-fromIndex,Math.min(last-toIndex,index-drag.start));fromIndex+=delta;toIndex+=delta;}
      const from=time(fromIndex),to=time(toIndex);
      if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to))return;
      config.rangeFrom=from;
      config.rangeTo=Math.max(from,Math.min(bucketEnd(to,timeframe)-60,source[cursor].time));
      drag.moved=true;
      this.updateVolumeProfile();
    };
    this.profileDragEnd=e=>{
      const drag=this.profileDrag;
      if(drag?.pointerId!==e.pointerId)return;
      this.profileDrag=null;
      container.classList.remove('dragging-profile','resizing-profile');
      if(container.hasPointerCapture?.(e.pointerId))container.releasePointerCapture(e.pointerId);
      if(drag.moved)this.save();
    };
    this.profileHover=e=>{
      if(!this.profileSelected||this.volumeSelection||container.querySelector('.drawing-mode'))return container.classList.remove('profile-hover-move','profile-hover-resize');
      const point=this.panePoint(e),handle=point&&this.volumeOverlay?.handleAt(point.x,point.y);
      container.classList.toggle('profile-hover-move',handle==='move');
      container.classList.toggle('profile-hover-resize',handle==='left'||handle==='right');
    };
    container.addEventListener('pointerdown',this.profileDragStart,true);
    container.addEventListener('pointermove',this.profileDragMove);
    container.addEventListener('pointerup',this.profileDragEnd);
    container.addEventListener('pointercancel',this.profileDragEnd);
    container.addEventListener('pointerdown',this.rangeDown);
    container.addEventListener('pointerup',this.rangeUp);
    container.addEventListener('pointermove',this.rangeMove);
    container.addEventListener('dblclick',this.profileDblclick);
    document.querySelector('#open-indicators').onclick=()=>this.open();this.rebuild();
  }
  selectProfile(selected){
    const config=this.configs.find(item=>item.type==='fixedVolume'&&item.visible&&item.rangeFrom);
    selected=selected&&!!config;
    if(selected===!!this.profileSelected)return;
    this.profileSelected=selected;
    this.volumeOverlay?.setSelected(selected);
    this.onProfileSelect?.(selected);
  }
  // Undo history of everything on the chart managed here: indicators (add, remove, settings,
  // visibility) and the volume profile (range, moves, settings, deletion). save() records the change.
  undoIndicators(){
    const previous=this.history.pop();if(!previous)return false;
    this.selectProfile(false);this.cancelVolumeSelection();
    this.configs=structuredClone(previous);
    this.save({record:false});
    return true;
  }
  removeSelectedProfile(){
    if(!this.profileSelected)return false;
    this.selectProfile(false);
    this.configs=this.configs.filter(config=>config.type!=='fixedVolume');
    this.save();
    return true;
  }
  panePoint(event){
    const bounds=this.chart.chartElement().getBoundingClientRect();
    const x=event.clientX-bounds.left-this.chart.priceScale('left',0).width(),y=event.clientY-bounds.top;
    const pane=this.chart.paneSize(0);
    return x<0||x>=pane.width||y<0||y>=pane.height?null:{x,y};
  }
  // Settings the user saved as defaults for new profiles (everything except the range).
  volumeDefaults(){
    try{const saved=JSON.parse(localStorage.getItem('tradeReplay.volumeProfileDefaults')||'{}');const {id,rangeFrom,rangeTo,visible,...settings}=normalizeIndicator({...saved,type:'fixedVolume'});return settings;}
    catch{const {id,visible,...settings}=normalizeIndicator({type:'fixedVolume'});return settings;}
  }
  // TradingView-like FRVP dialog: Vstupy, Styl, Souřadnice; live preview, Zrušit/Ok.
  openVolumeSettings(id){
    const config=this.configs.find(item=>item.id===id&&item.type==='fixedVolume');if(!config)return;
    this.onPause();
    const original=structuredClone(config);
    const color=(key,label)=>({key,label,type:'color'}),check=(key,label)=>({key,label,type:'checkbox'});
    const tabs=[
      {label:'Vstupy',fields:[
        {key:'rowsLayout',label:'Rozložení řádků',type:'select',options:[['rows','Počet řádků'],['ticks','Ticků na řádek']]},
        {key:'rows',label:'Velikost řádku',type:'number',min:1,max:10000},
        {key:'volumeMode',label:'Objem',type:'select',options:[['updown','Nákup/Prodej'],['total','Celkový'],['delta','Delta']]},
        {key:'valueArea',label:'Oblast hodnoty (%)',type:'number',min:1,max:100},
        check('extendRight','Prodloužit doprava')]},
      {label:'Styl',fields:[
        color('upColor','Objem nahoru'),color('downColor','Objem dolů'),
        {key:'widthPercent',label:'Šířka (% rozsahu)',type:'number',min:5,max:100},
        {key:'placement',label:'Umístění',type:'select',options:[['left','Vlevo'],['right','Vpravo']]},
        check('showPoc','POC'),color('pocColor','Barva POC'),
        check('showValueArea','Oblast hodnoty (VAH/VAL)'),color('vaColor','Barva VAH/VAL')]},
      ...(config.rangeFrom?[{label:'Souřadnice',fields:[{key:'rangeFrom',label:'Začátek (UTC)',type:'datetime'},{key:'rangeTo',label:'Konec (UTC)',type:'datetime'}]}]:[]),
    ];
    const build=values=>{
      const next=normalizeIndicator({...config,...values,id:config.id,type:'fixedVolume'});
      if(original.rangeFrom){
        if(!Number.isSafeInteger(values.rangeFrom)||!Number.isSafeInteger(values.rangeTo)||values.rangeFrom>values.rangeTo)throw Error('Začátek musí být před koncem.');
        const latest=this.context?.source[this.context.cursor]?.time??values.rangeTo;
        next.rangeFrom=Math.min(values.rangeFrom,latest);next.rangeTo=Math.min(values.rangeTo,latest);
      }
      return next;
    };
    const replace=next=>{this.configs=this.configs.map(item=>item.id===config.id?next:item);this.updateVolumeProfile();};
    openObjectSettings({title:'Fixed Range Volume Profile',tabs,values:{...config},
      onPreview:values=>replace(build(values)),
      onCancel:()=>replace(original),
      onApply:values=>{replace(build(values));this.save();},
      extraAction:{label:'Uložit jako výchozí',done:'Uloženo jako výchozí pro nové profily.',run:values=>{
        const {id,rangeFrom,rangeTo,visible,...settings}=build(values);
        localStorage.setItem('tradeReplay.volumeProfileDefaults',JSON.stringify(settings));
      }}});
  }
  save({record=true}={}){
    // Only a finished range pick is one undo step; starting the pick is not recorded on its own.
    const now=JSON.stringify(this.configs);
    if(record&&!this.volumeSelection&&now!==this.savedConfigs){this.history.push(JSON.parse(this.savedConfigs));if(this.history.length>50)this.history.shift();this.onHistory?.();}
    if(!record||!this.volumeSelection)this.savedConfigs=now;
    if(this.profileSelected&&!this.configs.some(c=>c.type==='fixedVolume'&&c.visible&&c.rangeFrom))this.selectProfile(false);try{localStorage.setItem(this.key,JSON.stringify(this.configs));}catch{}this.rebuild();}
  rebuild(){
    if(this.volumeSelection&&!this.configs.some(config=>config.id===this.volumeSelection.id&&config.visible))this.cancelVolumeSelection();
    const range=this.chart.timeScale().getVisibleLogicalRange();
    const priceWeight=this.entries?this.chart.panes()[0].getStretchFactor():3;
    const paneWeights=new Map((this.entries||[]).filter(entry=>entry.pane)
      .map(entry=>[entry.config.id,entry.pane.getStretchFactor()]));
    for(const series of [...this.series].reverse())this.chart.removeSeries(series);
    this.series=[];this.entries=[];
    for(const config of this.configs.filter(c=>c.visible)){
      const def=INDICATORS[config.type];let pane=0;
      if(!def.overlay)pane=this.chart.addPane().paneIndex();
      if(config.type==='cot'){
        // Index: three 0–100 lines with 20/80 levels; Net: step lines of contracts with a zero line;
        // OI: open interest as a histogram.
        const keys=config.mode==='oi'?['openInterest']:COT_GROUPS.filter(({key})=>config.groups?.[key]!==false).map(({key})=>key);
        const series=keys.map(key=>{
          const group=COT_GROUPS.find(g=>g.key===key);
          return config.mode==='oi'
            ?this.chart.addSeries(HistogramSeries,{title:'Open interest',color:'#7f8ea3',priceLineVisible:false,priceFormat:{type:'volume'}},pane)
            :this.chart.addSeries(LineSeries,{title:group.name,color:group.color,lineWidth:2,lineType:LineType.WithSteps,priceLineVisible:false,
              priceFormat:config.mode==='index'?{type:'price',precision:1,minMove:.1}:{type:'volume'}},pane);
        });
        if(config.mode==='index'&&series[0]){
          for(const price of [20,50,80])series[0].createPriceLine({price,color:'#78859a80',lineWidth:1,lineStyle:2,axisLabelVisible:price!==50,title:''});
          series[0].applyOptions({autoscaleInfoProvider:()=>({priceRange:{minValue:-2,maxValue:102}})});
        }
        if(config.mode==='net'&&series[0])series[0].createPriceLine({price:0,color:'#78859a80',lineWidth:1,lineStyle:2,axisLabelVisible:false,title:''});
        this.series.push(...series);
        this.entries.push({config,series,keys,pane:this.chart.panes()[pane]});
        continue;
      }
      const plots=calculateIndicator(this.bars,config),series=plots.map(plot=>{
        const result=this.chart.addSeries(plot.kind==='histogram'?HistogramSeries:LineSeries,{color:plot.color,title:plot.name,lineWidth:2,priceLineVisible:false,lastValueVisible:true,crosshairMarkerVisible:plot.kind!=='histogram',priceFormat:{type:'price',precision:def.overlay||config.type==='atr'||config.type==='macd'?this.spec.precision:2,minMove:def.overlay||config.type==='atr'||config.type==='macd' ? this.spec.tickSize : .01}},pane);
        this.series.push(result);return result;
      });
      if(config.type==='rsi'||config.type==='stoch'){
        const levels=config.type==='rsi'?[30,50,70]:[20,80];
        for(const price of levels)series[0].createPriceLine({price,color:'#78859a80',lineWidth:1,lineStyle:2,axisLabelVisible:true,title:''});
        series[0].applyOptions({autoscaleInfoProvider:original=>({priceRange:oscillatorRange(original()?.priceRange,config.type==='rsi'?30:20,config.type==='rsi'?70:80)})});
        series[0].priceScale().applyOptions({scaleMargins:{top:.18,bottom:.1}});
      }
      if(config.type==='macd')series[0].createPriceLine({price:0,color:'#78859a80',lineWidth:1,lineStyle:2,axisLabelVisible:false,title:''});
      this.entries.push({config,plots,series,pane:!def.overlay?this.chart.panes()[pane]:null});
    }
    const panes=this.chart.panes(),extraHeight=Math.max(0,panes.length-1)*230;
    document.querySelector('.terminal-workspace').style.minHeight=`${630+extraHeight}px`;
    this.container.style.setProperty('--indicator-extra-height',`${extraHeight}px`);
    panes[0].setStretchFactor(priceWeight);
    for(const {config,pane} of this.entries)pane?.setStretchFactor(paneWeights.get(config.id)??1.8);
    this.headerObserver.disconnect();this.headerObserver.observe(this.container);
    for(const pane of panes.slice(1)){const el=pane.getHTMLElement();if(el)this.headerObserver.observe(el);}
    this.update(this.bars);if(range)this.chart.timeScale().setVisibleLogicalRange(range);this.onLayout?.();
    this.refreshCot();
  }
  update(bars,context=this.context){
    if(this.context&&context?.timeframe!==this.context.timeframe)this.cancelVolumeSelection();
    this.bars=bars;
    this.context=context;
    for(const entry of this.entries){
      if(entry.config.type==='cot'){
        const market=this.cotMarket(entry.config);
        const points=cotTimeline(bars,this.cotReports(entry.config,market));
        entry.cotPoints=points;
        entry.cotLatest=points.at(-1)?.report;
        entry.keys.forEach((key,i)=>entry.series[i].setData(points.map(({time,report})=>report.values[key]==null?{time}:{time,value:report.values[key]})));
        continue;
      }
      entry.plots=calculateIndicator(bars,entry.config);
      entry.plots.forEach((plot,index)=>entry.series[index].setData(bars.map((bar,i)=>{
        const value=plot.data[i];if(value===null)return {time:bar.time};
        return {time:bar.time,value,...(plot.kind==='histogram'?{color:value>=0?(i && value<plot.data[i-1]?'#80cbc4':'#26a69a'):(i && value>plot.data[i-1]?'#ef9a9a':'#ef5350')}:{})};
      })));
    }
    this.updateVolumeProfile();
    this.renderLegend();
  }
  cotMarket(config){
    return this.cotMarkets?.find(market=>market.key===config.market)||this.cotMarkets?.[0];
  }
  cotInverted(config,market=this.cotMarket(config)){
    return config.invert==='yes'||(config.invert!=='no'&&cotInvertsPair(this.spec.id,market?.key));
  }
  // Values of the chosen view for every report (cached; the index needs all earlier reports).
  cotReports(config,market){
    if(!market)return [];
    const invert=this.cotInverted(config,market),key=`${market.key}:${config.mode}:${config.lookback}:${invert}`;
    this.cotValueCache??=new Map();
    if(this.cotValueCache.get(key)?.source!==market.reports)this.cotValueCache.set(key,{source:market.reports,
      values:cotValues([...market.reports].sort((a,b)=>a.date.localeCompare(b.date)),{mode:config.mode,lookback:config.lookback,invert})
        .sort((a,b)=>a.availableAt-b.availableAt||a.date.localeCompare(b.date))});
    return this.cotValueCache.get(key).values;
  }
  async refreshCot(){
    if(this.cotState||!this.configs.some(config=>config.type==='cot'&&config.visible))return;
    this.cotState='loading';
    this.renderLegend();
    try{
      const result=await this.loadCot(this.spec.id);
      if(this.destroyed)return;
      this.cotMarkets=result.markets;
      this.cotState='ready';
    }catch{
      if(this.destroyed)return;
      this.cotState='error';
    }
    this.update(this.bars);
    if(this.cotState==='ready'&&this.cotMarkets.length)this.showCotChanges(true);
  }
  async showCotChanges(automatic=false){
    if(this.cotHistoryBusy)return;
    if(!automatic)this.onPause();
    this.cotHistoryBusy=true;
    this.renderLegend();
    const changes=()=>this.entries.find(item=>item.config.type==='cot')?.cotPoints
      .filter((point,index,points)=>point.report!==points[index-1]?.report)??[];
    try{
      if(changes().length<4)await this.loadChartHistory();
      if(this.destroyed)return;
      const entry=this.entries.find(item=>item.config.type==='cot');
      if(!entry)return;
      const reports=changes();
      if(reports.length<2){
        if(!automatic)this.onCotHistoryMessage('V dostupné cenové historii nejsou dvě různé hodnoty COT.');
        return;
      }
      const scale=this.chart.timeScale();
      const first=scale.timeToIndex(reports.at(-Math.min(4,reports.length)).time);
      const last=scale.timeToIndex(this.bars.at(-1).time);
      const current=scale.getVisibleLogicalRange();
      if(first!==null&&last!==null&&(!automatic||!current||current.from>first)){
        scale.setVisibleLogicalRange({from:first-1,to:last+Math.max(2,(last-first)*.04)});
      }
    }catch{
      if(!automatic&&!this.destroyed)this.onCotHistoryMessage('Starší ceny se nepodařilo načíst.');
    }finally{
      this.cotHistoryBusy=false;
      if(!this.destroyed)this.renderLegend();
    }
  }
  updateVolumeProfile(){
    const config=this.configs.find(item=>item.type==='fixedVolume'&&item.visible);
    if(!config?.rangeFrom||!this.context){
      this.volumeOverlay?.set(null);
      this.volumeResult=null;
      this.volumeCache=null;
      return;
    }
    const {source,cursor,timeframe}=this.context;
    const revealedTo=Math.min(config.rangeTo,source[cursor].time);
    const key=[config.rangeFrom,revealedTo,config.rows,config.rowsLayout,config.valueArea].join('/');
    if(this.volumeCache?.key!==key||this.volumeCache.source!==source){
      this.volumeResult=fixedRangeVolumeProfile(source,cursor,config,this.spec.tickSize);
      this.volumeCache={source,key};
    }
    this.volumeOverlay??=new VolumeProfileOverlay(this.chart,this.candles,this.spec.precision);
    this.volumeOverlay.set(this.volumeResult,timeframe,config);
  }
  startVolumeSelection(){
    let config=this.configs.find(item=>item.type==='fixedVolume');
    if(!config){
      if(this.configs.length>=12)throw Error('Nejprve odeber jeden z 12 aktivních indikátorů.');
      const defaults=this.volumeDefaults();
      config=normalizeIndicator({...defaults,type:'fixedVolume'});
      this.configs.push(config);
    }
    config.visible=true;
    this.onPause();
    this.onRangePick();
    this.volumeSelection={id:config.id};
    this.volumeOverlay??=new VolumeProfileOverlay(this.chart,this.candles,this.spec.precision);
    this.container.classList.add('selecting-volume-range');
    this.save();
  }
  cancelVolumeSelection(){
    if(!this.volumeSelection)return;
    this.volumeSelection=null;
    this.rangePointer=null;
    this.volumeOverlay?.setPreview(null);
    this.container.classList.remove('selecting-volume-range');
    this.renderLegend();
  }
  pickVolumeCandle(event){
    const selection=this.volumeSelection;
    if(!selection||!this.context)return;
    const point=this.panePoint(event);
    if(!point)return;
    const {x,y}=point;
    const index=this.chart.timeScale().coordinateToLogical(x);
    if(index===null)return;
    const time=this.candles.dataByIndex(Math.round(index))?.time;
    if(!Number.isSafeInteger(time))return;
    if(!selection.start){
      selection.start=time;
      const price=this.candles.coordinateToPrice(y);
      selection.anchor={time,price:price??this.candles.dataByIndex(Math.round(index))?.close};
      this.volumeOverlay?.setPreview({...selection.anchor});
      this.renderLegend();
      return;
    }
    const {source,cursor,timeframe}=this.context;
    const rangeFrom=Math.min(selection.start,time);
    const rangeTo=Math.min(bucketEnd(Math.max(selection.start,time),timeframe)-60,source[cursor].time);
    this.cancelVolumeSelection();
    this.configs=this.configs.map(config=>config.id===selection.id?{...config,rangeFrom,rangeTo}:config);
    this.save();
  }
  renderLegend(){
    this.legend.replaceChildren();this.paneHeaders.replaceChildren();this.headers=[];
    for(const config of this.configs){
      const el=document.createElement('div');el.className='indicator-chip';
      const label=document.createElement('button');label.type='button';label.style.color=config.color;
      const entry=this.entries.find(e=>e.config.id===config.id),value=entry?.plots?.[0]?.data.at(-1);
      if(config.type==='fixedVolume'){
        const pick=this.volumeSelection?.id===config.id?this.volumeSelection:null;
        const status=!config.visible?'skryto':pick?(pick.start?'Vyber druhou svíčku':'Vyber první svíčku')+' · Esc zruší':
          !config.rangeFrom?'vyber rozsah':this.volumeResult?`POC · ${this.volumeLabel}`:'v rozsahu chybí objem';
        label.textContent=`Fixed Range Volume Profile · ${status}`;
      }else if(config.type==='cot'){
        const market=this.cotMarket(config),latest=entry?.cotLatest;
        const status=!config.visible?'skryto':this.cotState==='error'?'zdroj nedostupný':this.cotState!=='ready'?'načítám…':
          !market?'pro instrument není COT':latest?latest.date:'čeká na dostupný report';
        const view=config.mode==='index'?`Index ${config.lookback}t`:config.mode==='net'?'Čisté pozice':'Open interest';
        label.textContent=`COT${market?' · '+market.name:''} · ${view}${market&&config.mode!=='oi'&&this.cotInverted(config,market)?' · obráceně':''} · ${status}`;
        if(entry){
          el.classList.add('cot-indicator-header');
          const values=document.createElement('div');values.className='cot-indicator-values';
          for(const key of entry.keys){
            const group=COT_GROUPS.find(g=>g.key===key)||{name:'Open interest',color:'#9aa6b6'};
            const item=document.createElement('span');
            item.style.color=group.color;
            const value=latest?.values?.[key];
            item.textContent=`${group.name}${value==null?'':' '+(config.mode==='index'?value.toFixed(1):contracts.format(value))}`;
            values.append(item);
          }
          if(market){
            const history=document.createElement('button');
            history.type='button';history.className='cot-history-button';
            history.textContent=this.cotHistoryBusy?'Načítám historii…':'Zobrazit změny COT';
            history.disabled=this.cotHistoryBusy;
            history.onclick=()=>this.showCotChanges();
            values.append(history);
          }
          el.append(values);
        }
      }else{
        label.textContent=config.type==='sessions'?`Sessions · ${config.visible?'místní čas + DST':'skryto'}`:`${INDICATORS[config.type].name} (${config.length||`${config.fast}, ${config.slow}, ${config.signal}`}) · ${!config.visible?'skryto':value==null?'čeká na historii':value.toFixed(['rsi','stoch'].includes(config.type)?2:this.spec.precision)}`;
      }
      const openSettings=()=>config.type==='fixedVolume'?this.openVolumeSettings(config.id):this.open(config.id);
      label.title='Nastavení indikátoru';label.onclick=openSettings;
      const settings=document.createElement('button');settings.type='button';settings.className='indicator-edit';settings.textContent='⚙';settings.setAttribute('aria-label',`Nastavit ${INDICATORS[config.type].name}`);settings.title='Nastavení indikátoru';settings.onclick=openSettings;
      const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.setAttribute('aria-label',`Odebrat ${INDICATORS[config.type].name}`);
      remove.onclick=()=>{this.configs=this.configs.filter(c=>c.id!==config.id);this.save();};el.append(label,settings,remove);
      if(entry?.pane){el.classList.add('indicator-pane-header');this.paneHeaders.append(el);this.headers.push({element:el,pane:entry.pane});}else this.legend.append(el);
    }
    // Like TradingView: the legend in the chart corner can be collapsed to "˅ N".
    const count=this.legend.childElementCount;
    if(count){
      const toggle=document.createElement('button');toggle.type='button';toggle.className='indicator-legend-toggle';
      toggle.innerHTML=`<svg viewBox="0 0 12 12" aria-hidden="true"><path d="${this.legendCollapsed?'m3 4.5 3 3 3-3':'m3 7.5 3-3 3 3'}"/></svg>${this.legendCollapsed?`<span>${count}</span>`:''}`;
      toggle.title=this.legendCollapsed?'Zobrazit indikátory':'Skrýt seznam indikátorů';toggle.setAttribute('aria-expanded',String(!this.legendCollapsed));
      toggle.onclick=()=>{this.legendCollapsed=!this.legendCollapsed;try{localStorage.setItem('tradeReplay.legendCollapsed',this.legendCollapsed?'1':'0');}catch{}this.renderLegend();};
      this.legend.classList.toggle('collapsed',this.legendCollapsed);this.legend.append(toggle);
    }
    this.legend.hidden=!count;this.positionHeaders();this.scheduleHeaders();
  }
  open(selected){
    this.onPause();document.querySelector('dialog')?.close();
    const dialog=document.createElement('dialog');dialog.className='indicator-dialog';dialog.setAttribute('aria-label','Indikátory');
    // TradingView layout: search on top, sections on the left, compact rows with a favourite star.
    const searchIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>';
    const tabIcon={favorites:'<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9Z"/>',library:'<path d="M4 20V10m4 10V6m4 14v-8m4 8V4m4 16v-6"/>',active:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m6 15 4-4 3 3 5-6"/>'};
    const tab=(id,label)=>`<button type="button" data-tab="${id}"><svg viewBox="0 0 24 24" aria-hidden="true">${tabIcon[id]}</svg><span>${label}</span></button>`;
    dialog.innerHTML=`<header><h2>Indikátory a metriky</h2><button type="button" class="indicator-close" aria-label="Zavřít indikátory">×</button></header>
      <label class="indicator-search">${searchIcon}<input type="search" placeholder="Hledat" aria-label="Hledat indikátor"></label>
      <div class="indicator-layout"><nav class="indicator-sidebar" aria-label="Sekce indikátorů"><div class="indicator-sidebar-title">Osobní</div>${tab('favorites','Oblíbené')}
      <div class="indicator-sidebar-title">Vestavěné</div>${tab('library','Technické')}<div class="indicator-sidebar-title">Graf</div>${tab('active','Na grafu')}</nav>
      <div class="indicator-dialog-body"></div></div>`;
    dialog.querySelector('.indicator-close').onclick=()=>dialog.close();
    const search=dialog.querySelector('.indicator-search input');let current='library';dialog.addEventListener('close',()=>{dialog.remove();if(this.dialog===dialog)this.dialog=null;});
    this.dialog=dialog;document.body.append(dialog);dialog.showModal();
    const render=tab=>{
      current=tab;
      dialog.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===tab);if(b.dataset.tab==='active')b.querySelector('span').textContent=`Na grafu${this.configs.length?` (${this.configs.length})`:''}`;});
      const body=dialog.querySelector('.indicator-dialog-body');body.replaceChildren();body.classList.toggle('indicator-list-view',tab!=='active');
      if(tab!=='active'){
        const favorites=favoriteIndicators(),query=search.value.trim().toLocaleLowerCase('cs');
        const items=Object.entries(INDICATORS).filter(([type,d])=>type!=='fixedVolume'&&(tab!=='favorites'||query||favorites.includes(type))&&(d.name+' '+d.description).toLocaleLowerCase('cs').includes(query));
        const head=document.createElement('div');head.className='indicator-list-head';head.innerHTML='<span></span><span>Název</span><span>Popis</span>';body.append(head);
        for(const [type,def] of items){
          const row=document.createElement('div');row.className='indicator-library-item';
          const star=document.createElement('button');star.type='button';star.className=`indicator-star${favorites.includes(type)?' active':''}`;star.textContent='★';
          star.title=favorites.includes(type)?'Odebrat z oblíbených':'Přidat do oblíbených';star.setAttribute('aria-pressed',String(favorites.includes(type)));
          star.onclick=()=>{toggleFavoriteIndicator(type);render(current);};
          const add=document.createElement('button');add.type='button';add.className='indicator-add';
          const name=document.createElement('strong');name.textContent=def.name;const desc=document.createElement('span');desc.textContent=def.description;add.append(name,desc);
          add.setAttribute('aria-label',`Přidat ${def.name}`);add.disabled=this.configs.length>=12||(type==='sessions'&&this.configs.some(c=>c.type===type));
          add.title=add.disabled?'Už je na grafu':'Přidat na graf';
          add.onclick=()=>{
            const c=normalizeIndicator({type});this.configs.push(c);this.save();
            if(type==='cot')dialog.close();
            else {selected=c.id;render('active');}
          };
          row.append(star,add);body.append(row);
        }
        if(!items.length){const empty=document.createElement('p');empty.className='indicator-empty';empty.textContent=tab==='favorites'&&!query?'Zatím nemáš oblíbené indikátory. Označ je hvězdičkou v sekci Technické.':'Žádný odpovídající indikátor.';body.append(empty);}
      }else{
        if(!this.configs.length){body.textContent='Zatím nemáš přidaný indikátor. Vyber ho v knihovně.';return;}
        for(const config of this.configs){
          const form=document.createElement('form');form.className='indicator-settings';form.dataset.id=config.id;
          const heading=document.createElement('h3');heading.textContent=INDICATORS[config.type].name;form.append(heading);
          const enabled=document.createElement('label');enabled.className='indicator-visible';const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=config.visible;enabled.append(checkbox,'Zobrazit na grafu');form.append(enabled);
          const grid=document.createElement('div');grid.className='indicator-settings-grid';form.append(grid);
          if(config.type==='fixedVolume'||config.type==='cot'){
            const note=document.createElement('p');note.className='muted small-text indicator-note';
            note.textContent=config.type==='fixedVolume'
              ? `Rozsah vybereš v levé liště pod Projekce a měření dvěma kliknutími do grafu. Dvojklik na profil otevře toto nastavení. ${this.volumeLabel} se odhaduje rozložením objemu minutové svíčky mezi její minimum a maximum.`
              : 'COT Index = poloha čisté pozice skupiny mezi minimem a maximem posledních N týdnů (0–100, počítá se jen z minulých reportů). Čisté pozice = long minus short v kontraktech. Open interest = všechny otevřené kontrakty. Report z úterý se v replayi objeví až po zveřejnění (pátek 20:30 UTC, ve svátkovém týdnu pondělí). „Vůči páru · Automaticky“ obrátí hodnoty, když je měna futures kotovaná měna páru (např. JPY u USD/JPY). Retailers = non-reportable. Indikátor můžeš přidat víckrát, třeba Index a Čisté pozice pod sebe.';
            grid.append(note);
          }
          if(config.type==='cot'){
            const select=(name,text,options,value)=>{
              const label=document.createElement('label');label.textContent=text;
              const input=document.createElement('select');input.name=name;
              for(const [v,l] of options){const option=document.createElement('option');option.value=v;option.textContent=l;input.append(option);}
              input.value=String(value);label.append(input);grid.append(label);
            };
            select('mode','Zobrazení',COT_MODES,config.mode);
            select('lookback','Index · období',[[26,'26 týdnů'],[52,'52 týdnů'],[156,'156 týdnů']],config.lookback);
            select('invert','Vůči páru',[['auto','Automaticky'],['yes','Obrátit'],['no','Neobracet']],config.invert);
            for(const group of COT_GROUPS){
              const label=document.createElement('label');label.className='indicator-check';
              const input=document.createElement('input');input.type='checkbox';input.name=`group-${group.key}`;input.checked=config.groups?.[group.key]!==false;
              label.append(input,group.name);grid.append(label);
            }
          }
          if(config.type==='cot'&&this.cotMarkets?.length>1){
            const label=document.createElement('label');label.textContent='CFTC trh';
            const select=document.createElement('select');select.name='market';
            for(const market of this.cotMarkets){
              const option=document.createElement('option');option.value=market.key;option.textContent=market.name;select.append(option);
            }
            select.value=this.cotMarket(config).key;
            label.append(select);grid.append(label);
          }
          if(config.type==='sessions'){
            grid.classList.add('session-settings-grid');
            const note=document.createElement('p');note.className='muted small-text';note.textContent='Po–Pá v místním čase trhu. Letní čas se převádí automaticky, nezávisle na pásmu grafu. Jde o obchodní seance forexu, nikoli burzovní RTH.';grid.append(note);
            for(const m of config.markets){const def=MARKET_SESSIONS.find(s=>s.id===m.id),row=document.createElement('div');row.className='session-settings-row';const label=document.createElement('label'),enabled=document.createElement('input');enabled.type='checkbox';enabled.name=`${m.id}-enabled`;enabled.checked=m.enabled;label.append(enabled,`${def.name} · ${def.zone}`);row.append(label);
              for(const key of ['start','end']){const field=document.createElement('label');field.textContent=key==='start'?'Od':'Do';const input=document.createElement('input');input.type='time';input.required=true;input.name=`${m.id}-${key}`;input.value=m[key];field.append(input);row.append(field);}grid.append(row);}
            for(const [key,text,type]of [['color','Barva rámečků','color'],['opacity','Výplň (%)','number']]){const label=document.createElement('label');label.textContent=text;const input=document.createElement('input');input.type=type;input.name=key;input.value=config[key];if(type==='number'){input.min=0;input.max=20;input.required=true;}label.append(input);grid.append(label);}
          }
          for(const key of config.type==='fixedVolume'?[]:Object.keys(INDICATORS[config.type].defaults)){
            const label=document.createElement('label');label.textContent=fields[key];
            const input=document.createElement(key==='source'?'select':'input');input.name=key;
            if(key==='source')for(const source of SOURCES){const option=document.createElement('option');option.value=source;option.textContent=source;input.append(option);}
            else{input.type=key==='color'?'color':'number';if(key!=='color'){input.min=key==='rows'?'5':key==='multiplier'?'0.1':key==='smoothing'&&config.type==='rsi'?'0':'1';input.max={rows:'120',valueArea:'100',multiplier:'10'}[key]||'500';input.step=key==='multiplier'?'0.1':'1';input.required=true;}}
            input.value=config[key];label.append(input);grid.append(label);
          }
          const error=document.createElement('p');error.className='form-error';error.setAttribute('role','alert');form.append(error);
          if(config.type==='fixedVolume'){
            const more=document.createElement('button');more.type='button';more.className='text-button';more.style.gridColumn='1/-1';more.style.justifySelf='start';
            more.textContent='Otevřít nastavení profilu…';more.onclick=()=>{dialog.close();this.openVolumeSettings(config.id);};grid.append(more);
          }
          const actions=document.createElement('div');actions.className='indicator-settings-actions';const apply=document.createElement('button');apply.type='submit';apply.textContent='Použít nastavení';
          const remove=document.createElement('button');remove.type='button';remove.textContent='Odebrat';remove.onclick=()=>{this.configs=this.configs.filter(c=>c.id!==config.id);this.save();render('active');};actions.append(remove,apply);form.append(actions);
          if(config.type==='cot'&&this.cotState==='error'){
            const retry=document.createElement('button');retry.type='button';retry.textContent='Načíst znovu';
            retry.onclick=()=>{this.cotState=null;this.refreshCot();dialog.close();};actions.prepend(retry);
          }
          form.onsubmit=e=>{e.preventDefault();try{const raw={...config,...Object.fromEntries(new FormData(form)),visible:checkbox.checked};if(config.type==='sessions')raw.markets=config.markets.map(m=>({id:m.id,enabled:form.elements[`${m.id}-enabled`].checked,start:form.elements[`${m.id}-start`].value,end:form.elements[`${m.id}-end`].value}));if(config.type==='cot')raw.groups=Object.fromEntries(COT_GROUPS.map(({key})=>[key,form.elements[`group-${key}`].checked]));const next=normalizeIndicator(raw);this.configs=this.configs.map(c=>c.id===config.id?next:c);this.save();error.textContent='Nastavení použito.';}catch(e){error.textContent=e.message;}};
          checkbox.onchange=()=>{const current=this.configs.find(c=>c.id===config.id);if(current)current.visible=checkbox.checked;this.save();};body.append(form);
        }
        if(selected)body.querySelector(`[data-id="${selected}"]`)?.scrollIntoView({block:'nearest'});
      }
    };
    dialog.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>render(b.dataset.tab));
    search.oninput=()=>render(current==='active'?'library':current);
    render(selected?'active':favoriteIndicators().length?'favorites':'library');
    if(!selected)search.focus();
  }
  destroy(){this.destroyed=true;this.dialog?.close();this.volumeOverlay?.destroy();this.headerObserver.disconnect();cancelAnimationFrame(this.headerFrame);this.container.removeEventListener('pointerdown',this.rangeDown);this.container.removeEventListener('pointerup',this.rangeUp);this.container.removeEventListener('pointermove',this.rangeMove);this.container.removeEventListener('dblclick',this.profileDblclick);this.container.removeEventListener('pointerdown',this.profileDragStart,true);this.container.removeEventListener('pointermove',this.profileDragMove);this.container.removeEventListener('pointerup',this.profileDragEnd);this.container.removeEventListener('pointercancel',this.profileDragEnd);this.container.removeEventListener('pointermove',this.scheduleHeaders);this.paneHeaders.remove();this.legend.remove();}
}
