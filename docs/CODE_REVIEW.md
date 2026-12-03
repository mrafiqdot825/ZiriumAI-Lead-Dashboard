# Code review — Python tools (reference implementation)

Date: 30 Nov 2026. Scope: `reference-python/tools/*.py` (6 files, ~3,700 lines incl. generated-config code) and `tests/`.

## 1. Important: what this code is and is not
The production app is **Next.js on Vercel**, so this Python is **not deployed**. It is the *reference implementation and test oracle*: it proves the mapping files work on the real uploads. The production importer must be rewritten in TypeScript against the same JSON files (see SRS section 8). "Production grade" below therefore means: correct, tested, maintainable, safe to re-implement from.

## 2. What the research says production-grade Python looks like
Common points across the guides I read (PEP 8, Ruff/mypy/pytest guides, code-review checklists):
type hints on all function signatures, mypy (strict in CI), Ruff for lint and format, no silent `except`, logging not `print`, `pathlib` and context managers for files, dataclasses/typed models for structured data, small functions, tests that assert exact values, CI that blocks merge, config in data not code, dependency audit.

## 3. Scorecard (honest)
| Check | Status | Notes |
|---|---|---|
| Lint + format (Ruff: E,F,W,I,N,UP,B,C4,SIM,S,RUF,PTH) | ✅ pass | A few cosmetic rules are switched off in `pyproject.toml` (E741, N806, N802, RUF001, SIM102) |
| Files closed with context managers, `pathlib` | ✅ | via `reference-python/tools/jsonio.py` |
| No swallowed errors | ✅ | One broad `except Exception` narrowed to `(KeyError, IndexError)`; `build_all` catches per-mapping failures and **records** them |
| Config read once, not per row | ✅ fixed | `strong_keys` used to re-read `value_rules.json` for every email — now uses `Config.generic_local_parts` |
| Hashing flagged by security linter | ✅ fixed | SHA-1 used only for short ids → `usedforsecurity=False` |
| Unit tests | ✅ 46 pass | transforms, dates, statuses, countries, phones, golden counts on real files |
| Behaviour on bad data | ✅ | unknown status/country → reported, never guessed; shared keys between different people → not merged |
| Type hints | ❌ **weak** | `mypy tools` passes only because most functions are unannotated; `mypy --strict` reports **469 errors**. Only `build_all.py`, `dump_raw.py`, `jsonio.py` are annotated |
| Docstrings | ⚠️ partial | Module docstrings yes; many small transform functions have none |
| Structure | ⚠️ | `engine.py` is ~1,150 lines in one module and mutates a shared `Ctx` object; should be split (`transforms/`, `dates`, `phones`, `register`) |
| Structured logging | ⚠️ | `build_all` logs; `engine` does not log (it returns flags/reports instead) |
| Test coverage measure | ⚠️ not measured | `pytest-cov` not installed here |
| Dependency audit / lockfile | ❌ | no `pip-audit`, no lockfile |
| CI | ❌ | no pipeline yet (do it with the Next.js repo) |

## 4. Known behavioural limits (not bugs, but you must know)
1. **Register preview keeps the first record of a merged group only.** It proves duplicate detection (2,365 rows → 2,088 leads) but does **not** yet combine fields (e.g. add the email from *Emails* to the same person in *Wahaj LinkedIn* when they share no key). Field-level merge is specified in FR-LEAD-5 and must be built.
2. **56 phone numbers were given a `+` prefix by assumption** (`phone_assumed_plus_prefix`) because they had no country. They validate, but could be wrong; the flag exists so the UI can ask.
3. **37 phone numbers have no country** and stay raw (`phone_country_unknown`).
4. **Name-only duplicates** (36 groups) are listed for human review, never merged.
5. **Status mapping**: "Meeting Pending" and "Agreed for Meeting" are both mapped to *Meeting agreed* (confidence medium) — your decision (Q5).
6. `AS_OF` (today's date for sanity checks) is a module constant (2026-11-30); production code must inject a clock.
7. The weekly-report parser is tuned to this one layout.

## 5. What to do in the TypeScript rewrite (checklist)
- strict TS, Zod schemas generated from `json-mapping/format/*.json`, one function per transform with the same name as in `TRANSFORMS`
- port `tests/test_transforms.py` cases one-to-one, then add golden tests from `data/normalized/*.json`
- inject clock, locale and default country; no globals
- never process an entire file in one request (Vercel body and duration limits)
- ESLint + Prettier + `tsc --noEmit` + Vitest in CI; Dependabot or `npm audit`
