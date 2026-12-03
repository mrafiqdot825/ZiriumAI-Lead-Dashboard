# Lead Dashboard — System Implementation Plan

> **Scope:** Build the full Next.js (App Router) + PostgreSQL/Supabase **Lead Dashboard** system on Vercel, integrating the existing `schema/`, `engine/`, and `json-mapping/` assets according to `docs/SRS.md`, `docs/HLD.md`, `endpoints/ENDPOINTS.md`, `schema/BLUEPRINT.md`, and `AGENTS.md`.

---

## 1. Non-Negotiable Product & Platform Rules

1. **Never send messages:** No route, service, or library may call LinkedIn, email, WhatsApp, SMS, or any outbound messaging API. Managers copy drafts and send manually.
2. **Zero AI features:** Drafts are generated strictly by a deterministic rule + template engine. Do not add LLM SDKs, AI calls, or AI-generated copy.
3. **Never guess unknown values:** Unknown statuses, countries, or unmapped columns must be surfaced to the user in the Upload Stage 1 preview and block commit until explicitly mapped or skipped.
4. **Preserve raw data & provenance:** Always persist `status_raw`, `country_raw`, and full source provenance (`source_list`, `file`, `sheet`, `row`).
5. **Vercel & Next.js 16 constraints:**
   - Parse `.xlsx` / `.csv` files **in the browser** using `engine/` logic (never upload raw spreadsheets through Vercel Functions due to the 4.5 MB body limit).
   - Commit parsed rows in **batches of ≤ 200 rows** (max 2 in flight, idempotent).
   - Use **polling** for Team Chat (4 s visible, 30 s hidden, exponential backoff up to 60 s) instead of WebSockets.
   - Every API response uses `Cache-Control: private` or `no-store` (never `public`).
   - This workspace runs **Next.js 16.4.6** (at the repo root, not `ui/`) with `cacheComponents: true` in `next.config.ts`. Before writing Route Handlers or Server Components, verify current Next.js 16 conventions in `node_modules/next/dist/docs/`.

---

## 2. Pre-Flight Decisions & Known Gaps (Confirm Before Locking Dependent Code)

Do not silently assume answers to unresolved items from `docs/SRS.md` §11 and `README.md`:

| Category | Item | Action Needed |
| --- | --- | --- |
| **SRS §11 (Q1–Q14)** | Exact 3 users & roles (`admin`/`manager`/`marketing`), Marketing edit permissions (Q2), separate `company` table (Q3), channel contact flows (Q4), status list & per-channel status (Q5–Q6), date banner meaning (Q7), LinkedIn daily/weekly caps (Q8), follow-up delays (Q9), DB provider/plan (Q10), chat attachments (Q11), timezone default `Asia/Karachi` (Q12), retention policy (Q13), draft language (Q14). | Review with owner before finalizing Settings defaults, auth seed users, and rule defaults. |
| **Authentication Method** | `ENDPOINTS.md` leaves sign-in method (email+password vs magic link) open. | Confirm auth mechanism (e.g., email + password with Argon2/scrypt + DB session table, invite-only, no public sign-up). |
| **Missing Database Items** | Referenced in `ENDPOINTS.md` but not yet in `schema/`: (1) `lead (last_activity_at desc, id desc) where deleted_at is null`, (2) `lead (full_name_norm, id) where deleted_at is null`, (3) `activity_log` indexes on `event_type` and `import_batch_id`, (4) `import_dry_run(rows, user)` SQL function, (5) `status_after_send_id` column on `rule`. | Add via an additive migration script `schema/04_app_additions.sql` (nullable columns + `CREATE INDEX CONCURRENTLY`). |
| **Data Discrepancies** | Python preview shows **2,088** unique leads vs **2,066** active in DB (22 extra merges unreviewed); `"Wajeeha"` appears on 3 rows of Hamza's sheet. | Flag for owner review during initial bulk load. |

---

## 3. Target Architecture & Folder Layout

The Next.js 16 app lives at the repository root alongside `docs/`, `schema/`, `endpoints/`, `engine/`, `json-mapping/`, and `reference-python/`:

