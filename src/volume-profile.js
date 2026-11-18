import { bucketStart } from './engine.js';

function firstMinute(bars,time,end){
  let low=0,high=end;
  while(low<high){
    const mid=(low+high)>>>1;
    if(bars[mid].time<time)low=mid+1;
    else high=mid;
  }
  return low;
}

export const MAX_PROFILE_ROWS=1000;
export function fixedRangeVolumeProfile(bars,cursor,{rangeFrom,rangeTo,rows,valueArea,rowsLayout='rows'},tickSize){
  const limit=Math.min(cursor+1,bars.length);
  const start=firstMinute(bars,rangeFrom,limit),end=firstMinute(bars,rangeTo+60,limit);
  if(start>=end)return null;
  let min=Infinity,max=-Infinity;
  for(let i=start;i<end;i++){
    min=Math.min(min,bars[i].low);
    max=Math.max(max,bars[i].high);
  }
  // "Number of rows" splits the range evenly; "Ticks per row" uses a fixed price step.
  let step=rowsLayout==='ticks'?rows*tickSize:Math.max((max-min)/rows,tickSize);
  if((max-min)/step>MAX_PROFILE_ROWS)step=(max-min)/MAX_PROFILE_ROWS;
  const count=rowsLayout==='ticks'?Math.ceil((max-min)/step-1e-9):Math.min(rows,Math.ceil((max-min)/step));
  const bins=Array.from({length:Math.max(1,Math.min(MAX_PROFILE_ROWS,count))},(_,i)=>({
    low:min+i*step,high:min+(i+1)*step,up:0,down:0
  }));
  const index=price=>Math.max(0,Math.min(bins.length-1,Math.floor((price-min)/step)));
  let total=0;
  for(let i=start;i<end;i++){
    const {open,close,low,high,volume}=bars[i];
    if(!Number.isFinite(volume)||volume<=0)continue;
    total+=volume;
    const side=close>=open?'up':'down',first=index(low),last=index(high);
    if(first===last){bins[first][side]+=volume;continue;}
    for(let row=first;row<=last;row++){
      const bin=bins[row];
      bin[side]+=volume*Math.max(0,Math.min(high,bin.high)-Math.max(low,bin.low))/(high-low);
    }
  }
  if(!total)return null;
  const volume=bin=>bin.up+bin.down;
  const poc=bins.reduce((best,bin,i)=>volume(bin)>volume(bins[best])?i:best,0);
  let low=poc,high=poc,covered=volume(bins[poc]);
  while(covered<total*valueArea/100&&(low>0||high<bins.length-1)){
    if(low>0&&(high===bins.length-1||volume(bins[low-1])>=volume(bins[high+1])))covered+=volume(bins[--low]);
    else covered+=volume(bins[++high]);
  }
  return {bins,poc,low,high,total,from:bars[start].time,to:bars[end-1].time};
}

