# API Endpoints — Lead Dashboard (per page, fast by design)

Nov 30, 2026

## ⚡ The speed rules

Every page opens with **one or two calls**, and most repeat visits cost a 304 (no body). This is a design for Next.js route handlers on Vercel talking to the PostgreSQL schema in `schema/`. No endpoint is built or load-tested yet; the database numbers are measured, the end-to-end numbers are targets.

| # | Rule | Why it is fast |
| --- | --- | --- |
| 1 | **Page open = 1 shared call + 1 page call**, sent in parallel | No waterfall; the browser never waits for call 1 to start call 2 |
| 2 | **Slim list rows**: lists read only columns already on `lead` (status, primary email, next follow-up). No joins | The 30 ms list query at 200,000 leads |
| 3 | **Detail in one call**, timeline in a second call that loads after first paint | The page shows in one round trip |
| 4 | **Keyset pagination** (cursor), no `OFFSET`, no total count by default | Page 500 costs the same as page 1 |
| 5 | **Writes return the new row and version** | The browser updates its cache from the reply; no refetch |
| 6 | **ETag + 304** on read endpoints | The server answers "unchanged" without sending the body (saves transfer, not the query) |
| 7 | **Reference data cached for minutes** (statuses, accounts, tags, templates) | Loaded once per session, revalidated in the background |
| 8 | **Prefetch on hover** for lead detail | The click feels instant |
| 9 | **Function and database in the same region** | Each query round trip stays in single-digit milliseconds |
| 10 | **Private data is never cached by the CDN**: `Cache-Control: private` | Safe: one user's data is never served to another |

**Browser cache layer.** Use TanStack Query (or SWR) in the page: an in-memory cache with `staleTime` per cache class below, request de-duplication, and optimistic updates for status changes. HTTP caching (ETag, `Cache-Control`) works underneath it, so a reload is also cheap.

## 🧊 Cache classes (the "no-store" rules)

Every endpoint below carries one class tag. Four classes cover everything.

| Class | Header sent | Browser behaviour | Use for |
| --- | --- | --- | --- |
| **N** · never stored | `Cache-Control: no-store` | Never cached anywhere. Always asks the server | Every write; draft queue; follow-ups due; chat; upload progress; export |
| **R** · revalidate | `Cache-Control: private, no-cache` + `ETag` | Keeps a copy, but asks "changed?" each time with `If-None-Match`. Server replies `304` with no body, or `200` with new data | Lead list, lead detail, timeline, review queue, activity log, import history |
| **S** · short | `Cache-Control: private, max-age=15, stale-while-revalidate=60` | Reuses the copy for 15 s, then shows it and refreshes in the background | Sidebar counts, filter counts, search suggestions, account day counts |
| **L** · long | `Cache-Control: private, max-age=300, stale-while-revalidate=3600` + `ETag` | Reuses for 5 minutes, then refreshes quietly | Bootstrap (statuses, accounts, tags, templates, fields, saved views), mappings |

**Rules that apply to all classes**

- `private` always. Never `public`, so the Vercel CDN never keeps a copy of lead data.
- `Vary: Cookie` on cached classes is optional: Vercel's CDN does not cache any response whose Vary includes Cookie, and `private` already keeps it out of the shared cache.
- After a write, the client invalidates the matching cache keys. A change in Settings also invalidates the L-class bootstrap.
- Anything a person acts on right now (draft queue, follow-ups, chat) is class N, so a stale screen can never cause a double send.
- The browser's Back button may show a stale page from memory; the page re-checks (class R) the moment it regains focus.

**Next.js trap, checked in the docs:** GET route handlers were cached by default in Next.js 14 and are not cached by default from Next.js 15. Your Next.js version is not fixed yet, so **every handler exports `dynamic = 'force-dynamic'`** and sets its own `Cache-Control`. That makes the behaviour the same on any version, so a lead list can never be served stale from a build-time cache.

## 🧩 Conventions used by every endpoint

