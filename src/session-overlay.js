import {sessionBoxes} from './market-sessions.js';
import {bucketStart} from './engine.js';

export class SessionOverlay{
  constructor({chart,container,series}){
    Object.assign(this,{chart,container,series});this.groups=[];
    this.root=document.createElementNS('http://www.w3.org/2000/svg','svg');this.root.classList.add('market-session-overlay');this.root.setAttribute('aria-label','Obchodní seance');this.root.setAttribute('role','img');container.append(this.root);
    this.schedule=()=>{if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=null;this.render();});};
    this.chart.timeScale().subscribeVisibleLogicalRangeChange(this.schedule);
    this.observer=new ResizeObserver(this.schedule);this.observer.observe(container);
    container.addEventListener('pointermove',this.schedule);container.addEventListener('wheel',this.schedule,{passive:true});
  }
  update(bars,cursor,timeframe,configs){
    this.timeframe=timeframe;
    const active=configs.filter(c=>c.type==='sessions'&&c.visible);
    const key=JSON.stringify(active);
    if(this.source!==bars||this.cursor!==cursor||this.key!==key){this.source=bars;this.cursor=cursor;this.key=key;this.groups=active.map(config=>({config,boxes:sessionBoxes(bars,cursor,config)}));}
    this.schedule();
  }
  render(){
    const {width,height}=this.chart.paneSize(0);this.root.setAttribute('width',width);this.root.setAttribute('height',height);this.root.setAttribute('viewBox',`0 0 ${width} ${height}`);
    const scale=this.chart.timeScale(),range=scale.getVisibleLogicalRange();
    const spacing=range?width/Math.max(1,range.to-range.from):6;
    const pieces=[];
    for(const {config,boxes} of this.groups)for(const box of boxes){
      const left=scale.timeToCoordinate(bucketStart(box.firstTime,this.timeframe)),right=scale.timeToCoordinate(bucketStart(box.lastTime,this.timeframe));
      if(left===null||right===null||right+spacing<0||left-spacing>width)continue;
      const high=this.series.priceToCoordinate(box.high),low=this.series.priceToCoordinate(box.low);if(high===null||low===null)continue;
      const x=Math.max(0,left-spacing/2),r=Math.min(width,right+spacing/2),y=Math.min(high,low),h=Math.max(2,Math.abs(low-high)),w=Math.max(1,r-x);
      pieces.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${config.color}" fill-opacity="${config.opacity/100}" stroke="${config.color}" stroke-opacity="0.48" stroke-width="1" ${box.partial?'stroke-dasharray="4 3"':''}/>`);
      if(w>1){const tx=x+5,ty=Math.max(12,y+12),name=box.name;pieces.push(`<rect x="${tx-2}" y="${ty-10}" width="${name.length*6.2+6}" height="14" rx="2" fill="#101419" fill-opacity="0.8"/><text x="${tx+1}" y="${ty}" fill="${config.color}" font-size="10" font-family="Segoe UI,sans-serif">${name}</text>`);}
    }
    this.root.innerHTML=pieces.join('');
  }
  destroy(){cancelAnimationFrame(this.frame);this.chart.timeScale().unsubscribeVisibleLogicalRangeChange(this.schedule);this.observer.disconnect();this.container.removeEventListener('pointermove',this.schedule);this.container.removeEventListener('wheel',this.schedule);this.root.remove();}
}
