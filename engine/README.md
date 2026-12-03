# engine/ — the import engine (Node.js + TypeScript)

Turns an Excel/CSV file into clean, validated lead records using the JSON rules in `../json-mapping/`. **No AI**: the same file always gives the same result. It is a port of the Python reference engine and gives **identical output on all 2,365 real rows**.

| File | What it does |
| --- | --- |
| `src/engine.ts` | `runMapping` (one sheet → leads + report), `finalize` (names, lead type, status, lead key), `strongKeys` (which keys may merge two leads), `parseWeeklyReport` |
| `src/transforms.ts` | The 25 column transforms: email, phone (E.164), LinkedIn URL, website, country, date, status, … |
| `src/dates.ts` | Date parsing (ISO, d/m/y, month names, typo repair such as "Sepetember", weekday check) |
| `src/register.ts` | `buildRegister`: merge leads on strong keys, keep different people apart, list name-only review candidates |
| `src/build.ts` | `build()`: run every mapping on a folder of files, validate, write results and reports |
| `src/sheet.ts` | Reads `.xlsx` (ExcelJS) and `.csv` the same way |
| `src/config.ts`, `src/ctx.ts`, `src/py.ts` | Loads the rulebook; per-row working state; small helpers that match Python behaviour |
| `src/cli.ts` | Command line |
| `test/transforms.test.ts` | 40 unit tests for the transforms, dates and statuses |
| `test/parity.test.ts` | Runs the whole engine on `../data/source-files` and compares **every output file** with the Python golden output |

## Use

```bash
npm install
npm test                                  # unit tests + parity with Python (about 5 seconds)
npm run typecheck                         # TypeScript strict mode
npx tsx src/cli.ts --uploads ../data/source-files --out ../data/engine-output
npm run build && node dist/src/cli.js --help
```

The CLI prints one line per mapping (rows seen, leads made, rows skipped, schema errors, unmapped columns) and a total. Exit code is 1 when `problems.json` is not empty.

## Use it from code

```ts
import { build } from "./src/build.js";          // whole folder
import { Config } from "./src/config.js";
import { runMapping } from "./src/engine.js";    // one file

const cfg = new Config("/path/to/project");      // reads json-mapping/config
const { leads, report } = await runMapping(cfg, mapping, "/path/file.xlsx");
```

## In the Next.js app

- Preview and cleaning run **in the browser** (file never has to pass through Vercel); send the cleaned rows to `/api/v1/imports/:id/batches` in batches of ≤ 200. The code has no server-only dependency except `node:fs` / `node:crypto` in `config.ts`, `sheet.ts` and `py.ts` (`readFileSync`, `createHash`); those three small spots must be replaced with browser equivalents (`File` + `crypto.subtle`). **This browser port is not done or tested yet.**
- If you do the parsing on the server instead, keep each request under Vercel's 4.5 MB body limit.

## Known differences from Python
- Phone numbers use `libphonenumber-js` instead of Python's `phonenumbers`. On your 2,365 rows the results are identical; other numbers could differ in rare edge cases (validity rules of unusual regions).
- Output key order may differ; values are identical (the parity test sorts keys before comparing).
- Validation messages come from Ajv instead of `jsonschema` (same checks, different wording).
