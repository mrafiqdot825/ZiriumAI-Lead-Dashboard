# How the System Works — High-Level Design (Lead Dashboard)

Nov 30, 2026

## 🎯 What the system is

A lead register that replaces the manager's Excel files. All leads from all LinkedIn accounts and all source lists live in one place; the manager uploads new files, reviews them, copies ready-made message drafts, sends them himself, and the system records everything in plain English.

**Who uses it**

| Icon | Person | What they do |
| --- | --- | --- |
| 👔 | Manager | Uploads files, works the leads, copies drafts and sends them by hand |
| 📣 | Marketing | Reads the activity log to see what happened, without Excel |
| 🛠️ | Admin | Manages users, accounts, rules, templates; can erase a lead for privacy |

These three roles are my design from the requirements. They are not confirmed by you yet.

**The golden rules**

| | Rule | What it means in practice |
| --- | --- | --- |
| 🚫 | The system never sends a message | It prepares a draft; the manager copies it and sends it from LinkedIn, email or phone |
| 🧠 | No AI | Drafts come from fixed rules and templates, so the same lead always gets the same draft |
| 🧾 | One big register | One-time bulk upload first, then daily uploads add to the same register |
| 🔁 | No duplicates | The same person uploaded twice becomes one lead, enforced by the database |
| 📖 | Everything is logged | Every change becomes a sentence marketing can read |
| 💬 | One shared chat | One channel for the three people |
| ☁️ | Vercel only | Next.js on Vercel plus one managed PostgreSQL database |

## 🧩 The big picture

Three parts do the work. The browser reads files and shows screens, Vercel runs the app, and PostgreSQL holds the one register and enforces the rules.

```
 BROWSER                      VERCEL (Next.js)                 POSTGRESQL
 ───────                      ────────────────                 ──────────
 reads .xlsx / .csv   ──►     route handlers (API)     ──►     one register + rules
 shows preview                 small batches of ~200 rows       locks, dedupe, undo
 copies drafts        ◄──     drafts, lists, chat      ◄──     writes the activity log
        │
        └── the ONLY step outside the system: the manager sends the message by hand
```

Data flows left to right: a file is read in the browser, sent as small batches through Vercel, and saved by the database, which also writes the log. Drafts flow the other way, from the rules to the screen. The only step outside the system is the final send.

## 🧭 Screens and sidebar

The sidebar is the map. The left side lists the LinkedIn accounts (Wahaj, Hamza, Haseeb, and so on) and the source-list folders; the rest are the working pages. Page names below follow the data design; check them against the SRS page list.

| Icon | Page | What it shows | Data behind it |
| --- | --- | --- | --- |
| 👤 | Account (one per LinkedIn account) | Leads of that account, counts by status, today's activity against its daily limit | account, lead_channel, interaction |
| 📁 | Source list (one per folder) | Leads that came from that list and how they are doing | source_list, lead_source |
| 🗂️ | Register (all leads) | One big table with filters: status, country, account, owner, flags, tags, custom fields; saved views | lead, lead_channel, saved_view |
| 🔍 | Lead detail | Contacts, status per channel, where it came from, timeline, notes, follow-up | lead and its child tables |
| 📤 | Upload | Two stages: preview and check the column names, then commit | mapping, import_batch |
| ✍️ | Draft queue | Ready messages to copy, by day and channel | draft, template, rule |
| ⏰ | Follow-ups | Leads due for another touch, this week first | follow_up |
| ⚠️ | Needs review | Possible duplicates and rows flagged by the upload | duplicate_candidate, lead.needs_review |
| 📜 | Activity log | The plain-English history; filter by person, lead, day, upload | activity_log |
| 💬 | Chat | One shared channel for the three people, mentions, unread badge, optional link to a lead | chat_* tables |
| ⚙️ | Settings | Users, accounts and limits, statuses, templates, rules, custom fields | app_user, account, status, template, rule, custom_field_def |

**What every lead row can show at a glance:** name, company, country, overall status, which channels were tried, owner, account, next follow-up date, and warning flags such as "no name" or "generic email".

## 📅 A day in the manager's life

1. 📤 **Upload** the day's lead file. The system shows a preview first.
2. ✅ **Check** the preview: column names, how many new leads, how many already known, rows with problems.
3. 💾 **Commit.** New leads are added; known leads are updated, never duplicated.
4. ⚠️ **Review** the few leads that need a decision (possible duplicates, missing names).
5. ✍️ **Open the draft queue.** Each lead due today has a ready message made by the rules.
6. 📋 **Copy** the draft, paste it into LinkedIn, email or WhatsApp, and **send it by hand**.
7. 🔖 **Mark it sent.** The status moves, the follow-up date is set, and a sentence is added to the log.
8. 💬 **Reply arrives?** Paste the reply on the lead; the status becomes Replied and the next draft changes.
9. 📜 **Marketing reads the log** at any time and sees exactly what happened, in plain words.

Example log lines the system writes by itself:

- "Wahaj moved Ali Khan on linkedin from Requested to Replied."
- "Manager imported 200 rows: 150 new, 40 merged, 5 need review, 5 failed."
- "Manager merged the duplicate Ali K. into Ali Khan."

## 📥 Upload and duplicate handling, step by step

**Stage 1: preview (nothing is saved)**

