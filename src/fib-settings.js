// Fibonacci retracement / extension settings like TradingView: 24 editable levels and display options.
// Only values that differ from the defaults are stored with the drawing.
const LEVELS=[
  [0,'#787b86'],[0.236,'#f23645'],[0.382,'#ff9800'],[0.5,'#4caf50'],[0.618,'#089981'],[0.786,'#00bcd4'],
  [1,'#787b86'],[1.618,'#2962ff'],[2.618,'#f23645'],[3.618,'#9c27b0'],[4.236,'#e91e63'],[1.272,'#ff9800'],
  [1.414,'#f23645'],[2.272,'#ff9800'],[2.414,'#4caf50'],[2,'#089981'],[3,'#00bcd4'],[3.272,'#787b86'],
  [3.414,'#2962ff'],[4,'#f23645'],[4.272,'#9c27b0'],[4.414,'#e91e63'],[4.618,'#ff9800'],[4.764,'#089981'],
];
const ENABLED={fib:[0,0.236,0.382,0.5,0.618,0.786,1,1.618,2.618,3.618,4.236],fibext:[0,0.382,0.618,1,1.618,2.618]};
export const FIB_LEVEL_COUNT=LEVELS.length;
export const defaultFibLevels=kind=>LEVELS.map(([value,color])=>({value,color,enabled:(ENABLED[kind]||ENABLED.fib).includes(value)}));

export const FIB_OPTIONS={
  extend:['none','left','right','both'],
  showLevels:['values','percent','hidden'],
  labelAlign:['left','center','right'],
  labelPosition:['top','middle','bottom'],
  fontSize:[10,11,12,14,16,20],
};
export const FIB_DEFAULTS={extend:'none',background:true,opacity:8,reverse:false,showPrices:true,showLevels:'values',labelAlign:'left',labelPosition:'top',fontSize:10,oneColor:null};

const hex=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
const sameLevels=(a,b)=>a.length===b.length&&a.every((l,i)=>l.value===b[i].value&&l.color===b[i].color&&l.enabled===b[i].enabled);

/** Validated fib-only fields of a drawing (defaults dropped). */
export function fibStyle(d){
  const out={};
  if(Array.isArray(d.levels)){
    if(d.levels.length!==FIB_LEVEL_COUNT)throw new Error('Fibonacci musí mít 24 úrovní.');
    const levels=d.levels.map(l=>{
      const value=Number(l?.value);
      if(!Number.isFinite(value)||value<-10||value>10)throw new Error('Úroveň Fibonacciho musí být číslo od -10 do 10.');
      if(!hex(l.color))throw new Error('Neplatná barva úrovně Fibonacciho.');
      return {value:Number(value.toFixed(4)),color:l.color.toLowerCase(),enabled:l.enabled===true};
    });
    if(!sameLevels(levels,defaultFibLevels(d.kind)))out.levels=levels;
  }
  for(const key of ['extend','showLevels','labelAlign','labelPosition'])
    if(FIB_OPTIONS[key].includes(d[key])&&d[key]!==FIB_DEFAULTS[key])out[key]=d[key];
  const fontSize=Number(d.fontSize);
  if(FIB_OPTIONS.fontSize.includes(fontSize)&&fontSize!==FIB_DEFAULTS.fontSize)out.fontSize=fontSize;
  for(const key of ['background','reverse','showPrices'])
    if(typeof d[key]==='boolean'&&d[key]!==FIB_DEFAULTS[key])out[key]=d[key];
  const opacity=Number(d.opacity);
  if(Number.isInteger(opacity)&&opacity>=0&&opacity<=100&&opacity!==FIB_DEFAULTS.opacity)out.opacity=opacity;
  if(hex(d.oneColor))out.oneColor=d.oneColor.toLowerCase();
  return out;
}

/** Effective settings of a fib drawing (stored values over defaults). */
export const fibSettings=d=>({...FIB_DEFAULTS,...d,levels:d.levels||defaultFibLevels(d.kind)});

/** Visible levels sorted by value, with price and colour. */
export function fibLevels(d){
  const s=fibSettings(d),sign=s.reverse?-1:1;
  const price=level=>d.kind==='fibext'
    ? d.price3+(d.endPrice-d.price)*level*sign
    : (s.reverse?d.price:d.endPrice)+(s.reverse?d.endPrice-d.price:d.price-d.endPrice)*level;
  return s.levels.filter(l=>l.enabled).sort((a,b)=>a.value-b.value)
    .map(l=>({level:l.value,price:price(l.value),color:s.oneColor||l.color}));
}

export function fibLabel(level,price,s,precision){
  const parts=[];
  if(s.showLevels==='values')parts.push(String(level));
  else if(s.showLevels==='percent')parts.push(`${Number((level*100).toFixed(2))}%`);
  if(s.showPrices&&Number.isFinite(price))parts.push(parts.length?`(${price.toFixed(precision)})`:price.toFixed(precision));
  return parts.join(' ');
}