| Topic | Rule |
| --- | --- |
| Base path | `/api/v1/...`, JSON in and out, UTF-8, dates as ISO 8601 |
| Sign-in | Session cookie (HttpOnly, Secure, SameSite=Lax). The sign-in method is not decided yet; see open items |
| Acting user | The server reads the session, then runs each write as one transaction that starts with `select set_config('app.user_id', '<id>', true)`. That is what the database requires for the audit log |
| Roles | Checked in the handler **and** by the database role. Admin, manager, marketing; marketing is read-only plus chat (to confirm) |
| Pagination | `?limit=50` (max 200) and `?cursor=<opaque>`. Reply: `{ "items": [...], "next": "<cursor>" or null }`. No total count unless `?count=estimated` |
| Sorting | `?sort=-id` etc. Allowed sorts are the indexed ones only; any other value returns 400 |
| Field trimming | `?fields=id,display_name,status` on list calls to shrink the reply |
| Version lock | `PATCH` on a lead needs `If-Match: "<version>"`. Wrong version returns `412` with the current row, so two people never overwrite each other |
| Safe retries | Creating calls accept `Idempotency-Key: <uuid>`; the same key returns the first result. Upload batches are already safe to repeat (the database ignores a replayed row) |
| Errors | `application/problem+json`: `{ "type", "title", "status", "detail", "code" }`. Codes: 400 bad input, 401 not signed in, 403 role, 404, 409 conflict (duplicate import), 412 version, 422 rule broken, 429 rate limit |
| Row errors in uploads | Never fail the whole call; return per-row `{ source_row, message }` |
| Compression | gzip or brotli for all JSON over 1 KB |
| Limits | Request body under 4.5 MB (Vercel); upload batches of up to 200 rows stay far below that |

**Lead row shape in lists** (slim, from the `lead` table only): `id, display_name, lead_type, company_name, country_iso2, overall_status {id, label}, primary_email, primary_phone, owner_user_id, account_id, next_follow_up_on, last_activity_at, needs_review, do_not_contact, flags, version`.

The company name is the one join the list makes; it uses the `lead_company_idx` foreign-key index.

## 🧭 Page 1: App shell and sidebar

**On open: 2 calls in parallel.** The first fills the sidebar names and every dropdown. The second fills the badges.

| Method | Path | Class | What it returns | Database work |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/bootstrap` | **L** | Signed-in user and role; accounts (name, platform, limits); source lists; statuses; tags; custom field definitions; templates (name, channel, max length); my saved views and shared ones | 8 tiny reads of reference tables; ETag = hash of the body |
| GET | `/api/v1/sidebar/counts` | **S** | Lead count per account and per source list; drafts due today; follow-ups due; needs-review count; unread chat | Grouped counts on `lead`; counts on `draft`, `follow_up`, `duplicate_candidate`, `chat_message` |

**What the browser does with them:** bootstrap is kept in memory for the session and revalidated every 5 minutes. Counts refresh every 15 seconds while the tab is visible, and are refetched at once after any write the person makes.

**Role gating:** the `role` in bootstrap decides which sidebar items appear (for example Settings only for admin). The server checks again on every call, so hiding a button is never the only protection.

**Honest risk:** the per-source-list lead count (`lead_source` grouped by list) was not timed at 200,000 leads. If it is slow, the fallback is a 60-second server cache for that one number, or a stored counter. Everything else in this call uses indexes measured earlier.

## 🗂️ Page 2: Register (also the Account page and the Source list page)

These three screens are **the same endpoint with a different filter**: an account page sends `account=7`, a source-list page sends `source_list=3`, the register sends neither. One endpoint to build, test and cache.

**On open: 2 calls in parallel** (list + filter counts). Bootstrap is already in memory.

| Method | Path | Class | What it does | Database work |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/leads` | **R** | The lead list. Filters: `account, source_list, status, channel, country, owner, tag, flag, needs_review, due_before, do_not_contact, q, sort, cursor, limit, fields` | One query on `lead` with keyset paging; joins `company` for the name only |
| GET | `/api/v1/leads/facets` | **S** | Counts for the filter chips (by status, country, owner) under the current filters | Grouped counts using `lead_status_idx`, `lead_country_idx`, `lead_owner_idx` |
| GET | `/api/v1/search?q=` | **S** | Type-ahead: top 8 leads by name, email or phone. Needs at least 3 characters | Trigram indexes `lead_name_trgm`, `contact_value_trgm` |
| POST | `/api/v1/leads` | **N** | Add one lead by hand. Returns `201` with `action` = added, merged or review | `lead_upsert` with source list "manual" |
| POST | `/api/v1/leads/bulk` | **N** | Up to 200 leads at once: set owner, set account, add or remove tag, set status on a channel, mark do-not-contact. Returns one result per id | One transaction; rows locked in id order |
| GET | `/api/v1/leads/export.csv` | **N** | Download the filtered list. Streamed in chunks of 1,000 rows | Keyset loop; streaming avoids the 4.5 MB response limit |
| POST / PATCH / DELETE | `/api/v1/saved-views[/:id]` | **N** | Save, rename, share or delete a filter set | `saved_view` |
| GET | `/api/v1/accounts/:id/today` | **S** | Messages and requests done today against the account's daily and weekly limit | `interaction_account_day_idx` |

