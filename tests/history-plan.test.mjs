import {test} from 'node:test';
import assert from 'node:assert/strict';
import {historyPlan} from '../server/history-plan.mjs';
test('ten-year download uses consecutive bounded calendar years through today',()=>{
  const p=historyPlan(Date.parse('2026-11-04T10:00:00Z'));
  assert.equal(p.from,'2016-11-04');assert.equal(p.to,'2026-11-05');assert.equal(p.ranges.length,11);
  assert.equal(p.ranges[0].from,p.from);assert.equal(p.ranges.at(-1).to,p.to);
  p.ranges.forEach((r,i)=>{assert.ok(Date.parse(r.to)>Date.parse(r.from));assert.ok((Date.parse(r.to)-Date.parse(r.from))/86400000<=366);if(i)assert.equal(r.from,p.ranges[i-1].to);});
});
