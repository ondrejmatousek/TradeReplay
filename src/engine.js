import { instrument,roundPrice,validTick,conversionRate } from './instruments.js';
import {nextMarketSession} from './market-sessions.js';
export const TIMEFRAMES = ['1m', '2m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M'];
const seconds = { '1m': 60, '2m': 120, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1D': 86400 };

export function bucketStart(time, timeframe) {
  if (seconds[timeframe]) return Math.floor(time / seconds[timeframe]) * seconds[timeframe];
  const d = new Date(time * 1000);
  if (timeframe === '1M') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
  if (timeframe === '1W') {
    const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000;
    return midnight - ((d.getUTCDay() + 6) % 7) * 86400;
  }
  throw new Error('Neznámý timeframe.');
}

export function bucketEnd(time, timeframe) {
  const start = bucketStart(time, timeframe);
  if (timeframe === '1M') {
    const d = new Date(start * 1000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000;
  }
  return start + (timeframe === '1W' ? 604800 : seconds[timeframe]);
}

// Only closed source minutes through cursor are ever aggregated. Higher bars can be partial.
export function aggregate(bars, cursor, timeframe) {
  const result = [];
  for (let i = 0; i <= cursor && i < bars.length; i++) {
    const b = bars[i];
    const time = bucketStart(b.time, timeframe);
    const last = result.at(-1);
    if (last?.time === time) {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
      last.volume += b.volume || 0;
    } else result.push({ time, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume || 0 });
  }
  return result;
}

export function validateCandles(bars) {
  if (!Array.isArray(bars) || !bars.length) throw new Error('Zdroj nevrátil žádné svíčky.');
  let previous = -Infinity;
  for (const b of bars) {
    if (!Number.isInteger(b.time) || b.time % 60 || b.time <= previous) throw new Error('Časy musí být seřazené, unikátní a minutové.');
    for (const side of [b, b.ask]) {
      if (!side || !['open', 'high', 'low', 'close'].every(k => Number.isFinite(side[k]) && side[k] > 0)
        || side.high < Math.max(side.open, side.close) || side.low > Math.min(side.open, side.close)
        || side.high < side.low) throw new Error('Neplatná BID/ASK OHLC svíčka.');
    }
    if (b.ask.open < b.open || b.ask.close < b.close) throw new Error('ASK je pod BID.');
    previous = b.time;
  }
  return bars;
}

export const pnl = (trade, exit, bar) => { const spec=instrument(trade.instrumentId);const value=(exit-trade.entry)*(trade.side==='buy'?1:-1)*trade.lots*(trade.pointValue??spec.pointValue);return value*conversionRate(spec,exit,bar,value<0); };
export const balance = s => s.initialBalance + s.trades.filter(t => t.status === 'closed').reduce((sum, t) => sum + t.pnl, 0);
export const floating = (s, bar) => s.trades.filter(t => t.status === 'open').reduce((sum, t) => sum + pnl(t, t.side === 'buy' ? bar.close : bar.ask.close,bar), 0);


// Shared preview and server validation. Sizing rounds DOWN to each instrument's quantity step.
export function prepareOrder(session, bar, input) {
  const spec=instrument(session.instrumentId);
  const { side } = input, type = input.type ?? 'market';
  if (!['buy','sell'].includes(side) || !['market','limit'].includes(type)) throw new Error('Vyber Long/Short a Market/Limit.');
  const quote = side === 'buy' ? bar.ask.close : bar.close;
  const entry = type === 'market' ? quote : input.entry;
  if (!Number.isFinite(entry) || entry <= 0) throw new Error('Vyplň platnou vstupní cenu.');
  if (type === 'limit' && (side === 'buy' ? entry >= quote : entry <= quote)) throw new Error(side === 'buy' ? 'Buy limit musí být pod aktuálním ASK.' : 'Sell limit musí být nad aktuálním BID.');
  const direction = side === 'buy' ? 1 : -1;
  const stop = input.stop ?? (entry - direction * input.stopPips * (spec.pipSize||spec.tickSize));
  const target = input.target ?? (entry + direction * input.targetPips * (spec.pipSize||spec.tickSize));
  if (![stop,target].every(p => Number.isFinite(p) && p > 0)) throw new Error('Vyplň platné ceny SL a TP.');
  if (direction * (entry-stop) < 0.000009 || direction * (target-entry) < 0.000009) throw new Error('Long vyžaduje SL pod vstupem a TP nad vstupem; Short opačně.');
  if(spec.kind==='futures' && ![entry,stop,target].every(p=>validTick(p,spec)))throw new Error(`Cena musí odpovídat kroku ${spec.tickSize}.`);
  // Keep the old pip form validation for previously supported API clients.
  if (input.stop === undefined && ![input.stopPips,input.targetPips].every(v=>Number.isFinite(v) && v>=1 && v<=10000)) throw new Error('SL a TP musí být 1–10 000 pipů.');
  const equity = balance(session) + floating(session,bar);
  if (equity <= 0) throw new Error('Účet nemá kladnou equity.');
  const stopDistance = Math.abs(roundPrice(entry,spec)-roundPrice(stop,spec));
  if (stopDistance < 0.000009) throw new Error('Stop-loss je příliš blízko vstupu.');
  const riskPerUnit=stopDistance*spec.pointValue*conversionRate(spec,stop,bar,true);
  let lots = input.lots, riskBudget;
  if (input.riskValue !== undefined) {
    if (!['usd','percent'].includes(input.riskMode) || !Number.isFinite(input.riskValue) || input.riskValue <= 0) throw new Error('Zadej kladné riziko v USD nebo procentech equity.');
    riskBudget = input.riskMode === 'percent' ? equity*input.riskValue/100 : input.riskValue;
    if (riskBudget > equity) throw new Error('Riziko nesmí překročit aktuální equity.');
    lots = Number((Math.floor(riskBudget/riskPerUnit/spec.quantityStep+1e-9)*spec.quantityStep).toFixed(2));
  }
  if(!Number.isFinite(lots)||lots<spec.minQuantity||lots>spec.maxQuantity||Math.abs(lots/spec.quantityStep-Math.round(lots/spec.quantityStep))>1e-7)throw new Error(`Objem musí být ${spec.minQuantity}–${spec.maxQuantity} ${spec.quantityUnit}, krok ${spec.quantityStep}. Uprav riziko nebo SL.`);
  const exitQuote = side === 'buy' ? bar.close : bar.ask.close;
  if (type === 'market' && direction*(exitQuote-stop) <= 0) throw new Error('Stop-loss je uvnitř aktuálního spreadu. Zvětši SL.');
  return { side,type,lots,instrumentId:spec.id,pointValue:spec.pointValue,entry:roundPrice(entry,spec),stop:roundPrice(stop,spec),target:roundPrice(target,spec),
    riskMode:input.riskMode, riskValue:input.riskValue, riskBudget,
    plannedRisk:riskPerUnit*lots, plannedReward:Math.abs(target-entry)*lots*spec.pointValue*conversionRate(spec,target,bar) };
}

export function openTrade(session, bar, input, id) {
  const order = prepareOrder(session,bar,input);
  session.trades.push({ ...order, id, requestedEntry:order.entry, placedAt:bar.time+60,
    ...(input.drawingId ? {drawingId:input.drawingId} : {}),
    ...(order.type === 'market' ? { openedAt:bar.time+60 } : {}),
    status:order.type === 'limit' ? 'pending' : 'open', executionVersion:2 });
}

function finishTrade(trade, price, time, reason,bar) {
  Object.assign(trade, { status: 'closed', exit: price, closedAt: time, reason, pnl: pnl(trade, price,bar) });
}

export function closeTrade(session, bar, id) {
  const trade = session.trades.find(t => t.id === id && t.status === 'open');
  if (!trade) throw new Error('Otevřený obchod neexistuje.');
  finishTrade(trade, trade.side === 'buy' ? bar.close : bar.ask.close, bar.time + 60, 'Ruční uzavření',bar);
}

// Moves the stop-loss of an open trade to its fill price. Allowed only while the trade is in profit,
// so the new stop is on the correct side of the current exit quote.
export function moveStopToBreakeven(session, bar, id) {
  const trade = session.trades.find(t => t.id === id && t.status === 'open');
  if (!trade) throw new Error('Otevřený obchod neexistuje.');
  if (trade.stop === trade.entry) throw new Error('Stop-loss už je na ceně vstupu.');
  const direction = trade.side === 'buy' ? 1 : -1, exitQuote = trade.side === 'buy' ? bar.close : bar.ask.close;
  if (direction*(exitQuote-trade.entry) <= 0) throw new Error('Breakeven jde nastavit, až je obchod v zisku.');
  Object.assign(trade,{ initialStop:trade.initialStop ?? trade.stop, stop:trade.entry, breakevenAt:bar.time+60 });
}

// Returns a stop moved to breakeven back to the original stop-loss.
export function restoreStop(session, bar, id) {
  const trade = session.trades.find(t => t.id === id && t.status === 'open');
  if (!trade) throw new Error('Otevřený obchod neexistuje.');
  if (trade.stop !== trade.entry || !Number.isFinite(trade.initialStop)) throw new Error('Stop-loss není posunutý na breakeven.');
  const direction = trade.side === 'buy' ? 1 : -1, exitQuote = trade.side === 'buy' ? bar.close : bar.ask.close;
  if (direction*(exitQuote-trade.initialStop) <= 0) throw new Error('Původní stop-loss je už za aktuální cenou.');
  trade.stop = trade.initialStop;
  delete trade.initialStop; delete trade.breakevenAt;
}

/** Result type of a closed trade: 'stop' | 'breakeven' | 'target' | 'manual'. */
export function tradeOutcome(trade) {
  const reason = String(trade.reason || '');
  if (/^(Breakeven|BE)\b/.test(reason)) return 'breakeven';
  if (/^(Stop-loss|SL)\b/.test(reason)) return 'stop';
  if (/^(Take-profit|TP)\b/.test(reason)) return 'target';
  return 'manual';
}
export const OUTCOME_LABELS = { stop:'Stop-loss', breakeven:'Breakeven', target:'Take-profit', manual:'Ruční uzavření' };

export function cancelOrder(session, bar, id) {
  const trade = session.trades.find(t => t.id === id && t.status === 'pending');
  if (!trade) throw new Error('Čekající příkaz neexistuje.');
  Object.assign(trade,{ status:'cancelled',cancelledAt:bar.time+60,reason:'Zrušeno před vstupem' });
}

export function processBar(session, bar) {
  const intrabarFills = new Set();
  for (const t of session.trades.filter(t => t.status === 'pending')) {
    // A long limit is triggered by ASK, a short by BID. No fills on already revealed bars.
    const q = t.side === 'buy' ? bar.ask : bar;
    const buy = t.side === 'buy';
    const gapFill = buy ? q.open <= t.requestedEntry : q.open >= t.requestedEntry;
    if (gapFill || (buy ? q.low <= t.requestedEntry : q.high >= t.requestedEntry)) {
      Object.assign(t,{ status:'open',entry:gapFill ? q.open : t.requestedEntry,openedAt:bar.time+60 });
      if (!gapFill) intrabarFills.add(t.id);
    }
  }
  for (const t of session.trades.filter(t => t.status === 'open')) {
    const q = t.side === 'buy' ? bar : bar.ask;
    const buy = t.side === 'buy';
    if (intrabarFills.has(t.id)) {
      // Unknown order of entry and extremes: SL wins conservatively; never credit a TP
      // that may have happened BEFORE the pending order filled in this minute.
      if (buy ? q.low <= t.stop : q.high >= t.stop) finishTrade(t,t.stop,bar.time+60,'Stop-loss · minuta vstupu',bar);
      continue;
    }
    const atEntry = t.stop === t.entry;
    if (buy ? q.open <= t.stop : q.open >= t.stop) finishTrade(t, q.open, bar.time + 60, atEntry ? 'BE · gap' : 'SL · gap',bar);
    else if (buy ? q.open >= t.target : q.open <= t.target) finishTrade(t, q.open, bar.time + 60, 'TP · gap',bar);
    // Intraminute sequence is unknown: when both are hit, take the conservative SL.
    else if (buy ? q.low <= t.stop : q.high >= t.stop) finishTrade(t, t.stop, bar.time + 60, atEntry ? 'Breakeven' : 'Stop-loss',bar);
    else if (buy ? q.high >= t.target : q.low <= t.target) finishTrade(t, t.target, bar.time + 60, 'Take-profit',bar);
  }
}

export function advance(session, bars, timeframe, steps = 1) {
  if (!TIMEFRAMES.includes(timeframe) || !Number.isInteger(steps) || steps < 1 || steps > 100) throw new Error('Neplatný krok replaye.');
  for (let n = 0; n < steps && session.cursor < bars.length - 1; n++) {
    const target = bucketEnd(bars[session.cursor].time + 60, timeframe);
    do {
      session.cursor++;
      processBar(session, bars[session.cursor]);
    } while (session.cursor < bars.length - 1 && bars[session.cursor + 1].time + 60 <= target);
  }
  return session;
}

export function goToMarketSession(session,bars,id,settings){
  const target=nextMarketSession(bars,session.cursor,id,settings);
  while(session.cursor<target.cursor){session.cursor++;processBar(session,bars[session.cursor]);}
  return session;
}