**How filters map to indexes**

| Filter | Index used |
| --- | --- |
| status | `lead_status_idx` (overall status) or `lead_channel_status_idx` (status on one channel) |
| account, owner, country | `lead_account_idx`, `lead_owner_idx`, `lead_country_idx` |
| source_list | `lead_source_list_idx` (source_list_id, lead_id) |
| tag | `lead_tag_tag_idx` |
| due_before | `lead_followup_idx` |
| needs_review | `lead_review_idx` |
| flag, custom field | `lead_flags_gin`, `lead_custom_gin` |
| q (name / email / phone) | `lead_name_trgm`, `contact_value_trgm` |

**Sorting, checked against the schema:** only two sorts are index-backed today: newest first (`sort=-id`, the default, measured at 30 ms for a filtered page of 50 at 200,000 leads) and next follow-up date. Sorting by last activity or by name has **no index yet**, so the endpoint must reject it (400) until two indexes are added: `lead (last_activity_at desc, id desc) where deleted_at is null` and `lead (full_name_norm, id) where deleted_at is null`. These are not in the schema yet.

**Example reply (slim):**

```json
{ "items": [ { "id": 1041, "display_name": "Ali Khan", "lead_type": "person", "company_name": "Acme",
    "country_iso2": "PK", "overall_status": { "id": 4, "label": "Replied" },
    "primary_email": "ali@acme.com", "owner_user_id": 2, "account_id": 1,
    "next_follow_up_on": "2026-12-03", "needs_review": false, "flags": [], "version": 3 } ],
  "next": "eyJpZCI6MTA0MH0" }
```

## 🔍 Page 3: Lead detail

**On open: 2 calls in parallel.** The detail paints first; the timeline fills in right after. Both start the moment the mouse hovers the row (prefetch), so the click often shows the page at once.

