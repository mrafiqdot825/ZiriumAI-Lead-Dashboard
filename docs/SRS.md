# Software Requirements Specification — Lead Management Dashboard

|                 |                                                                                                                 |
| --------------- | --------------------------------------------------------------------------------------------------------------- |
| Version         | 0.1 (draft for review)                                                                                          |
| Date            | 30 Nov 2026                                                                                                     |
| Structure       | Based on ISO/IEC/IEEE 29148:2018 (the standard that replaced IEEE 830)                                          |
| Target platform | Next.js (App Router, TypeScript) deployed **only** on Vercel                                                    |
| Evidence        | 13 uploaded files (11 distinct, 2 exact duplicates), 25 sheets, 2,365 usable rows, plus the user's descriptions |

**How to read this document.** Every requirement has an ID (`FR-…`, `NFR-…`), a priority (**M**ust / **S**hould / **C**ould) and a way to test it. Statements tagged **[FILE]** come from your uploaded files. Statements tagged **[YOU]** come from your messages. Statements tagged **[DECISION]** are my proposals and need your yes/no. Statements tagged **[VERIFY]** are things I could not confirm. Section 11 lists every open question in one place.

---

## 1. Introduction

### 1.1 Purpose

Define what the Lead Management Dashboard must do and the quality it must have, so that the entities and database schema (next step) and the build can follow from it without guessing.

### 1.2 Problem [YOU][FILE]

The manager tracks outreach by hand across many Excel sheets: who was contacted, who replied, who needs a follow-up. The marketing team keeps its own Excel sheets as well. The same person appears in several files (all 169 names in the "Emails" sheet are also in "Wahaj LinkedIn"; all 90 emails in `emails_ceos` are also in "Emails"). Status words differ by file, dates are typed as text, and totals in the weekly report do not always match the daily rows (Replied: 4 declared, 3 counted).

### 1.3 Product scope

A web dashboard that:

1. Holds **one big lead register** fed by file uploads (one-time bulk upload, then a daily upload).
2. Shows leads, replies and follow-ups, with a sidebar section per LinkedIn account and per source list.
3. Generates **message drafts with a rule engine (no AI)**. The manager reviews, copies and sends them himself. **The dashboard never sends anything.**
4. Records every change in a log with a **plain-English explanation** the marketing team can read.
5. Gives the three people **one shared chat channel**.

### 1.4 Out of scope (v1)

- Sending messages, connection requests, or emails from the system. [YOU]
- Any AI/LLM feature. [YOU]
- Scraping LinkedIn, Instagram, or Google Maps. Leads come in by file only.
- Billing, public sign-up, mobile apps.

### 1.5 Definitions

| Term              | Meaning                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------- |
| Lead              | One person or one business we may contact.                                                         |
| Register          | The single master table of leads.                                                                  |
| Source list       | A named batch of leads (e.g. "Dubai outreach", "Wahaj LinkedIn"). Shown as folders in the sidebar. |
| Account           | A LinkedIn (or other) profile messages are sent _from_ (Wahaj, Hamza, Haseeb …).                   |
| Channel           | Where we talk to the lead: LinkedIn, email, phone, WhatsApp, Instagram, Facebook.                  |
| Mapping           | A JSON file saying which source column becomes which lead field. See `json-mapping/mappings/`.     |
| Draft             | A ready-to-copy message produced by the rule engine.                                               |
| Stage 1 / Stage 2 | Stage 1 = preview and fix column names. Stage 2 = commit to the register.                          |

### 1.6 References

`json-mapping/config/*.json`, `json-mapping/format/*.json`, `json-mapping/mappings/*.json`, `docs/CODE_REVIEW.md`, `json-mapping/config/research_sources.json` (36 pages read). Vercel limits cited in section 8 come from Vercel's own documentation.

---

## 2. Overall description

### 2.1 Users [YOU] — **roles need your confirmation (Q1)**

| Role              | What they do                                                                | Can do                                                                                          |
| ----------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Manager**       | Works the leads daily: checks profiles, records who replied, sends messages | Everything on leads, drafts, follow-ups, imports                                                |
| **Marketing**     | Finds leads and keeps lists; wants to see what the manager changed          | Upload files, read the log, chat, edit lead data; cannot mark messages as sent (**[DECISION]**) |
| **Admin / Owner** | Sets up accounts, statuses, rules, users                                    | Everything, including settings and user management                                              |

You said three people talk in one channel. The files also mention LinkedIn account owners **Haseeb, Wahaj, Hamza** and the names **Wajeeha** and **Shagufta**; you wrote "ashan az" which I could not map to a name. So the product must **not hard-code names**: accounts and users are data created in Settings.

### 2.2 Where leads come from [FILE]

This is what the 13 files show. The system must record the origin of every lead (`source_list`, `source_file`, `source_row`).

