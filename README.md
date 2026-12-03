# Lead Dashboard — project folder

A lead register that replaces the manager's Excel files. Next.js on Vercel plus one PostgreSQL database. The system **never sends** messages (the manager copies a draft and sends it by hand) and uses **no AI** (drafts come from fixed rules).

This folder is the design, the database, the API plan and the import engine. **The Next.js screens are not built yet.**

## Folder map

| Folder | What is inside | Read this when you want to... |
| --- | --- | --- |
| [`docs/`](docs/README.md) | Requirements (SRS), how the system works (HLD), code review | understand *what* to build and *why* |
| [`schema/`](schema/README.md) | PostgreSQL: tables, triggers, functions, blueprint, break-it tests | create the database |
| [`endpoints/`](endpoints/README.md) | API design for every page (cache rules, call chains) | build the Next.js route handlers |
| [`json-mapping/`](json-mapping/README.md) | The JSON rules: one mapping per Excel/CSV layout, the rulebook, the formats | change how files are read or add a new file layout |
| [`engine/`](engine/README.md) | Node.js / TypeScript import engine (the production one) | turn an uploaded sheet into clean leads |
| [`data/`](data/README.md) | Your 13 real source files, the engine's results, reports | check results or re-run tests |
| [`reference-python/`](reference-python/README.md) | The original Python engine, used only to prove the Node engine is right | regenerate the JSON rules or compare outputs |
| `CLAUDE.md` | Rules for Claude Code when it works in this folder | start a Claude Code session here |

## How the pieces fit

```
 Excel / CSV file ──► engine/ (reads the rules in json-mapping/) ──► clean leads (JSON)
                                                                         │
 browser (upload screen) ── batches of ~200 rows via endpoints/ ──►  schema/ (PostgreSQL)
                                                                         │ stores one register,
                                                                         │ blocks duplicates, writes the log
 Draft queue, lists, log, chat  ◄── endpoints/ ◄────────────────────────┘
```

## Using Supabase (owner)

The database is created from **one file**: paste `schema/supabase_one_paste.sql` into the Supabase SQL Editor and Run. Full steps in `schema/SUPABASE.md`. The zip includes `.env.local` (real Supabase values) so the developer can migrate, seed and set up sign-in himself; guard the zip like a password. The template without secrets is `.env.example`.

## Quick start (about 5 minutes)

Needs Node 22+, Python 3.11+ (only for the reference tests) and PostgreSQL 16 (only for the database tests).

```bash
# 1. Import engine: install, run the tests, run it on your real files
cd engine
npm install
npm test                                   # 73 tests, includes "same output as Python" on your real files
npx tsx src/cli.ts --uploads ../data/source-files --out ../data/engine-output

# 2. Database: create it and load the real data
createdb leads
psql -d leads -f schema/01_tables.sql
psql -d leads -f schema/02_logic.sql
python3 schema/tests/load_real_data.py leads
python3 schema/tests/attacks.py leads          # 44 break-it tests on a clone (see schema/README.md)
```

## Order of work for the developer

1. Read `docs/SRS.md` (sections 1 to 4 and 11) and `docs/HLD.md`.
2. Create the database from `schema/` (see `schema/README.md`). Keep `schema/BLUEPRINT.md` open while coding.
3. Build the API from `endpoints/ENDPOINTS.md`, page by page (shell and sidebar first, then register, lead detail, upload).
4. Use `engine/` for the upload screen: parse in the browser, send batches of 200 rows.
5. Keep `npm test` in `engine/` green whenever you touch `json-mapping/` or the engine.

## What is tested and what is not

| Part | State |
| --- | --- |
| JSON rules + Python reference | 46 Python tests pass; the rules load all 2,365 real rows with 0 schema errors |
| Node engine | 73 tests pass; output is **identical** to Python on all 25 output files and 2,365 leads |
| Database | 44 of 44 attack tests pass on PostgreSQL 16; real data loads into 2,066 active leads |
| API endpoints | **Design only.** Nothing is built or load-tested |
| Next.js screens | **Not built** |
| Managed PostgreSQL provider / Vercel | **Not tested** (provider not chosen) |

## Known gaps and open decisions

- The Python preview says **2,088** unique leads; the database ends at **2,066**. The 22 extra merges were not reviewed, so which number is right is **not known**.
- "Wajeeha" appears as an account on 3 rows of Hamza's sheet. Real person or typo?
- Company as its own table, one status per channel, and three roles (admin, manager, marketing) are **design choices, not confirmed** by you.
- The 14 open questions in `docs/SRS.md` section 11 are unanswered. The database provider and plan are not chosen.
- Missing in the database (named in `endpoints/ENDPOINTS.md`): indexes for sorting by last activity and by name, two activity-log filter indexes, an `import_dry_run` preview function, and a "status after sending" column on rules.
- The browser version of the engine is not set up yet (the Node code is written to be reusable there but this was not tested in a browser).
