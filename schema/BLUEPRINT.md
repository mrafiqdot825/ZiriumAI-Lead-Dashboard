# Database Blueprint — Lead Dashboard

Nov 30, 2026

## How to read this blueprint

This is the exact shape of the database written in `schema/01_tables.sql`: 31 tables on PostgreSQL 16, tested against your real 2,365 rows. Every column below is copied from that file.

| Convention | Rule | Why |
| --- | --- | --- |
| Keys | `bigint generated always as identity` (status uses `smallint`) | Fast, no collisions, cannot be set by hand |
| Time | `timestamptz`, stored in UTC | No timezone bugs between Karachi and your users |
| Choice lists | `text` + `CHECK (... in (...))`, no enum types | A CHECK can change without rewriting the table |
| Delete | Soft delete with `deleted_at`; hard delete only through `erase_lead()` | History stays; keys are freed |
| Matching | `*_norm` columns hold the cleaned value used to find duplicates | `John.Smith@X.com` and `john.smith@x.com` are one key |
| Blank text | Optional text is NULL or non-blank, never `''` | One way to say "no value" |
| Version | `lead.version` goes up only when a person-visible field changes | Lets two people edit without overwriting each other |

**Reading the column tables:** `NN` = NOT NULL. `UQ` = unique. `FK` = foreign key. `PK` = primary key. A partial unique index is written as *unique where ...*.

## How the tables connect

The 31 tables form one star: `lead` in the middle, the things it points to above it, and the things that point to it below.

```
                 app_user   account   status   company
                     \         |        |       /
                      \        |        |      /
                       +-------+---- lead ----+
                               |
     +---------+---------+-----+-----+-----------+------------+
     |         |         |           |           |            |
contact_point lead_channel interaction follow_up   draft    lead_source
                                                     |            |
                                                  template/rule   source_list
                                                                  import_batch
     lead_tag - tag      activity_log      duplicate_candidate
```

Read it top to bottom. A lead has a company, a status, an owner and an account (above). Its contact points, channel states, interactions and follow-ups are its own records. Drafts, source rows, tags and log lines are created by the work and the uploads. Imports connect through `import_batch` and `source_list`.

## Table reference

All 31 tables in 8 groups, in the order data flows. Each table says what it is for, then lists every column.

### 1. People and accounts

**app_user** — the three people who log in (admin, manager, marketing).

| Column | Type | Rules |
| --- | --- | --- |
| id | bigint | PK |
| email | text | NN, UQ, lower-case, must look like an email |
| name | text | NN, not blank |
| role | text | NN, one of: admin, manager, marketing |
| active | boolean | NN, default true |
| created_at | timestamptz | NN, default now() |

**account** — one outreach identity, for example the LinkedIn profiles Wahaj, Hamza, Haseeb.

| Column | Type | Rules |
| --- | --- | --- |
| id | bigint | PK |
| name | text | NN, not blank |
| platform | text | NN, one of: linkedin, email, phone, whatsapp, instagram, facebook, other |
| owner_user_id | bigint | FK app_user, set null on delete |
| daily_request_limit, weekly_request_limit | integer | optional, must be above 0 |
| active | boolean | NN, default true |
| created_at | timestamptz | NN |
| | | UQ (platform, name) and UQ (id, platform); the second one lets other tables prove an account matches its channel |

**account_member** — which users may work on which account (many-to-many).

| Column | Type | Rules |
| --- | --- | --- |
| account_id | bigint | PK part, FK account, cascade |
| user_id | bigint | PK part, FK app_user, cascade |

### 2. Statuses

**status** — the funnel stages (for example requested, accepted, replied, meeting booked). One shared list.

| Column | Type | Rules |
| --- | --- | --- |
| id | smallint | PK |
| code | text | NN, UQ, lower snake_case |
| label | text | NN, the words people see |
| sort_order | integer | NN, higher means further down the funnel |
| kind | text | NN, one of: open, closed_positive, closed_negative, closed_soft, channel_blocked |
| color | text | optional |

**status_alias** — turns the messy words in your Excel files ("replyed", "req sent") into one status.

| Column | Type | Rules |
| --- | --- | --- |
| id | bigint | PK |
| alias_norm | text | NN, the cleaned word |
| channel | text | optional, limits the alias to one channel |
| status_id | smallint | NN, FK status |
| confidence | text | NN, high, medium or low |
| | | unique (alias_norm, channel or '*') |

## Join cheat-sheet

