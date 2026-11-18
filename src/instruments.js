const pairs=['EURUSD','GBPUSD','USDJPY','USDCHF','USDCAD','AUDUSD','NZDUSD','EURGBP','EURJPY','EURCHF','EURAUD','EURNZD','EURCAD','GBPJPY','GBPCHF','GBPAUD','GBPNZD','GBPCAD','AUDJPY','AUDCHF','AUDNZD','AUDCAD','NZDJPY','NZDCHF','NZDCAD','CADJPY','CADCHF','CHFJPY'];
export const INSTRUMENTS=pairs.map((id,i)=>({id,symbol:id,label:`${id.slice(0,3)}/${id.slice(3)}`,kind:'forex',group:i<7?'Forex · majors':'Forex · cross',base:id.slice(0,3),quote:id.slice(3),providerSymbol:id.toLowerCase(),pointValue:100000,quantityStep:.01,minQuantity:.01,maxQuantity:100,quantityUnit:'lot',tickSize:id.endsWith('JPY')?.001:.00001,pipSize:id.endsWith('JPY')?.01:.0001,precision:id.endsWith('JPY')?3:5,defaultStop:id.endsWith('JPY')?.2:.002}));
INSTRUMENTS.push(
  {id:'XAUUSD',symbol:'XAUUSD',label:'XAU/USD · zlato',kind:'metal',group:'Kovy · spot / CFD',base:'XAU',quote:'USD',providerSymbol:'xauusd',pointValue:100,tickSize:.01,precision:2,defaultStop:10,quantityStep:.01,minQuantity:.01,maxQuantity:100,quantityUnit:'lot'},
  {id:'XAGUSD',symbol:'XAGUSD',label:'XAG/USD · stříbro',kind:'metal',group:'Kovy · spot / CFD',base:'XAG',quote:'USD',providerSymbol:'xagusd',pointValue:5000,tickSize:.001,precision:3,defaultStop:.2,quantityStep:.01,minQuantity:.01,maxQuantity:100,quantityUnit:'lot'},
  ...[['US100','US100 · Nasdaq-100 CFD','usatechidxusd',50],['US500','US500 · S&P 500 CFD','usa500idxusd',10]].map(([id,label,providerSymbol,defaultStop])=>({id,symbol:id,label,kind:'cfd',group:'Indexy · CFD',quote:'USD',providerSymbol,pointValue:1,tickSize:.01,precision:2,defaultStop,quantityStep:1,minQuantity:1,maxQuantity:10000,quantityUnit:'jednotek'})),
  ...[['NQ1','NQ1!','E-mini Nasdaq-100','CME_MINI:NQ1!',20,.25,20],['MNQ1','MNQ1!','Micro Nasdaq-100','CME_MINI:MNQ1!',2,.25,20],['ES1','ES1!','E-mini S&P 500','CME_MINI:ES1!',50,.25,5],['MES1','MES1!','Micro S&P 500','CME_MINI:MES1!',5,.25,5],['6E1','6E1!','Euro FX','CME:6E1!',125000,.00005,.002],['MGC1','MGC1!','Micro Gold','COMEX:MGC1!',10,.1,10],['GC1','GC1!','Gold','COMEX:GC1!',100,.1,5]].map(([id,symbol,name,tradingViewSymbol,pointValue,tickSize,defaultStop])=>({id,symbol,label:`${symbol} · ${name} futures`,kind:'futures',group:'Futures · CME / COMEX',quote:'USD',tradingViewSymbol,pointValue,tickSize,precision:tickSize<.001?5:2,defaultStop,quantityStep:1,minQuantity:1,maxQuantity:1000,quantityUnit:'kontraktů',continuous:true}))
);
export function instrument(id='EURUSD'){const result=INSTRUMENTS.find(s=>s.id===id);if(!result)throw new Error(`Nepodporovaný instrument: ${id}`);return result;}
export const datasetInstrument=d=>instrument(d?.instrumentId||d?.symbol||'EURUSD');
export const roundPrice=(value,spec)=>Number((Math.round((value+Number.EPSILON)/spec.tickSize)*spec.tickSize).toFixed(spec.precision));
export const validTick=(value,spec)=>Math.abs(roundPrice(value,spec)-value)<spec.tickSize*1e-5;
export function conversionRate(spec,price,bar,loss=false){
  if(spec.quote==='USD')return 1;
  if(spec.base==='USD')return 1/price;
  const rate=loss?bar?.usdConversion?.ask:bar?.usdConversion?.bid;
  if(!Number.isFinite(rate)||rate<=0)throw new Error(`Chybí historický převod ${spec.quote} → USD.`);
  return rate;
}
export const conversionInstrument=quote=>['JPY','CHF','CAD'].includes(quote)?`USD${quote}`:`${quote}USD`;
export const quantityText=(qty,spec)=>`${qty.toFixed(spec.quantityStep<1?2:0)} ${spec.quantityUnit}`;
export const distanceText=(distance,spec)=>spec.kind==='forex'?`${(distance/spec.pipSize).toFixed(1)} pip`:`${(distance/spec.tickSize).toFixed(0)} tick`;