| Method | Path | Class | What it does | Database work |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/leads/:id` | **R** | Everything about the lead in one reply: lead, company, contacts, channels with status and account, tags, open follow-up, up to 10 sources, open draft count | One SQL statement with sub-selects; all by foreign-key indexes |
| GET | `/api/v1/leads/:id/timeline?cursor=` | **R** | Messages, replies, notes and log lines mixed, newest first | `interaction_lead_idx` and `activity_log_lead_idx`, merged by time |
| PATCH | `/api/v1/leads/:id` | **N** | Edit fields: name, job title, company, country, city, industry, fit tier, pitch, owner, account, notes, reply text, custom fields, do-not-contact. Needs `If-Match` | Update; triggers write the log and bump `version` |
| PUT | `/api/v1/leads/:id/channels/:channel` | **N** | Set the status, contact date or account on one channel | Upsert on `lead_channel`; trigger refreshes the overall status and writes the log line |
| POST | `/api/v1/leads/:id/contacts` | **N** | Add an email, phone or handle | Insert; a strong value owned by another lead returns `409` with `conflict_lead_id` so the screen can offer Merge |
| PATCH / DELETE | `/api/v1/leads/:id/contacts/:cid` | **N** | Change label or primary, or remove | `contact_point` |
| POST | `/api/v1/leads/:id/interactions` | **N** | Record a message sent, a reply received, a note, a meeting or a call | Insert on `interaction` |
| PUT | `/api/v1/leads/:id/follow-up` | **N** | Set the next follow-up date (closes the old one first, same transaction) | `follow_up`; one open per lead |
| POST | `/api/v1/leads/:id/follow-up/close` | **N** | Mark the open follow-up done or skipped | `follow_up` |
| PUT / DELETE | `/api/v1/leads/:id/tags/:name` | **N** | Add or remove a tag (created if new) | `tag`, `lead_tag` |
| POST | `/api/v1/leads/:id/merge` | **N** | Merge another lead into this one (`drop_id`). Manager or admin | `lead_merge()` |
| DELETE | `/api/v1/leads/:id` | **N** | Soft delete; its keys are freed | `deleted_at` |
| POST | `/api/v1/leads/:id/restore` | **N** | Undo a soft delete. `409` if its email or profile now belongs to another lead | `deleted_at` back to null |
| POST | `/api/v1/leads/:id/erase` | **N** | Permanent erase for a privacy request. Admin only; the body must repeat the lead's name | `erase_lead()` |

**Three rules in the handlers that the database does not enforce by itself**

1. **Interactions do not move "last activity".** Only a channel change does. So "mark message sent" updates the channel row in the same transaction as the interaction insert.
2. **Editing needs the version.** The page sends the version it loaded in `If-Match`. If another person saved first, the reply is `412` with the current lead, and the screen shows "changed by someone else, review and save again".
3. **ETag is a hash of the reply body.** It saves transfer, not the query. The query itself is a few milliseconds, so this is fine.

## 📤 Page 4: Upload (the longest chain, designed so it cannot break)

The browser reads the file and cleans the rows. The server only receives small batches. Each batch is safe to send twice.

### Stage 1: preview (nothing is saved)

| Step | Method | Path | Class | What it does |
| --- | --- | --- | --- | --- |
| 1 | GET | `/api/v1/mappings` | **L** | Saved mappings with header fingerprints. The browser matches the file's column names to one |
| 2 | (browser) | | | Reads Excel or CSV, applies the mapping, cleans the rows |
| 3 | POST | `/api/v1/imports/dry-run` | **N** | Sends up to 200 cleaned rows. Returns counts of new, merged, needs-review and failed rows, plus the first row errors. **Nothing is saved**: the handler runs the real matching inside a transaction and rolls it back |
| 4 | PUT | `/api/v1/mappings/:id` | **N** | Only if the person fixed a column name: save the corrected mapping (version +1) |

The preview checks the first 2,000 rows (at most 10 calls, 3 at a time). Exact totals for a larger file appear after commit.

### Stage 2: commit (saved in batches)

| Step | Method | Path | Class | What it does |
| --- | --- | --- | --- | --- |
| 5 | POST | `/api/v1/imports` | **N** | Starts the upload record: source list, mapping, file name, file fingerprint (SHA-256), sheet, mode (initial, daily, manual). Returns `batch_id`. If the same file and sheet is already uploading, returns that batch so the upload can resume. If it was already committed, `409 already_committed` |
| 6 | POST | `/api/v1/imports/:id/batches` | **N** | Sends 200 rows. Returns `{ added, merged, review, replayed, failed }`. At most 2 in flight |
| 7 | GET | `/api/v1/imports/:id` | **N** | Progress and totals (the browser also sums the step 6 replies) |
| 8 | POST | `/api/v1/imports/:id/finish` | **N** | Marks the upload committed |
| 9 | GET | `/api/v1/imports/:id/errors` | **R** | Rows that failed, with the plain reason, for download |
| 10 | POST | `/api/v1/imports/:id/undo` | **N** | Removes new leads and restores merged ones, unless edited since. Manager or admin |
| 11 | GET | `/api/v1/imports` | **R** | Upload history |

### Why a closed tab, a retry or a slow network cannot corrupt data

| Situation | What happens |
| --- | --- |
| Network error on one batch | The browser sends the same batch again. Rows already saved come back as `replayed` and change nothing (unique `import_batch_id` + `source_row`) |
| Tab closed halfway | Re-select the same file. Step 5 returns the open upload; the browser resends all batches; saved rows are `replayed`; then finish |
| Same file uploaded twice by mistake | Step 5 refuses with `409` (unique file fingerprint + sheet while committing or committed) |
| Two people upload overlapping files at once | Each batch locks all its keys first in one fixed order, so there is no deadlock and no double lead |
| One bad row | That row goes to the error list; the other 199 are saved |
| Wrong file uploaded | Undo (step 10) |
| Batch too big | The server rejects over 200 rows with `413` before touching the database |

**Size and time (measured locally, then estimated):** 200 rows is about 300 KB of JSON, far below the 4.5 MB Vercel request limit. A 200-row batch took 0.4 to 1.0 s in the database tests. The initial bulk upload of 50,000 rows is about 250 batches; at 2 in flight that is roughly 1 to 2 minutes, which is an estimate, not a measurement.

**Each row the browser sends** has the lead shape from `json-mapping/format/lead.schema.json`: `display_name`, `lead_type`, names, `contacts[]`, `channels{}`, `company{}`, `tags[]`, `flags[]`, and `source { source_list, file, sheet, row, batch_label, batch_date }`. The row number must be the row's position in the file, so a resend gives the same number.

**To build (small, not written yet):** a SQL function `import_dry_run(rows, user)` that loops with one savepoint per row and returns the counts. The existing `import_apply_batch` needs an open upload record, so it cannot be reused for the preview.

## ✍️ Pages 5 and 6: Draft queue and Follow-ups

Both pages show things a person is about to act on, so **every call here is class N (never stored)**. A stale screen must never cause a double send.

### Page 5: Draft queue

**On open: 1 call.**

| Method | Path | Class | What it does | Database work |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/drafts?state=&due_before=&channel=&account=&cursor=` | **N** | Drafts to work, with the lead summary and the full message text | `draft_queue_idx`, joined to `lead` by primary key |
| POST | `/api/v1/drafts/generate` | **N** | Runs the rule engine for up to 500 leads (or all due) and creates drafts. Returns `{ created, skipped_existing, skipped_do_not_contact }` | The TypeScript engine reads active rules and templates and inserts drafts. A repeat run creates nothing new (unique open draft per lead and rule) |
| PATCH | `/api/v1/drafts/:id` | **N** | Edit the text before sending | `draft.body` |
| POST | `/api/v1/drafts/:id/ready` | **N** | Mark ready. `422` if the text is over the channel's length limit | `draft_guard` trigger |
| POST | `/api/v1/drafts/:id/sent` | **N** | The manager sent it by hand. **One transaction:** draft becomes sent, an interaction is recorded, the channel status moves, the next follow-up is set | See below |
| POST | `/api/v1/drafts/:id/skip` | **N** | Skip this draft | `draft.state` |
| POST | `/api/v1/drafts/bulk` | **N** | Skip or ready up to 200 drafts | One transaction |

