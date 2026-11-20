import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

// Shared MarketData store (MARKET_DATA_DIR): candles and catalog outside TradeReplay's data dir.
test('shared market store: lists current datasets, pins session datasets, writes imports there', async () => {
  const appDir = await mkdtemp(join(tmpdir(), 'tradereplay-app-')), marketDir = await mkdtemp(join(tmpdir(), 'tradereplay-market-'));
  process.env.TRADE_REPLAY_DATA_DIR = appDir;
  process.env.MARKET_DATA_DIR = marketDir;
  await mkdir(join(marketDir, 'datasets'));
  const start = Date.parse('2026-11-02T00:00:00Z') / 1000;
  const bars = Array.from({ length: 300 }, (_, i) => ({ time: start + i * 60, open: 1.1, high: 1.1001, low: 1.0999, close: 1.1, volume: 1, ask: { open: 1.1002, high: 1.1003, low: 1.1001, close: 1.1002 } }));
  const seed = new DatabaseSync(join(marketDir, 'catalog.sqlite'));
  seed.exec(`CREATE TABLE datasets (id TEXT PRIMARY KEY, metadata TEXT NOT NULL);
    CREATE TABLE superseded (dataset_id TEXT PRIMARY KEY, by_id TEXT NOT NULL, at TEXT NOT NULL);`);
  for (const [id, count] of [['dukascopy-eurusd-old', 200], ['dukascopy-eurusd-new', 300]]) {
    const content = JSON.stringify(bars.slice(0, count));
    await writeFile(join(marketDir, 'datasets', `${id}.json`), content);
    seed.prepare('INSERT INTO datasets VALUES (?, ?)').run(id, JSON.stringify({ id, source: 'dukascopy', provider: 'Dukascopy', symbol: 'EURUSD', instrumentId: 'EURUSD', label: 'EUR/USD',
      baseTimeframe: '1m', priceType: 'bid+ask', from: start, to: start + count * 60, count, hash: createHash('sha256').update(content).digest('hex'), importedAt: new Date().toISOString(), gaps: [] }));
  }
  seed.prepare("INSERT INTO superseded VALUES ('dukascopy-eurusd-old', 'dukascopy-eurusd-new', ?)").run(new Date().toISOString());
  seed.close();

  const { createApp } = await import('../server/index.mjs');
  const { catalog, db } = await import('../server/store.mjs');
  const app = await createApp();
  try {
    await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${app.server.address().port}/api`;
    const call = async (path, body, status) => {
      const r = await fetch(base + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
      const json = await r.json();
      if (status) assert.equal(r.status, status, JSON.stringify(json));
      return json;
    };
    const cat = await call('/catalog');
    assert.deepEqual(cat.datasets.map(d => d.id), ['dukascopy-eurusd-new'], 'superseded snapshot is hidden');
    const old = await call('/datasets/dukascopy-eurusd-old');
    assert.equal(old.bars.length, 200, 'a superseded dataset stays readable for pinned sessions');

    const s = await call('/sessions', { datasetId: 'dukascopy-eurusd-new', name: 'Shared', initialBalance: 10000, start: new Date((start + 600) * 1000).toISOString() }, 201);
    const pins = () => catalog.prepare("SELECT dataset_id, ref FROM pins WHERE owner='tradereplay'").all().map(p => `${p.dataset_id}:${p.ref}`);
    assert.deepEqual(pins(), [`dukascopy-eurusd-new:${s.id}`]);

    const t = Date.parse('2026-11-02T10:00:00Z') / 1000;
    const futures = Array.from({ length: 10 }, (_, i) => ({ time: t + i * 60, open: 20000, high: 20001, low: 19999, close: 20000, volume: 1 }));
    const imported = await call('/import/ohlc', { instrumentId: 'NQ1', sourceSymbol: 'CME_MINI:NQ1!', provider: 'CSV', bars: futures }, 201);
    assert.ok(existsSync(join(marketDir, 'datasets', `${imported.id}.json`)), 'imports go to the shared store');
    assert.ok(!existsSync(join(appDir, 'datasets')), 'nothing written to the app data dir');

    await call(`/sessions/${s.id}/delete`, {}, 200);
    assert.deepEqual(pins(), [], 'pins removed with the session');
    assert.deepEqual((await readdir(appDir)).filter(f => f.endsWith('.sqlite')), ['tradereplay.sqlite']);
  } finally {
    await new Promise(resolve => app.server.close(resolve));
    catalog.close();
    db.close();
    delete process.env.MARKET_DATA_DIR;
    await rm(appDir, { recursive: true, force: true });
    await rm(marketDir, { recursive: true, force: true });
  }
});
