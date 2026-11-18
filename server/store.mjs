import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';

export const dataRoot = resolve(process.env.TRADE_REPLAY_DATA_DIR || 'data');
mkdirSync(dataRoot, { recursive: true });
export const db = new DatabaseSync(join(dataRoot, 'tradereplay.sqlite'));
db.exec(`PRAGMA busy_timeout=5000;
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS datasets (id TEXT PRIMARY KEY, metadata TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, state TEXT NOT NULL);`);
export const datasets = () => db.prepare('SELECT metadata FROM datasets').all().map(r => JSON.parse(r.metadata))
  .sort((a,b) => b.to - a.to || String(b.importedAt || '').localeCompare(String(a.importedAt || '')));
// Lists need a count and a short gap preview, not every missing-minute interval of a decade.
// Parsing all dataset metadata (with gap lists) costs ~0.1 s per call; it is cached until the
// datasets table changes (imports only insert, so count + max rowid + total size detect any change).
let summaryCache=null;
export const datasetSummaries=()=>{
  const {c,m,l}=db.prepare('SELECT count(*) c, max(rowid) m, sum(length(metadata)) l FROM datasets').get(),key=`${c}:${m}:${l}`;
  if(summaryCache?.key!==key)summaryCache={key,list:datasets().map(d=>{const {gaps=[],...rest}=d;return {...rest,gapCount:gaps.length,gaps:gaps.slice(0,8)};})};
  return summaryCache.list;
};
export const sessions = () => db.prepare('SELECT state FROM sessions').all().map(r => JSON.parse(r.state)).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt));
export function saveSession(s) {
  s.updatedAt = new Date().toISOString();
  db.prepare('INSERT OR REPLACE INTO sessions(id,state) VALUES (?,?)').run(s.id, JSON.stringify(s));
  return s;
}
// Removes the session with everything stored in it (trades, notes, drawings).
export function deleteSession(id) {
  return db.prepare('DELETE FROM sessions WHERE id=?').run(id).changes > 0;
}
export function getSession(id) {
  const row = db.prepare('SELECT state FROM sessions WHERE id=?').get(id);
  if (!row) throw new Error('Session nenalezena.');
  return JSON.parse(row.state);
}
export function getDataset(id) {
  const row = db.prepare('SELECT metadata FROM datasets WHERE id=?').get(id);
  if (!row) throw new Error('Dataset nenalezen.');
  return JSON.parse(row.metadata);
}
const cache = new Map();
export function getBars(id) {
  if (!cache.has(id)) {
    const metadata = getDataset(id);
    const content = readFileSync(join(dataRoot, 'datasets', `${id}.json`), 'utf8');
    if (createHash('sha256').update(content).digest('hex') !== metadata.hash) throw new Error('Kontrolní součet datasetu nesouhlasí. Soubor byl změněn nebo poškozen.');
    cache.set(id, JSON.parse(content));
    if (cache.size > 4) cache.delete(cache.keys().next().value);
  }
  return cache.get(id);
}
