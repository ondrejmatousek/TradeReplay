import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayTick,displayTimestamp,validDisplayZone,zoneOptionLabel } from '../src/display-time.js';
test('Prague uses winter and summer time without shifting the stored timestamp',()=>{
  assert.equal(zoneOptionLabel('Europe/Prague',Date.parse('2026-07-15T12:00Z')/1000),'UTC +2 – Praha');
  assert.equal(zoneOptionLabel('Europe/Prague',Date.parse('2026-01-15T12:00Z')/1000),'UTC +1 – Praha');
  assert.equal(zoneOptionLabel('Europe/London',Date.parse('2026-01-15T12:00Z')/1000),'UTC – Londýn');
  assert.equal(zoneOptionLabel('America/New_York',Date.parse('2026-01-15T12:00Z')/1000),'UTC -5 – New York');
  assert.equal(displayTick(Date.parse('2026-01-15T12:00Z')/1000,3,'Europe/Prague'),'13:00');
  assert.equal(displayTick(Date.parse('2026-07-15T12:00Z')/1000,3,'Europe/Prague'),'14:00');
  assert.equal(displayTick(Date.parse('2026-07-15T12:00Z')/1000,3,'UTC'),'12:00');
});
test('Prague crosses midnight and handles the daylight saving transition',()=>{
  const time=Date.parse('2026-03-29T01:00Z')/1000;
  assert.equal(displayTick(time-60,3,'Europe/Prague'),'01:59');
  assert.equal(displayTick(time,3,'Europe/Prague'),'03:00');
  assert.match(displayTimestamp(Date.parse('2026-01-15T23:30Z')/1000,'Europe/Prague'),/16\. 01\. 2026 00:30/);
  assert.equal(validDisplayZone('Europe/Prague'),true);assert.equal(validDisplayZone('invalid'),false);
});

test('current candle label follows the chart timeframe in the display zone',async()=>{
  const {candleRangeLabel,remainingLabel}=await import('../src/display-time.js');
  const t=Date.UTC(2025,3,4,8,0)/1000;
  assert.equal(candleRangeLabel(t,t+4*3600,'UTC','4h'),'pátek 04. 04. 2025 08:00 – 12:00');
  assert.equal(candleRangeLabel(t,t+4*3600,'Europe/Prague','4h'),'pátek 04. 04. 2025 10:00 – 14:00');
  const day=Date.UTC(2025,3,4)/1000;
  assert.equal(candleRangeLabel(day,day+86400,'Europe/Prague','1D'),'pátek 04. 04. 2025');
  assert.equal(candleRangeLabel(t,t+86400,'UTC','1h').endsWith('sobota 05. 04. 2025 08:00'),true);
  assert.equal(remainingLabel(2*3600+15*60),'2 h 15 min');
  assert.equal(remainingLabel(0),'0 min');
});
