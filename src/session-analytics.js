import {tradeOutcome} from './engine.js';
// Statistics use exit time in the selected display timezone. Open/cancelled orders
// never enter realized performance; break-even trades remain in the denominator.
export function sessionAnalytics(session, snapshot, zone='Europe/Prague') {
  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
  const day=t=>{const p=Object.fromEntries(fmt.formatToParts(new Date(t*1000)).map(p=>[p.type,p.value]));return `${p.year}-${p.month}-${p.day}`;};
  const week=key=>{const d=new Date(key+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);};
  const closed=session.trades.filter(t=>t.status==='closed'&&Number.isFinite(t.pnl)&&t.closedAt<=snapshot.currentTime).sort((a,b)=>a.closedAt-b.closedAt);
  let cash=session.initialBalance,peak=cash,drawdown=0,drawdownPercent=0;
  const curve=[{time:snapshot.startTime,value:cash}],months=new Map(),days=new Map();
  for(const t of closed){cash+=t.pnl;peak=Math.max(peak,cash);drawdown=Math.max(drawdown,peak-cash);drawdownPercent=Math.max(drawdownPercent,(peak-cash)/peak*100);curve.push({time:t.closedAt,value:cash});
    const key=day(t.closedAt),month=key.slice(0,7);days.set(key,(days.get(key)||0)+t.pnl);
    const m=months.get(month)||{key:month,profit:0,loss:0};if(t.pnl>=0)m.profit+=t.pnl;else m.loss+=t.pnl;months.set(month,m);
  }
  if(curve.at(-1).time<snapshot.currentTime)curve.push({time:snapshot.currentTime,value:cash});
  // Win / loss / breakeven follow the realized P/L (a stop at entry closes at exactly 0); a gap through
  // a breakeven stop is a real loss. How the trade was closed is counted separately in `exits`.
  const outcome=t=>t.pnl===0?'breakeven':t.pnl>0?'win':'loss';
  const wins=closed.filter(t=>outcome(t)==='win'),losses=closed.filter(t=>outcome(t)==='loss');
  const grossProfit=closed.reduce((s,t)=>s+Math.max(0,t.pnl),0),grossLoss=-closed.reduce((s,t)=>s+Math.min(0,t.pnl),0);
  const exits={stop:0,breakeven:0,target:0,manual:0};for(const t of closed)exits[tradeOutcome(t)]++;
  const today=day(snapshot.currentTime),thisWeek=week(today),thisMonth=today.slice(0,7);
  const daily=[...days].sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=>({key,value}));
  return {closed,curve,daily,monthly:[...months.values()].sort((a,b)=>a.key.localeCompare(b.key)),balance:cash,equity:cash+(snapshot.floating||0),profit:cash-session.initialBalance,
    wins:wins.length,losses:losses.length,breakeven:closed.length-wins.length-losses.length,winRate:closed.length?wins.length/closed.length*100:null,
    exits,payoff:wins.length&&losses.length?(wins.reduce((s,t)=>s+t.pnl,0)/wins.length)/(-losses.reduce((s,t)=>s+t.pnl,0)/losses.length):null,profitFactor:grossLoss?grossProfit/grossLoss:null,drawdown,drawdownPercent,
    dayProfit:days.get(today)||0,weekProfit:daily.filter(d=>week(d.key)===thisWeek).reduce((n,d)=>n+d.value,0),monthProfit:daily.filter(d=>d.key.startsWith(thisMonth)).reduce((n,d)=>n+d.value,0),
    open:session.trades.filter(t=>t.status==='open').length,pending:session.trades.filter(t=>t.status==='pending').length};
}