**Copy** is done in the browser (clipboard). It needs no endpoint and records nothing, so only "Mark sent" changes data.

**"Mark sent" in detail**

1. `update draft set state='sent', sent_at=now(), sent_by=me where id=:id and state in ('draft','ready')`.
2. If no row changed, reply `409 already_sent`. This is what stops a double click from writing two interactions.
3. Insert the interaction (outgoing message, same channel and account).
4. Upsert the channel row with the new status (needed so "last activity" and the overall status update).
5. Optionally set a follow-up date. Reply with the updated lead summary so the queue needs no refetch.

**Open items for this page:** the rule's condition format (`rule.conditions` is free JSON) is fixed when the engine is written. The schema has no "status after sending" on a rule, so today the page supplies it in the request; a rule-level default needs one new column.

### Page 6: Follow-ups

**On open: 1 call.**

| Method | Path | Class | What it does | Database work |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/follow-ups?due_before=&owner=&account=&cursor=` | **N** | Open follow-ups, soonest first, with the lead summary | `follow_up_due_idx` |
| PATCH | `/api/v1/follow-ups/:id` | **N** | `state` = done or skipped, or `snooze_to` = new date (closes this one and opens a new one in the same transaction) | `follow_up`; the unique open index guarantees one open per lead |

## ⚠️ Pages 7 to 9: Needs review, Activity log, Chat

### Page 7: Needs review

**On open: 1 call.** Two kinds of items: possible duplicate pairs, and leads flagged by an upload (use the register with `needs_review=true`).

| Method | Path | Class | What it does | Database work |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/review/duplicates?state=open&cursor=` | **R** | Pairs with both lead summaries and the reason | `duplicate_open_idx`, two joins by primary key |
| GET | `/api/v1/review/duplicates/:id` | **R** | Both leads side by side, full detail | Two lead-detail reads |
| POST | `/api/v1/review/duplicates/:id/merge` | **N** | Merge. Body `keep_id` (one of the two). Returns the kept lead | `lead_merge()` |
| POST | `/api/v1/review/duplicates/:id/not-same` | **N** | Mark as different people. They never come back as a pair | `state = 'not_same'` |
| PATCH | `/api/v1/leads/:id` | **N** | Clear a flagged lead with `{ "needs_review": false }` | Update |