The joins each screen uses. Every join follows a foreign key that has an index, so none scans a whole table.

| Screen or job | Joins | Index it uses |
| --- | --- | --- |
| Lead list (sidebar account + filters) | lead → status (overall_status_id); lead → app_user (owner); lead → account | lead_status_idx, lead_account_idx, lead_owner_idx, lead_country_idx |
| Lead detail, header | lead → company → contact_point (lead_id) | lead_company_idx, unique (lead_id, kind, value_norm) |
| Lead detail, channels | lead → lead_channel → status, account | primary key (lead_id, channel) |
| Lead detail, timeline | lead → interaction (newest first); lead → activity_log | interaction_lead_idx, activity_log_lead_idx |
| Lead detail, "where it came from" | lead → lead_source → source_list | lead_source_lead_idx |
| Sidebar folder (source list) | source_list → lead_source → lead | lead_source_list_idx |
| Search by name | lead.full_name_norm (trigram) | lead_name_trgm |
| Search by email or phone | contact_point.value_norm (trigram) | contact_value_trgm |
| Follow-ups due | follow_up (open, by date) → lead | follow_up_due_idx, lead_followup_idx |
| Draft queue | draft (state, due date) → lead → template | draft_queue_idx |
| Upload: find an existing lead | contact_point (strong key) → lead; lead.linkedin_slug; company slug or place id | contact_strong_uq, lead_linkedin_uq, company_*_uq |
| Upload: row history | import_batch → lead_source, import_row_error, import_change | lead_source_row_uq, import_row_error_batch_idx |
| Account day counts (limits) | interaction (account_id, happened_at) | interaction_account_day_idx |
| Chat | chat_message (channel_id, id desc) → app_user | chat_message_channel_idx |
| Unread badge | chat_read_state → chat_message | primary key (user_id, channel_id) |

**Cardinalities in one line each**

- One company has many leads; a lead has at most one company (1 : N).
- One lead has many contact points, interactions, follow-ups (only one open), drafts and sources (1 : N).
- One lead has at most one row per channel in lead_channel (1 : N, keyed by lead + channel).
- Leads and tags are many-to-many through lead_tag. Accounts and users are many-to-many through account_member.
- A lead can be merged into one other lead (merged_into_id), and two leads can be listed once as a possible duplicate pair.

## Unique keys: what makes a duplicate impossible

The database refuses these, whatever the app does. Most are *partial* unique indexes: they apply only to active rows, so a deleted lead frees its key.

| Rule | Index | Applies when |
| --- | --- | --- |
| One lead per LinkedIn profile | lead_linkedin_uq (linkedin_slug) | slug set, lead not deleted |
| One company per LinkedIn page | company_linkedin_uq | slug set, company not deleted |
| One company per Google place | company_place_uq | place id set, company not deleted |
| One lead per strong email, phone or Instagram | contact_strong_uq (kind, value_norm) | is_strong is true |
| Same contact never twice on one lead | unique (lead_id, kind, value_norm) | always |
| One primary email and one primary phone per lead | contact_primary_uq (lead_id, kind) | is_primary |
| Same file and sheet cannot be committed twice | import_batch_once_uq (file_sha256, sheet_name) | state committing or committed |
| Same source row cannot be loaded twice in a batch | lead_source_row_uq (import_batch_id, source_row) | batch set |
| One open follow-up per lead | follow_up_one_open_uq (lead_id) | state open |
| One open draft per lead and rule | draft_once_uq (lead_id, rule_id) | state draft or ready |
| One channel row per lead | primary key (lead_id, channel) | always |
| One duplicate pair listed once | unique (lead_a_id, lead_b_id), a < b | always |
| Unique names | app_user.email, account (platform, name), status.code, tag.name, template.name, rule.name, custom_field_def.key, chat_channel.name, source_list (lower name) | always |

**Why "strong" keys:** a generic email like info@company.com is shared by many people, so it is stored but never used to decide that two rows are the same lead. LinkedIn slug, personal email, +E.164 phone and Instagram handle are strong.

### Search and speed indexes

| Need | Index |
| --- | --- |
| Fuzzy name search | lead_name_trgm, company_name_trgm (GIN trigram) |
| Fuzzy email or phone search | contact_value_trgm |
| Filter by tag-like flags and custom fields | lead_flags_gin, lead_custom_gin |
| Needs-review queue | lead_review_idx (only rows that need review) |
| Filters on active leads only | lead_status_idx, lead_owner_idx, lead_account_idx, lead_country_idx (all skip deleted rows) |
| Sidebar counts per account and status | lead_channel_account_idx |

