# TradeReplay

Personal application. Development workflow is defined centrally in the
app-development skill (C:\AI-Harness\skills\app-development\SKILL.md).

- Start development tasks with `/app-development <task>`.
- Shared rules: C:\AI-Harness\rules (coding.md, security.md, analysis.md)
  and quality gates: C:\AI-Harness\gates\quality-gates.md.
- Project configuration (build/tests/review): C:\AI-Harness\projects\TradeReplay.json
  ("trusted": true - build and tests run automatically).
- Ask before destructive operations, deployment, fundamental architecture
  changes, dependency installs, commits and pushes.

## Project notes
- Technology: Node.js 24 (ES modules). Server `server/index.mjs` with node:sqlite,
  Vite frontend (`src/`), lightweight-charts v5.
- Build: `npm run build` (vite build -> dist/). Tests: `npm test`
  (node --test tests/*.test.mjs).
- Dev server: `npm run dev` (port 4173), or via .claude/launch.json.
- Real data lives in `data/` (tradereplay.sqlite, datasets/). Never modify it while
  testing: use a sandbox copy (TRADE_REPLAY_DATA_DIR pointing to a temp folder with a
  copy of the database and a junction to data/datasets).
- Never read or print secrets from `data/oracle-ssh/` or production env files.
- Deployment: Oracle Cloud, see docs/oracle-operations.md. Deploy only on explicit
  request, always with backups of code and database.
- Local Git repository (branch main, no remote). Never add a remote or push without approval.
- `src/theme-light.css` is generated: after colour changes in `src/style.css` run
  `node scripts/build-light-theme.mjs` (a test checks it is up to date).