### Page 8: Activity log

**On open: 1 call.** Read-only; the log cannot be edited.

| Method | Path | Class | What it does | Database work |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/activity?user=&lead=&type=&batch=&from=&to=&cursor=&limit=50` | **R** | The plain-English sentences, newest first | `activity_log_at_idx`, `activity_log_lead_idx`, `activity_log_user_idx` |
| GET | `/api/v1/activity/export.csv?...` | **N** | Download for marketing, streamed | Keyset loop |

**Checked against the schema:** `event_type` and `import_batch_id` have no index on the log table. Until two small indexes are added, the endpoint requires a date range for those two filters (default: last 30 days) so a query can never scan the whole log.

### Page 9: Chat

**On open: 1 call, then a light poll.**

| Method | Path | Class | What it does | Database work |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/chat/messages?before_id=` | **R** | Older history, 50 at a time | `chat_message_channel_idx` |
| GET | `/api/v1/chat/messages?after_id=` | **N** | New messages since the last one seen (the poll). Empty reply when none | Same index, `id > :after_id` |
| POST | `/api/v1/chat/messages` | **N** | Send. Body: text, optional `lead_id`, optional `mentions[]`. Use an `Idempotency-Key` so a retry never posts twice | Message and mentions in one transaction |
| PATCH / DELETE | `/api/v1/chat/messages/:id` | **N** | Edit or delete your own message (admin may delete any) | `edited_at`, `deleted_at` |
| POST | `/api/v1/chat/read` | **N** | Move my read marker forward (never backward) | `chat_read_state` |

**Polling rules:** every 4 seconds while the tab is visible, every 30 seconds when hidden, doubling the wait after an error up to 60 seconds. With 3 users this is about 45 calls a minute in total, each a single indexed read.

**Realtime option, checked in Vercel's docs:** WebSockets on Vercel Functions are in public beta since June 22, 2026, on all plans. Each connection ends at the function's maximum duration (300 s on Hobby), and sharing messages between connections needs an outside store such as Redis. For three users, polling is simpler and does not depend on a beta, so v1 uses polling. The endpoints above do not change if WebSockets are added later.

## ⚙️ Page 10: Settings (admin)

**On open: 0 new calls.** The lists come from bootstrap. Every change is class N, and the page then refetches bootstrap so every other screen sees the change within seconds.