| Origin                      | Files                                                                                                                                         | What is in it                                                                                | Contact channel              |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------- |
| LinkedIn outreach registers | Shagufta workbook: _Wahaj LinkedIn_ (618 leads), _Hamza LinkedIn_ (169), _Recruitment Agencies_ (52), _Restaurant_ (3), _Events Planners_ (5) | Name, profile link, region, status, comments                                                 | LinkedIn                     |
| LinkedIn + email found      | _New Emails_ (53), _Emails_ (169), _Phone Nos_ (18), `emails_ceos` (90)                                                                       | Name, email or phone, message and email status                                               | LinkedIn, then email / phone |
| Meeting tracker             | `LinkedIn_Meetings_TrackRecord` (Haseeb 3, Wahaj 13)                                                                                          | Meeting status, last contacted, follow-up                                                    | LinkedIn                     |
| Company lists with CEO      | Dubai (42), Austria (54), Saudia (19)                                                                                                         | Company + LinkedIn page, CEO + LinkedIn, website, phone, email                               | LinkedIn, email, phone       |
| EdTech research             | `edtech_outreach_list_v2` Outreach list (29) + Parked (27)                                                                                    | Tier, what they build, **ready-made connection note and follow-up message (Excel formulas)** | LinkedIn                     |
| Instagram                   | `US_Based_EventPlanners` (272)                                                                                                                | Handle, followers, fit tier, suggested pitch                                                 | Instagram                    |
| Google Maps                 | `restuarants_in_lahore.csv` (143), `leads_no_website` (19)                                                                                    | Business, rating, reviews, address, phone, maps link                                         | Phone / WhatsApp             |
| Facebook / web              | Shagufta _Clinics_ (22)                                                                                                                       | Clinic, niche, Facebook page, email, phone                                                   | Email, phone, WhatsApp       |
| Plain email list            | `Clean_Email_List` (545)                                                                                                                      | **Emails only, no names**                                                                    | Email                        |

> How the Google-Maps and Instagram leads were **found** (tool or by hand) is not stated in the files, and how they are **contacted** is only partly visible. See Q4.

### 2.3 Operating environment

Next.js on Vercel (**[YOU]: no other deployment**). Browser: current Chrome, Edge, Safari, Firefox. Desktop first; usable on a phone for reading and replying in chat.

### 2.4 Constraints

- C1. Vercel only. No long-running server, no local disk. WebSockets exist on Vercel only as a public beta (checked 2026-11-30), so v1 does not depend on them. See section 8.
- C2. Request bodies to a Vercel Function are capped at 4.5 MB; requests are time-limited. See section 8.
- C3. No AI. Draft text comes only from templates, rules and variables.
- C4. The system must not send messages itself. Drafts are copied by a human.

### 2.5 Assumptions [DECISION]

- A1. Fewer than 20,000 leads and 10 users in year one (today: ~2,100 unique leads, 3 people). Design should still work to ~100,000 leads.
- A2. Files stay in Excel/CSV. A "template" file and saved mappings are both supported.
- A3. Language of the UI and drafts is English.

---

## 3. Information architecture (sidebar, folders, pages)

### 3.1 Sidebar

```
Dashboard
Leads                      (the big register)
  └ Saved views            (e.g. "Replied – needs answer", "Follow-up due")
Accounts                   (one entry per LinkedIn account)
  ├ Hamza
  ├ Wahaj
  ├ Haseeb
  └ + Add account
Lists / Folders            (one entry per source list)
  ├ Dubai outreach
  ├ Austria tech companies
  ├ Saudia outreach
  ├ EdTech v2 (+ Parked)
  ├ US event planners (Instagram)
  ├ Google Maps – Lahore restaurants
  └ …
Inbox                      (replies that need a human answer)
Follow-ups                 (due today / overdue / upcoming)
Drafts                     (queue the manager reviews and copies)
Meetings
Import                     (two-stage wizard + import history)
Activity log               (plain-English change history)
Team chat
Reports                    (weekly / per account)
Settings                   (accounts, users, statuses, fields, templates, rules, mappings)
```

Counts (badges) on Inbox, Follow-ups and Drafts. Account and list entries are created from data, not coded.

### 3.2 Pages

| Page         | Purpose                    | Key content                                                                                                         |
| ------------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Dashboard    | Today at a glance          | Requests sent today vs limit, replies waiting, follow-ups due, meetings this week, funnel counts, per-account cards |
| Leads        | Work the register          | Table with filters, search, bulk actions, saved views, column chooser                                               |
| Lead detail  | One lead                   | All fields, channels with status, timeline, drafts, notes, duplicates, chat thread                                  |
| Account page | One LinkedIn account       | That account's leads, daily/weekly counts, limit status, drafts to send                                             |
| List page    | One source list            | Leads in the list, progress, tier split, import history                                                             |
| Inbox        | Replies                    | Replied leads, reply text, "mark handled", suggested next step                                                      |
| Follow-ups   | Calendar/list              | Due date, last touch, one-click follow-up draft                                                                     |
| Drafts       | Review queue               | Draft, character count, copy button, "I sent it", edit, skip                                                        |
| Meetings     | Pipeline after reply       | Agreed / done / proposal sent / won                                                                                 |
| Import       | Two-stage upload           | Section 4.2                                                                                                         |
| Activity log | Audit                      | Sentences like "Hamza changed Marco Slavecki from _Connection Request_ to _Message Sent_ on 30 Nov 14:05"           |
| Team chat    | One channel + lead threads | Section 4.9                                                                                                         |
| Reports      | Counts and trends          | Weekly report generated from data (replaces the manual _Weekly Report_ sheet)                                       |
| Settings     | Configuration              | Section 4.10                                                                                                        |

---

## 4. Functional requirements

### 4.1 Authentication and access

| ID        | Requirement                                                                                                 | Pri | Test                                       |
| --------- | ----------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------ |
| FR-AUTH-1 | Users sign in with email + password or a magic link; no public sign-up. Admin invites users.                | M   | Uninvited email cannot create an account   |
| FR-AUTH-2 | Roles Admin / Manager / Marketing with the permissions in 2.1; enforced **on the server** for every action. | M   | Marketing calling "mark sent" API gets 403 |
| FR-AUTH-3 | Sessions expire after inactivity (default 12 h, configurable).                                              | S   | Expired session redirects to sign-in       |
| FR-AUTH-4 | Every page and API route requires a session (middleware + per-route check).                                 | M   | Anonymous request to any `/api/*` gets 401 |

