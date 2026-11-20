// Loads optional local settings from .env (e.g. MARKET_DATA_DIR) before any other module reads
// process.env. Imported first by server/index.mjs. Variables already set win. Skipped under
// `node --test`, so tests never pick up a developer's real data folders.
// (node --env-file together with --watch restarts endlessly on Windows, hence this module.)
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(new URL('../.env', import.meta.url));
if (!process.env.NODE_TEST_CONTEXT && existsSync(file)) process.loadEnvFile(file);