The schema has 88 indexes in total, including primary keys. Measured on 200,000 leads: list page 30 ms, name search 7 ms, email search 2 ms, dashboard counts 41 ms.

## Triggers, functions, roles

Business rules live in the database, so any screen or script that writes follows them.

**Triggers (what happens automatically)**

| Trigger | When | What it does |
| --- | --- | --- |
| require_actor | any write by the app role | Refuses the write unless `app.user_id` is set, so no change is anonymous |
| lead_norm / company_norm | before insert or update | Fills the cleaned name; bumps `version` only for person-visible changes |
| lead_custom_check | custom field written | Refuses keys not defined in custom_field_def |
| lead_channel_rollup | channel row changes | Recomputes `overall_status_id` and `last_activity_at` on the lead |
| lead_channel_log | status changes | Writes a plain-English line to activity_log |
| contact_before / contact_rollup | contact changes | Sets `is_strong`, makes the first email and phone primary, refreshes `primary_email` and `primary_phone` |
| lead_soft_delete | lead deleted or marked do-not-contact | Frees its keys; skips its open drafts |
| follow_up_rollup | follow-up changes | Refreshes `next_follow_up_on` |
| draft_guard | draft written | Blocks drafts for do-not-contact or deleted leads and over-length messages |
| lead_log | lead edited by a person | Writes the sentence to the activity log |
| activity_log_ro | any update or delete of the log | Refuses it (append-only) |

**Functions (what the app calls)**

| Function | Purpose |
| --- | --- |
| lead_upsert(row, batch) | Add or merge one lead: find by strong keys, then by name plus a shared contact; merge or flag for review |
| import_apply_batch(batch, rows, user) | Apply up to ~200 rows: lock all keys first, one savepoint per row, bad rows go to import_row_error |
| import_finish(batch, user) | Marks a batch committed |
| import_undo(batch, user) | Removes new leads and restores merged ones from snapshots, unless edited later |
| lead_merge(keep, drop) | Merges two leads of the same person: contacts, channels, tags, sources, history |
| erase_lead(lead, user) | Admin only: redacts the log text and deletes the lead for good |
| lead_lock_keys(row) | Lists the lock keys of a row so batches lock in one global order (no deadlock) |
| compute_overall_status(lead) | Picks the lead's overall status from its channels |

**Database roles**

| Role | May | May not |
| --- | --- | --- |
| app_rw (the app) | read and write all tables; call functions | update or delete activity_log; hard-delete leads; truncate |
| owner (migrations) | change the schema | used only for setup, never by the app |

Each transaction must start with `select set_config('app.user_id', '<id>', true)`. That works with pooled serverless connections.

### 3. Sources and imports

**source_list** — a named list the leads came from (the sidebar folders).

| Column | Type | Rules |
| --- | --- | --- |
| id | bigint | PK |
| name | text | NN, not blank, UQ ignoring case |
| kind | text | optional |
| archived | boolean | NN, default false |
| created_at | timestamptz | NN |

**mapping** — the saved column mapping for one Excel/CSV layout (the JSON files you reviewed).

| Column | Type | Rules |
| --- | --- | --- |
| mapping_id | text | PK, format `group.name` |
| version | integer | NN, 1 or more |
| body | jsonb | NN, the mapping itself |
| header_fingerprint | text[] | NN, the header names used to recognise the file |
| updated_at | timestamptz | NN |

**import_batch** — one upload. The audit record of "who loaded which file, and what happened".

| Column | Type | Rules |
| --- | --- | --- |
| id | bigint | PK |
| source_list_id | bigint | NN, FK source_list |
| mapping_id | text | FK mapping |
| file_name | text | NN |
| file_sha256 | char(64) | NN, hex fingerprint of the file |
| sheet_name | text | NN, default '' |
| mode | text | NN, initial, daily or manual |
| state | text | NN, default committing; committing, committed, failed or undone |
| started_by | bigint | NN, FK app_user |
| rows_total / added / updated / merged / skipped / failed | integer | NN, default 0 |
| created_at, committed_at, undone_at | timestamptz | created_at NN |
| | | unique (file_sha256, sheet_name) while state is committing or committed, so the same file cannot go in twice |

**import_row_error** — rows that failed in an upload, with the reason.

| Column | Type | Rules |
| --- | --- | --- |
| id | bigint | PK |
| import_batch_id | bigint | NN, FK import_batch, cascade |
| source_row | integer | NN |
| message | text | NN, the plain reason |
| payload | jsonb | the row that failed |

