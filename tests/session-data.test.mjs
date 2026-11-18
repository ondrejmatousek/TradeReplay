import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sessionDatasets,historyBounds,resolveSessionStart,sessionInputTime} from '../src/session-data.js';

const t=s=>Date.parse(s)/1000;
const ds=(id,asset,from,to,provider='Dukascopy')=>({id,instrumentId:asset,from:t(from),to:t(to),provider});
const catalog=[ds('us-2026','US100','2026-01-01T23:00Z','2026-11-04T10:28Z'),ds('gbp-2026','GBPAUD','2026-01-01T22:08Z','2026-11-04T10:26Z'),ds('us-2017','US100','2017-01-03T07:00Z','2017-12-29T21:00Z'),ds('us-2016','US100','2016-11-04T06:00Z','2016-12-30T21:01Z'),ds('gbp-2016','GBPAUD','2016-11-04T00:00Z','2016-12-30T22:00Z')];

test('session lists oldest history first independently of latest-first catalog ordering',()=>{
  const us=sessionDatasets(catalog,'US100'),gbp=sessionDatasets(catalog,'GBPAUD');
  assert.deepEqual(us.map(d=>d.id),['us-2016','us-2017','us-2026']);assert.equal(gbp[0].id,'gbp-2016');
  assert.equal(historyBounds(us).from,t('2016-11-04T06:00Z'));
  assert.equal(historyBounds(gbp).from,t('2016-11-04T00:00Z'));
});
test('typing an older start automatically picks its annual file even with 2026 selected',()=>{
  const resolved=resolveSessionStart(sessionDatasets(catalog,'US100'),sessionInputTime('2017-05-10T10:00'),'us-2026');
  assert.equal(resolved.dataset.id,'us-2017');assert.equal(resolved.start,t('2017-05-10T10:00Z'));assert.equal(resolved.shifted,false);
  assert.equal(resolveSessionStart(sessionDatasets(catalog,'GBPAUD'),t('2016-11-10T12:00Z'),'gbp-2026').dataset.id,'gbp-2016');
});
test('market closures between annual files visibly advance to the next opening',()=>{
  const result=resolveSessionStart(sessionDatasets(catalog,'US100'),t('2017-01-01T00:00Z'),'us-2016');
  assert.equal(result.dataset.id,'us-2017');assert.equal(result.start,t('2017-01-03T07:00Z'));assert.equal(result.shifted,true);
});
test('a missing multi-year range and future/out-of-history starts are rejected',()=>{
  const data=sessionDatasets(catalog,'US100');
  for(const time of [NaN,t('2015-01-01T00:00Z'),t('2019-05-01T00:00Z'),t('2026-11-05T00:00Z')])assert.throws(()=>resolveSessionStart(data,time,'us-2026'));
});
test('an explicit dataset/provider selection is retained when it covers the requested time',()=>{
  const data=[...sessionDatasets(catalog,'US100'),ds('other','US100','2016-01-01T00:00Z','2027-01-01T00:00Z','Other')];
  assert.equal(resolveSessionStart(data,t('2017-05-01T12:00Z'),'us-2017').dataset.id,'us-2017');
  assert.equal(resolveSessionStart(data,t('2017-05-01T12:00Z'),'other').dataset.id,'other');
});

test('new session defaults to a recent weekday with history before it, not the first minute of history',async()=>{
  const {defaultSessionStart}=await import('../src/session-data.js');
  const DAY=86400,bounds={from:Date.parse('2016-11-04T00:00Z')/1000},last=Date.parse('2026-11-04T10:25Z')/1000;
  const start=defaultSessionStart(undefined,bounds,last);
  assert.equal(new Date(start*1000).toISOString(),'2026-10-21T00:00:00.000Z');
  // A Saturday dataset start moves to Monday.
  const saturday=Date.parse('2025-11-01T03:00Z')/1000;
  assert.equal(new Date(defaultSessionStart({from:saturday},bounds,last)*1000).toISOString(),'2025-11-03T00:00:00.000Z');
  // A dataset at the very beginning of history is pushed 30 days in, so the chart has context.
  assert.ok(defaultSessionStart({from:bounds.from},bounds,last)>=bounds.from+30*DAY);
  // Short futures history (one day) keeps its own first minute.
  const fb={from:Date.parse('2026-11-03T07:26Z')/1000},fl=Date.parse('2026-11-04T09:26Z')/1000;
  assert.equal(defaultSessionStart(undefined,fb,fl),fb.from);
});
