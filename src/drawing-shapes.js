// SVG rendering of the TradingView-like drawing tools (everything except Long/Short positions).
// Every shape is anchored to market time/price; this file only projects those points to pixels.
import { distanceText } from './instruments.js';
import {fibLevels,fibSettings,fibLabel} from './fib-settings.js';

export const DRAWING_NAMES={
  line:'Trendová čára',ray:'Paprsek',extended:'Prodloužená čára',horizontal:'Vodorovná čára',hray:'Vodorovný paprsek',
  vertical:'Svislá čára',cross:'Křížová čára',channel:'Paralelní kanál',fib:'Fibonacci retracement',fibext:'Fibonacci extension',
  rectangle:'Obdélník / zóna',ellipse:'Elipsa',triangle:'Trojúhelník',text:'Text',arrow:'Šipka',arrowUp:'Značka šipka nahoru',
  arrowDown:'Značka šipka dolů',priceLabel:'Cenový štítek',priceRange:'Cenové rozpětí',dateRange:'Časové rozpětí',measure:'Rozpětí data a ceny',
};
// Tools that create an existing kind with preset options.
export const TOOL_PRESETS={ray:{kind:'line',extend:'right'},extended:{kind:'line',extend:'both'}};
export function drawingName(d){
  if(d.kind==='position')return d.side==='buy'?'Long pozice':'Short pozice';
  if(d.kind==='line'&&d.extend==='right')return DRAWING_NAMES.ray;
  if(d.kind==='line'&&d.extend==='both')return DRAWING_NAMES.extended;
  return DRAWING_NAMES[d.kind]||'Nákres';
}

export const DEFAULT_COLORS={line:'#d9b17e',horizontal:'#d9b17e',hray:'#d9b17e',vertical:'#d9b17e',cross:'#d9b17e',arrow:'#d9b17e',
  rectangle:'#759fd3',ellipse:'#c47fd5',triangle:'#e0a458',channel:'#5b9cf6',fib:'#9aa4b2',fibext:'#9aa4b2',text:'#e6edf5',
  arrowUp:'#26a69a',arrowDown:'#ef5350',priceLabel:'#5b9cf6',priceRange:'#5b9cf6',dateRange:'#5b9cf6',measure:'#5b9cf6'};

// Fibonacci levels (TradingView-like defaults and settings) live in fib-settings.js.
// Retracement: 0 at the second point, 1 at the first. Extension: measured from the third point.
export {fibLevels};
const span=seconds=>{
  const minutes=Math.round(Math.abs(seconds)/60),d=Math.floor(minutes/1440),h=Math.floor(minutes%1440/60),m=minutes%60;
  return [d&&`${d}d`,h&&`${h}h`,(m||(!d&&!h))&&`${m}m`].filter(Boolean).join(' ');
};
// Text of the measuring tools (price change, bars and time span).
export function measureText(d,spec,bars){
  const change=d.endPrice-d.price,sign=change>=0?'+':'−',percent=Math.abs(change/d.price*100).toFixed(2);
  const priceText=`${sign}${Math.abs(change).toFixed(spec.precision)} (${sign}${percent} %) · ${distanceText(Math.abs(change),spec)}`;
  const timeText=`${bars} svíček · ${span(d.endTime-d.time)}`;
  return d.kind==='priceRange'?[priceText]:d.kind==='dateRange'?[timeText]:[priceText,timeText];
}
const esc=value=>String(value).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
export function strokeAttrs(d){
  const width=d.width||1.2,color=d.color||DEFAULT_COLORS[d.kind];
  const dash=d.lineStyle==='dashed'?` stroke-dasharray="${width*5} ${width*3}"`:d.lineStyle==='dotted'?` stroke-dasharray="0 ${width*2.5}" stroke-linecap="round"`:'';
  return `stroke="${color}" style="stroke-width:${width}"${dash}`;
}
const arrowHead=(x1,y1,x2,y2,size,color)=>{
  const a=Math.atan2(y2-y1,x2-x1),p=s=>`${x2-size*Math.cos(a+s)},${y2-size*Math.sin(a+s)}`;
  return `<polygon points="${x2},${y2} ${p(.42)} ${p(-.42)}" fill="${color}" pointer-events="none"/>`;
};
// Label with a dark background (measuring tools, price label).
const boxLabel=(cx,cy,lines,color)=>{
  const w=Math.max(...lines.map(l=>l.length))*5.9+16,h=lines.length*15+8;
  return `<g pointer-events="none"><rect x="${cx-w/2}" y="${cy}" width="${w}" height="${h}" rx="4" fill="${color}" opacity=".92"/>${lines.map((l,i)=>`<text x="${cx}" y="${cy+16+i*15}" text-anchor="middle" class="drawing-measure-text">${esc(l)}</text>`).join('')}</g>`;
};

