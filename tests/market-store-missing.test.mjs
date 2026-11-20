import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A mistyped MARKET_DATA_DIR or an unmounted volume must stop the app, not create an empty store.
test('missing shared store is refused', async () => {
  const appDir = await mkdtemp(join(tmpdir(), 'tradereplay-app-'));
  const missing = join(appDir, 'no-such-market-store');
  process.env.TRADE_REPLAY_DATA_DIR = appDir;
  process.env.MARKET_DATA_DIR = missing;
  try {
    await assert.rejects(import('../server/store.mjs'), /Společné úložiště svíček nenalezeno/);
    assert.ok(!(await readdir(appDir)).includes('no-such-market-store'));
  } finally {
    delete process.env.MARKET_DATA_DIR;
    await rm(appDir, { recursive: true, force: true, maxRetries: 5 });
  }
});
