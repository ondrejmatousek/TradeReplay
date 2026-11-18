import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importRange, isExpectedClosedDay } from '../server/import-range.mjs';

const now = Date.parse('2026-11-04T06:12:37Z');
test('current day import ends at the last completed minute, not tomorrow or the forming candle', () => {
  const range = importRange('2025-09-01','2026-11-05',now);
  assert.equal(range.end,Date.parse('2026-11-04T06:12:00Z'));
  assert.equal(range.partial,true);
  assert.equal(range.start,Date.parse('2025-09-01T00:00:00Z'));
});
test('completed historical ranges are stable and include yesterday without a one-day delay', () => {
  const range = importRange('2026-11-03','2026-11-04',now);
  assert.equal(range.end,Date.parse('2026-11-04T00:00:00Z'));
  assert.equal(range.partial,false);
});
test('tomorrow cutoff is recomputed for a repeated update', () => {
  const first = importRange('2026-11-04','2026-11-05',now);
  const later = importRange('2026-11-04','2026-11-05',now+300000);
  assert.equal(later.end-first.end,300000);
});
test('invalid, future, reversed and excessive ranges are rejected', () => {
  for (const [from,to] of [['2026-02-30','2026-03-01'],['2026-11-04','2026-11-06'],['2026-11-05','2026-11-06'],
    ['2026-11-04','2026-11-04'],['2003-01-01','2003-01-02'],['2023-01-01','2026-11-04'],[undefined,'2026-11-04']]) {
    assert.throws(()=>importRange(from,to,now));
  }
});
test('holiday and weekend closures are explicit; ordinary empty working days remain errors', () => {
  assert.equal(isExpectedClosedDay('2025-12-25'),true);
  assert.equal(isExpectedClosedDay('2026-01-01'),true);
  assert.equal(isExpectedClosedDay('2026-10-31'),true);
  assert.equal(isExpectedClosedDay('2026-11-04'),false);
});