| Area | Endpoints | Rules in the handler |
| --- | --- | --- |
| Users | `GET /api/v1/users`, `POST /api/v1/users`, `PATCH /api/v1/users/:id` | Deactivate, never delete. Cannot deactivate the last active admin |
| Accounts | `GET/POST /api/v1/accounts`, `PATCH /api/v1/accounts/:id`, `PUT/DELETE /api/v1/accounts/:id/members/:userId` | Platform cannot change once leads use the account. Deactivate instead of delete |
| Statuses | `GET/POST /api/v1/statuses`, `PATCH /api/v1/statuses/:id`, `GET/POST/DELETE /api/v1/status-aliases` | Rename and reorder only. Delete returns `409` if any lead channel uses it. The schema has no "inactive" flag for a status |
| Templates | `GET/POST /api/v1/templates`, `PATCH /api/v1/templates/:id` | Changing the channel is refused if drafts use it. Use `active=false` to retire |
| Rules | `GET/POST /api/v1/rules`, `PATCH /api/v1/rules/:id`, `POST /api/v1/rules/:id/test` | The test call takes a `lead_id` and returns the draft it would make. It saves nothing |
| Custom fields | `GET/POST /api/v1/custom-fields`, `PATCH /api/v1/custom-fields/:id` | The key never changes after creation (leads store values by key) |
| Tags | `PATCH /api/v1/tags/:id`, `DELETE /api/v1/tags/:id` | Delete removes the tag from every lead (cascade); the screen asks first |

All Settings calls return the changed row so the page updates without a refetch, plus the new bootstrap ETag in a header so other tabs know to revalidate.

## 🔗 API chains at a glance

Read each row left to right. Calls in the same step run at the same time; arrows are calls that wait for the one before.

| Page | On open (parallel) | Then, on action |
| --- | --- | --- |
| App shell | bootstrap (L) · sidebar/counts (S) | refetch counts after any write |
| Register / Account / Source list | leads (R) · leads/facets (S) | search (S) while typing → leads/:id on click |
| Lead detail | leads/:id (R) · leads/:id/timeline (R) | PATCH / channel PUT / interaction POST (N), each returns the new row |
| Upload | mappings (L) → browser parse → dry-run (N) | imports (N) → batches ×N, 2 at a time (N) → finish (N) → errors (R) / undo (N) |
| Draft queue | drafts (N) | generate (N) → edit → ready (N) → sent (N) |
| Follow-ups | follow-ups (N) | PATCH done / skipped / snooze (N) |
| Needs review | review/duplicates (R) | duplicates/:id (R) → merge or not-same (N) |
| Activity log | activity (R) | export.csv (N) |
| Chat | chat/messages (R) → poll after_id (N) | POST message (N) → read (N) |
| Settings | none (bootstrap) | change (N) → refetch bootstrap (L) |

The letters are the cache classes: **N** never stored, **R** revalidate with ETag, **S** short (15 s), **L** long (5 min). Only the upload and the draft flow have long chains, and in both the later calls depend on a person's action or on the previous batch.

## 🛡️ Not breaking: protections, checks and what is not tested

I checked this design a second time against Vercel's and Next.js's current documentation (sources at the end). Below is what keeps it from breaking in production.

### Protections built into every endpoint

