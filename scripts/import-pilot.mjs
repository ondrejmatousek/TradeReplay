import '../server/env.mjs';
import { importDukascopy } from '../server/importer.mjs';
try {
  const data = await importDukascopy(process.argv[2] || '2025-09-01', process.argv[3] || '2025-10-01', (p,m) => console.log(`${p}% ${m}`));
  console.log(JSON.stringify({ id: data.id, count: data.count, from: data.from, to: data.to, gaps: data.gaps.length }));
} catch (error) { console.error(error.message); process.exitCode = 1; }