1. 📄 The manager drops an Excel or CSV file. The browser reads it; the file never has to go through the server.
2. 🗺️ The system recognises the layout from the saved **mapping** (column names such as "Full Name", "Profile URL", "Status") or lets the manager fix the column names.
3. 👀 A preview shows: rows found, new leads, known leads, rows with problems, and a sample of cleaned values.

**Stage 2: commit (saved in small batches)**

1. 📦 The rows go to the server in batches of about 200. Each batch is one all-or-nothing transaction.
2. 🔒 The database locks the keys of the whole batch first, so two people uploading at once cannot clash.
3. 🔎 For every row it looks for an existing lead.
4. 🧹 A bad row is set aside with a plain reason. The other rows still go in.
5. 🧾 The batch is recorded with its totals, and the log gets one summary sentence.
6. ↩️ **Undo** is available: new leads are removed and merged leads are restored, unless someone edited them afterwards.

**How a row is matched to a lead**

| Step | Test | Result |
| --- | --- | --- |
| 1 | Same LinkedIn profile, or same personal email, phone or Instagram, or same company page or Google place | Same lead: **merge** |
| 2 | Same cleaned name and any shared contact or company | Same lead: **merge** |
| 3 | Two existing leads are both matched by one row and have compatible names | They are **merged into one** |
| 4 | Shared key but a different name | New lead marked **needs review**, with a possible-duplicate entry |
| 5 | No match | **New lead** |

**What a merge does:** furthest funnel status wins, earliest contact date wins, the newest non-empty value fills gaps, notes are combined, and all contacts, channels, tags and sources are kept.

**Generic emails** such as info@ or sales@ are saved but never used to decide two rows are the same, because many people share them.

**Template or blank rows** (no name, company, link, email or phone) are rejected with a message instead of becoming empty leads. In your files this caught 21 placeholder rows that would have inflated the "messages sent" counts.

## ✍️ Drafts, follow-ups, log and chat

### 🧩 The rule engine (no AI)

1. A **rule** has conditions (for example: channel LinkedIn, status Accepted, 3 days passed) and points to a **template**.
2. The engine runs for each lead and checks the rules from the highest priority down.
3. The first rule that fits fills the template with the lead's fields (first name, company, country) and creates one **draft**.
4. The draft appears in the queue. The manager reads it, edits it if he wants, copies it and sends it himself.

Safety checks built into the database:

| | Check | Effect |
| --- | --- | --- |
| 🚫 | Lead is marked do-not-contact or deleted | No draft can be created |
| 🔁 | Engine runs again tomorrow | Never a second open draft for the same lead and rule |
| 📏 | Message longer than the channel limit | Cannot be marked ready |
| 🔗 | Template channel differs from the draft channel | Refused |

### ⏰ Follow-ups

Each lead has at most one open follow-up date. The lead list shows the next one, and the Follow-ups page lists those due this week. Closing one (done or skipped) lets the next be set.

### 📜 Activity log

Written by the database itself, so no screen can forget it. It cannot be edited or deleted. Each line says who, what and when in plain words. Marketing filters it by person, lead or upload. Bulk uploads write one summary line instead of thousands.

### 💬 Chat

One channel shared by the three users. A message may be attached to a lead, can mention a user, and each user has an unread marker.

## 🛡️ Roles, safety, Vercel, open questions

### 🔐 Roles (my design, to confirm)

| Role | Can | Cannot |
| --- | --- | --- |
| Manager | Upload, edit leads, work drafts, chat | Erase a lead permanently |
| Marketing | Read the register and log, chat | Upload or edit leads |
| Admin | Everything, plus users, accounts, rules, templates, erase | — |

The exact permissions of Marketing are not decided yet; the SRS lists this as an open question.

### ☁️ How it runs on Vercel

| Part | Choice | Reason |
| --- | --- | --- |
| App | Next.js on Vercel | Your only allowed deployment |
| Database | One managed PostgreSQL, pooled connection | Vercel functions are short-lived; the pool avoids too many connections. The provider is not chosen yet |
| File reading | In the browser | Vercel limits request size to 4.5 MB and function time |
| Upload | Batches of about 200 rows | Each batch stays far below the time limit |
| Chat updates | Refresh every few seconds | Vercel WebSockets are only in public beta (since June 2026), so the first version polls |
| Setup | Run two SQL files once | `schema/01_tables.sql` then `schema/02_logic.sql` |

### 🧪 How well it was tested

- 2,365 rows from your files loaded in about 4.5 seconds into 2,066 active leads.
- 44 break-it tests pass (duplicates, simultaneous uploads, undo, erase, bad rows, wrong accounts).
- At 200,000 leads: list page 30 ms, search 2 to 7 ms, counts 41 ms.
- Not tested: a real managed provider, and the Next.js screens (not built yet).
- The Node.js engine (`engine/`) gives exactly the same output as the Python reference on all 2,365 rows (see `engine/README.md`).

### ❓ Still open

- 🔢 The Python preview says 2,088 unique leads; the database ends at 2,066. I did not review the 22 extra merges, so I cannot say which is right.
- 👤 "Wajeeha" appears as an account on 3 rows of Hamza's sheet. Real person or typo?
- 🧩 Company as its own table, a status per channel, and three roles are my choices, not yours.
- 📡 Which managed PostgreSQL provider and plan.
- 📋 The 14 open questions in the SRS are still unanswered.