### 4.2 Import — two stages (the core of your request) [YOU]

**Stage 1 – Preview and fix.** Nothing is written to the register.
**Stage 2 – Commit.** Only after the user confirms.

| ID        | Requirement                                                                                                                                                                                                                                  | Pri | Test                                                               |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------------ | -------------------------------------- |
| FR-IMP-1  | Accept `.xlsx` and `.csv` (UTF-8). Reject other types, empty files, and files over the configured size, with a plain message.                                                                                                                | M   | Upload a `.pdf` → rejected with reason                             |
| FR-IMP-2  | Read the file **in the browser**; do not send the raw file through a Vercel Function (4.5 MB limit).                                                                                                                                         | M   | A 20 MB file previews without a 413                                |
| FR-IMP-3  | Multi-sheet workbooks: list the sheets, let the user tick which to import, preview each.                                                                                                                                                     | M   | Shagufta workbook shows 10 sheets                                  |
| FR-IMP-4  | **Detect the header row** (banner rows above it, e.g. header on row 2) and detect **headerless** sheets; user can override ("header is on row N" / "no header").                                                                             | M   | _Wahaj LinkedIn_ → header row 2; _Clean_Email_List_ → headerless   |
| FR-IMP-5  | **Auto-match columns** using the cascade in `json-mapping/config/field_aliases.json`: saved mapping → exact → normalized → alias → content sniffing → fuzzy → manual. Show a confidence label (High / Medium / Low) per column.              | M   | `Lead's Name`→full name (High); unknown header → "Choose a field"  |
| FR-IMP-6  | Show the **first 10 rows as they will be stored**, side by side with the original cell.                                                                                                                                                      | M   | Phone `0300 9818789` shows `+92 300 9818789`                       |
| FR-IMP-7  | Per column, user can: rename the target field, map to a **custom field**, mark **Ignore**, or **split** (e.g. "Name – Title"). Ignored columns are listed so nothing disappears silently.                                                    | M   | Unmapped column with data is flagged in a warning list             |
| FR-IMP-8  | Detect **section-banner rows** (a row with only a date) and apply the date to the rows below; show the banners found and ask "Is this the day you sent these?"                                                                               | M   | 'Friday, 18th September 2026' banners detected in _Wahaj LinkedIn_ |
| FR-IMP-9  | **Fix typos in values before commit**: map unknown status words to canonical statuses in a table ("Free Message → ?"). Unknown values are **never guessed**.                                                                                 | M   | 3 rows with _Free Message_ block commit until mapped or skipped    |
| FR-IMP-10 | Normalise on import: phone → E.164 (country from lead country, else from a default-country setting); email lowercased; LinkedIn URL → `https://www.linkedin.com/in/<slug>`; country → ISO 3166-1 alpha-2; dates → ISO 8601; day-first dates. | M   | Unit tests in `tests/`                                             |
| FR-IMP-11 | Read **cell hyperlink targets** (the visible text can be "Open map" or a page title) and `=HYPERLINK()` formulas.                                                                                                                            | M   | Saudia link cells give real LinkedIn URLs                          |
| FR-IMP-12 | Show a **validation summary** before commit: rows to add / update / merge / skip, rows with warnings, rows with errors, with counts and a downloadable **problem-rows file** (CSV).                                                          | M   | Summary numbers equal row-level results                            |
| FR-IMP-13 | **Duplicate handling preview**: for each incoming row show "new", "matches existing lead X on LinkedIn URL", or "name-only match – review". Auto-merge only on strong keys (section 4.3).                                                    | M   | Same LinkedIn URL in two files → one lead                          |
| FR-IMP-14 | **Save the mapping** under a name; next upload with the same header fingerprint (≥70 % headers match) pre-applies it. Saved mappings are the JSON in `json-mapping/mappings/`.                                                               | M   | Second upload skips the mapping step                               |
| FR-IMP-15 | Provide a **downloadable template** (`json-mapping/format/import_template.csv`) and **"export my mapping as JSON / import mapping JSON"**. Template headers ≤ 20 chars, unique.                                                              | S   | Template uploads with zero warnings                                |
| FR-IMP-16 | **Commit in batches** (e.g. 200 rows per request), idempotent, with a progress bar; a failed batch can be retried without duplicating rows.                                                                                                  | M   | Kill the network mid-commit, retry → no duplicates                 |
| FR-IMP-17 | **Import history**: who, when, file, mapping, counts added/updated/merged/skipped; open the problem-rows file again.                                                                                                                         | M   | History row opens its report                                       |
| FR-IMP-18 | **Undo an import** (revert rows it created and restore fields it changed) within a configurable window (default 7 days).                                                                                                                     | S   | Undo returns register to previous counts                           |
| FR-IMP-19 | **One-time bulk upload** mode: accepts many sheets at once and marks them as "initial load" in history. **Daily upload** mode: same wizard, preselects the last mapping.                                                                     | M   | Both modes share the same code path                                |
| FR-IMP-20 | Safe parsing: ignore macros, formulas are read as values, cell text is treated as data, never executed. Max rows and columns enforced.                                                                                                       | M   | A cell `=cmd                                                       | ' /C calc'!A0` is stored as plain text |

### 4.3 Lead register and duplicates

