# Lead Dashboard UI — Agent Rules

This Next.js app (`ui/`) is the frontend and API layer for the **Lead Dashboard** project (see `./README.md` and `./CLAUDE.md`).

## Non-Negotiable Product Rules

- **Never send messages**: The system must never send emails, WhatsApp, or any other outbound messages. Managers copy generated drafts and send them manually.
- **No AI features**: Drafts are generated strictly by deterministic fixed rules. Do not add LLM/AI calls, SDKs, or AI-generated copy.
- **Never guess unknown values**: Unknown statuses, countries, or unmapped values must be surfaced to the user in the upload preview step—never silently coerced or guessed.
- **Preserve raw data & provenance**: Always keep raw wording (`status_raw`, `country_raw`) and source provenance (file, sheet, row).

## Project Architecture & Parent Folder Map

The design, database schema, API specification, and import engine live in the parent directory (`./`):

- `./README.md` — Project overview, setup, and build order.
- `./docs/SRS.md` & `./docs/HLD.md` — Requirements and high-level architecture. Read SRS sections 1–4 and 11 and HLD before implementing features.
- `./schema/` — PostgreSQL schema (`01_tables.sql`, `02_logic.sql`, `supabase_one_paste.sql`, `SUPABASE.md`). Keep `./schema/BLUEPRINT.md` open while writing queries or API routes.
- `./endpoints/ENDPOINTS.md` — Authoritative API contract, cache rules, and call chains for every page.
- `./engine/` — Production Node.js/TypeScript import engine (reads rules from `./json-mapping/`).
- `./json-mapping/` — JSON layout mappings, rulebook, and formats.
- `./reference-python/` — Test oracle only. Do not break parity (`./engine/test/parity.test.ts` must stay green).
- `./.env.local` / `./.env.example` — Supabase/PostgreSQL environment configuration. Never commit secrets.

## Vercel & Runtime Constraints

- **Browser-side spreadsheet parsing**: Parse uploaded Excel/CSV files in the browser using the `./engine/` logic (note: browser bundling of `./engine/` is not yet set up or tested—verify compatibility before assuming it works out of the box).
- **Batched imports**: Send parsed leads to the backend in batches of ~200 rows to stay within Vercel's 4.5 MB request body limit and serverless function duration limits.
- **Polling for chat**: Use polling for chat updates rather than WebSockets (due to Vercel hosting constraints).

## Implementation Order & Strict Phase Gating

Follow the phased implementation plan in `PLAN.md` strictly in order (**Phase 0 → Phase 1 → Phase 2 → Phase 3 → Phase 4 → Phase 5 → Phase 6 → Phase 7 → Phase 8**):

- **One phase at a time (hard gate):** Do **not** start, scaffold, or touch any files, routes, migrations, or features belonging to a later phase until the current phase is **100% complete**.
- **Phase completion criteria:** A phase is only considered complete when:
  1. Every task and endpoint listed in `PLAN.md` for that phase is implemented.
  2. All applicable quality gates pass (`npx tsc --noEmit`, `npm run lint`, `npm run build`, Vitest tests, and `engine` `npm test` if `engine/` or `json-mapping/` was touched).
  3. Any open decisions or blockers required for that phase have been confirmed with the user.
  4. The current phase has been explicitly verified and marked complete before advancing to the next phase.
- **No jumping ahead:** If you discover a dependency or improvement needed for a future phase while working on the current phase, note it for that later phase—do not implement it prematurely.

### Reference Phase Sequence (`PLAN.md`)

0. **Phase 0** — Foundation, Next.js 16 docs check, DB verification & additive migration (`schema/04_app_additions.sql`), shared HTTP/cache/DB helpers, Auth & RBAC.
1. **Phase 1** — App shell, dynamic sidebar (`bootstrap`, `sidebar/counts`), and Dashboard.
2. **Phase 2** — Lead Register, Account page, and Source List page.
3. **Phase 3** — Lead Detail and Timeline.
4. **Phase 4** — Two-stage Upload wizard and browser-bundled `engine/` import flow (≤200-row batches).
5. **Phase 5** — Deterministic Draft Engine (no AI), Draft Queue, Follow-ups, Inbox, and Meetings.
6. **Phase 6** — Needs Review, Activity Log, polling-based Team Chat, and Reports.
7. **Phase 7** — Admin Settings.
8. **Phase 8** — Quality gates, performance verification, security/a11y checks, and Release 1 readiness.

## Known Gaps & Open Decisions

Do not silently assume answers to unresolved items from `./README.md`:

- **Open SRS questions**: The 14 open questions in `./docs/SRS.md` section 11 are unanswered; ask the user before locking in dependent schema or UX decisions.
- **Unconfirmed design choices**: Separate company table, one status per channel, and three roles (`admin`, `manager`, `marketing`) are not yet confirmed by the owner.
- **Missing database items** (referenced in `./endpoints/ENDPOINTS.md`): indexes for sorting by last activity and by name, two activity-log filter indexes, an `import_dry_run` preview function, and a "status after sending" column on rules.
- **Data discrepancies**: 2,088 unique leads in Python preview vs. 2,066 active leads in DB (22 extra merges unreviewed), and whether `"Wajeeha"` (3 rows in Hamza's sheet) is a real account or typo.

## Quality Gates

- Use **strict TypeScript**, **ESLint** (`npm run lint`), and **Vitest** for tests in `ui/`.
- Verify `npm run build` passes after changes.
- Whenever touching `./json-mapping/` or `./engine/`, run `npm test` in `./engine/` and keep all tests green.
