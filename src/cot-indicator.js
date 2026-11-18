export const COT_GROUPS = [
  {key:'nonReportable',name:'Retailers (non-reportable)',color:'#f28aa8'},
  {key:'nonCommercial',name:'Non-commercials',color:'#7098ff'},
  {key:'commercial',name:'Commercials',color:'#24dfcf'}
];

// CFTC 9147-25: delayed reports are usable after their rescheduled publication day.
const catchup2025 = {
  '2025-09-30':'2025-11-19','2025-10-07':'2025-11-21','2025-10-14':'2025-11-25',
  '2025-10-21':'2025-12-02','2025-10-28':'2025-12-05','2025-11-04':'2025-12-09',
  '2025-11-10':'2025-12-10','2025-11-18':'2025-12-12','2025-11-25':'2025-12-15',
  '2025-12-02':'2025-12-17','2025-12-09':'2025-12-19','2025-12-16':'2025-12-23',
  '2025-12-23':'2025-12-29'
};
const day = 86400;
const utc = date => Date.parse(date.length===10 ? date+'T00:00:00Z' : date)/1000;

// US federal holidays (observed dates) — they delay the CFTC release.
export function isUsFederalHoliday(time){
  const d=new Date(time*1000),y=d.getUTCFullYear(),m=d.getUTCMonth(),dd=d.getUTCDate(),wd=d.getUTCDay();
  const nth=(month,weekday,n)=>{const first=new Date(Date.UTC(y,month,1)).getUTCDay();return 1+(weekday-first+7)%7+(n-1)*7;};
  const last=(month,weekday)=>{const end=new Date(Date.UTC(y,month+1,0));return end.getUTCDate()-((end.getUTCDay()-weekday+7)%7);};
  const observed=(month,day)=>{const w=new Date(Date.UTC(y,month,day)).getUTCDay();return w===6?[month,day-1]:w===0?[month,day+1]:[month,day];};
  const fixed=[[0,1],[6,4],[10,11],[11,25],...(y>=2021?[[5,19]]:[])].map(([month,day])=>observed(month,day));
  if(fixed.some(([month,day])=>month===m&&day===dd))return true;
  if(m===11&&dd===31&&wd===5)return true; // New Year's Day on Saturday is observed on Friday Dec 31
  return (m===0&&dd===nth(0,1,3))||(m===1&&dd===nth(1,1,3))||(m===4&&dd===last(4,1))||(m===8&&dd===nth(8,1,1))
    ||(m===9&&dd===nth(9,1,2))||(m===10&&dd===nth(10,4,4));
}

export function reportAvailability(date, publishedAt){
  const reportTime=utc(date), explicit=typeof publishedAt==='string' ? utc(publishedAt) : NaN;
  if(catchup2025[date])return Math.max(utc(catchup2025[date])+day,Number.isFinite(explicit)?explicit:0);
  if(Number.isFinite(explicit)&&explicit>=reportTime)return explicit;
  // The archive gives position dates (Tuesday) only. Since the weekly schedule (Oct 2000) the CFTC
  // publishes on Friday 15:30 ET; 20:30 UTC covers both EST and EDT. A US federal holiday in the
  // release week moves it, at the latest, to Monday — use that so a replay never sees a report early.
  // Older reports (bi-weekly/monthly era) keep two weeks. Longer bounds cover the 2018/19 shutdown and 2023 ION backlog.
  let available;
  if(date<'2000-10-01')available=reportTime+14*day;
  else{
    const monday=reportTime-((new Date(reportTime*1000).getUTCDay()+6)%7)*day;
    const holiday=[0,1,2,3,4].some(i=>isUsFederalHoliday(monday+i*day));
    available=(holiday?monday+7*day:monday+4*day)+20.5*3600;
  }
  if(date>='2018-12-24'&&date<='2019-03-05')available=Math.max(available,utc('2019-03-11'));
  if(date>='2023-01-31'&&date<='2023-03-14')available=Math.max(available,utc('2023-03-20'));
  return available;
}

export function cotTimeline(bars,reports){
  if(!bars.length)return [];
  const lastTime=bars.at(-1).time;
  const points=new Map();
  let latest=null;
  // The server sorts by availability. Snap to the next revealed candle open,
  // so COT shares the price axis without adding dates or backdating a release.
  for(const report of reports){
    if(report.availableAt>lastTime)break;
    if(latest&&report.date<=latest.date)continue;
    let low=0,high=bars.length-1;
    while(low<high){
      const middle=(low+high)>>>1;
      if(bars[middle].time<report.availableAt)low=middle+1;
      else high=middle;
    }
    points.set(bars[low].time,report);
    latest=report;
  }
  if(latest)points.set(lastTime,latest);
  return [...points].map(([time,report])=>({time,report}));
}

// COT views: 'index' (0–100 position of the net within the trailing N reports, like TradingView COT Index),
// 'net' (long − short contracts) and 'oi' (open interest). Computed only from reports up to each one.
export const COT_MODES=[['index','COT Index'],['net','Čisté pozice'],['oi','Open interest']];
export function cotValues(reports,{mode='index',lookback=52,invert=false}={}){
  const sign=invert?-1:1,history=[];
  return reports.map(report=>{
    if(mode==='oi')return {...report,values:{openInterest:report.openInterest??null}};
    const net=Object.fromEntries(COT_GROUPS.map(({key})=>[key,sign*report[key]]));
    history.push(net);if(history.length>lookback)history.shift();
    if(mode==='net')return {...report,values:net};
    const values=Object.fromEntries(COT_GROUPS.map(({key})=>{
      const window=history.map(item=>item[key]),low=Math.min(...window),high=Math.max(...window);
      return [key,high===low?50:Math.round((net[key]-low)/(high-low)*10000)/100];
    }));
    return {...report,values};
  });
}
// A long position in a currency future pushes a pair down when that currency is the pair's quote
// currency (e.g. JPY futures vs USD/JPY, DXY vs EUR/USD): those views are inverted against the pair.
export function cotInvertsPair(instrumentId,marketKey){
  return /^[A-Z]{6}$/.test(instrumentId||'')&&instrumentId.slice(3)===marketKey;
}
