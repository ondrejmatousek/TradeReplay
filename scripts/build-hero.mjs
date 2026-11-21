// Generates the title illustration (public/hero.svg) and the link preview source (scripts/og-image.svg).
// Deterministic: a seeded random walk, so the picture only changes when this script changes.
// public/og-image.png is rendered from og-image.svg with headless Edge (1200x630), e.g.:
//   msedge --headless=new --hide-scrollbars --window-size=1200,630 --screenshot=public/og-image.png file:///.../scripts/og-image.svg
import {writeFileSync} from 'node:fs';

let seed=20261121;
const rand=()=>{seed=(seed*1664525+1013904223)%4294967296;return seed/4294967296;};

// Price path: calm range, breakout up, pullback to the entry zone, then the move to the target.
const shape=i=>i<18?0.2*Math.sin(i/3):i<30?(i-18)*0.42:i<40?5-(i-30)*0.28:i<58?2.2+(i-40)*0.36:8.6+Math.sin(i)*0.3;
const candles=[];let close=10;
for(let i=0;i<64;i++){
  const open=close,target=10+shape(i)+(rand()-.5)*.9;
  close=open+(target-open)*.75;
  const high=Math.max(open,close)+rand()*.6,low=Math.min(open,close)-rand()*.6;
  candles.push({open,high,low,close});
}

const fmt=n=>Number(n.toFixed(2));
function chart({x,y,w,h,cursor=46,entryAt=40}){
  const lows=candles.map(c=>c.low),highs=candles.map(c=>c.high);
  const min=Math.min(...lows)-1.2,max=Math.max(...highs)+1.2,axis=64,plotW=w-axis;
  const py=p=>fmt(y+h-(p-min)/(max-min)*h),step=plotW/candles.length,bw=step*.58;
  const entry=candles[entryAt].open,stop=entry-2.3,target=entry+6.2;
  const out=[];
  // Grid and price axis.
  for(let k=0;k<=5;k++){
    const gy=fmt(y+h*k/5),price=1.1795-0.0025*k;
    out.push(`<line x1="${x}" x2="${x+plotW}" y1="${gy}" y2="${gy}" stroke="#ffffff" stroke-opacity=".05"/>`);
    out.push(`<text x="${x+plotW+12}" y="${gy+4}" class="axis">${price.toFixed(4)}</text>`);
  }
  for(let k=1;k<8;k++){const gx=fmt(x+plotW*k/8);out.push(`<line x1="${gx}" x2="${gx}" y1="${y}" y2="${y+h}" stroke="#ffffff" stroke-opacity=".035"/>`);}
  // Position box (TP green, SL red) from entry to the right edge.
  const bx=fmt(x+entryAt*step),bw2=fmt(plotW-entryAt*step);
  out.push(`<rect x="${bx}" y="${py(target)}" width="${bw2}" height="${fmt(py(entry)-py(target))}" fill="#40b8a1" fill-opacity=".13"/>`);
  out.push(`<rect x="${bx}" y="${py(entry)}" width="${bw2}" height="${fmt(py(stop)-py(entry))}" fill="#e77678" fill-opacity=".14"/>`);
  for(const [p,c,dash] of [[target,'#40b8a1','5 5'],[entry,'#c3cedd','0'],[stop,'#e77678','5 5']])
    out.push(`<line x1="${bx}" x2="${x+plotW}" y1="${py(p)}" y2="${py(p)}" stroke="${c}" stroke-width="1.4" stroke-dasharray="${dash}"/>`);
  // Candles: revealed ones solid, future ones ghosted behind the replay cursor.
  candles.forEach((c,i)=>{
    const cx=fmt(x+i*step+step/2),up=c.close>=c.open,col=up?'#40b8a1':'#e77678',future=i>cursor;
    const top=py(Math.max(c.open,c.close)),bottom=py(Math.min(c.open,c.close));
    out.push(`<g opacity="${future?.16:1}"><line x1="${cx}" x2="${cx}" y1="${py(c.high)}" y2="${py(c.low)}" stroke="${col}" stroke-width="1.3"/><rect x="${fmt(cx-bw/2)}" y="${top}" width="${fmt(bw)}" height="${fmt(Math.max(1.5,bottom-top))}" rx="1.2" fill="${col}"/></g>`);
  });
  // Replay cursor.
  const rx=fmt(x+(cursor+1)*step);
  out.push(`<line x1="${rx}" x2="${rx}" y1="${y-6}" y2="${y+h}" stroke="#dfb17b" stroke-width="1.5" stroke-dasharray="3 4"/>`);
  out.push(`<rect x="${fmt(rx-38)}" y="${y-30}" width="76" height="22" rx="11" fill="#dfb17b"/><text x="${rx}" y="${y-15}" text-anchor="middle" class="pill-dark">REPLAY</text>`);
  // Order labels at the right edge, like in the app.
  const label=(p,text,fill,width)=>`<rect x="${fmt(x+plotW-width-6)}" y="${fmt(py(p)-11)}" width="${width}" height="22" rx="4" fill="${fill}"/><text x="${fmt(x+plotW-width/2-6)}" y="${fmt(py(p)+4.5)}" text-anchor="middle" class="pill">${text}</text>`;
  out.push(label(target,'TP  +3.0 R','#2f8f7c',96),label(entry,'Vstup  +$412.50','#2f8f7c',128),label(stop,'SL  |  BE','#b5545a',84));
  return out.join('');
}