```text
app/
├── (auth)/login/                 # Invite-only sign-in screen
├── (app)/                        # Authenticated shell + sidebar
│   ├── layout.tsx                # App shell (bootstrap + sidebar counts)
│   ├── page.tsx                  # Dashboard (today at a glance)
│   ├── leads/                    # Register (table, filters, saved views, bulk)
│   │   └── [id]/                 # Lead detail + timeline + lead chat thread
│   ├── accounts/[id]/            # Account view (reuses Register + daily/weekly caps)
│   ├── lists/[id]/               # Source list view (reuses Register)
│   ├── inbox/                    # Replied leads awaiting human action
│   ├── follow-ups/               # Overdue / Today / This week / Later
│   ├── drafts/                   # Deterministic draft review queue
│   ├── meetings/                 # Post-reply pipeline
│   ├── upload/                   # Two-stage upload wizard + import history
│   ├── review/                   # Needs review (duplicate pairs + flagged leads)
│   ├── activity/                 # Read-only plain-English activity log
│   ├── chat/                     # Unified team chat (polling)
│   ├── reports/                  # Computed weekly/daily reports & funnel
│   └── settings/                 # Admin-only configuration
└── api/v1/                       # Versioned Route Handlers (per endpoints/ENDPOINTS.md)

lib/
├── db/                           # pg Pool + attachDatabasePool + withUserTx()
├── auth/                         # Session cookie, password/invite verification, RBAC
├── http/                         # problem+json, ETag/304, Cache-Control classes, pagination
├── validation/                   # Zod schemas for query params & request bodies
├── draft-engine/                 # Deterministic rule evaluator & template renderer
├── csv/                          # Streaming CSV export + formula-injection neutralization
└── import-client/                # Browser wrapper around engine/ + json-mapping/
```

**Core Packages to Add (root `package.json`):**
- Runtime: `pg`, `@vercel/functions`, `@tanstack/react-query`, `zod`, `lucide-react` (or minimal icons)
- Dev/Test: `@types/pg`, `vitest`, `@vitejs/plugin-react`, `@testing-library/react`, `playwright` (for E2E)

---

## 4. Phased Implementation Plan

### Phase 0: Foundation, Database, Auth & API Plumbing
1. **Next.js 16 Verification:** Read `node_modules/next/dist/docs/` for Route Handlers, middleware/proxy, and `cacheComponents: true` behavior so GET handlers are never accidentally cached.
2. **Database Verification & Additive Migration:**
   - Verify Supabase connection (`DATABASE_URL` via Transaction Pooler using `app_rw`, IPv4, no named prepared statements). Never use `anon` or `service_role` keys.
   - Run `select 1` and verify all 31 tables from `schema/supabase_one_paste.sql` exist.
   - Author `schema/04_app_additions.sql`:
     - `import_dry_run(p_rows jsonb, p_user_id bigint)` (savepoint per row, rolls back cleanly, returns counts + first errors).
     - Indexes: `lead (last_activity_at desc, id desc) where deleted_at is null`, `lead (full_name_norm, id) where deleted_at is null`, `activity_log (event_type, created_at desc)`, `activity_log (import_batch_id, created_at desc)`.
     - Nullable `status_after_send_id smallint references status(id)` on `rule`.
     - Auth session/credential tables (depending on confirmed sign-in method) + `idempotency_key` table for safe create retries.
3. **Database & Request Helpers (`lib/db/`, `lib/http/`):**
   - Singleton `pg.Pool` (`max: 5–10`) registered with `attachDatabasePool` from `@vercel/functions`.
   - `withUserTx(userId, fn, { timeoutMs })`: opens a transaction, sets `statement_timeout` (10 s reads / 30 s upload batches) and runs `select set_config('app.user_id', $1, true)` so DB audit triggers record the acting user.
   - `problem+json` error formatter (`400`, `401`, `403`, `404`, `409`, `412`, `413`, `422`, `429`).
   - Cache class helpers:
     - **N:** `Cache-Control: no-store`
     - **R:** `Cache-Control: private, no-cache` + SHA-256 `ETag` + `If-None-Match` → `304`
     - **S:** `Cache-Control: private, max-age=15, stale-while-revalidate=60`
     - **L:** `Cache-Control: private, max-age=300, stale-while-revalidate=3600` + `ETag`
   - Keyset cursor encoder/decoder, body size guard (1 MB default, 200-row cap on import batches), and per-user write rate limiter (`429`).
   - `GET /api/v1/health` (`select 1`).