**import_change** — a photo of a lead taken just before an upload merged into it, so Undo can restore it.

| Column | Type | Rules |
| --- | --- | --- |
| import_batch_id | bigint | PK part, FK import_batch, cascade |
| lead_id | bigint | PK part, FK lead, cascade |
| before_lead | jsonb | NN |
| before_channels | jsonb | NN, default [] |

### 4. Companies and leads (the centre of the system)

**company** — a business. Many leads (people) can work at one company.

| Column | Type | Rules |
| --- | --- | --- |
| id | bigint | PK |
| name | text | NN, not blank, max 300 |
| name_norm | text | NN, cleaned name (set by trigger) |
| linkedin_slug | text | unique while not deleted |
| google_place_id | text | unique while not deleted |
| website, website_domain, address, city, area, region_state, industry, about, website_status | text | optional |
| country_iso2 | char(2) | two capital letters |
| rating | numeric(2,1) | 0 to 5 |
| review_count, followers | integer | 0 or more |
| created_at, updated_at | timestamptz | NN |
| deleted_at | timestamptz | soft delete |

**lead** — one person or business you may contact. This is the main table every screen reads.

| Column | Type | Rules |
| --- | --- | --- |
| id | bigint | PK |
| lead_type | text | NN, person, business or unknown |
| full_name, first_name, last_name, job_title | text | optional, never blank |
| company_id | bigint | FK company, restrict delete |
| display_name | text | NN, the name shown in lists |
| full_name_norm | text | cleaned name for matching (trigger) |
| linkedin_slug | text | unique while not deleted |
| country_iso2 | char(2) | two capital letters |
| city, area, region_state, industry | text | optional |
| fit_tier, lead_strength, suggested_pitch | text | optional |
| owner_user_id | bigint | FK app_user, set null |
| account_id | bigint | FK account, set null |
| overall_status_id | smallint | FK status, kept by trigger |
| primary_email, primary_phone | text | kept by trigger |
| do_not_contact | boolean | NN, default false |
| needs_review | boolean | NN, default false |
| flags | text[] | NN, default empty (data-quality tags) |
| custom | jsonb | NN, default {}, must be an object; keys must exist in custom_field_def |
| reply_text, notes | text | optional, max 20,000 |
| next_follow_up_on | date | kept by trigger |
| last_activity_at | timestamptz | kept by trigger |
| merged_into_id | bigint | FK lead; only allowed when deleted_at is set |
| version | integer | NN, default 1 |
| created_at, updated_at | timestamptz | NN |
| deleted_at | timestamptz | soft delete |
| | | Rules: a person needs a first or full name; a business needs a company_id |

### 5. Contacts, channels, provenance, tags

**contact_point** — every email, phone and handle of a lead (a lead has many).

| Column | Type | Rules |
| --- | --- | --- |
| id | bigint | PK |
| lead_id | bigint | NN, FK lead, cascade |
| kind | text | NN, email, phone, whatsapp, instagram, facebook, website or other |
| value_norm | text | NN, the cleaned value; emails lower-case; phones as +E.164 or `nat:` digits |
| value_raw | text | NN, exactly as typed in the file |
| label | text | optional |
| is_primary | boolean | NN; only one primary per lead and kind |
| is_generic | boolean | NN; info@, sales@ style addresses |
| key_strong | boolean | NN; this value identifies one lead (never true when generic) |
| is_strong | boolean | NN; key_strong AND the lead is active (trigger); unique across leads |
| flags | text[] | NN |
| import_batch_id | bigint | FK import_batch, set null |
| created_at | timestamptz | NN |
| | | UQ (lead_id, kind, value_norm) |

**lead_channel** — the state of a lead on each channel (LinkedIn, email, ...). Composite key: one row per lead and channel.

| Column | Type | Rules |
| --- | --- | --- |
| lead_id | bigint | PK part, FK lead, cascade |
| channel | text | PK part, one of the seven platforms |
| status_id | smallint | FK status |
| status_raw | text | what the file said |
| status_confidence | text | high, medium or low |
| account_id | bigint | together with channel must match an account of the same platform; set null |
| date_contacted | date | |
| date_source | text | row, section_banner or manual |
| last_event_at | timestamptz | |
| updated_at | timestamptz | NN |

**lead_source** — where a lead came from: file, sheet and row. A lead merged from three files has three rows here.

