import { instrument,roundPrice,distanceText } from './instruments.js';
import { bucketStart, bucketEnd } from './engine.js';
import { candleSnap } from './drawing-magnet.js';
import { validateDrawings,drawingStyle,pointCount } from './drawing-model.js';
import { shapeMarkup,DEFAULT_COLORS,strokeAttrs,TOOL_PRESETS,drawingName } from './drawing-shapes.js';
export { DEFAULT_COLORS,strokeAttrs };
import { openObjectSettings } from './settings-dialog.js';
import { fibSettings,FIB_OPTIONS } from './fib-settings.js';

const svgNS = 'http://www.w3.org/2000/svg';

// A new Long/Short projection: entry at the click, SL and TP the same distance away (R:R 1:1).
// Prices a drawing shows on the right axis when "Cena na cenové ose" is on.
export function axisPrices(d){
  if(d.kind==='position')return [{price:d.target,color:'#2f8f7c'},{price:d.entry,color:'#5d6b7d'},{price:d.stop,color:'#b5545a'}];
  if(d.kind==='horizontal')return [{price:d.price,color:d.color||'#b08a57'}];
  if(d.kind==='rectangle')return [{price:d.price,color:d.color||'#4f74a6'},{price:d.endPrice,color:d.color||'#4f74a6'}];
  if(['vertical','dateRange'].includes(d.kind))return [];
  return [d.price,d.endPrice,d.price3].filter(Number.isFinite).map(price=>({price,color:d.color||'#b08a57'}));
}

// Extends the segment start→end to the pane edges (TradingView "Extend").
export function extendSegment(x1,y1,x2,y2,extend,width){
  if(!extend||extend==='none'||x1===x2)return [x1,y1,x2,y2];
  const slope=(y2-y1)/(x2-x1);
  let [lx,ly,rx,ry]=x1<=x2?[x1,y1,x2,y2]:[x2,y2,x1,y1];
  if(extend==='left'||extend==='both'){ly+=(0-lx)*slope;lx=0;}
  if(extend==='right'||extend==='both'){ry+=(width-rx)*slope;rx=width;}
  return [lx,ly,rx,ry];
}
const span=seconds=>{
  const minutes=Math.round(Math.abs(seconds)/60),d=Math.floor(minutes/1440),h=Math.floor(minutes%1440/60),m=minutes%60;
  return [d&&`${d}d`,h&&`${h}h`,(m||(!d&&!h))&&`${m}m`].filter(Boolean).join(' ');
};
// Trendline statistics: price change, percent, distance, bars and time span.
export function lineStats(d,spec,bars){
  const change=d.endPrice-d.price,percent=change/d.price*100,sign=change>=0?'+':'−';
  const compact=`${sign}${Math.abs(change).toFixed(spec.precision)} (${sign}${Math.abs(percent).toFixed(2)} %)`;
  if(d.stats!=='values')return compact;
  return `${compact} · ${distanceText(Math.abs(change),spec)} · ${bars} svíček, ${span(d.endTime-d.time)}`;
}

export function positionAt(p,side,distance,timeframe,round=v=>v){
  const direction=side==='buy'?1:-1;
  return {id:crypto.randomUUID(),kind:'position',side,time:p.time,endTime:p.time+(bucketEnd(p.time,timeframe)-p.time)*18,
    entry:p.price,stop:round(p.price-direction*distance),target:round(p.price+direction*distance)};
}

