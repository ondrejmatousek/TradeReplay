import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openTrade, processBar, moveStopToBreakeven, restoreStop, tradeOutcome, closeTrade } from '../src/engine.js';
import { sessionAnalytics } from '../src/session-analytics.js';
import { tradeRecord } from '../src/trade-export.js';

const minute = (time, o = 1.1, h = 1.101, l = 1.099, c = 1.1005) => ({ time, open:o, high:h, low:l, close:c, volume:10,
  ask: { open:o+0.0002, high:h+0.0002, low:l+0.0002, close:c+0.0002 } });
const session = () => ({ initialBalance:50000, cursor:0, startCursor:0, trades:[] });
const longTrade = () => { const s = session(); openTrade(s, minute(0), { side:'buy', lots:1, stopPips:20, targetPips:40 }, 'l'); return s; };

test('breakeven moves the stop to the fill price and keeps the original stop', () => {
  const s = longTrade(), t = s.trades[0], original = t.stop;
  moveStopToBreakeven(s, minute(60, 1.101, 1.102, 1.1008, 1.1015), 'l');
  assert.equal(t.stop, t.entry);
  assert.equal(t.initialStop, original);
  assert.equal(t.breakevenAt, 120);
  assert.throws(() => moveStopToBreakeven(s, minute(120, 1.101, 1.102, 1.1008, 1.1015), 'l'), /už je na ceně vstupu/);
});

test('breakeven is refused while the trade is not in profit or not open', () => {
  const s = longTrade();
  // BID 1.1005 is below the ASK entry 1.1007: the stop would be above the market.
  assert.throws(() => moveStopToBreakeven(s, minute(60), 'l'), /až je obchod v zisku/);
  assert.equal(s.trades[0].initialStop, undefined);
  assert.throws(() => moveStopToBreakeven(s, minute(60), 'missing'), /neexistuje/);
  const short = session();
  openTrade(short, minute(0), { side:'sell', lots:1, stopPips:20, targetPips:40 }, 's');
  assert.throws(() => moveStopToBreakeven(short, minute(60, 1.1, 1.101, 1.099, 1.1003), 's'), /až je obchod v zisku/);
  moveStopToBreakeven(short, minute(60, 1.0995, 1.1, 1.099, 1.0995), 's');
  assert.equal(short.trades[0].stop, short.trades[0].entry);
});

test('a trade stopped at entry closes as Breakeven with zero P/L', () => {
  const s = longTrade(), t = s.trades[0];
  moveStopToBreakeven(s, minute(60, 1.101, 1.102, 1.1008, 1.1015), 'l');
  processBar(s, minute(120, 1.101, 1.1012, 1.1, 1.1003));
  assert.equal(t.status, 'closed');
  assert.equal(t.reason, 'Breakeven');
  assert.equal(t.exit, t.entry);
  assert.ok(Math.abs(t.pnl) < 1e-9);
  assert.equal(tradeOutcome(t), 'breakeven');
});

test('a gap through the breakeven stop is a breakeven exit with a real loss', () => {
  const s = longTrade(), t = s.trades[0];
  moveStopToBreakeven(s, minute(60, 1.101, 1.102, 1.1008, 1.1015), 'l');
  processBar(s, minute(120, 1.1, 1.1003, 1.0995, 1.1));
  assert.equal(t.reason, 'BE · gap');
  assert.ok(t.pnl < 0);
  assert.equal(tradeOutcome(t), 'breakeven', 'closed by the breakeven stop');
  assert.equal(tradeRecord({ trade:t, no:1 }).result, 'loss', 'but the gap made it a real loss');
});

test('outcomes: stop-loss, breakeven, take-profit and manual exits', () => {
  for (const [reason, kind] of [['Stop-loss','stop'],['SL · gap','stop'],['Stop-loss · minuta vstupu','stop'],['Breakeven','breakeven'],['BE · gap','breakeven'],
    ['Take-profit','target'],['TP · gap','target'],['Ruční uzavření','manual'],[undefined,'manual']])
    assert.equal(tradeOutcome({ reason }), kind, String(reason));
});