| ID         | Requirement                                                                                                                                                                                                          | Pri |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| FR-LEAD-1  | One register. A lead is a **person**, a **business**, or **unknown** (e.g. email only). Fields are listed in section 7.2.                                                                                            | M   |
| FR-LEAD-2  | **Strong keys** for merging: LinkedIn slug, Google place id, Instagram handle, E.164 phone, non-generic email. **Generic mailboxes** (`info@`, `support@` …) and third-party emails are _weak_ and never auto-merge. | M   |
| FR-LEAD-3  | A group is **not** auto-merged when it contains two different LinkedIn slugs or two different person names; it goes to a **Needs review** list. (Current data: 3 such groups.)                                       | M   |
| FR-LEAD-4  | **Name-only matches** (same normalised name, no shared key) go to a review list; the manager chooses _Merge_, _Not the same_. (Current data: 36.)                                                                    | M   |
| FR-LEAD-5  | When merging, keep **every source row** (provenance). Field-level rule: newest non-empty value wins, except status (highest funnel stage wins) and notes (concatenate with source tag).                              | M   |
| FR-LEAD-6  | Per-channel status (LinkedIn, email, phone, WhatsApp, Instagram, Facebook) plus a computed **overall status**. Raw wording is kept in `status_raw`.                                                                  | M   |
| FR-LEAD-7  | **Custom fields** (text, number, date, dropdown, tag) created in Settings; appear in forms, filters and imports.                                                                                                     | M   |
| FR-LEAD-8  | **Do-not-contact** flag blocks drafts for that lead on every channel.                                                                                                                                                | M   |
| FR-LEAD-9  | Manual **create/edit/delete (soft)** of leads; manual entry form with the same validation as import.                                                                                                                 | M   |
| FR-LEAD-10 | **Enrichment queue**: leads with no name (e.g. 545 emails-only) are listed so someone can add names later.                                                                                                           | S   |
| FR-LEAD-11 | **Flags** from import (e.g. `email_generic`, `phone_country_unknown`, `phone_assumed_plus_prefix`, `website_is_social_page`) shown as small badges with an explanation.                                              | S   |

### 4.4 Statuses and funnel

Canonical statuses (from `json-mapping/config/status_map.json`): Not contacted → Connection requested → Connected → Message sent → Seen, no reply → **Replied** → Meeting agreed → Meeting done → Proposal sent → **Won**; side states: Not interested, Cold, No contact on this channel, Do not contact.

| ID        | Requirement                                                                                                                   | Pri |
| --------- | ----------------------------------------------------------------------------------------------------------------------------- | --- |
| FR-STAT-1 | Status list is **editable in Settings** (add, rename, reorder, colour, mark closed). Changes keep old data valid through ids. | M   |
| FR-STAT-2 | Raw-word aliases are editable (e.g. "Request Sent" → Connection requested).                                                   | M   |
| FR-STAT-3 | Every status change writes a log entry (section 4.8) with who, when, from, to, and optional reason.                           | M   |
| FR-STAT-4 | Optional **allowed-transition rules** (e.g. cannot go from _Not contacted_ to _Meeting done_ without confirm).                | C   |

### 4.5 Replies and follow-ups [YOU]

| ID       | Requirement                                                                                                                                  | Pri |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| FR-REP-1 | When a lead becomes **Replied**, it appears in Inbox with the reply text field (manager pastes the reply).                                   | M   |
| FR-REP-2 | Inbox actions: _Handled_, _Needs info later_ (set follow-up date), _Move to meeting_, _Not interested_.                                      | M   |
| FR-FU-1  | Every lead can have a follow-up date and note. Follow-ups page groups: Overdue / Today / This week / Later.                                  | M   |
| FR-FU-2  | **Delay rules**: after status X wait N days then create a follow-up (e.g. _Message sent_ + 3 days, no reply → follow-up due). N is editable. | M   |
| FR-FU-3  | A follow-up due today creates a **draft** (section 4.6) in the Drafts queue.                                                                 | M   |
| FR-FU-4  | Free-text follow-up notes ("after few weeks") are kept; the system can suggest a date but never changes it silently.                         | S   |

### 4.6 Draft engine — rule engine, no AI [YOU]

Evidence: the edtech sheet already builds a connection note with an Excel formula (greeting with first name if known, opener, sender name and company, "Would love to connect"), measures its length, and keeps a separate follow-up message. The engine must reproduce that, driven by editable rules.

| ID         | Requirement                                                                                                                                                                                                                                                                            | Pri | Test                                   |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------- |
| FR-DRAFT-1 | **Templates** with variables: `{first_name}`, `{full_name}`, `{company}`, `{opener}`, `{sender_first_name}`, `{sender_company}`, `{descriptor}`, `{portfolio_link}`, `{booking_link}`, plus any custom field. Missing variable → documented fallback (e.g. "Hi! " when no first name). | M   | Edtech Nurture sample reproduced       |
| FR-DRAFT-2 | **Rules** = _when_ (conditions on status, channel, tag, tier, country, days since last touch) → _use template X_ → _create after N days_. Evaluated by plain code; **deterministic** (same input, same draft).                                                                         | M   | Same lead twice → identical draft      |
| FR-DRAFT-3 | **Length limits per channel** (default: LinkedIn connection note 200 chars on free accounts, configurable). Over-limit drafts are marked red and cannot be marked ready until shortened.                                                                                               | M   | 201-char note blocked                  |
| FR-DRAFT-4 | **Account limits**: daily and weekly connection-request caps per account (the weekly report shows the team hits "LinkedIn Connection Requests Limit"); Dashboard shows used / remaining; the engine stops creating request drafts at the cap.                                          | M   | Cap 20 → 21st draft not created        |
| FR-DRAFT-5 | **Quiet hours / best time** per region (optional).                                                                                                                                                                                                                                     | C   |                                        |
| FR-DRAFT-6 | The Drafts page shows: lead, channel, text, character count, **Copy**, **Edit**, **Skip**, **I sent it**. _I sent it_ sets the status and timestamp and writes a log entry. **No send button exists.**                                                                                 | M   | No code path calls LinkedIn/email APIs |
| FR-DRAFT-7 | Draft **preview with sample lead** while editing a template.                                                                                                                                                                                                                           | S   |                                        |
| FR-DRAFT-8 | Draft history is kept (what text was suggested, what was actually sent).                                                                                                                                                                                                               | S   |                                        |
| FR-DRAFT-9 | Leads tagged **parked** or flagged **do-not-contact** never get drafts.                                                                                                                                                                                                                | M   | EdTech _Parked_ rows get none          |

