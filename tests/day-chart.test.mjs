import test from 'node:test';
import assert from 'node:assert/strict';
import {dayChart} from '../src/session-dashboard.js';

const days=n=>Array.from({length:n},(_,i)=>({key:`2026-01-${String(i+1).padStart(2,'0')}`,value:i%2?150:-200}));
const widths=svg=>[...svg.matchAll(/<rect [^>]*width="([\d.]+)"/g)].map(m=>Number(m[1]));

test('day chart keeps a fixed viewBox without min-width so the card never scrolls',()=>{
  for(const n of [1,2,30,200]){
    const svg=dayChart(days(n));
    assert.match(svg,/viewBox="0 0 520 235"/);
    assert.doesNotMatch(svg,/min-width/);
    assert.equal(widths(svg).length,n);
  }
});

test('day chart bars stay narrow for few days and shrink to fit many days',()=>{
  assert.ok(widths(dayChart(days(2))).every(w=>w<=26));
  const many=dayChart(days(200));
  assert.ok(widths(many).every(w=>w>0&&w<=440/200));
  const labels=many.match(/<text [^>]*text-anchor="middle"/g)||[];
  assert.ok(labels.length>0&&labels.length<=8,`labels: ${labels.length}`);
});

test('day chart shows an empty state without data',()=>{
  assert.match(dayChart([]),/sd-empty/);
});