// Annotation anchors are market timestamps/prices, never viewport pixels. The SVG is a
// projection over the chart; it follows zoom, scroll, price-scale changes and resizing.
export class ChartDrawings {
  constructor({ container, chart, series, drawings = [], onSelect, onChange, onTool, onError, onPlaceOrder, onRender, instrumentSpec }) {
    Object.assign(this,{container,chart,series,onSelect,onChange,onTool,onError,onPlaceOrder,onRender,onHistory:arguments[0].onHistory});
    this.instrumentSpec=instrumentSpec||instrument();
    this.drawings = structuredClone(drawings); this.tool = 'select'; this.selected = null; this.data = [];
    this.magnet=false;this.keepDrawing=false;this.locked=false;this.hidden=false;
    this.history=[];this.committed=structuredClone(this.drawings);
    this.svg = document.createElementNS(svgNS,'svg'); this.svg.classList.add('drawing-overlay');
    this.svg.setAttribute('aria-label','Nákresy a plánované pozice');
    container.append(this.svg);
    this.orderButton=document.createElement('button');
    this.orderButton.type='button';this.orderButton.className='setup-place-order';this.orderButton.textContent='Place order';
    this.orderButton.setAttribute('aria-label','Place order — připravit příkaz ze setupu');this.orderButton.hidden=true;
    this.orderButton.addEventListener('pointerdown',e=>e.stopPropagation());
    this.orderButton.onclick=()=>{const d=this.selection();if(d?.kind==='position' && !this.draft)this.onPlaceOrder?.(d);};
    container.append(this.orderButton);
    this.settingsButton=document.createElement('button');
    this.settingsButton.type='button';this.settingsButton.className='drawing-settings-button';this.settingsButton.textContent='⚙';
    this.settingsButton.title='Nastavení nákresu';this.settingsButton.setAttribute('aria-label','Nastavení nákresu');this.settingsButton.hidden=true;
    this.settingsButton.addEventListener('pointerdown',e=>e.stopPropagation());
    this.settingsButton.onclick=()=>this.openSettings();
    container.append(this.settingsButton);
    // Pointer capture during the first click retargets the dblclick to the SVG itself; fall back to the selection.
    this.dblclick=e=>{const id=e.target.closest?.('[data-drawing]')?.dataset.drawing??(e.target===this.svg?this.selected:null);if(id&&this.tool==='select'){this.selected=id;this.openSettings();}};
    this.svg.addEventListener('dblclick',this.dblclick);
    this.down = e => this.pointerDown(e); this.move = e => this.pointerMove(e); this.up = e => this.pointerUp(e);
    this.svg.addEventListener('pointerdown',this.down);
    this.svg.addEventListener('pointermove',this.move);
    this.svg.addEventListener('pointerup',this.up);
    this.svg.addEventListener('pointercancel',this.up);
    this.shiftKey=e=>{
      if(e.key!=='Shift' || !this.lastPointer)return;
      if(this.draft?.kind==='line' || this.drag)this.pointerMove({...this.lastPointer,shiftKey:e.type==='keydown'});
    };
    document.addEventListener('keydown',this.shiftKey);document.addEventListener('keyup',this.shiftKey);
    this.changeRange = () => this.schedule();
    chart.timeScale().subscribeVisibleLogicalRangeChange(this.changeRange);
    this.observer = new ResizeObserver(this.changeRange); this.observer.observe(container);
    this.wheel = e => {
      const surface=this.chart.chartElement();
      // Drawings and floating buttons sit beside the chart surface in the DOM.
      // Forward their wheel input to the chart's native zoom/scroll handler.
      if(!surface.contains(e.target)) {
        const forwarded=new WheelEvent('wheel',{bubbles:true,cancelable:true,
          deltaX:e.deltaX,deltaY:e.deltaY,deltaZ:e.deltaZ,deltaMode:e.deltaMode,
          clientX:e.clientX,clientY:e.clientY,screenX:e.screenX,screenY:e.screenY,
          ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,altKey:e.altKey,metaKey:e.metaKey});
        if(!surface.dispatchEvent(forwarded))e.preventDefault();
      }
      this.schedule();
    }; container.addEventListener('wheel',this.wheel,{passive:false});
    this.chartMove = () => this.schedule(); container.addEventListener('pointermove',this.chartMove);
    this.outsideSetup=e=>{
      if(this.tool==='select' && this.selected && !e.target.closest('[data-drawing],.setup-place-order,.drawing-settings-button'))this.select(null);
    };
    container.addEventListener('pointerdown',this.outsideSetup,true);
  }
  roundPrice(value){return roundPrice(value,this.instrumentSpec||instrument());}
  // Default SL/TP distance: about 12 % of the visible price height, at least one tick.
  positionDistance(p){
    const height=this.chart.paneSize?.(0).height??300,other=this.series.coordinateToPrice(p.y+height*.12);
    return Math.max(this.instrumentSpec.tickSize,other===null?this.instrumentSpec.tickSize*10:Math.abs(p.price-other));
  }
  destroy() {
    cancelAnimationFrame(this.frame); this.observer.disconnect();
    this.chart.timeScale().unsubscribeVisibleLogicalRangeChange(this.changeRange);
    this.container.removeEventListener('wheel',this.wheel); this.container.removeEventListener('pointermove',this.chartMove);
    this.container.removeEventListener('pointerdown',this.outsideSetup,true);
    document.removeEventListener('keydown',this.shiftKey);document.removeEventListener('keyup',this.shiftKey);
    this.svg.remove();this.orderButton.remove();this.settingsButton.remove();
  }
  context(data,timeframe) { this.data=data; this.timeframe=timeframe; this.schedule(); }
  setTool(tool) {
    this.draft=null;this.snapPoint=null; this.tool=tool;
    if(tool!=='select') {this.selected=null;this.onSelect?.(null);}
    this.svg.classList.toggle('drawing-mode',tool !== 'select');
    this.onTool?.(tool); this.render();
  }
  selection() { return this.draft || this.drawings.find(d=>d.id===this.selected) || null; }
  select(id) { this.selected=id; this.onSelect?.(this.selection()); this.render(); }
  // Per-drawing settings dialog (like TradingView): style, extension, stats and coordinates.
  openSettings(){
    const d=this.drawings.find(item=>item.id===this.selected);if(!d)return;
    if(this.locked){this.onError?.('Nákresy jsou uzamčené.');return;}
    const step=this.instrumentSpec.tickSize,price=(key,label)=>({key,label,type:'number',step,min:step});
    const time=(key,label)=>({key,label,type:'datetime'});
    const style=d.kind==='position'?[]:[
      ...(d.kind==='text'?[{key:'text',label:'Text',type:'text'}]:[]),
      {key:'color',label:'Barva',type:'color'},
      {key:'width',label:'Tloušťka',type:'select',options:[[1,'1 px'],[2,'2 px'],[3,'3 px'],[4,'4 px']]},
      {key:'lineStyle',label:'Styl čáry',type:'select',options:[['solid','Plná'],['dashed','Čárkovaná'],['dotted','Tečkovaná']]},
    ];
    if(d.kind==='line')style.push(
      {key:'extend',label:'Prodloužit',type:'select',options:[['none','Neprodlužovat'],['left','Doleva'],['right','Doprava'],['both','Oběma směry']]},
      {key:'middlePoint',label:'Střední bod',type:'checkbox'});
    const isFib=d.kind==='fib'||d.kind==='fibext';
    if(isFib){
      style[0].label='Barva spojnice';style[1].label='Tloušťka úrovní';style[2].label='Styl úrovní';
      style.push(
        {key:'extend',label:'Prodloužit',type:'select',options:[['none','Neprodlužovat'],['left','Doleva'],['right','Doprava'],['both','Oběma směry']]},
        {key:'levels',type:'fibLevels'},
        {key:'useOneColor',colorKey:'oneColor',label:'Jedna barva',type:'checkColor'},
        {key:'background',rangeKey:'opacity',label:'Pozadí',type:'checkRange'},
        {key:'reverse',label:'Obrátit',type:'checkbox'},
        {key:'showPrices',label:'Ceny',type:'checkbox'},
        {key:'showLevels',label:'Úrovně',type:'select',options:[['values','Hodnoty'],['percent','Procenta'],['hidden','Skryté']]},
        {keys:['labelAlign','labelPosition'],label:'Popisky',type:'selectPair',options:[[['left','Vlevo'],['center','Uprostřed'],['right','Vpravo']],[['top','Nad čarou'],['middle','Na čáře'],['bottom','Pod čarou']]]},
        {key:'fontSize',label:'Velikost písma',type:'select',options:FIB_OPTIONS.fontSize.map(n=>[n,String(n)])});
    }
    if(!['vertical','dateRange'].includes(d.kind))style.push({key:'axisLabel',label:pointCount(d.kind)>1?'Ceny na cenové ose':'Cena na cenové ose',type:'checkbox'});
    if(d.kind==='line')style.push({label:'Info',type:'heading'},
      {key:'stats',label:'Statistiky',type:'select',options:[['hidden','Skryté'],['compact','Kompaktní'],['values','Hodnoty']]},
      {key:'statsPosition',label:'Pozice statistik',type:'select',options:[['right','Vpravo'],['left','Vlevo'],['center','Uprostřed']]},
      {key:'alwaysStats',label:'Statistiky vždy zobrazit',type:'checkbox'});
    const coordinates=d.kind==='position'?[price('target','Take profit'),price('entry','Vstup'),price('stop','Stop loss'),time('time','Začátek (UTC)'),time('endTime','Konec (UTC)')]
      :d.kind==='horizontal'?[price('price','Cena')]
      :d.kind==='vertical'?[time('time','Čas (UTC)')]
      :pointCount(d.kind)===1?[price('price','Cena'),time('time','Čas (UTC)')]
      :[price('price','Cena 1'),time('time','Čas 1 (UTC)'),price('endPrice','Cena 2'),time('endTime','Čas 2 (UTC)'),
        ...(pointCount(d.kind)===3?[price('price3','Cena 3'),time('time3','Čas 3 (UTC)')]:[])];
    const original=structuredClone(d);
    const values={width:1,lineStyle:'solid',extend:'none',stats:'hidden',statsPosition:'right',...(isFib?fibSettings(original):{}),...original,color:original.color||DEFAULT_COLORS[d.kind],axisLabel:!!original.axisLabel,middlePoint:!!original.middlePoint,alwaysStats:!!original.alwaysStats};
    if(isFib){values.levels=structuredClone(fibSettings(original).levels);values.useOneColor=!!original.oneColor;values.oneColor=original.oneColor||'#2962ff';}
    const build=v=>{
      const next={id:d.id,kind:d.kind,...(d.side?{side:d.side}:{})};
      for(const key of ['time','endTime','time3','entry','stop','target','price','endPrice','price3'])if(key in original)next[key]=key.includes('ime')?v[key]:this.roundPrice(v[key]);
      if(d.kind==='text')next.text=v.text;
      if(v.axisLabel)next.axisLabel=true;
      Object.assign(next,drawingStyle({...v,kind:d.kind,width:Number(v.width),...(isFib?{oneColor:v.useOneColor?v.oneColor:null,fontSize:Number(v.fontSize)}:{})}));
      return validateDrawings([next])[0];
    };
    const replace=next=>{for(const key of Object.keys(d))delete d[key];Object.assign(d,next);this.onSelect?.(d);this.render();};
    openObjectSettings({title:drawingName(d),wide:isFib,tabs:[...(style.length?[{label:'Styl',fields:style}]:[]),{label:'Souřadnice',fields:coordinates}],values,
      onPreview:v=>replace(build(v)),
      onCancel:()=>replace(structuredClone(original)),
      onApply:v=>{replace(build(v));this.commit();}});
  }
  removeSelected() {
    if(this.locked)return;
    if (this.draft) { this.setTool('select'); return; }
    if (!this.selected) return;
    this.drawings=this.drawings.filter(d=>d.id!==this.selected); this.selected=null;
    this.onSelect?.(null); this.commit(); this.render();
  }
  updateSelected(patch,save=false) {
    if(this.locked)return;
    const d=this.selection(); if (!d || d.kind!=='position') return;
    const changed={...d,...patch}, direction=d.side==='buy'?1:-1;
    if (direction*(changed.entry-changed.stop)<=0 || direction*(changed.target-changed.entry)<=0) return;
    Object.assign(d,changed); this.render(); if(save && !this.draft) this.commit();
  }
  commit() {
    if(JSON.stringify(this.committed)!==JSON.stringify(this.drawings)){
      this.history.push(this.committed);if(this.history.length>50)this.history.shift();
      this.committed=structuredClone(this.drawings);
      this.onHistory?.();
    }
    this.onChange?.(structuredClone(this.drawings));
  }
  undo() {
    if(this.locked || !this.history.length)return;
    this.draft=null;this.selected=null;this.drawings=this.history.pop();this.committed=structuredClone(this.drawings);
    this.setTool('select');this.onSelect?.(null);this.onChange?.(structuredClone(this.drawings));this.render();
  }
  schedule() { cancelAnimationFrame(this.frame); this.frame=requestAnimationFrame(()=>this.render()); }
  point(e, snap = this.magnet) {
    const rect=this.container.getBoundingClientRect(), x=e.clientX-rect.left, y=e.clientY-rect.top;
    const paneHeight=this.chart.paneSize?.(0).height ?? rect.height-28;
    if(x<0 || x>rect.width-75 || y<0 || y>paneHeight || !this.data.length) return null;
    let price=this.series.coordinateToPrice(y);const logical=this.chart.timeScale().coordinateToLogical(x);
    if(price===null || logical===null || price<=0) return null;
    let index=Math.round(logical);const last=this.data.at(-1);
    const snapped=snap?candleSnap(this.data,index,x,y,i=>this.chart.timeScale().logicalToCoordinate(i),p=>this.series.priceToCoordinate(p)):null;
    if(snapped){price=snapped.price;index=snapped.index;}
    let time=this.data[Math.max(0,Math.min(index,this.data.length-1))].time;
    if(index>=this.data.length) {
      const offset=index-this.data.length+1;
      if(this.timeframe==='1M') { const d=new Date(last.time*1000); time=Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+offset,1)/1000; }
      else time=last.time+offset*(bucketEnd(last.time,this.timeframe)-last.time);
    }
    return {x:snapped?.x ?? x,y:snapped?.y ?? y,time,price:this.roundPrice(price),snapped:Boolean(snapped)};
  }
  x(time) {
    if(!this.data.length) return null;
    const target=bucketStart(time,this.timeframe), last=this.data.at(-1);
    let index;
    if(target>last.time) {
      let offset=(target-last.time)/(bucketEnd(last.time,this.timeframe)-last.time);
      if(this.timeframe==='1M') { const a=new Date(target*1000), b=new Date(last.time*1000); offset=(a.getUTCFullYear()-b.getUTCFullYear())*12+a.getUTCMonth()-b.getUTCMonth(); }
      index=this.data.length-1+offset;
    } else {
      let lo=0,hi=this.data.length;
      while(lo<hi) {const mid=(lo+hi)>>1; if(this.data[mid].time<target)lo=mid+1;else hi=mid;}
      index=Math.min(lo,this.data.length-1);
    }
    return this.chart.timeScale().logicalToCoordinate(index);
  }
  pointerDown(e) {
    if(e.button!==0) return;
    this.lastPointer={clientX:e.clientX,clientY:e.clientY};
    const p=this.point(e); if(!p) return;
    const hit=e.target.closest('[data-drawing]');
    if(this.tool==='select') {
      if(!hit) return;
      e.preventDefault(); e.stopPropagation();
      this.selected=hit.dataset.drawing;
      // The SVG is re-rendered on every press, so the browser never fires dblclick; detect it here.
      const last=this.lastPress,now=performance.now();
      this.lastPress={id:this.selected,time:now,x:e.clientX,y:e.clientY};
      if(last?.id===this.selected&&now-last.time<450&&Math.hypot(e.clientX-last.x,e.clientY-last.y)<8){this.lastPress=null;this.onSelect?.(this.selection());this.openSettings();return;}
      if(this.locked){this.onSelect?.(this.selection());this.render();return;}
      const d=this.selection(); this.drag={ id:d.id,handle:hit.dataset.handle || 'move',start:this.point(e,false),original:structuredClone(d),pointer:e.pointerId };
      this.svg.setPointerCapture(e.pointerId); this.onSelect?.(d); this.render(); return;
    }
    e.preventDefault(); e.stopPropagation();
    if(this.locked || this.hidden){this.onError?.('Nejprve odemkni a zobraz nákresy.');return;}
    if(this.drawings.length>=100) { this.onError?.('Session může obsahovat nejvýše 100 nákresů.');return; }
    const preset=TOOL_PRESETS[this.tool]||{kind:this.tool};
    if(pointCount(preset.kind)===1 && preset.kind!=='position') {
      // One-click tools (horizontal/vertical/cross lines, markers, text, price label).
      const d={id:crypto.randomUUID(),...preset,time:p.time,price:p.price,...(preset.kind==='text'?{text:'Text'}:{})}; this.drawings.push(d);this.selected=d.id;
      if(!this.keepDrawing)this.setTool('select');this.onSelect?.(d);this.commit();this.render();
      if(d.kind==='text')this.openSettings();
      return;
    }
    if(['long','short'].includes(this.tool)) {
      // Like TradingView: one click places a 1:1 setup; SL and TP zones are then edited separately.
      const d=positionAt(p,this.tool==='long'?'buy':'sell',this.positionDistance(p),this.timeframe,v=>this.roundPrice(v));
      this.drawings.push(d);this.selected=d.id;
      if(!this.keepDrawing)this.setTool('select');this.onSelect?.(d);this.commit();this.render();return;
    }
    if(!this.draft) {
      this.draft={id:crypto.randomUUID(),...preset,time:p.time,endTime:p.time,price:p.price,endPrice:p.price};
      this.onSelect?.(this.draft);this.render();return;
    }
    if(this.draft.stage3){this.draft.time3=p.time;this.draft.price3=p.price;delete this.draft.stage3;}
    else {
      this.draft.endTime=p.time;this.draft.endPrice=this.draft.kind==='line' && e.shiftKey?this.draft.price:p.price;
      // Three-point tools (channel, Fibonacci extension, triangle) take one more click.
      if(pointCount(this.draft.kind)===3){Object.assign(this.draft,{stage3:true,time3:p.time,price3:p.price});this.render();return;}
    }
    const d=this.draft;this.draft=null;this.drawings.push(d);this.selected=d.id;
    if(!this.keepDrawing)this.setTool('select');this.onSelect?.(d);this.commit();this.render();
  }
  pointerMove(e) {
    this.lastPointer={clientX:e.clientX,clientY:e.clientY};
    let p=this.point(e);this.snapPoint=p?.snapped?p:null;if(!p){this.render();return;}
    if(this.drag) {
      const d=this.selection(), original=this.drag.original;
      // When moving an entire shape, snap its anchor rather than the arbitrary
      // spot inside the rectangle where the user grabbed it.
      if(this.drag.handle==='move') {
        const raw=this.point(e,false),anchorPrice=original.kind==='position'?original.entry:original.price;
        const rect=this.container.getBoundingClientRect();
        const anchorX=this.x(original.time),anchorY=this.series.priceToCoordinate(anchorPrice);
        if(raw && anchorX!==null && anchorY!==null) {
          const anchor=this.point({clientX:rect.left+anchorX+raw.x-this.drag.start.x,clientY:rect.top+anchorY+raw.y-this.drag.start.y});
          if(anchor){p={...anchor,price:anchor.price-anchorPrice+this.drag.start.price,time:anchor.time-original.time+this.drag.start.time};this.snapPoint=anchor.snapped?anchor:null;}
        }
      }
      // Shift keeps prices fixed: whole drawings and the setup entry then move only horizontally.
      const lockPrice=e.shiftKey && ['move','entry'].includes(this.drag.handle);
      if(lockPrice)this.snapPoint=null;
      const dy=lockPrice?0:p.price-this.drag.start.price, dt=p.time-this.drag.start.time;
      if(d.kind==='position') {
        const dir=d.side==='buy'?1:-1;
        if(this.drag.handle==='stop') d.stop=this.roundPrice(dir===1?Math.min(p.price,d.entry-this.instrumentSpec.tickSize):Math.max(p.price,d.entry+this.instrumentSpec.tickSize));
        else if(this.drag.handle==='target') d.target=this.roundPrice(dir===1?Math.max(p.price,d.entry+this.instrumentSpec.tickSize):Math.min(p.price,d.entry-this.instrumentSpec.tickSize));
        else if(this.drag.handle==='end') d.endTime=Math.max(d.time+60,p.time);
        else if(this.drag.handle==='entry') {
          const tick=this.instrumentSpec.tickSize,low=Math.min(d.stop,d.target)+tick,high=Math.max(d.stop,d.target)-tick;
          d.entry=lockPrice?original.entry:this.roundPrice(Math.min(high,Math.max(low,p.price)));
          d.time=Math.max(1,Math.min(original.endTime-60,p.time));
        }
        else { d.entry=this.roundPrice(original.entry+dy);d.stop=this.roundPrice(original.stop+dy);d.target=this.roundPrice(original.target+dy);d.time=Math.max(1,original.time+dt);d.endTime=Math.max(1,original.endTime+dt); }
      } else if(this.drag.handle==='side-start')d.time=p.time;
      else if(this.drag.handle==='side-end')d.endTime=p.time;
      else if(this.drag.handle==='side-top')d.price=p.price;
      else if(this.drag.handle==='side-bottom')d.endPrice=p.price;
      else if(this.drag.handle==='corner-a'){d.time=p.time;d.endPrice=p.price;}
      else if(this.drag.handle==='third'){d.time3=p.time;d.price3=p.price;}
      else if(this.drag.handle==='corner-b'){d.endTime=p.time;d.price=p.price;}
      else if(this.drag.handle==='end') {d.endTime=p.time;d.endPrice=d.kind==='line' && e.shiftKey?original.price:p.price;if(d.kind==='line' && e.shiftKey)this.snapPoint=null;}
      else if(this.drag.handle==='start') {d.time=p.time;d.price=d.kind==='line' && e.shiftKey?original.endPrice:p.price;if(d.kind==='line' && e.shiftKey)this.snapPoint=null;}
      else {d.time=Math.max(1,original.time+dt);d.price=this.roundPrice(original.price+dy);if(d.endTime){d.endTime=Math.max(1,original.endTime+dt);d.endPrice=this.roundPrice(original.endPrice+dy);}
        if(Number.isFinite(original.time3)){d.time3=Math.max(1,original.time3+dt);d.price3=this.roundPrice(original.price3+dy);}}
      this.onSelect?.(d);this.render();return;
    }
    if(!this.draft){this.render();return;}
    if(this.draft.stage3){this.draft.time3=p.time;this.draft.price3=p.price;this.render();return;}
    this.draft.endTime=p.time;this.draft.endPrice=this.draft.kind==='line' && e.shiftKey?this.draft.price:p.price;if(this.draft.kind==='line' && e.shiftKey)this.snapPoint=null;
    this.render();
  }
  pointerUp(e) {
    if(!this.drag)return;
    this.drag=null;this.snapPoint=null; if(this.svg.hasPointerCapture(e.pointerId))this.svg.releasePointerCapture(e.pointerId);
    this.commit(); this.render();
  }
  placeSettings(x,y,width,height){
    if(this.drag)return;
    this.settingsButton.hidden=false;
    const left=Math.max(4,Math.min(x+6,width-30)),top=Math.max(4,Math.min(y-30,height-30));
    this.settingsButton.style.left=`${left}px`;this.settingsButton.style.top=`${top}px`;
  }
  render() {
    this.orderButton.hidden=true;this.settingsButton.hidden=true;
    if(!this.data.length)return;
    const width=this.container.clientWidth-76, height=this.chart.paneSize(0).height;
    this.svg.style.height=`${height}px`;
    this.svg.setAttribute('viewBox',`0 0 ${this.container.clientWidth} ${height}`);
    const axisLabels=[];
    let markup=`<defs><clipPath id="drawing-clip"><rect width="${Math.max(0,width)}" height="${Math.max(0,height)}"/></clipPath></defs><g clip-path="url(#drawing-clip)">`;
    for(const d of (this.hidden?[]:[...this.drawings,...(this.draft?[this.draft]:[])])) {
      const x=this.x(d.time), endX=this.x(d.endTime || d.time), selected=d.id===this.selected || d===this.draft;
      if(x===null || endX===null)continue;
      // A selected (active) setup always shows its TP, entry and SL on the price axis, like TradingView.
      if((d.axisLabel && d!==this.draft) || (selected && d.kind==='position'))axisLabels.push(...axisPrices(d));
      const attrs=`data-drawing="${d.id}"`, handle=(cx,cy,key,cursor)=>`<circle ${attrs} data-handle="${key}" cx="${cx}" cy="${cy}" r="8" class="drawing-handle-hit"${cursor?` style="cursor:${cursor}"`:''}/><circle ${attrs} data-handle="${key}" cx="${cx}" cy="${cy}" r="3.25" class="drawing-handle"/>`;
      const text=(tx,ty,label,color)=>`<text x="${tx}" y="${ty}" fill="${color}" class="drawing-label">${label}</text>`;
      if(d.kind==='position') {
        const entry=this.series.priceToCoordinate(d.entry),stop=this.series.priceToCoordinate(d.stop),target=this.series.priceToCoordinate(d.target);
        if([entry,stop,target].some(v=>v===null))continue;
        const left=Math.min(x,endX),right=Math.max(x+24,endX),w=right-left;
        if(selected && !this.draft && !this.drag && right>=0 && left<=width && Math.max(entry,stop,target)>=0 && Math.min(entry,stop,target)<=height) {
          this.orderButton.hidden=false;
          this.orderButton.style.left=`${Math.max(8,Math.min(left+8,width-112))}px`;
          this.orderButton.style.top=`${Math.max(8,Math.min(Math.min(entry,stop,target)-37,height-38))}px`;
        }
        markup+=`<g ${attrs} class="drawing-shape ${selected?'is-selected':''}"><rect ${attrs} x="${left}" y="${Math.min(entry,stop)}" width="${w}" height="${Math.abs(stop-entry)}" fill="#e776782d" stroke="none"/><rect ${attrs} x="${left}" y="${Math.min(entry,target)}" width="${w}" height="${Math.abs(target-entry)}" fill="#40b8a12d" stroke="none"/><line ${attrs} x1="${left}" x2="${right}" y1="${entry}" y2="${entry}" stroke="#c3cedd"/>`;
        const rr=Math.abs(d.target-d.entry)/Math.abs(d.entry-d.stop);
        const targetLabel=d.side==='buy'?Math.min(entry,target)+15:Math.max(entry,target)-7;
        const stopLabel=d.side==='buy'?Math.max(entry,stop)-7:Math.min(entry,stop)+15;
        // Texts of an inactive setup stay hidden; they show when it is selected or hovered (CSS).
        markup+='<g class="position-labels">';
        markup+=text(left+7,targetLabel,`TP ${d.target.toFixed(this.instrumentSpec.precision)} · R:R 1:${rr.toFixed(2)}`,'#7bd0b6');
        markup+=text(left+7,stopLabel,`SL ${d.stop.toFixed(this.instrumentSpec.precision)} · ${distanceText(Math.abs(d.entry-d.stop),this.instrumentSpec)}`,'#f0a0a2');
        markup+=text(left+7,entry-6,`${d.side==='buy'?'LONG':'SHORT'} ${d.entry.toFixed(this.instrumentSpec.precision)}`,'#d5dfeb');
        markup+='</g>';
        const edge=(y,key)=>`<line ${attrs} data-handle="${key}" x1="${left}" x2="${right}" y1="${y}" y2="${y}" class="drawing-edge-hit"/>`;
        markup+=edge(stop,'stop')+edge(target,'target');
        if(selected && !this.draft)this.placeSettings(right,Math.min(entry,stop,target),width,height);
        if(selected)markup+=handle(left,entry,'entry')+handle(left,stop,'stop')+handle(left,target,'target')+handle(right,entry,'end');
        markup+='</g>';
      } else {
        const y=this.series.priceToCoordinate(d.price), y2=this.series.priceToCoordinate(d.endPrice || d.price);if(y===null||y2===null)continue;
        const color=d.color||DEFAULT_COLORS[d.kind],hit=(a,b,c,e)=>`<line ${attrs} x1="${a}" y1="${b}" x2="${c}" y2="${e}" class="drawing-shape line-hit" stroke="transparent" style="stroke-width:${Math.max(8,(d.width||1)+6)}"/>`;
        if(d.kind==='horizontal')markup+=`<line x1="0" x2="${width}" y1="${y}" y2="${y}" ${strokeAttrs(d)} pointer-events="none"/>`+hit(0,y,width,y)+text(12,y-7,d.price.toFixed(this.instrumentSpec.precision),color);
        else if(d.kind==='line'){
          const [lx,ly,rx,ry]=extendSegment(x,y,endX,y2,d.extend,width);
          markup+=`<line x1="${lx}" y1="${ly}" x2="${rx}" y2="${ry}" ${strokeAttrs(d)} pointer-events="none"/>`+hit(lx,ly,rx,ry);
          if(d.middlePoint)markup+=`<circle cx="${(x+endX)/2}" cy="${(y+y2)/2}" r="3" fill="${color}" pointer-events="none"/>`;
          if(d.stats&&d.stats!=='hidden'&&(selected||d.alwaysStats)){
            const spacing=this.chart.timeScale().options().barSpacing||1,label=lineStats(d,this.instrumentSpec,Math.round(Math.abs(endX-x)/spacing));
            const [right,rightY,left,leftY]=endX>=x?[endX,y2,x,y]:[x,y,endX,y2];
            const [tx,ty,anchor]=d.statsPosition==='left'?[left-10,leftY+4,'end']:d.statsPosition==='center'?[(x+endX)/2,Math.min(y,y2)-10,'middle']:[right+10,rightY+4,'start'];
            markup+=`<text x="${tx}" y="${ty}" text-anchor="${anchor}" fill="#d5dfeb" class="drawing-label drawing-stats">${label}</text>`;
          }
        }
        else if(d.kind==='rectangle')markup+=`<rect ${attrs} x="${Math.min(x,endX)}" y="${Math.min(y,y2)}" width="${Math.max(1,Math.abs(endX-x))}" height="${Math.max(1,Math.abs(y2-y))}" fill="${color}29" ${strokeAttrs(d)} class="drawing-shape"/>`;
        else {
          // Other TradingView tools are drawn by drawing-shapes.js.
          const x3=Number.isFinite(d.time3)?this.x(d.time3):null,y3=Number.isFinite(d.price3)?this.series.priceToCoordinate(d.price3):null;
          const shape=shapeMarkup(d,{x,endX,x3,y,y2,y3,attrs,width,height,spec:this.instrumentSpec,selected,draft:d===this.draft,
            barSpacing:this.chart.timeScale().options().barSpacing,priceY:price=>this.series.priceToCoordinate(price)});
          markup+=shape.markup;if(shape.settings)this.placeSettings(...shape.settings,width,height);
          for(const [hx,hy,key,cursor] of shape.handles)markup+=handle(hx,hy,key,cursor);
          continue;
        }
        if(selected && !this.draft)this.placeSettings(d.kind==='horizontal'?width-40:Math.max(x,endX),Math.min(y,y2),width,height);
        // Rectangle corners get the diagonal cursor matching where the corner actually is.
        const corner=(cx,cy)=>d.kind==='rectangle'?((cx-(x+endX)/2)*(cy-(y+y2)/2)>=0?'nwse-resize':'nesw-resize'):undefined;
        if(selected)markup+=handle(x,y,'start',corner(x,y))+(d.kind!=='horizontal'?handle(endX,y2,'end',corner(endX,y2)):'');
        // Like TradingView: the middle of the left/right edge stretches the zone horizontally only.
        // All four corners resize freely, edge midpoints stretch one side only (like TradingView).
        if(selected && !this.draft && d.kind==='rectangle')markup+=handle(x,y2,'corner-a',corner(x,y2))+handle(endX,y,'corner-b',corner(endX,y))
          +handle(x,(y+y2)/2,'side-start')+handle(endX,(y+y2)/2,'side-end')+handle((x+endX)/2,y,'side-top')+handle((x+endX)/2,y2,'side-bottom');
      }
    }
    if(this.magnet && !this.hidden && !this.locked && this.snapPoint && (this.draft || this.drag || this.tool!=='select'))markup+=`<circle cx="${this.snapPoint.x}" cy="${this.snapPoint.y}" r="4" fill="#1670ff33" stroke="#66adff" stroke-width="1.5" pointer-events="none"/>`;
    markup+='</g>';
    // Price labels sit on the right price axis, outside the pane clip.
    for(const label of axisLabels){
      const y=this.series.priceToCoordinate(label.price);if(y===null||y<0||y>height)continue;
      markup+=`<g class="drawing-axis-label" pointer-events="none"><rect x="${width+1}" y="${y-9}" width="74" height="18" rx="2" fill="${label.color}"/><text x="${width+38}" y="${y+4}" text-anchor="middle">${label.price.toFixed(this.instrumentSpec.precision)}</text></g>`;
    }
    this.svg.innerHTML=markup;
    this.onRender?.();
  }
}