test('statistics count breakeven exits separately from wins and losses', () => {
  const closed = (id, pnl, reason, closedAt) => ({ id, status:'closed', pnl, reason, closedAt, side:'buy' });
  const s = { initialBalance:1000, trades:[closed('a',-50,'Stop-loss',100), closed('b',-0.4,'BE · gap',200), closed('c',0,'Breakeven',300), closed('d',100,'Take-profit',400), closed('e',20,'Ruční uzavření',500)] };
  const a = sessionAnalytics(s, { startTime:0, currentTime:1000 }, 'UTC');
  assert.equal(a.wins, 2); assert.equal(a.losses, 2, 'a BE gap with a loss is a loss'); assert.equal(a.breakeven, 1);
  assert.deepEqual(a.exits, { stop:1, breakeven:2, target:1, manual:1 });
  assert.equal(a.winRate, 40);
  assert.ok(Math.abs(a.profitFactor - 120/50.4) < 1e-9, 'profit factor still uses every realized P/L');
  assert.ok(Math.abs(a.payoff - 60/25.2) < 1e-9);
  assert.ok(Math.abs(a.profit - 69.6) < 1e-9);
});

test('export keeps the planned stop and marks the breakeven result', () => {
  const s = longTrade(), t = s.trades[0];
  moveStopToBreakeven(s, minute(60, 1.101, 1.102, 1.1008, 1.1015), 'l');
  processBar(s, minute(120, 1.101, 1.1012, 1.1, 1.1003));
  const r = tradeRecord({ trade:t, no:1 }, { precision:5 });
  assert.equal(r.result, 'breakeven'); assert.equal(r.exitType, 'breakeven');
  assert.equal(r.initialStopLoss, t.initialStop); assert.equal(r.stopLoss, t.entry);
  assert.equal(r.plannedRiskReward, 2);
  const won = longTrade();
  moveStopToBreakeven(won, minute(60, 1.101, 1.102, 1.1008, 1.1015), 'l');
  processBar(won, minute(120, 1.101, 1.105, 1.1009, 1.104));
  const w = tradeRecord({ trade:won.trades[0], no:1 }, { precision:5 });
  assert.equal(w.exitType, 'target'); assert.equal(w.result, 'win'); assert.equal(w.initialStopLoss, won.trades[0].initialStop);
  const manual = longTrade(); closeTrade(manual, minute(60), 'l');
  assert.equal(tradeRecord({ trade:manual.trades[0], no:1 }).exitType, 'manual');
});

test('a breakeven stop can be returned to the original stop-loss and moved again', () => {
  const s = longTrade(), t = s.trades[0], original = t.stop, profit = minute(60, 1.101, 1.102, 1.1008, 1.1015);
  assert.throws(() => restoreStop(s, profit, 'l'), /není posunutý/);
  moveStopToBreakeven(s, profit, 'l');
  restoreStop(s, profit, 'l');
  assert.equal(t.stop, original);
  assert.equal(t.initialStop, undefined); assert.equal(t.breakevenAt, undefined);
  processBar(s, minute(120, 1.101, 1.1012, 1.1, 1.1003));
  assert.equal(t.status, 'open', 'touching entry no longer closes the trade');
  moveStopToBreakeven(s, profit, 'l');
  assert.equal(t.initialStop, original);
  assert.throws(() => restoreStop(s, minute(180, 1.1, 1.1, 1.0985, 1.0985), 'missing'), /neexistuje/);
});

test('the original stop cannot be restored once price is already beyond it', () => {
  const short = session();
  openTrade(short, minute(0), { side:'sell', lots:1, stopPips:20, targetPips:40 }, 's');
  const t = short.trades[0];
  moveStopToBreakeven(short, minute(60, 1.0995, 1.1, 1.099, 1.0995), 's');
  // Synthetic quote above the original short stop without having touched the BE stop.
  assert.throws(() => restoreStop(short, minute(120, 1.103, 1.103, 1.103, 1.103), 's'), /za aktuální cenou/);
  assert.equal(t.stop, t.entry);
});

test('a short breakeven stop returns to the original stop above entry', () => {
  const short = session();
  openTrade(short, minute(0), { side:'sell', lots:1, stopPips:20, targetPips:40 }, 's');
  const t = short.trades[0], original = t.stop, profit = minute(60, 1.0995, 1.1, 1.099, 1.0995);
  moveStopToBreakeven(short, profit, 's');
  restoreStop(short, profit, 's');
  assert.equal(t.stop, original); assert.ok(t.stop > t.entry);
});