// Returns {markup, settings:[x,y] for the ⚙ button, handles:[[x,y,key,cursor]]}, or null when off screen.
export function shapeMarkup(d,ctx){
  const {x,endX,x3,y,y2,y3,attrs,width,height,spec,barSpacing,selected,draft}=ctx;
  const color=d.color||DEFAULT_COLORS[d.kind]||'#d9b17e',stroke=strokeAttrs(d),prec=spec.precision;
  const hit=(a,b,c,e)=>`<line ${attrs} x1="${a}" y1="${b}" x2="${c}" y2="${e}" class="drawing-shape line-hit" stroke="transparent" style="stroke-width:${Math.max(8,(d.width||1)+6)}"/>`;
  const seg=(a,b,c,e,extra='')=>`<line x1="${a}" y1="${b}" x2="${c}" y2="${e}" ${stroke}${extra} pointer-events="none"/>`;
  const label=(tx,ty,text,fill=color,anchor='start')=>`<text x="${tx}" y="${ty}" fill="${fill}" text-anchor="${anchor}" class="drawing-label">${esc(text)}</text>`;
  const has3=x3!==null&&y3!==null;
  const left=Math.min(x,endX),right=Math.max(x,endX),top=Math.min(y,y2),bottom=Math.max(y,y2);
  let markup='',settings=[right,top];
  const handles=[[x,y,'start']];
  const two=()=>handles.push([endX,y2,'end']);
  switch(d.kind){
    case 'hray':markup=seg(x,y,width,y)+hit(x,y,width,y)+label(x+8,y-7,d.price.toFixed(prec));settings=[x,y];break;
    case 'vertical':{
      markup=seg(x,0,x,height)+hit(x,0,x,height);settings=[x,24];
      handles[0]=[x,Math.max(10,Math.min(height-10,y)),'start'];break;
    }
    case 'cross':markup=seg(0,y,width,y)+seg(x,0,x,height)+hit(0,y,width,y)+hit(x,0,x,height)+label(12,y-7,d.price.toFixed(prec));settings=[x,y];break;
    case 'arrow':markup=seg(x,y,endX,y2)+arrowHead(x,y,endX,y2,9+(d.width||1)*2,color)+hit(x,y,endX,y2);two();break;
    case 'ellipse':
      markup=`<ellipse ${attrs} cx="${(x+endX)/2}" cy="${(y+y2)/2}" rx="${Math.max(1,(right-left)/2)}" ry="${Math.max(1,(bottom-top)/2)}" fill="${color}29" ${stroke} class="drawing-shape"/>`;two();break;
    case 'triangle':
      if(!has3){markup=seg(x,y,endX,y2)+hit(x,y,endX,y2);two();break;}
      markup=`<polygon ${attrs} points="${x},${y} ${endX},${y2} ${x3},${y3}" fill="${color}29" ${stroke} stroke-linejoin="round" class="drawing-shape"/>`;
      two();handles.push([x3,y3,'third']);settings=[Math.max(right,x3),Math.min(top,y3)];break;
    case 'channel':{
      if(!has3){markup=seg(x,y,endX,y2)+hit(x,y,endX,y2);two();break;}
      // The third point sets the distance of the parallel line (in price, so it follows zoom).
      const at=endX===x?y:y+(y2-y)*(x3-x)/(endX-x),dy=y3-at;
      markup=`<polygon ${attrs} points="${x},${y} ${endX},${y2} ${endX},${y2+dy} ${x},${y+dy}" fill="${color}1f" stroke="none" class="drawing-shape"/>`
        +seg(x,y,endX,y2)+seg(x,y+dy,endX,y2+dy)+seg(x,y+dy/2,endX,y2+dy/2,' stroke-dasharray="4 4" opacity=".7"')+hit(x,y,endX,y2)+hit(x,y+dy,endX,y2+dy);
      two();handles.push([x3,y3,'third']);settings=[right,Math.min(top,y+dy,y2+dy)];break;
    }
    case 'fib':case 'fibext':{
      const pts=d.kind==='fib'?`${x},${y} ${endX},${y2}`:`${x},${y} ${endX},${y2}${has3?` ${x3},${y3}`:''}`;
      markup=`<polyline points="${pts}" fill="none" stroke="${color}" stroke-dasharray="4 4" pointer-events="none"/>`+hit(x,y,endX,y2)+(has3&&d.kind==='fibext'?hit(endX,y2,x3,y3):'');
      if(d.kind==='fib'||has3){
        const s=fibSettings(d);
        const baseFrom=d.kind==='fib'?left:x3,baseTo=d.kind==='fib'?right:x3+Math.max(80,Math.abs(endX-x));
        const from=['left','both'].includes(s.extend)?0:baseFrom,to=['right','both'].includes(s.extend)?width:baseTo;
        const levels=fibLevels(d).map(l=>({...l,y:ctx.priceY(l.price)})).filter(l=>l.y!==null);
        const alpha=Math.round(Math.max(0,Math.min(100,s.opacity))*2.55).toString(16).padStart(2,'0');
        const dash=strokeAttrs({...d,color:'#000000'}).replace(/^stroke="#000000" style="[^"]*"/,'');
        const font=Number(s.fontSize)||10,anchor={left:'start',center:'middle',right:'end'}[s.labelAlign]||'start';
        const tx=anchor==='start'?baseFrom+4:anchor==='end'?baseTo-4:(baseFrom+baseTo)/2;
        const dy={top:-4,middle:font*.35,bottom:font+3}[s.labelPosition]??-4;
        levels.forEach((l,i)=>{
          const next=levels[i+1];
          if(next&&s.background)markup+=`<rect x="${from}" y="${Math.min(l.y,next.y)}" width="${Math.max(1,to-from)}" height="${Math.abs(next.y-l.y)}" fill="${l.color}${alpha}" pointer-events="none"/>`;
          markup+=`<line x1="${from}" x2="${to}" y1="${l.y}" y2="${l.y}" stroke="${l.color}" style="stroke-width:${d.width||1}"${dash} pointer-events="none"/>`+hit(from,l.y,to,l.y);
          const text=fibLabel(l.level,l.price,s,prec);
          if(text)markup+=`<text x="${tx}" y="${l.y+dy}" fill="${l.color}" text-anchor="${anchor}" class="drawing-label" style="font-size:${font}px">${esc(text)}</text>`;
        });
        settings=[baseTo,Math.min(...levels.map(l=>l.y),top)];
      }
      two();if(has3)handles.push([x3,y3,'third']);break;
    }
    case 'text':
      markup=`<text ${attrs} x="${x}" y="${y}" fill="${color}" class="drawing-shape drawing-text">${esc(d.text||'Text')}</text>`;settings=[x+(d.text||'Text').length*7.5,y-6];break;
    case 'arrowUp':case 'arrowDown':{
      const s=d.kind==='arrowUp'?1:-1,pts=[[0,0],[-9,11],[-3.5,11],[-3.5,22],[3.5,22],[3.5,11],[9,11]].map(([px,py])=>`${x+px},${y+py*s}`).join(' ');
      markup=`<polygon ${attrs} points="${pts}" fill="${color}" class="drawing-shape"/>`;settings=[x+8,s>0?y:y-22];break;
    }
    case 'priceLabel':{
      const text=d.price.toFixed(prec),w=text.length*6.6+16;
      markup=`<path ${attrs} d="M${x},${y} L${x+8},${y-10} H${x+8+w} V${y-32} H${x+8} V${y-10} Z" fill="${color}" class="drawing-shape"/><text x="${x+8+w/2}" y="${y-17}" text-anchor="middle" class="drawing-measure-text" pointer-events="none">${text}</text>`;
      settings=[x+8+w,y-32];break;
    }
    case 'priceRange':case 'dateRange':case 'measure':{
      const up=d.endPrice>=d.price,tone=d.color||(d.kind==='measure'?(up?'#2e9e86':'#d4575b'):color),mx=(x+endX)/2,my=(y+y2)/2;
      markup=`<rect ${attrs} x="${left}" y="${top}" width="${Math.max(1,right-left)}" height="${Math.max(1,bottom-top)}" fill="${tone}26" stroke="none" class="drawing-shape"/>`;
      if(d.kind!=='dateRange')markup+=`<line x1="${mx}" x2="${mx}" y1="${y}" y2="${y2}" stroke="${tone}" style="stroke-width:1.5" pointer-events="none"/>`+arrowHead(mx,y,mx,y2,8,tone);
      if(d.kind!=='priceRange')markup+=`<line x1="${x}" x2="${endX}" y1="${my}" y2="${my}" stroke="${tone}" style="stroke-width:1.5" pointer-events="none"/>`+arrowHead(x,my,endX,my,8,tone);
      if(d.kind==='priceRange')markup+=`<line x1="${left}" x2="${right}" y1="${y}" y2="${y}" stroke="${tone}" pointer-events="none"/><line x1="${left}" x2="${right}" y1="${y2}" y2="${y2}" stroke="${tone}" pointer-events="none"/>`;
      if(d.kind==='dateRange')markup+=`<line x1="${x}" x2="${x}" y1="${top}" y2="${bottom}" stroke="${tone}" pointer-events="none"/><line x1="${endX}" x2="${endX}" y1="${top}" y2="${bottom}" stroke="${tone}" pointer-events="none"/>`;
      const lines=measureText(d,spec,Math.round(Math.abs(endX-x)/(barSpacing||1)));
      markup+=boxLabel(mx,up?top-lines.length*15-14:bottom+6,lines,tone);
      two();break;
    }
    default:two();
  }
  if(!selected||draft)settings=null;
  return {markup,settings,handles:selected?handles:[]};
}
