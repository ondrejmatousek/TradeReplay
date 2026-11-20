// Worker thread for chart history: reading a minute file (tens of MB of JSON + checksum) and
// aggregating it takes up to seconds on the server. Done here, it never blocks replay commands.
// Higher-timeframe candles of a whole file are kept on disk per file hash (data/aggregates).
import { parentPort, workerData } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { aggregate, bucketStart } from '../src/engine.js';

const { dataRoot, datasetsDir } = workerData;
const aggregateDir = join(dataRoot, 'aggregates');
export const DISK_CACHED = new Set(['15m', '30m', '1h', '4h', '1D', '1W', '1M']);
const files = new Map(), memory = new Map();

function minutes(source) {
  if (!files.has(source.id)) {
    const content = readFileSync(join(datasetsDir, `${source.id}.json`), 'utf8');
    if (createHash('sha256').update(content).digest('hex') !== source.hash) throw new Error('Kontrolní součet datasetu nesouhlasí. Soubor byl změněn nebo poškozen.');
    files.set(source.id, JSON.parse(content));
    if (files.size > 2) files.delete(files.keys().next().value);
  }
  return files.get(source.id);
}
// Memory, then disk, then compute (and store). `part` distinguishes the cut at a session start.
function cached(source, timeframe, part, compute) {
  const key = `${source.id}:${source.hash}:${timeframe}:${part}`;
  if (memory.has(key)) return memory.get(key);
  const file = join(aggregateDir, `${source.id}-${String(source.hash).slice(0, 16)}-${timeframe}${part === 'all' ? '' : `-${part}`}.json`);
  let candles = null;
  if (DISK_CACHED.has(timeframe) && existsSync(file)) { try { candles = JSON.parse(readFileSync(file, 'utf8')); } catch {} }
  if (!candles) {
    candles = compute();
    if (DISK_CACHED.has(timeframe)) {
      try { mkdirSync(aggregateDir, { recursive: true }); const temp = `${file}.${process.pid}.tmp`; writeFileSync(temp, JSON.stringify(candles)); renameSync(temp, file); } catch {}
    }
  }
  memory.set(key, candles);
  if (memory.size > 120) memory.delete(memory.keys().next().value);
  return candles;
}
const whole = (source, timeframe) => cached(source, timeframe, 'all', () => { const m = minutes(source); return aggregate(m, m.length - 1, timeframe); });

// Candles of one file before `before`: complete buckets come from the cached whole-file candles,
// only the bucket containing the boundary is rebuilt from minutes before it.
export function sourceCandles(source, timeframe, before) {
  const all = whole(source, timeframe);
  if (before >= source.to) return all;
  const boundary = bucketStart(before, timeframe);
  let low = 0, high = all.length;
  while (low < high) { const middle = (low + high) >>> 1; if (all[middle].time < boundary) low = middle + 1; else high = middle; }
  const partial = cached(source, timeframe, `before${before}`, () => {
    const m = minutes(source);
    let from = 0, to = m.length;
    while (from < to) { const middle = (from + to) >>> 1; if (m[middle].time < boundary) from = middle + 1; else to = middle; }
    let end = from; while (end < m.length && m[end].time < before) end++;
    return end > from ? aggregate(m.slice(from, end), end - from - 1, timeframe) : [];
  });
  return all.slice(0, low).concat(partial);
}

parentPort?.on('message', ({ id, source, timeframe, before, tail }) => {
  try {
    const candles = sourceCandles(source, timeframe, before);
    // Only the newest `tail` candles are needed by the caller (0 = just warm the cache).
    parentPort.postMessage({ id, candles: tail ? candles.slice(-tail) : [] });
  } catch (error) { parentPort.postMessage({ id, error: error.message }); }
});