4. **Authentication & RBAC (`lib/auth/`):**
   - Invite-only login (`/login`), HttpOnly + Secure + SameSite=Lax session cookie, configurable 12 h inactivity expiry.
   - Route protection middleware + per-handler session & role checks (`admin`, `manager`, `marketing`).
   - Enforce server-side that `marketing` gets `403` on write routes (pending Q2 confirmation).

---

### Phase 1: App Shell, Sidebar & Dashboard
1. **API Endpoints:**
   - `GET /api/v1/bootstrap` (**L**): current user & role, accounts (with daily/weekly limits), source lists, statuses, tags, custom field defs, templates, saved views.
   - `GET /api/v1/sidebar/counts` (**S**): lead counts per account & source list, drafts due today, follow-ups due, needs-review count, unread chat count.
   - `GET /api/v1/accounts/:id/today` (**S**): today's & this week's requests/messages vs account limits.
2. **Frontend Shell (`app/(app)/layout.tsx`):**
   - TanStack Query provider configured with `staleTime` matching cache classes **L** (5 min), **S** (15 s), **R** (0 / revalidate on focus), **N** (0, no cache).
   - Parallel fetch of `bootstrap` + `sidebar/counts` on load; invalidate counts after any mutation.
   - Role-gated sidebar (Accounts, Source Lists, Saved Views, Inbox, Follow-ups, Drafts, Meetings, Import, Needs Review, Activity Log, Chat, Reports, Settings for admin only) with live badges.
3. **Dashboard (`app/(app)/page.tsx`):**
   - Today at a glance: per-account limit usage bars (with "limit reached" warning), replies waiting, follow-ups due, meetings this week, and funnel counts.

---