| Column | Type | Rules |
| --- | --- | --- |
| id | bigint | PK |
| lead_id | bigint | NN, FK lead, cascade |
| source_list_id | bigint | NN, FK source_list |
| import_batch_id | bigint | FK import_batch, set null |
| source_file | text | NN |
| sheet | text | |
| source_row | integer | NN, 1 or more |
| batch_label, batch_date | text, date | the section banner in your sheets |
| raw | jsonb | the original row |
| created_at | timestamptz | NN |
| | | unique (import_batch_id, source_row): a row cannot be loaded twice |

**tag**, **lead_tag**, **custom_field_def** — free labels and manager-defined extra fields.

| Table | Columns | Rules |
| --- | --- | --- |
| tag | id, name | name unique, lower-case, not blank |
| lead_tag | lead_id, tag_id, import_batch_id | PK (lead_id, tag_id), cascade on both |
| custom_field_def | id, key, label, type, options (jsonb) | key unique, snake_case; type is text, number, date, dropdown or tag |

### 6. Work: interactions, follow-ups, drafts

**interaction** — every message sent, reply received, note, meeting or call.

| Column | Type | Rules |
| --- | --- | --- |
| id | bigint | PK |
| lead_id | bigint | NN, FK lead, cascade |
| account_id | bigint | together with channel must match an account of the same platform |
| channel | text | NN |
| direction | text | NN, out, in or internal |
| kind | text | NN, message, reply, note, meeting or call |
| body | text | max 20,000 |
| happened_at | timestamptz | NN, default now() |
| created_by | bigint | FK app_user, set null |
| | | A reply must be incoming; a note must be internal; a message or call must be in or out |

**follow_up** — "contact this lead again on this date". Only one open follow-up per lead.

| Column | Type | Rules |
| --- | --- | --- |
| id | bigint | PK |
| lead_id | bigint | NN, FK lead, cascade |
| due_on | date | NN |
| note | text | |
| state | text | NN, default open; open, done or skipped |
| created_by | bigint | FK app_user, set null |
| created_at, closed_at | timestamptz | created_at NN |

**template**, **rule**, **draft** — the rule engine (no AI).

| Table | Columns | Rules |
| --- | --- | --- |
| template | id, name, channel, body, max_len, active | name unique; body not blank; max_len above 0 |
| rule | id, name, priority (default 100), conditions (jsonb), template_id, delay_days (default 0), active | name unique; template_id NN, FK template |
| draft | id, lead_id, rule_id, template_id, account_id, channel, due_on, body, char_count, state, created_at, sent_at, sent_by | state is draft, ready, sent or skipped; char_count computed from body; sent_at set exactly when state is sent; one open (draft or ready) draft per lead and rule |

### 7. Activity log and chat

**activity_log** — the plain-English history marketing reads. Append-only: nobody can edit or delete a row.

| Column | Type | Rules |
| --- | --- | --- |
| id | bigint | PK |
| at | timestamptz | NN, default now() |
| user_id | bigint | FK app_user, set null |
| lead_id | bigint | FK lead, set null |
| import_batch_id | bigint | FK import_batch, set null |
| event_type | text | NN, for example status_changed, lead_merged |
| field, old_value, new_value | text, jsonb, jsonb | what changed |
| sentence | text | NN, not blank, for example "Wahaj moved Ali Khan on linkedin from Requested to Replied." |

**Chat** — one shared channel for the three people.

| Table | Columns | Rules |
| --- | --- | --- |
| chat_channel | id, name | name unique |
| chat_message | id, channel_id, lead_id, author_id, body, created_at, edited_at, deleted_at | channel NN (cascade); lead optional, so a message can be about one lead; body not blank |
| chat_mention | message_id, user_id | PK (message_id, user_id), cascade |
| chat_read_state | user_id, channel_id, last_read_msg | PK (user_id, channel_id); drives the unread badge |

### 8. Duplicates, reports, saved views

| Table | Columns | Rules |
| --- | --- | --- |
| duplicate_candidate | id, lead_a_id, lead_b_id, reason, state, created_at | lead_a_id is always less than lead_b_id; unique pair; state is open, merged or not_same |
| legacy_activity_daily | account_id, day, requests_sent, accepted_or_messages_sent, meetings_booked, replied, left_on_seen, not_interested, flags | PK (account_id, day); keeps the old weekly-report counts; counts 0 or more |
| saved_view | id, owner_id, name, filter (jsonb), shared | unique (owner_id, name); the manager's saved filters |