const style=`<style>
  .axis{font:500 12px 'DM Sans','Segoe UI',sans-serif;fill:#7f8b9a}
  .pill{font:600 12px 'DM Sans','Segoe UI',sans-serif;fill:#fff}
  .pill-dark{font:700 11px 'DM Sans','Segoe UI',sans-serif;fill:#26221c;letter-spacing:.08em}
  .t{font-family:'DM Sans','Segoe UI',sans-serif}
</style>`;

function frame({x,y,w,h}){
  const c=[];
  c.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="#141a21" stroke="#2a313b"/>`);
  // Toolbar.
  c.push(`<text x="${x+24}" y="${y+38}" class="t" font-size="15" font-weight="700" fill="#e8ebef">EUR/USD</text>`);
  c.push(`<text x="${x+104}" y="${y+38}" class="t" font-size="13" fill="#7f8b9a">15m · Dukascopy · BID/ASK</text>`);
  ['1m','5m','15m','1h','4h','1D'].forEach((tf,i)=>{
    const bx=x+w-300+i*46,sel=tf==='15m';
    c.push(`<rect x="${bx}" y="${y+20}" width="40" height="26" rx="6" fill="${sel?'#2a2419':'transparent'}" stroke="${sel?'#dfb17b':'none'}" stroke-opacity=".6"/><text x="${bx+20}" y="${y+38}" text-anchor="middle" class="t" font-size="12" fill="${sel?'#dfb17b':'#8994a3'}">${tf}</text>`);
  });
  c.push(`<line x1="${x}" x2="${x+w}" y1="${y+64}" y2="${y+64}" stroke="#2a313b"/>`);
  c.push(chart({x:x+24,y:y+110,w:w-48,h:h-230}));
  // Replay controls.
  const by=y+h-74;
  c.push(`<line x1="${x}" x2="${x+w}" y1="${by-14}" y2="${by-14}" stroke="#2a313b"/>`);
  c.push(`<circle cx="${x+48}" cy="${by+22}" r="20" fill="#dfb17b"/><path d="M${x+42} ${by+12} l15 10 -15 10z" fill="#26221c"/>`);
  c.push(`<text x="${x+84}" y="${by+18}" class="t" font-size="11" fill="#7f8b9a" letter-spacing="1">ČAS REPLAYE</text><text x="${x+84}" y="${by+37}" class="t" font-size="15" font-weight="600" fill="#e8ebef">úterý 14. 10. 2025 10:45</text>`);
  c.push(`<rect x="${x+w-330}" y="${by+18}" width="300" height="6" rx="3" fill="#2a313b"/><rect x="${x+w-330}" y="${by+18}" width="214" height="6" rx="3" fill="#dfb17b"/>`);
  c.push(`<text x="${x+w-330}" y="${by+10}" class="t" font-size="11" fill="#7f8b9a">71.4 % replaye</text>`);
  return c.join('');
}

function statsCard(x,y){
  const pts=[0,4,2,9,7,14,12,19,24,21,30,36,33,42].map((v,i)=>`${fmt(x+22+i*15.5)},${fmt(y+124-v*1.6)}`).join(' ');
  return `<g filter="url(#shadow)"><rect x="${x}" y="${y}" width="250" height="150" rx="14" fill="#181d24" stroke="#2a313b"/></g>
  <text x="${x+22}" y="${y+32}" class="t" font-size="11" fill="#7f8b9a" letter-spacing="1">SESSION · VÝSLEDKY</text>
  <text x="${x+22}" y="${y+62}" class="t" font-size="24" font-weight="700" fill="#51bfaa">+$2 846</text>
  <text x="${x+150}" y="${y+50}" class="t" font-size="12" fill="#8994a3">úspěšnost</text><text x="${x+150}" y="${y+67}" class="t" font-size="15" font-weight="700" fill="#e8ebef">58 %</text>
  <polyline points="${pts}" fill="none" stroke="#51bfaa" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
  <text x="${x+22}" y="${y+142}" class="t" font-size="11" fill="#7f8b9a">SL 9 · BE 4 · TP 13</text>`;
}

const defs=`<defs><filter id="shadow" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="12" stdDeviation="14" flood-color="#000" flood-opacity=".45"/></filter>
<radialGradient id="glow" cx="30%" cy="0%" r="90%"><stop offset="0" stop-color="#2a3442"/><stop offset=".7" stop-color="#101317"/></radialGradient></defs>`;

// Title illustration: the chart window with a floating results card.
const hero=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 980 700" role="img" aria-label="Ukázka replaye: graf EUR/USD s pozicí, stop-lossem, take-profitem a výsledky session">
${style}${defs}
<g filter="url(#shadow)">${frame({x:20,y:20,w:900,h:600})}</g>
${statsCard(700,500)}
</svg>`;
writeFileSync(new URL('../public/hero.svg',import.meta.url),hero);

// Link preview (1200×630) for portfolio sites and social networks.
const og=`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
${style}${defs}
<rect width="1200" height="630" fill="url(#glow)"/>
<rect x="64" y="96" width="58" height="58" rx="14" fill="#f4c58c"/><path d="M79 111v28h28M84 131l7-8 7 5 9-12" fill="none" stroke="#26221c" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
<text x="138" y="137" class="t" font-size="34" font-weight="800" fill="#f3f5f8" letter-spacing="-1">trade<tspan fill="#c9d1db" font-weight="500">replay</tspan></text>
<text x="64" y="236" class="t" font-size="13" font-weight="700" fill="#dfb17b" letter-spacing="2.5">OBCHODNÍ LABORATOŘ</text>
<text x="64" y="294" class="t" font-size="50" font-weight="800" fill="#f3f5f8" letter-spacing="-1.5">Historický trh.</text>
<text x="64" y="354" class="t" font-size="50" font-weight="800" fill="#f3f5f8" letter-spacing="-1.5">Skutečná rozhodnutí<tspan fill="#dfb17b">.</tspan></text>
<text x="64" y="414" class="t" font-size="19" fill="#9aa7b6">Manuální backtest forexu, kovů, indexů a futures</text>
<text x="64" y="442" class="t" font-size="19" fill="#9aa7b6">svíčku po svíčce, bez pohledu do budoucnosti.</text>
${['Replay BID/ASK','SL · BE · TP','Statistiky','Export pro AI'].map((t,i,a)=>{const x=64+a.slice(0,i).reduce((s,v)=>s+v.length*8.6+44,0);return `<rect x="${x}" y="490" width="${fmt(t.length*8.6+30)}" height="34" rx="17" fill="#ffffff" fill-opacity=".06" stroke="#ffffff" stroke-opacity=".12"/><text x="${fmt(x+15)}" y="512" class="t" font-size="14" font-weight="600" fill="#d5dce5">${t}</text>`;}).join('')}
<g transform="translate(656 132) scale(.56)"><g filter="url(#shadow)">${frame({x:0,y:0,w:900,h:600})}</g>${statsCard(560,470)}</g>
</svg>`;
writeFileSync(new URL('./og-image.svg',import.meta.url),og);
console.log('public/hero.svg and scripts/og-image.svg written');
