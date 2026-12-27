# WQU Data & Ops Engineering Journal

[![CI](https://github.com/aguirre546/wqu-data-ops-journal/actions/workflows/ci.yml/badge.svg)](https://github.com/aguirre546/wqu-data-ops-journal/actions/workflows/ci.yml)

Daily knowledge base and runnable toolkit for Data Science, AI Operations, and Lean Six Sigma work. The repo is organized for small daily commits: cheatsheets, zero-dependency Node.js CLIs, sample data, and dated journal entries.

Requires **Node.js 18+**. No npm packages to install.

## Quick start

```bash
# Profile the sample operations extract
node scripts/csv-profiler.mjs sample-data/sample-ops.csv

# Same profile as JSON
node scripts/csv-profiler.mjs sample-data/sample-ops.csv --json

# Six Sigma calculator: units, opportunities per unit, defects
node scripts/six-sigma-calc.mjs --units 1000 --opportunities 5 --defects 12
node scripts/six-sigma-calc.mjs 1000 5 12 --json

# Create today's journal entry (does not overwrite an existing file)
node scripts/new-log.mjs
node scripts/new-log.mjs --date 2026-12-29

# Run unit tests
npm test
```

npm script aliases:

```bash
npm run profile -- sample-data/sample-ops.csv
npm run six-sigma -- --units 1000 --opportunities 5 --defects 12
npm run new-log -- --date 2026-12-29
```

## Folder guide

| Path | Purpose |
| --- | --- |
| `cheatsheets/` | Working references for SQL, pandas, Sheets/Excel, and Lean Six Sigma KPIs |
| `scripts/` | Zero-dependency Node.js ESM CLIs |
| `sample-data/` | Small realistic extracts for local CLI checks |
| `templates/daily-log.md` | Template used by `new-log.mjs` |
| `logs/YYYY-MM/YYYY-MM-DD.md` | Dated daily journal entries |
| `test/` | `node:test` unit tests |
| `.github/workflows/ci.yml` | CI: `npm test` on push and pull request |

### Cheatsheets

- [`cheatsheets/sql-ops-analytics.md`](cheatsheets/sql-ops-analytics.md) — CTEs, window functions, cohort/funnel queries, SLA breach queries, deduping
- [`cheatsheets/python-pandas-cleaning.md`](cheatsheets/python-pandas-cleaning.md) — messy-data patterns, datetime/timezone fixes, groupby/pivot recipes
- [`cheatsheets/sheets-excel-ops.md`](cheatsheets/sheets-excel-ops.md) — XLOOKUP, QUERY, ARRAYFORMULA, SLA/KPI formulas
- [`cheatsheets/lean-six-sigma-kpis.md`](cheatsheets/lean-six-sigma-kpis.md) — DMAIC checklist, cycle time, lead time, DPMO/Sigma level, throughput, defect rate

### Scripts

- `scripts/csv-profiler.mjs` — prints row/column counts, missing-value percentages, distinct counts, and inferred numeric min/max/mean
- `scripts/six-sigma-calc.mjs` — defect rate, yield %, DPMO, and approximate Sigma level (long-term, with the conventional 1.5σ shift)
- `scripts/new-log.mjs` — creates `logs/YYYY-MM/YYYY-MM-DD.md` from the template; exits non-zero if that date already exists

CSV profiler treats blank cells and common tokens (`NA`, `N/A`, `null`, `none`, `nan`, `-`) as missing. A column is numeric only when every present value parses as a number.

## Daily contribution workflow

1. Create the day's log:
   ```bash
   node scripts/new-log.mjs
   ```
2. Do the work: query, clean, calculate, or investigate. Drop reusable patterns into the matching cheatsheet.
3. If you touched a CSV, profile it:
   ```bash
   node scripts/csv-profiler.mjs path/to/extract.csv
   ```
4. If you counted defects, record DPMO and Sigma:
   ```bash
   node scripts/six-sigma-calc.mjs --units <n> --opportunities <n> --defects <n>
   ```
5. Fill the journal sections (intent, work log, metrics, learnings, tomorrow).
6. Run tests, then commit:
   ```bash
   npm test
   git add logs cheatsheets scripts sample-data
   git commit -m "Log YYYY-MM-DD: <one-line outcome>"
   ```

Keep one calendar day per file. Do not rewrite history in old logs; add a follow-up note on the current day instead.

## Tests and CI

```bash
npm test
```

Tests use Node's built-in `node:test` and `node:assert` runners. GitHub Actions runs the same command on every push and pull request.

## License

MIT. See [LICENSE](LICENSE).