### Phase 2: Lead Register, Account Page & Source List Page
1. **API Endpoints:**
   - `GET /api/v1/leads` (**R**): slim row projection from `lead` + `company.name`, keyset pagination (`limit` default 50, max 200, `cursor`), indexed sorts only (reject unindexed sorts with `400`), `?fields=` trimming, and full filter support (`account`, `source_list`, `status`, `channel`, `country`, `owner`, `tag`, `flag`, `needs_review`, `due_before`, `do_not_contact`, `q`, custom fields).
   - `GET /api/v1/leads/facets` (**S**): grouped filter chip counts (status, country, owner).
   - `GET /api/v1/search?q=` (**S**): type-ahead top 8 matches (min 3 chars) via trigram indexes (`lead_name_trgm`, `contact_value_trgm`).
   - `POST /api/v1/leads` (**N**): manual lead creation via `lead_upsert` (`source_list = 'manual'`), `Idempotency-Key` supported.
   - `POST /api/v1/leads/bulk` (**N**): up to 200 leads in one transaction locked in `id` order (assign owner/account, add/remove tag, set channel status, mark do-not-contact).
   - `GET /api/v1/leads/export.csv` (**N**): keyset-streamed CSV (1,000-row chunks) with OWASP CSV formula-injection neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`).
   - `POST / PATCH / DELETE /api/v1/saved-views[/:id]` (**N**): personal and shared filter presets.
2. **Frontend Screens:**
   - Shared Register component powering `/leads`, `/accounts/[id]` (plus daily/weekly cap banner), and `/lists/[id]`.
   - Parallel load of `/leads` + `/leads/facets`.
   - Filter bar, type-ahead search, Saved Views (including defaults: *Replied – needs answer*, *Follow-up due*, *Not yet contacted*, *Meetings this week*, *Email missing*, *Needs review*, *Parked*), column chooser, density toggle, bulk action bar, warning flag badges, and **hover prefetch** for `/leads/[id]`.

---

### Phase 3: Lead Detail & Timeline
1. **API Endpoints:**
   - `GET /api/v1/leads/:id` (**R**): single SQL query with sub-selects (lead, company, contacts, channels, tags, open follow-up, up to 10 sources, open draft count).
   - `GET /api/v1/leads/:id/timeline?cursor=` (**R**): merged interactions + activity log newest first.
   - `PATCH /api/v1/leads/:id` (**N**): requires `If-Match: "<version>"`; returns `412` with current row on conflict.
   - `PUT /api/v1/leads/:id/channels/:channel` (**N**): upsert channel status/account/date (updates `last_activity_at` & overall status via trigger).
   - `POST / PATCH / DELETE /api/v1/leads/:id/contacts[/:cid]` (**N**): `409` with `conflict_lead_id` if strong contact belongs to another lead.
   - `POST /api/v1/leads/:id/interactions` (**N**): record outgoing message, reply, note, call, or meeting (updating channel row in same transaction when recording a message sent).
   - `PUT /api/v1/leads/:id/follow-up` & `POST /api/v1/leads/:id/follow-up/close` (**N**): enforces single open follow-up per lead.
   - `PUT / DELETE /api/v1/leads/:id/tags/:name` (**N**).
   - `POST /api/v1/leads/:id/merge` (**N**, manager/admin): calls `lead_merge()`.
   - `DELETE /api/v1/leads/:id`, `POST /restore` (`409` on key conflict), `POST /erase` (**N**, admin-only, requires exact lead name confirmation, calls `erase_lead()`).
2. **Frontend Screen (`/leads/[id]`):**
   - Parallel load of detail + timeline (detail paints first).
   - Inline editing with `If-Match` optimistic concurrency and conflict review modal on `412`.
   - Per-channel status panel, contact manager (with "Merge with existing lead" prompt on `409`), provenance list, follow-up widget, quick interaction/reply logger, and embedded lead chat thread.

---

### Phase 4: Two-Stage Upload & Browser Import Engine
1. **Browser-Compatible Import Engine (`lib/import-client/` + `engine/`):**
   - Audit `engine/src/` for Node-only dependencies (`fs`, `path`, `process`) and expose a clean browser-safe entry point that accepts `ArrayBuffer` / `File` + JSON config/mappings loaded from `/api/v1/mappings` and bundled `json-mapping/config/`.
   - Verify `exceljs`, `csv-parse`, `libphonenumber-js`, and `ajv` bundle cleanly under Next.js 16 Turbopack.
   - Keep `npm test` in `engine/` (including `parity.test.ts`, 73 tests) 100% green.
2. **API Endpoints:**
   - `GET /api/v1/mappings` (**L**) & `PUT /api/v1/mappings/:id` (**N**, increments version).
   - `POST /api/v1/imports/dry-run` (**N**): accepts up to 200 cleaned rows, calls `import_dry_run()` inside a rolled-back transaction, returns `{ new, merged, review, failed, errors[] }`.
   - `POST /api/v1/imports` (**N**): creates or resumes an open `import_batch` by `(file_sha256, sheet)`; returns `409 already_committed` if already finalized.
   - `POST /api/v1/imports/:id/batches` (**N**): rejects >200 rows with `413`; calls `import_apply_batch()` (locks keys in canonical order, returns `{ added, merged, review, replayed, failed }`).
   - `GET /api/v1/imports/:id` (**N**), `POST /api/v1/imports/:id/finish` (**N**), `GET /api/v1/imports/:id/errors` (**R**), `POST /api/v1/imports/:id/undo` (**N**, manager/admin), `GET /api/v1/imports` (**R**).
3. **Frontend Wizard (`/upload`):**
   - **Stage 1 (Preview — zero writes):**
     - Drag-and-drop `.xlsx` / `.csv` (reject unsupported types/empty/oversized; read formulas as values only).
     - Multi-sheet selector (e.g., all 10 sheets of Shagufta workbook) + Initial Bulk vs Daily mode.
     - Header row detector + manual override ("header on row N" / "headerless").
     - Auto-matched column mapper with High/Medium/Low confidence, custom field mapping, ignore list, and save/export/import mapping JSON + downloadable CSV template.
     - Section-banner date detection & confirmation prompt ("Is this the day you sent these?").
     - Unknown-value resolver (e.g., `_Free Message_` → map to canonical status or skip; blocks commit until resolved).
     - Side-by-side first-10-rows preview (raw vs normalized E.164 phone, LinkedIn URL, ISO2 country, hyperlinks).
     - Dry-run summary (up to first 2,000 rows in 200-row batches, 3 concurrent) + downloadable problem-rows CSV.
   - **Stage 2 (Commit):**
     - Sends 200-row batches (max 2 in flight) with progress bar, automatic retry on transient error, and resume-after-tab-close support.
     - Import history table with error CSV download and Undo button (within configurable 7-day window).

---

### Phase 5: Deterministic Draft Engine, Draft Queue, Inbox, Follow-ups & Meetings
1. **Deterministic Rule Engine (`lib/draft-engine/`):**
   - Pure TypeScript, zero AI, 100% deterministic.
   - Evaluates active `rule` rows by priority against lead state (channel, status, tags, tier, country, days since last touch).
   - Excludes `do_not_contact`, deleted, and `parked`-tagged leads.
   - Enforces per-account daily & weekly connection-request caps.
   - Interpolates template variables (`{first_name}`, `{full_name}`, `{company}`, `{opener}`, `{sender_first_name}`, `{sender_company}`, `{descriptor}`, `{portfolio_link}`, `{booking_link}`, custom fields) with explicit fallbacks (e.g., `"Hi! "` when no first name).
   - Validates channel character limits (e.g., 200 chars for LinkedIn connection note).
2. **API Endpoints (all Class **N** — never cached):**
   - `GET /api/v1/drafts`, `POST /api/v1/drafts/generate` (up to 500 leads, idempotent via unique open draft index), `PATCH /api/v1/drafts/:id`, `POST /api/v1/drafts/:id/ready` (`422` if over length), `POST /api/v1/drafts/:id/sent` (atomic transaction: conditional update → `409 already_sent` on double-click, insert interaction, upsert channel status, optionally set follow-up), `POST /api/v1/drafts/:id/skip`, `POST /api/v1/drafts/bulk`.
   - `GET /api/v1/follow-ups`, `PATCH /api/v1/follow-ups/:id` (done / skipped / snooze).
3. **Frontend Screens:**
   - **Drafts (`/drafts`):** Filter by channel/account/due date, live character counter (red & blocked if over limit), **Copy** (clipboard only), **Edit**, **Skip**, **I sent it**. Explicitly **no send button**.
   - **Follow-ups (`/follow-ups`):** Grouped by Overdue / Today / This week / Later with done, skip, snooze, and one-click draft link.
   - **Inbox (`/inbox`):** Replied leads with reply text, quick actions (*Handled*, *Needs info later*, *Move to meeting*, *Not interested*).
   - **Meetings (`/meetings`):** Pipeline view for *Meeting agreed → Meeting done → Proposal sent → Won*.

---

### Phase 6: Needs Review, Activity Log, Team Chat & Reports
1. **Needs Review (`/review`):**
   - APIs: `GET /api/v1/review/duplicates` (**R**), `GET /api/v1/review/duplicates/:id` (**R**), `POST /merge` (**N**), `POST /not-same` (**N**).
   - UI: Tab 1 — Side-by-side duplicate pairs (*Merge* choosing `keep_id` or *Not the same*). Tab 2 — Flagged leads (`needs_review=true`) & Enrichment queue (missing names).
2. **Activity Log (`/activity`):**
   - APIs: `GET /api/v1/activity` (**R**, enforces date range when filtering by unindexed `type`/`batch` if indexes not yet present), `GET /api/v1/activity/export.csv` (**N**, streamed + formula-safe).
   - UI: Read-only plain-English sentence feed (timestamps displayed in `Asia/Karachi` / viewer TZ), filterable by actor, lead, event type, batch, and date range.
3. **Team Chat (`/chat`):**
   - APIs: `GET /api/v1/chat/messages?before_id=` (**R**), `GET /api/v1/chat/messages?after_id=` (**N**), `POST /api/v1/chat/messages` (**N**, `Idempotency-Key`), `PATCH/DELETE /api/v1/chat/messages/:id` (**N**), `POST /api/v1/chat/read` (**N**).
   - UI: Unified team channel with polling (4 s visible / 30 s hidden / backoff on error), `@mention` autocomplete & highlights, inline lead preview cards when a lead link is pasted, edit/delete markers, and unread count badge.
4. **Reports (`/reports`):**
   - Computed daily/weekly counts per account from `interaction` & `lead_channel` events (replacing the manual Weekly Report sheet), funnel conversion % by list and account, legacy weekly report history view, and formula-safe CSV export.

---

### Phase 7: Settings (Admin Only)
1. **API Endpoints (all Class **N**, returning updated row + refreshed bootstrap ETag):**
   - Users: `GET/POST /api/v1/users`, `PATCH /api/v1/users/:id` (deactivate only; block deactivating last active admin).
   - Accounts: `GET/POST /api/v1/accounts`, `PATCH /api/v1/accounts/:id`, `PUT/DELETE /api/v1/accounts/:id/members/:userId`.
   - Statuses & Aliases: `GET/POST/PATCH /api/v1/statuses`, `GET/POST/DELETE /api/v1/status-aliases` (`409` on delete if in use).
   - Templates: `GET/POST/PATCH /api/v1/templates` (retire via `active=false`; block channel change if used by drafts).
   - Rules: `GET/POST/PATCH /api/v1/rules`, `POST /api/v1/rules/:id/test` (dry-run against a `lead_id`, saves nothing).
   - Custom Fields: `GET/POST/PATCH /api/v1/custom-fields` (immutable `key`).
   - Tags: `PATCH/DELETE /api/v1/tags/:id` (confirmation modal before cascade delete).
2. **Frontend (`/settings`):** Tabbed admin panel with live template preview against a real sample lead, mapping JSON viewer/exporter, default phone country, timezone, and retention settings.

---

### Phase 8: Quality Gates, Performance & Release 1 Verification

1. **Automated Tests & Checks (CI Gate):**
   - Strict TypeScript (`npx tsc --noEmit`), ESLint (`npm run lint`), and production build (`npm run build`).
   - Vitest unit tests: deterministic draft engine (including EdTech Nurture reproduction & 201-char rejection), CSV formula-injection sanitizer, keyset cursor & filter validation, and **automated assertion that every GET route sets the expected `Cache-Control` header (`private` or `no-store`)**.
   - Static safety check: verify zero outbound LinkedIn/email/WhatsApp send APIs or AI SDK imports exist anywhere in the codebase.
   - `engine/` parity test (`cd engine && npm test`) remains green.
   - End-to-end tests (Playwright) covering SRS §9 acceptance criteria.
2. **Release 1 Acceptance Checklist (from `docs/SRS.md` §9):**
   - [ ] Shagufta workbook uploads through Stage 1 & Stage 2: 10 sheets listed, 9 lead sheets auto-mapped, `_Free Message_` flagged and blocks commit until resolved, zero silent row loss.
   - [ ] Uploading the same file twice adds **0** new leads (`409 already_committed` / idempotent replay).
   - [ ] Status change appears in Activity Log within 2 s as a plain-English sentence readable by Marketing.
   - [ ] Due follow-up produces an identical draft on repeat runs and never exceeds channel length limits.
   - [ ] Zero outbound send routes or AI calls exist.
   - [ ] Three users chat and receive messages within ~3–4 s via polling.
   - [ ] Lighthouse accessibility ≥ 95 on Leads, Import, and Inbox.
3. **Production Deployment Checklist (Vercel + Supabase):**
   - Set Vercel function region (`vercel.json`) to match Supabase region.
   - Configure `DATABASE_URL` (Supabase Transaction Pooler, `app_rw` role) and session secret in Vercel env vars; verify `anon` and `service_role` keys are absent.
   - Verify p95 speed budgets: list/detail/search < 150 ms, single edit < 200 ms, chat poll < 100 ms, 200-row upload batch < 2 s.
