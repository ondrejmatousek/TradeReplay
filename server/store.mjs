import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';

// App data (sessions, accounts, aggregate cache) always lives in TRADE_REPLAY_DATA_DIR.
// Candles live in the shared MarketData store (MARKET_DATA_DIR: catalog.sqlite, datasets/, raw/)
// used also by TradeStats and filled by the MarketData service. Without MARKET_DATA_DIR the
// previous single-folder layout is used (catalog inside tradereplay.sqlite).
export const dataRoot = resolve(process.env.TRADE_REPLAY_DATA_DIR || 'data');
export const marketRoot = process.env.MARKET_DATA_DIR ? resolve(process.env.MARKET_DATA_DIR) : null;
const candleRoot = marketRoot || dataRoot;
export const datasetsDir = join(candleRoot, 'datasets');
export const rawDir = join(candleRoot, 'raw');
// A mistyped path or an unmounted volume must not silently start an empty store; a new store is
// created by the MarketData service (or explicitly with MARKET_DATA_CREATE=1). Checked before
// anything is opened.
if (marketRoot && !existsSync(join(marketRoot, 'catalog.sqlite'))) {
  if (process.env.MARKET_DATA_CREATE !== '1') throw new Error(`Společné úložiště svíček nenalezeno: ${join(marketRoot, 'catalog.sqlite')}. Zkontroluj MARKET_DATA_DIR.`);
  mkdirSync(marketRoot, { recursive: true });
}
mkdirSync(dataRoot, { recursive: true });
export const db = new DatabaseSync(join(dataRoot, 'tradereplay.sqlite'));
db.exec(`PRAGMA busy_timeout=5000;
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, state TEXT NOT NULL);`);
// Dataset catalog: same schema as the MarketData store (pins keep datasets used by sessions,
// superseded snapshots are hidden from listings but stay readable while they exist).
export const catalog = marketRoot ? new DatabaseSync(join(marketRoot, 'catalog.sqlite')) : db;
catalog.exec(`PRAGMA busy_timeout=5000;
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS datasets (id TEXT PRIMARY KEY, metadata TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pins (dataset_id TEXT NOT NULL, owner TEXT NOT NULL, ref TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (dataset_id, owner, ref));
CREATE TABLE IF NOT EXISTS superseded (dataset_id TEXT PRIMARY KEY, by_id TEXT NOT NULL, at TEXT NOT NULL);`);
export const datasets = () => catalog.prepare('SELECT metadata FROM datasets WHERE id NOT IN (SELECT dataset_id FROM superseded)').all().map(r => JSON.parse(r.metadata))
  .sort((a,b) => b.to - a.to || String(b.importedAt || '').localeCompare(String(a.importedAt || '')));
// Lists need a count and a short gap preview, not every missing-minute interval of a decade.
// Parsing all dataset metadata (with gap lists) costs ~0.1 s per call; it is cached until the
// catalog changes (count + max rowid + total size of datasets and superseded detect any change;
// the MarketData service inserts, supersedes and prunes).
let summaryCache=null;
export const datasetSummaries=()=>{
  const {c,m,l}=catalog.prepare('SELECT count(*) c, max(rowid) m, sum(length(metadata)) l FROM datasets').get();
  const s=catalog.prepare('SELECT count(*) c, max(rowid) m FROM superseded').get(),key=`${c}:${m}:${l}:${s.c}:${s.m}`;
  if(summaryCache?.key!==key)summaryCache={key,list:datasets().map(d=>{const {gaps=[],...rest}=d;return {...rest,gapCount:gaps.length,gaps:gaps.slice(0,8)};})};
  return summaryCache.list;
};
export const insertDataset=metadata=>catalog.prepare('INSERT OR IGNORE INTO datasets(id,metadata) VALUES (?,?)').run(metadata.id,JSON.stringify(metadata));
// Datasets a session replays; pinned so the MarketData service never deletes them.
export const sessionDatasetIds=s=>[...new Set([s.datasetId,...(s.sourceDatasets||[]).map(d=>d.id)].filter(Boolean))];
export const sessions = () => db.prepare('SELECT state FROM sessions').all().map(r => JSON.parse(r.state)).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt));
export function saveSession(s) {
  s.updatedAt = new Date().toISOString();
  db.prepare('INSERT OR REPLACE INTO sessions(id,state) VALUES (?,?)').run(s.id, JSON.stringify(s));
  // The session's pins are replaced, so datasets it no longer uses can be pruned.
  const ids=sessionDatasetIds(s),pins=catalog.prepare("SELECT dataset_id FROM pins WHERE owner='tradereplay' AND ref=?").all(s.id).map(p=>p.dataset_id);
  if(ids.length!==pins.length||ids.some(id=>!pins.includes(id))){
    catalog.exec('BEGIN IMMEDIATE');
    try{
      catalog.prepare("DELETE FROM pins WHERE owner='tradereplay' AND ref=?").run(s.id);
      const pin=catalog.prepare("INSERT OR IGNORE INTO pins(dataset_id,owner,ref,created_at) VALUES (?,'tradereplay',?,?)");
      for(const id of ids)pin.run(id,s.id,s.updatedAt);
      catalog.exec('COMMIT');
    }catch(error){catalog.exec('ROLLBACK');throw error;}
  }
  return s;
}
// Removes the session with everything stored in it (trades, notes, drawings) and its pins.
export function deleteSession(id) {
  const deleted = db.prepare('DELETE FROM sessions WHERE id=?').run(id).changes > 0;
  catalog.prepare("DELETE FROM pins WHERE owner='tradereplay' AND ref=?").run(id);
  return deleted;
}
export function getSession(id) {
  const row = db.prepare('SELECT state FROM sessions WHERE id=?').get(id);
  if (!row) throw new Error('Session nenalezena.');
  return JSON.parse(row.state);
}
export function getDataset(id) {
  const row = catalog.prepare('SELECT metadata FROM datasets WHERE id=?').get(id);
  if (!row) throw new Error('Dataset nenalezen.');
  return JSON.parse(row.metadata);
}
const cache = new Map();
export function getBars(id) {
  if (!cache.has(id)) {
    const metadata = getDataset(id);
    const content = readFileSync(join(datasetsDir, `${id}.json`), 'utf8');
    if (createHash('sha256').update(content).digest('hex') !== metadata.hash) throw new Error('Kontrolní součet datasetu nesouhlasí. Soubor byl změněn nebo poškozen.');
    cache.set(id, JSON.parse(content));
    if (cache.size > 4) cache.delete(cache.keys().next().value);
  }
  return cache.get(id);
}