### 4.7 Filters, search, saved views [YOU: "more fields and filters, customizable"]

| ID       | Requirement                                                                                                                                                                                                                                            | Pri |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- |
| FR-FIL-1 | Filter on any field: status (per channel), account, list, country, city, industry, tier, strength, has email / has phone / has LinkedIn, flags, tags, owner, date contacted, follow-up date, last activity, source file. Combine with AND / OR groups. | M   |
| FR-FIL-2 | Full-text search over name, company, email, phone, notes.                                                                                                                                                                                              | M   |
| FR-FIL-3 | **Saved views** (per user or shared), sorting, column chooser, density; export current view.                                                                                                                                                           | M   |
| FR-FIL-4 | Default views: _Replied – needs answer_, _Follow-up due_, _Not yet contacted_, _Meetings this week_, _Email missing_, _Needs review_, _Parked_.                                                                                                        | S   |
| FR-FIL-5 | **Bulk actions** on selection: assign owner/account, add tag, set status, set follow-up date, move to list. Each bulk action is one log entry listing the count.                                                                                       | M   |

### 4.8 Activity log with plain-English explanations [YOU]

| ID       | Requirement                                                                                                                                                                                               | Pri | Test                                   |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------- |
| FR-LOG-1 | Log **every** create/update/delete/status change/import/undo/draft sent, with actor, time (stored UTC, shown in the viewer's time zone, default Asia/Karachi), target lead, field, old value, new value.  | M   | Edit any field → one row               |
| FR-LOG-2 | Each entry has a **sentence** generated from templates, e.g. "Hamza moved _Marco Slavecki_ from **Message sent** to **Replied**." Bulk edits read "Hamza changed the status of **12 leads** to **Cold**." | M   | Sentences present for every event type |
| FR-LOG-3 | Filter log by person, lead, event type, date; **marketing sees all entries read-only**.                                                                                                                   | M   |                                        |
| FR-LOG-4 | Log is **append-only**: no edit or delete from the UI.                                                                                                                                                    | M   | No update/delete route exists          |
| FR-LOG-5 | Optional daily digest page "What changed today" (no email in v1).                                                                                                                                         | C   |                                        |

### 4.9 Team chat [YOU: "one unified channel, 3 of them can talk"]

| ID        | Requirement                                                                                                | Pri |
| --------- | ---------------------------------------------------------------------------------------------------------- | --- |
| FR-CHAT-1 | One shared **channel** for all users; messages show author and time.                                       | M   |
| FR-CHAT-2 | **Thread per lead** (comment on a lead; appears in the lead page and in the channel as a link).            | M   |
| FR-CHAT-3 | `@mention` a person; unread badge; mention highlights.                                                     | S   |
| FR-CHAT-4 | Paste a lead link → shows a small card (name, status).                                                     | S   |
| FR-CHAT-5 | Messages are delivered within ~3 s while the page is open. Implementation must work on Vercel (section 8). | M   |
| FR-CHAT-6 | Messages can be edited or deleted by their author; deletions leave a "message removed" marker.             | S   |

### 4.10 Settings

Accounts (name, platform, daily/weekly limit, owner) · Users and roles · Statuses and aliases · Custom fields · Templates and rules · Import mappings (view, edit, export JSON) · Default country for phones · Time zone · Data retention.

### 4.11 Reports

| ID        | Requirement                                                                                                                                                                     | Pri |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| FR-REPT-1 | Weekly and daily counts per account: requests sent, accepted/messages sent, replied, left on seen, not interested, meetings booked — **computed from lead events**, not typed.  | M   |
| FR-REPT-2 | Funnel by list and by account (counts and conversion %).                                                                                                                        | S   |
| FR-REPT-3 | Import legacy _Weekly Report_ rows as history (they have no lead link), keeping flags such as "Not Verified Yet" and the year typos (2027–2032 in week 3) shown for correction. | S   |
| FR-REPT-4 | Export any table as CSV/XLSX with **formula-injection protection** (cells starting `=`, `+`, `-`, `@`, tab or CR are neutralised).                                              | M   |

### 4.12 Notifications (v1: in-app only)

Badges on Inbox/Follow-ups/Drafts; "limit reached" banner on an account page. Email or push is **Could** and out of v1.

---

## 5. Non-functional requirements

### 5.1 Performance

| ID         | Requirement                                                 | Measure                                  |
| ---------- | ----------------------------------------------------------- | ---------------------------------------- |
| NFR-PERF-1 | Lead table first page (50 rows) with filters                | p95 < 800 ms server time at 20,000 leads |
| NFR-PERF-2 | Import preview of a 5,000-row sheet                         | < 5 s in the browser on a mid laptop     |
| NFR-PERF-3 | Import commit throughput                                    | ≥ 200 rows/s end-to-end, in batches      |
| NFR-PERF-4 | Largest Contentful Paint on Dashboard                       | < 2.5 s on broadband                     |
| NFR-PERF-5 | Pagination server-side; never load all leads to the browser | Network panel check                      |

### 5.2 Reliability and data integrity

- NFR-REL-1. **Commit is atomic per batch**; a batch either fully applies or not at all.
- NFR-REL-2. Imports are **idempotent** (same file twice → no duplicates; keyed by source file hash + row).
- NFR-REL-3. Daily automatic database backup, point-in-time restore ≥ 7 days. **[VERIFY]** depends on the database plan chosen.
- NFR-REL-4. No silent data loss: each uploaded cell is either stored, listed as ignored, or listed as an error (mapping reports `unmapped_columns_with_data`).
- NFR-REL-5. Optimistic locking: two people editing the same lead → second save warns "changed by X".

### 5.3 Security and privacy

- NFR-SEC-1. HTTPS only; secure, HttpOnly, SameSite cookies; CSRF protection on mutations.
- NFR-SEC-2. Authorisation checked **server-side** in every route handler and Server Action (never trust the UI hiding a button).
- NFR-SEC-3. Input validated with a schema (Zod or equivalent) at every boundary; output encoded; no raw HTML from user data.
- NFR-SEC-4. Secrets only in Vercel environment variables; only `NEXT_PUBLIC_*` reaches the browser; validate env at start-up and fail fast.
- NFR-SEC-5. Security headers and a Content-Security-Policy (Vercel's production checklist recommends both). Enable Vercel Deployment Protection for preview deployments.
- NFR-SEC-6. File upload checks: extension **and** content sniffing, size/row/column caps, zip-bomb guard for `.xlsx`, no formula execution (OWASP CSV/formula-injection guidance for imports and exports).
- NFR-SEC-7. Rate limiting on sign-in and write endpoints.
- NFR-SEC-8. Audit log (4.8) cannot be altered by users.
- NFR-SEC-9. **Personal data**: the register holds names, emails, phones of people in the UK, EU, US and Gulf. Provide export-one-lead, delete-one-lead (erasure), and a retention setting. _I am not a lawyer; confirm obligations (e.g. UK/EU GDPR, PECR) for cold outreach with whoever advises you._
- NFR-SEC-10. Dependency audit in CI (`npm audit`); lockfile committed.

### 5.4 Usability and accessibility

- NFR-UX-1. A new user can finish a two-stage import with the template without help in under 5 minutes.
- NFR-UX-2. Every error message says what happened and what to do (no codes alone). Wording is simple English because several users are non-native speakers. [YOU]
- NFR-UX-3. WCAG 2.2 AA: keyboard operable, visible focus, colour never the only signal for status, contrast ≥ 4.5:1.
- NFR-UX-4. Empty states, loading skeletons and undo toasts everywhere.
- NFR-UX-5. Dates displayed as `30 Nov 2026`; time zone shown in the log.

### 5.5 Maintainability

- NFR-MNT-1. TypeScript strict mode; ESLint + Prettier; no `any` without a comment.
- NFR-MNT-2. **Mappings, statuses, aliases, country map and value rules stay as JSON/DB data, not code.**
- NFR-MNT-3. Unit tests for every transform and rule; golden tests on the real files; CI blocks merge on failure. Target: ≥ 80 % line coverage on `lib/import` and `lib/drafts`.
- NFR-MNT-4. Database changes only by versioned migrations.
- NFR-MNT-5. Structured logging with request id, no personal data in logs.
- NFR-MNT-6. One README per module; this SRS and the JSON files are the contract.

### 5.6 Portability / deployment

- NFR-DEP-1. **Only Vercel**: `next build` output deployed by Git push; preview deployment per pull request; production promoted by merge; instant rollback available.
- NFR-DEP-2. Database is a **managed external service** reachable from Vercel Functions (Vercel Marketplace integration or equivalent). **[VERIFY]** which provider/plan before schema work.
- NFR-DEP-3. No file written to local disk at runtime; uploaded files exist only in the browser (and optionally Vercel Blob).
- NFR-DEP-4. Region of functions chosen close to the database and the users (Karachi/Gulf users → choose nearest available region). **[VERIFY]**

### 5.7 Observability

- NFR-OBS-1. Errors captured with stack and request id (Vercel runtime logs at minimum).
- NFR-OBS-2. A `/api/health` route checks database connectivity.
- NFR-OBS-3. Import failures show a support code that maps to the log.

### 5.8 Compatibility

Current and previous major versions of Chrome, Edge, Safari, Firefox; screen widths 360 px and up.

---

## 6. External interfaces

| Interface                         | Direction | Notes                                                                                                                                                                 |
| --------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser file API                  | in        | `.xlsx`, `.csv` parsed client-side                                                                                                                                    |
| Database                          | in/out    | Managed Postgres-compatible service recommended **[DECISION]** because the data is relational (leads ↔ channels ↔ events ↔ lists)                                     |
| Optional object storage           | in/out    | Only to keep original files for audit; direct browser upload, never through a Function                                                                                |
| Realtime for chat                 | out       | Vercel WebSockets are in public beta since June 2026 (connections end at max duration; sharing messages needs an outside store); v1 uses short polling **[DECISION]** |
| Email/LinkedIn/Instagram/WhatsApp | **none**  | By design no integration (C4)                                                                                                                                         |

---

## 7. Data requirements (input for the entity/schema step)

### 7.1 Candidate entities and relationships

| Entity                                     | Description                                                                                 | Relationship (cardinality)                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **User**                                   | Person who logs in                                                                          | 1 User — N ActivityLog entries; N Users — M Accounts (via AccountMember)                                |
| **Account**                                | A LinkedIn/other profile we send from                                                       | 1 Account — N LeadChannel rows; 1 Account — N Drafts                                                    |
| **SourceList**                             | Folder / batch / file origin                                                                | 1 SourceList — N LeadSource rows                                                                        |
| **ImportBatch**                            | One upload run                                                                              | 1 ImportBatch — N ImportRow; 1 ImportBatch — 1 Mapping used                                             |
| **Mapping**                                | Saved column mapping (JSON)                                                                 | 1 Mapping — N ImportBatch                                                                               |
| **Lead**                                   | Person/business in the register                                                             | central entity                                                                                          |
| **LeadSource**                             | Which list/file/row a lead came from                                                        | **M:N** Lead ↔ SourceList (a lead can be in several lists); stores source file, sheet, row              |
| **LeadChannel**                            | Lead × channel (linkedin, email, phone, …) with status, status_raw, date_contacted, account | 1 Lead — N LeadChannel (max one per channel); N LeadChannel — 1 Account                                 |
| **ContactPoint**                           | Email / phone / URL / handle belonging to a lead                                            | 1 Lead — N ContactPoint (a lead can have several emails/phones); type + value + flags                   |
| **Company**                                | Business behind a person                                                                    | 1 Company — N Lead (people); a business lead may _be_ the company **[DECISION: separate or same row?]** |
| **Status**                                 | Status definition                                                                           | 1 Status — N LeadChannel; aliases 1:N                                                                   |
| **StatusAlias**                            | Raw word → status                                                                           | N aliases — 1 Status                                                                                    |
| **Tag**                                    | Free label                                                                                  | **M:N** Lead ↔ Tag                                                                                      |
| **CustomFieldDef / CustomFieldValue**      | User-defined fields                                                                         | 1 Def — N Value; 1 Lead — N Value                                                                       |
| **Interaction**                            | Each message sent/received/note/meeting                                                     | 1 Lead — N Interaction; 1 Account — N Interaction                                                       |
| **FollowUp**                               | Due date + note                                                                             | 1 Lead — N FollowUp                                                                                     |
| **Draft**                                  | Generated message                                                                           | 1 Lead — N Draft; N Draft — 1 Template; N Draft — 1 Rule                                                |
| **Template / Rule**                        | Draft text and when to use                                                                  | 1 Rule — 1 Template; 1 Template — N Rules                                                               |
| **ActivityLog**                            | Append-only audit with sentence                                                             | N Log — 1 User; N Log — 0..1 Lead                                                                       |
| **ChatChannel / ChatMessage / ChatThread** | Team chat                                                                                   | 1 Channel — N Message; 1 Lead — 1 Thread (optional)                                                     |
| **DuplicateCandidate**                     | Pairs awaiting review                                                                       | N per Lead pair                                                                                         |
| **ActivityDaily**                          | Legacy weekly-report rows                                                                   | per Account per date                                                                                    |

### 7.2 Lead fields (all from `json-mapping/config/field_aliases.json`)

Identity: full name, first/last name, job title, company, display name, lead type · Contact: email(s), phone(s) as E.164 with raw, WhatsApp number, website, LinkedIn URL, company LinkedIn URL, Instagram handle/link, Facebook URL, Google Maps URL/place id · Location: address, city, area, state, country (ISO-2), raw country · Profile: industry/niche, about, rating, review count, followers, tier, lead strength, website status, suggested pitch · Workflow: owner, account, per-channel status + raw, dates, follow-up date/note, reply text, notes, tags, flags · Provenance: mapping id, file, sheet, row, list, batch label/date.

### 7.3 Data rules

- DR-1. Phone numbers stored as E.164 when valid; otherwise raw + `national_digits` + flag. (Current data: 37 numbers lack a country.)
- DR-2. A blank status is **null**, not "new".
- DR-3. A lead may have a person name **and** a company; if only a company, the lead is a _business_.
- DR-4. Source rows are immutable; the register stores merged values and keeps the links to source rows.
- DR-5. Row numbers (`#`) in the sheets are **not** IDs (they restart).

---

## 8. Vercel / Next.js constraints that shape the design

Sources: Vercel documentation pages read on 30 Nov 2026 (listed in section 12).

| Constraint                                                                                                               | Consequence for this product                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Request/response body to a Function is capped at **4.5 MB** (the 413 `FUNCTION_PAYLOAD_TOO_LARGE`); no setting raises it | Parse spreadsheets **in the browser**; send only normalised JSON in small batches. Large originals go straight to object storage, not through a Function. |
| Function **duration** is limited per plan (Hobby max 60 s, Pro max 300 s in the table I read; defaults are lower)        | Never process a whole import in one request. Commit in batches of ~200 rows; show progress.                                                               |
| Function bundle size max 250 MB (500 MB for Python)                                                                      | Keep parsing libraries lean; do not ship the Python tools to production.                                                                                  |
| No persistent process; WebSockets only in beta                                                                           | Chat via polling/SSE or hosted realtime. Scheduled work (follow-up reminders) via Vercel Cron or computed on read.                                        |
| Env vars: only `NEXT_PUBLIC_` is exposed to the browser                                                                  | Keep secrets server-side; validate env centrally.                                                                                                         |
| Production checklist asks for CSP/security headers and Deployment Protection                                             | Included as NFR-SEC-5.                                                                                                                                    |

**What this means for the code.** `reference-python/tools/` is the original **reference implementation and test oracle**; it proves the mappings work on your real files (2,365 rows → 2,088 unique leads in the preview) and is **not deployed**. The production import engine is the **Node.js / TypeScript engine in `engine/`**, a port that reads the **same JSON files** (`json-mapping/config/`, `json-mapping/mappings/`, `json-mapping/format/`). It uses ExcelJS for `.xlsx`, `libphonenumber-js` for phones and Ajv for validation, and its output is identical to the Python output on all 2,365 real rows (parity test in `engine/test/parity.test.ts`). Still to do: run the engine in the browser (the Node code is written to be reusable there) and add Zod/Ajv checks to the upload screen.

---

## 9. Acceptance criteria (release 1)

1. Upload the Shagufta workbook through Stage 1 and Stage 2: 10 sheets listed, 9 lead sheets mapped automatically, the weekly report parsed, _Free Message_ values flagged for a decision, no row lost without a reason.
2. Uploading the same file twice adds **0** new leads.
3. A status change by the manager appears in the Activity log within 2 s as a plain-English sentence readable by Marketing.
4. A due follow-up produces a draft that is identical on repeat runs and never exceeds the channel's length limit.
5. No route sends a message; a code search for LinkedIn/email/WhatsApp send APIs finds none.
6. Three users can chat in the channel and see each other's messages within 3 s.
7. Lighthouse accessibility ≥ 95 on Leads, Import and Inbox.
8. CI passes: type-check, lint, unit, golden and end-to-end tests.

---

## 10. Traceability — requirement ↔ evidence in your files

| Requirement               | Evidence                                                                                                                                       |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-IMP-4 header detection | Header on row 2 in _Wahaj LinkedIn_, _Emails_, _Phone Nos_; no header in _Events Planners_ and _Clean_Email_List_; column A blank in _Clinics_ |
| FR-IMP-8 banners          | Date banner rows (see report `markers`) in _Wahaj LinkedIn_; 'Sepetember' typos                                                                |
| FR-IMP-9 unknown values   | _Free Message_ (3 rows)                                                                                                                        |
| FR-IMP-11 hyperlinks      | Saudia (59 links), Austria (`=HYPERLINK()`), leads_no_website ("Open map")                                                                     |
| FR-LEAD-2/3 merge rules   | 3 groups with a shared key but different people (e.g. two spellings of one LinkedIn name, Tariq Tailakh / Tayliakh)                            |
| FR-DRAFT-1/3              | edtech formula in column L and `=LEN()` in M; "keep ≤ 200"                                                                                     |
| FR-DRAFT-4                | _LinkedIn Connection Requests Limit_ rows: 2 in the Weekly Report (27 Sep, 4 Oct 2026) and 3 banner rows in _Wahaj LinkedIn_                   |
| FR-REPT-3                 | Weekly report: Replied declared 4 vs 3 counted; week 3 dates typed as 2027…2032                                                                |
| FR-FU-4                   | Follow up = "after few weeks"                                                                                                                  |
| Header-is-a-value         | _Dubai_ last header "Not contacted"; _Austria_ third header "Austria"                                                                          |

---

## 11. Open questions (answer these before the schema step)

| #   | Question                                                                                                                                                                      | Why it matters                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Q1  | Who are the **three** users and their exact roles? Who is "ashan az"? Are Haseeb, Wahaj, Hamza, Wajeeha, Shagufta all users, or are some only LinkedIn accounts/team members? | Roles, account list, chat membership |
| Q2  | Can **Marketing edit leads**, or only read and upload?                                                                                                                        | Permissions                          |
| Q3  | Is a **company** a separate record from a **person**? (e.g. Dubai list has one CEO per company; Google-Maps leads are businesses with no person.)                             | Entity design                        |
| Q4  | How are Instagram, Facebook and Google-Maps leads **contacted** (DM, call, WhatsApp, email)? Where were they found (tool, manual)?                                            | Channels, statuses, templates        |
| Q5  | Does the **status list** in 4.4 fit? Should _Meeting pending_ and _Agreed for meeting_ be one status (I merged them)?                                                         | Statuses                             |
| Q6  | Do you want **one status per channel** (my proposal) or one per lead?                                                                                                         | Core data model                      |
| Q7  | Is the **date banner** the day messages were sent?                                                                                                                            | Date meaning                         |
| Q8  | Real **daily and weekly LinkedIn request limits** per account (the files show the limit was hit on two days)?                                                                 | Draft engine caps                    |
| Q9  | Preferred **follow-up delays** (days after message sent, after seen, after reply)?                                                                                            | Rules                                |
| Q10 | Which **database/provider** can you pay for (Vercel Marketplace Postgres, Supabase, Neon…)?                                                                                   | NFR-DEP-2, cost                      |
| Q11 | Is the **chat** only text, or do you need file/image sharing?                                                                                                                 | Storage                              |
| Q12 | Which **time zone** for "today" (Asia/Karachi assumed)?                                                                                                                       | Daily counts, follow-ups             |
| Q13 | Is there a **retention / privacy** policy for cold-outreach data?                                                                                                             | NFR-SEC-9                            |
| Q14 | Language of drafts: English only?                                                                                                                                             | Templates                            |

---

## 12. Sources used in this document

- Vercel Functions limits (body size 4.5 MB, duration, bundle size): vercel.com/docs/functions/limitations ; vercel.com/kb/guide/how-to-bypass-vercel-body-size-limit-serverless-functions ; vercel.com/kb/guide/how-to-upload-and-store-files-with-vercel
- Vercel production checklist (CSP, security headers, Deployment Protection): vercel.com/docs/production-checklist
- Next.js production checklist (env vars, Server Action authorisation): nextjs.org/docs/app/guides/production-checklist
- SRS structure: ISO/IEC/IEEE 29148:2018 (outline summarised from public template and TechTarget/Wikipedia descriptions; the standard itself is paywalled and I did not read it)
- CSV/formula injection: owasp.org/www-community/attacks/CSV_Injection ; OWASP WSTG-INJT-21
- Import-wizard and mapping research: `json-mapping/config/research_sources.json` (36 pages)