export class VolumeProfileOverlay {
  constructor(chart,series,precision){
    this.chart=chart;
    this.series=series;
    this.precision=precision;
    // Drawn above candles (semi-transparent) like TradingView, so the profile stays readable.
    this.view={zOrder:()=> 'top',renderer:()=>this.profile||this.preview?{draw:target=>this.draw(target)}:null};
    series.attachPrimitive(this);
  }
  paneViews(){return [this.view];}
  attached({requestUpdate}){this.requestUpdate=requestUpdate;}
  set(profile,timeframe,style={}){
    this.profile=profile;
    this.timeframe=timeframe;
    this.style=style;
    this.requestUpdate?.();
  }
  // Range picking preview: anchor point at the first click and a line to the pointer.
  setSelected(selected){
    this.selected=selected;
    this.requestUpdate?.();
  }
  setPreview(preview){
    this.preview=preview;
    this.requestUpdate?.();
  }
  // Pane-coordinate box of the drawn profile, used to open its settings on double-click.
  hit(x,y){
    const b=this.bounds;
    return !!b&&x>=Math.min(b.left,b.barsLeft??b.left)&&x<=Math.max(b.right,b.barsRight??b.right)&&y>=b.top&&y<=b.bottom;
  }
  // Which part of a selected profile is under the pointer: a corner (left/right edge of the range) or the body.
  handleAt(x,y){
    const b=this.bounds;if(!b)return null;
    for(const [hx,name] of [[b.left,'left'],[b.right,'right']])
      for(const hy of [b.top,b.bottom])if(Math.hypot(x-hx,y-hy)<=9)return name;
    if(Math.abs(x-b.left)<=4&&y>=b.top&&y<=b.bottom)return 'left';
    if(Math.abs(x-b.right)<=4&&y>=b.top&&y<=b.bottom)return 'right';
    return this.hit(x,y)?'move':null;
  }
  destroy(){this.series.detachPrimitive(this);}
  drawPreview(target){
    const {time,price,x:endX,y:endY}=this.preview;
    const x=this.chart.timeScale().timeToCoordinate(time),y=this.series.priceToCoordinate(price);
    if(x===null||y===null)return;
    target.useMediaCoordinateSpace(({context:ctx,mediaSize})=>{
      ctx.save();
      ctx.strokeStyle='#7694bc';ctx.lineWidth=1;
      ctx.globalAlpha=.55;
      for(const lineX of endX===undefined?[x]:[x,endX]){ctx.beginPath();ctx.moveTo(lineX,0);ctx.lineTo(lineX,mediaSize.height);ctx.stroke();}
      ctx.globalAlpha=1;
      if(endX!==undefined){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(endX,endY);ctx.stroke();}
      ctx.fillStyle='#101419';ctx.strokeStyle='#4f8cff';ctx.lineWidth=1.5;
      for(const [px,py] of endX===undefined?[[x,y]]:[[x,y],[endX,endY]]){ctx.beginPath();ctx.arc(px,py,5,0,Math.PI*2);ctx.fill();ctx.stroke();}
      ctx.restore();
    });
  }
  draw(target){
    if(this.preview)this.drawPreview(target);
    this.bounds=null;
    if(!this.profile)return;
    const {bins,poc,low,high,from,to}=this.profile;
    const scale=this.chart.timeScale();
    const a=scale.timeToCoordinate(bucketStart(from,this.timeframe)),b=scale.timeToCoordinate(bucketStart(to,this.timeframe));
    if(a===null||b===null)return;
    target.useMediaCoordinateSpace(({context:ctx,mediaSize})=>{
      // Edges pass through the first and last candle wicks (centres), like TradingView.
      const left=a,right=b;
      if(right<=0||left>=mediaSize.width)return;
      const s={volumeMode:'updown',widthPercent:40,placement:'left',upColor:'#40b8a1',downColor:'#e77678',showPoc:true,pocColor:'#dfb17b',showValueArea:true,vaColor:'#8eabc8',...this.style};
      const width=Math.max(14,(right-left)*s.widthPercent/100);
      const parts=bin=>s.volumeMode==='total'?[[bin.up+bin.down,s.upColor]]:s.volumeMode==='delta'?[[Math.abs(bin.up-bin.down),bin.up>=bin.down?s.upColor:s.downColor]]:[[bin.up,s.upColor],[bin.down,s.downColor]];
      const peak=Math.max(...bins.map(bin=>parts(bin).reduce((sum,[value])=>sum+value,0)))||1;
      const fromRight=s.placement==='right',barsLeft=fromRight?right-width:left,barsRight=fromRight?right:left+width;
      const y=price=>this.series.priceToCoordinate(price);
      ctx.save();
      for(const [i,bin] of bins.entries()){
        const top=y(bin.high),bottom=y(bin.low);
        if(top===null||bottom===null)continue;
        ctx.globalAlpha=i>=low&&i<=high?.9:.6;
        let offset=0;
        for(const [value,color] of parts(bin)){
          const size=width*value/peak;
          ctx.fillStyle=color;ctx.fillRect(fromRight?right-offset-size:left+offset,top,size,Math.max(1,bottom-top-1));
          offset+=size;
        }
      }
      ctx.globalAlpha=1;
      const edges=[y(bins.at(-1).high),y(bins[0].low)].filter(value=>value!==null);
      if(edges.length===2)this.bounds={left,right,barsLeft,barsRight,top:Math.min(...edges),bottom:Math.max(...edges)};
      // Selected profile: dashed frame and corner handles like a selected drawing.
      if(this.selected&&this.bounds){
        const b=this.bounds;
        ctx.strokeStyle='#4f8cff';ctx.lineWidth=1;ctx.setLineDash([4,3]);
        ctx.strokeRect(b.left,b.top,b.right-b.left,b.bottom-b.top);
        ctx.strokeStyle='#4f8cff';
        ctx.setLineDash([]);ctx.fillStyle='#101419';ctx.lineWidth=1.5;
        for(const [hx,hy] of [[b.left,b.top],[b.right,b.top],[b.left,b.bottom],[b.right,b.bottom]]){ctx.beginPath();ctx.arc(hx,hy,4,0,Math.PI*2);ctx.fill();ctx.stroke();}
      }
      const lines=[...(s.showValueArea?[['VAH',bins[high].high,s.vaColor]]:[]),...(s.showPoc?[['POC',(bins[poc].low+bins[poc].high)/2,s.pocColor]]:[]),...(s.showValueArea?[['VAL',bins[low].low,s.vaColor]]:[])];
      ctx.font='10px sans-serif';
      for(const [label,price,color] of lines){
        const level=y(price);
        if(level===null||level<0||level>mediaSize.height)continue;
        const end=s.extendRight?mediaSize.width:Math.max(right,barsRight);
        ctx.strokeStyle=color;ctx.fillStyle=color;ctx.setLineDash(label==='POC'?[]:[4,3]);
        ctx.beginPath();ctx.moveTo(left,level);ctx.lineTo(end,level);ctx.stroke();
        const text=label+' '+price.toFixed(this.precision);
        const x=Math.max(2,Math.min(s.extendRight?mediaSize.width-ctx.measureText(text).width-6:end+4,mediaSize.width-ctx.measureText(text).width-4));
        ctx.fillText(text,x,Math.max(10,level-3));
      }
      ctx.restore();
    });
  }
}