| Risk | What could go wrong | Protection |
| --- | --- | --- |
| Next.js caches a GET | The lead list shows old data | Every handler exports `dynamic = 'force-dynamic'` and sets its own `Cache-Control`. A test asserts the header on every route |
| Too many database connections | Vercel allows 1,024 open file descriptors shared across all running functions, and each database connection uses one | One `pg` Pool per function instance, `max` kept small (5 to 10), `attachDatabasePool` from `@vercel/functions`, and the provider's pooled connection string. Never one client per request |
| Slow or down database | Spinner forever, or a blank page | `statement_timeout` (10 s for reads, 30 s for upload batches), a clear error screen, retry with backoff for reads only, and `GET /api/v1/health` (runs `select 1`) for monitoring |
| Double click or retry | Two messages recorded, two follow-ups | `Idempotency-Key` on creating calls; conditional updates ("mark sent" only changes a draft that is not yet sent, so the second click gets `409`) |
| Two people edit one lead | The second save wipes the first | `If-Match` version, `412` with the current row |
| Oversized body | `413` from Vercel, lost upload | Upload batches capped at 200 rows (about 300 KB). All other bodies capped at 1 MB by the handler. Exports are streamed |
| Bad input | Wrong data or SQL errors | Every query string and body is validated against a schema at the route; sort and filter names come from a fixed list; all SQL uses parameters |
| Wrong role | Marketing edits data | Role checked in the handler and again by the database role |
| Distance to the database | Each query adds delay | Function region set to the database's region (`regions` in `vercel.json`); a lead page is one SQL call, so the distance is paid once |
| Heavy user spikes | One user floods writes | Per-user write limit returning `429` (limit value to choose), plus Vercel Firewall rate limits |
| Bad deploy | Everything breaks at once | Versioned paths (`/api/v1`), additive database changes only (new nullable columns, `create index concurrently`), and Vercel's rollback to the previous deployment |
| Silent failures | Nobody notices | Log request id, user, path, duration and database time; alert on 5xx and slow p95; show per-upload failed-row counts |

### Speed budget (targets, not measurements)

The database side is measured: list page 30 ms, name search 7 ms, email search 2 ms, counts 41 ms at 200,000 leads, and a 200-row batch 0.4 to 1.0 s. The network and Vercel parts are not measured, so these are the numbers to hold the first build to:

| Call | Target, server time at the 95th percentile |
| --- | --- |
| Lead list, lead detail, search | under 150 ms |
| Any single edit | under 200 ms |
| Chat poll | under 100 ms |
| Upload batch of 200 rows | under 2 s |

### What is not tested yet

- **No endpoint exists yet.** This is a design. The database underneath it was tested (44 of 44 attack tests, real data loaded). The test server was stopped when I wrote this, so nothing here was re-run against it.
- ETag and `304` behaviour on Vercel is untested. It saves transfer, not the query.
- `import_dry_run` (the preview) is not written. Two list sorts and two log filters need indexes that are not in the schema yet (named in the Register and Activity log sections).
- Per-source-list counts at 200,000 leads were not timed.
- The sign-in method, the rule engine's condition format and the "status after sending" default are undecided.
- Which Postgres provider and region: undecided. The function region must follow it.
- My earlier statement "Vercel has no WebSocket server" was out of date; see the Chat section. The other documents are corrected in the project files.

### Facts checked against documentation

Pages marked * were opened in full; the others I read as search excerpts only.

| Fact used | Source |
| --- | --- |
| Request body limit 4.5 MB (20 MiB in beta); response limit 4.5 MB except streamed; max duration 300 s default; 1,024 file descriptors shared | [Vercel Functions limits](https://vercel.com/docs/functions/limitations)* |
| WebSockets on Vercel Functions: public beta, all plans, connections end at max duration, need an outside store to share messages | [Vercel WebSocket guide](https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections)* |
| GET route handlers not cached by default in Next.js 15 and later | [Next.js route handlers](https://nextjs.org/docs/app/getting-started/route-handlers) |
| GET route handlers cached by default in Next.js 14 | [Next.js 14 route handlers](https://nextjs.org/docs/14/app/building-your-application/routing/route-handlers) |
| Personalized responses use `private` or `no-store` so the CDN does not keep them | [Vercel: CDN cache and personalized pages](https://vercel.com/kb/guide/cdn-cache-personalized-pages) |
| CDN does not cache responses with `Vary: Cookie` | [Vercel changelog](https://vercel.com/changelog/vary-cookie-responses-no-longer-cached) |
| Pool connections with `attachDatabasePool` on Fluid compute | [Vercel connection pooling guide](https://vercel.com/kb/guide/connection-pooling-with-functions) |
| Default function region is iad1; run functions in the database's region | [Vercel function regions](https://vercel.com/docs/functions/regions) |
