// Builds the "export for AI" content of a session: Markdown report, JSON data and README.
import {aggregate,bucketStart,tradeOutcome,OUTCOME_LABELS} from './engine.js';
// Pure functions without DOM; chart images are produced separately (trade-snapshots.js).
const SIDES={buy:'LONG',sell:'SHORT'};
export const EXPORT_FILTERS={all:'Všechny uzavřené obchody',losses:'Jen ztrátové',wins:'Jen ziskové'};
export const EXPORT_IMAGES={both:'Vstup i výsledek (2 obrázky na obchod)',entry:'Jen vstup (1 obrázek na obchod)',none:'Bez obrázků'};
export const AI_IMAGE_LIMIT=20;

const money=n=>Number.isFinite(n)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(n):'—';
const fixed=(n,d=2)=>Number.isFinite(n)?n.toFixed(d):'—';
const md=v=>String(v??'').replace(/\r?\n/g,' ').replace(/([\\`*_[\]|<>#])/g,'\\$1');
const round=(n,d)=>Number.isFinite(n)?Number(n.toFixed(d)):null;

export function formatTime(time,zone){
  if(!Number.isFinite(time))return '—';
  return new Date(time*1000).toLocaleString('cs-CZ',{timeZone:zone,day:'numeric',month:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit'});
}
const iso=time=>Number.isFinite(time)?new Date(time*1000).toISOString():null;

export function formatDuration(seconds){
  if(!Number.isFinite(seconds)||seconds<0)return '—';
  const minutes=Math.round(seconds/60),days=Math.floor(minutes/1440),hours=Math.floor(minutes%1440/60),rest=minutes%60;
  return [days&&`${days} d`,hours&&`${hours} h`,(rest||!(days||hours))&&`${rest} min`].filter(Boolean).join(' ');
}

/** Closed trades in chronological order; the number is stable across filters. */
export function selectExportTrades(closedTrades,{filter='all',limit=0}={}){
  const numbered=[...closedTrades].sort((a,b)=>a.closedAt-b.closedAt||(a.openedAt??0)-(b.openedAt??0)).map((trade,i)=>({trade,no:i+1}));
  const filtered=numbered.filter(({trade})=>filter==='losses'?trade.pnl<0:filter==='wins'?trade.pnl>0:true);
  return limit>0?filtered.slice(-limit):filtered;
}

export const imageNames=(no,images)=>{
  const id=String(no).padStart(3,'0');
  return {entry:images==='none'?null:`images/${id}-entry.png`,result:images==='both'?`images/${id}-result.png`:null};
};

export function tradeRecord({trade:t,no},{precision=5,zone='UTC',images='both'}={}){
  const entry=t.entry,risk=Math.abs(entry-(t.initialStop??t.stop)),reward=Math.abs(t.target-entry);
  const rMultiple=Number.isFinite(t.plannedRisk)&&t.plannedRisk>0?t.pnl/t.plannedRisk:null;
  const names=imageNames(no,images);
  return {
    no,id:t.id,side:SIDES[t.side]||String(t.side).toUpperCase(),orderType:t.type||'market',
    placedAt:iso(t.placedAt??t.openedAt),openedAt:iso(t.openedAt),closedAt:iso(t.closedAt),
    placedAtLocal:formatTime(t.placedAt??t.openedAt,zone),openedAtLocal:formatTime(t.openedAt,zone),closedAtLocal:formatTime(t.closedAt,zone),
    durationMinutes:Number.isFinite(t.closedAt-t.openedAt)?Math.round((t.closedAt-t.openedAt)/60):null,
    requestedEntry:round(t.requestedEntry??entry,precision),entry:round(entry,precision),stopLoss:round(t.stop,precision),initialStopLoss:round(t.initialStop??t.stop,precision),takeProfit:round(t.target,precision),exit:round(t.exit,precision),
    exitReason:t.reason||null,exitType:tradeOutcome(t),lots:t.lots,
    plannedRiskUsd:round(t.plannedRisk,2),plannedRewardUsd:round(t.plannedReward,2),plannedRiskReward:risk>0?round(reward/risk,2):null,
    pnlUsd:round(t.pnl,2),rMultiple:round(rMultiple,2),result:t.pnl>0?'win':t.pnl<0?'loss':'breakeven',
    entryImageApproximate:!Number.isFinite(t.placedAt)&&t.type==='limit',
    images:{entry:names.entry,result:names.result},
  };
}

export function exportFileName(sessionName,date=new Date()){
  const base=String(sessionName||'session').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60)||'session';
  return `${base}-export-${date.toISOString().slice(0,10)}.zip`;
}

export function buildExportJson({session,instrumentLabel,datasetLabel,timeframe,zone,analytics,records,options}){
  return JSON.stringify({
    format:'tradereplay-ai-export',version:1,
    session:{name:session.name,description:session.description||'',notes:session.notes||'',instrument:instrumentLabel,dataset:datasetLabel,
      chartTimeframe:timeframe,timeZone:zone,initialBalanceUsd:session.initialBalance},
    statistics:{closedTrades:analytics.closed.length,wins:analytics.wins,losses:analytics.losses,breakeven:analytics.breakeven,exits:analytics.exits??null,
      winRatePercent:round(analytics.winRate,2),payoff:round(analytics.payoff,2),profitFactor:round(analytics.profitFactor,2),
      netProfitUsd:round(analytics.profit,2),balanceUsd:round(analytics.balance,2),maxDrawdownUsd:round(analytics.drawdown,2),maxDrawdownPercent:round(analytics.drawdownPercent,2)},
    export:{filter:options.filter,limit:options.limit||null,images:options.images,tradeCount:records.length},
    trades:records,
  },null,2)+'\n';
}

function tradeSection(r){
  const pnl=`${money(r.pnlUsd)}${r.rMultiple===null?'':` (${r.rMultiple>0?'+':''}${fixed(r.rMultiple)} R)`}`;
  // Plan and entry image first; the outcome follows so the entry can be judged without hindsight.
  const lines=[
    `## Obchod ${r.no} · ${r.side} · zadán ${r.placedAtLocal}`,'',
    '### Plán při vstupu','',
    `| Položka | Hodnota |`,`|---|---|`,
    `| Typ příkazu | ${md(r.orderType)} |`,
    `| Vstup | ${r.requestedEntry??'—'} |`,
    `| Stop-loss | ${r.initialStopLoss??'—'} |`,`| Take-profit | ${r.takeProfit??'—'} |`,
    `| Objem | ${r.lots??'—'} |`,
    r.plannedRiskUsd===null?`| Plánovaný poměr RR | 1:${fixed(r.plannedRiskReward)} |`:`| Plánované riziko / zisk | ${money(r.plannedRiskUsd)} / ${money(r.plannedRewardUsd)} · RR 1:${fixed(r.plannedRiskReward)} |`,
  ];
  if(r.entryImageApproximate)lines.push('','> Čas zadání příkazu není uložen; obrázek vstupu končí před plněním příkazu.');
  if(r.images.entry)lines.push('',`![Obchod ${r.no} – situace při vstupu](${r.images.entry})`);
  lines.push('','### Výsledek','',`| Položka | Hodnota |`,`|---|---|`,
    ...(r.initialStopLoss!==r.stopLoss?[`| Stop-loss během obchodu | posunut na vstup (${r.stopLoss}) |`]:[]),
    `| Vstup (plnění) | ${r.entry??'—'} · ${r.openedAtLocal} |`,
    `| Výstup | ${r.exit??'—'} (${md(r.exitReason||'—')}) · ${r.closedAtLocal} |`,
    `| Typ výsledku | ${OUTCOME_LABELS[r.exitType]||'—'} |`,
    `| Výsledek | ${pnl} |`,
    `| Délka obchodu | ${r.durationMinutes===null?'—':formatDuration(r.durationMinutes*60)} |`);
  if(r.images.result)lines.push('',`![Obchod ${r.no} – průběh a výsledek](${r.images.result})`);
  return lines.join('\n');
}

export function buildReport({session,instrumentLabel,datasetLabel,timeframe,zone,analytics,records,options,exportedAt=new Date()}){
  const a=analytics;
  const head=[
    `# ${md(session.name)} – export obchodů`,'',
    `Exportováno ${formatTime(exportedAt.getTime()/1000,zone)} (${zone}) z TradeReplay.`,'',
    `- Instrument: ${md(instrumentLabel)} · dataset ${md(datasetLabel)}`,
    `- Timeframe grafu na obrázcích: ${timeframe}`,
    `- Počáteční zůstatek: ${money(session.initialBalance)} · konečný zůstatek: ${money(a.balance)} · čistý výsledek: ${money(a.profit)}`,
    `- Uzavřené obchody: ${a.closed.length} (zisk ${a.wins} / ztráta ${a.losses} / breakeven ${a.breakeven}${a.exits?` · uzavřeno SL ${a.exits.stop} / BE ${a.exits.breakeven} / TP ${a.exits.target} / ručně ${a.exits.manual}`:''}) · úspěšnost ${a.winRate===null?'—':fixed(a.winRate)+' %'}`,
    `- Průměrný zisk / průměrná ztráta: ${fixed(a.payoff)} · profit factor: ${fixed(a.profitFactor)}`,
    `- Max. drawdown zůstatku: ${money(a.drawdown)} (${fixed(a.drawdownPercent)} %)`,
    `- Obchodů v exportu: ${records.length} (${EXPORT_FILTERS[options.filter]||options.filter}${options.limit?`, posledních ${options.limit}`:''})`,
  ];
  // User text as a blockquote, so its own headings cannot break the report structure.
  const quote=text=>text.trim().split(/\r?\n/).map(line=>`> ${line}`).join('\n');
  if(session.description)head.push('','### Strategie a pravidla','',quote(session.description));
  if(session.notes)head.push('','### Poznámky','',quote(session.notes));
  return [...head,'',...records.map(tradeSection).flatMap(s=>[s,''])].join('\n');
}

export function buildReadme({records,options}){
  const images=records.reduce((n,r)=>n+(r.images.entry?1:0)+(r.images.result?1:0),0);
  const imageDocs=images?[
    '- `images/NNN-entry.png` – graf v okamžiku zadání obchodu. Obsahuje JEN svíčky do tohoto okamžiku,',
    '  nic z budoucnosti. Čáry: vstup (modrá), stop-loss (červená), take-profit (zelená).',
    ...(options.images==='both'?['- `images/NNN-result.png` – stejný obchod včetně průběhu a výstupu (oranžová čára = výstupní cena).']:[]),
    '- Číslo NNN odpovídá číslu obchodu v reportu a poli `no` v JSON.',
  ].join('\n'):'- Export je bez obrázků grafu.';
  return `# Export obchodů z TradeReplay – návod pro AI

Tento export obsahuje backtest obchody z jedné replay session.

## Soubory
- \`report.md\` – přehled session a všech obchodů, u každého obchodu jsou jeho obrázky.
- \`trades.json\` – stejná data strojově (přesná čísla, časy v UTC i v místním čase).
${imageDocs}
U každého obchodu je v reportu nejdřív *Plán při vstupu*${images?' s obrázkem vstupu':''}, teprve potom *Výsledek*.

## Doporučené zadání
Jsi zkušený trading mentor. Projdi report${images?' a obrázky':''}:
1. U každého obchodu nejdřív posuď jen *Plán při vstupu*${images?' a obrázek *entry*':''} – byl vstup, stop-loss a cíl rozumný
   podle tehdejší situace a podle pravidel strategie v reportu? Výsledek čti až potom.
2. Najdi opakující se chyby a silné stránky (načasování, umístění SL/TP, řízení rizika, trend, časy dne).
3. Shrň 3–5 konkrétních doporučení pro zlepšení.

Obrázků v exportu: ${images}.${images>AI_IMAGE_LIMIT?` Chat AI obvykle přijme asi ${AI_IMAGE_LIMIT} obrázků v jedné zprávě – pošli je po částech, nebo vytvoř menší export.`:''}
`;
}

// Moment of the trading decision. Legacy limit trades without placedAt stop before the fill minute.
export const entryDecisionTime=t=>Number.isFinite(t.placedAt)?t.placedAt:t.type==='limit'?t.openedAt-60:t.openedAt;

const TF_SECONDS={'1m':60,'2m':120,'5m':300,'15m':900,'30m':1800,'1h':3600,'4h':14400,'1D':86400,'1W':604800,'1M':2678400};
const lastIndexBefore=(bars,time)=>{let lo=0,hi=bars.length;while(lo<hi){const mid=(lo+hi)>>>1;if(bars[mid].time<time)lo=mid+1;else hi=mid;}return lo-1;};

/**
 * Candles for one trade image, aggregated to the chart timeframe.
 * mode "entry": only minutes closed before the order was placed (no hindsight).
 * mode "result": until a few candles after the exit, never past the replay cursor.
 */
export function snapshotCandles(bars,trade,timeframe,{mode='entry',cursor=bars.length-1,before=90,after=15}={}){
  const tf=TF_SECONDS[timeframe]?timeframe:'15m',step=TF_SECONDS[tf];
  const decision=entryDecisionTime(trade);
  const limitTime=mode==='entry'?decision:Math.max(decision,trade.closedAt??decision)+after*step;
  // Minute i is closed at bars[i].time+60; include only minutes closed by limitTime.
  const last=Math.min(cursor,lastIndexBefore(bars,limitTime-59));
  if(last<0)return {candles:[],timeframe:tf};
  const first=Math.max(0,lastIndexBefore(bars,bucketStart(decision-before*step*3-4*86400,tf))+1);
  const candles=aggregate(bars.slice(first,last+1),last-first,tf);
  const decisionCandle=candles.findLastIndex(c=>c.time<=decision-1);
  const start=Math.max(0,(decisionCandle<0?candles.length:decisionCandle+1)-before);
  return {candles:candles.slice(start),timeframe:tf};
}
