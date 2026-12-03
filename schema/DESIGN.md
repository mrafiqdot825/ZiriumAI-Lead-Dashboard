# Database design (PostgreSQL 16) — PostgreSQL schema

Files: `01_tables.sql` (31 tables, 88 indexes), `02_logic.sql` (22 triggers, functions, roles), `tests/load_real_data.py`, `tests/attacks.py`.

**Status:** tested on a local PostgreSQL 16 with your real files loaded (2,365 source rows). 44 of 44 attacks pass, twice in a row.
**Not tested:** a managed provider (Neon, Supabase, Vercel Postgres). Which one you use is open question Q10.

## 1. How the data is used (this decides the design)

| Pattern | Volume | Design answer |
|---|---|---|
| Lead list with filters (status, country, account, owner) | Heavy read, every page view | Denormalised columns on `lead` + partial indexes |
| Search by name / email fragment | Heavy read | `pg_trgm` GIN indexes |
| Daily upload of a few hundred rows | Burst write | 200-row batches, one transaction each, upsert on keys |
| One-time bulk upload | One big write | Same batch path, so the same rules |
| Activity log and lead timeline | Append-only write, read by lead | Index `(lead_id, at desc)` |
| Dashboard counts | Read, repeated | Counts from indexed status columns, 41 ms at 200k leads |

Measured at 200k leads: list page 30 ms, name search 7 ms, email search 2 ms, dashboard counts 41 ms, 200-row batch 0.4 to 1.0 s.

## 2. Normalisation and where I denormalised on purpose

Normalised (one fact, one place): company, account, status, source list, tag, template, rule, contact points (many per lead), per-channel state (`lead_channel`), interactions, follow-ups, drafts.

Denormalised on `lead` to make the list fast, each kept correct by a trigger, never by app code:
`overall_status_id`, `primary_email`, `primary_phone`, `next_follow_up_on`, `last_activity_at`.
Trade-off: each write to a child table also updates one `lead` row. At your volume this is cheap, and the attacks confirm there is no stale value (`stale primary_email = 0`).

## 3. Rules the database enforces itself

- **No duplicates:** partial unique indexes on LinkedIn slug, company slug, Google place id, strong email / phone / Instagram (only while the lead is active), one open follow-up per lead, one open draft per lead and rule, one committed import per file hash and sheet.
- **NOT NULL / CHECK:** blank text is rejected (`btrim(x) <> ''`), lengths are capped, a person needs a name, a business needs a company, `merged_into_id` only on a deleted lead.
- **Foreign keys:** `RESTRICT` where history matters. A channel account must be of the same platform as the channel (composite key), so a mailbox cannot send LinkedIn requests.
- **Interaction rules:** a reply must be incoming, a note must be internal.
- **Soft delete:** deleted leads free their keys. Hard delete only through `erase_lead()` (admin).
- **Audit:** `activity_log` is append-only. The app role cannot update or delete it. Every write by the app role must carry `app.user_id`, otherwise it is refused.

## 4. Upsert, locking, transactions

`lead_upsert(payload, batch)` does one row:
1. A replay of the same source row does nothing.
2. Validates identity, status codes and account names. **Unknown values raise an error; they are never stored as NULL.**
3. Takes advisory locks on every key.
4. Tier 1 match: strong keys. Tier 2: same normalised name plus any shared contact or company.
5. Same person → merge (highest funnel status wins, earliest contact date wins, newest non-empty value wins). Bridging two existing leads → `lead_merge`. Shared key but a different name → new lead flagged for review plus a `duplicate_candidate`.

`import_apply_batch` locks **all keys of the whole batch first, in one global order**, then runs each row inside its own savepoint. A bad row goes to `import_row_error`; the other rows commit.
`import_undo` restores merged leads from `import_change` snapshots, unless the lead was edited by a person after the import.

Concurrency: the settings `app.user_id`, `app.import_batch_id`, `app.bulk` are set per transaction, so they work with pooled / serverless connections.

## 5. Attack log (what broke v1, what fixed it)

v1 passed 11 of 36 attacks. The real defects, grouped:

| Weakness in v1 | v2 fix |
|---|---|
| Unknown status code or account name silently stored as NULL | Upsert raises an error; the row lands in `import_row_error` |
| Undo did not restore fields that a merge had changed | `import_change` snapshots, restore unless edited later |
| Opposite-order uploads could deadlock (found again in v2 round 1) | Pre-lock all keys of a batch in sorted order |
| Wrong-platform account on a channel; outgoing "reply" | Composite FK; interaction CHECKs |
| No way to erase a person but keep the log | `erase_lead()` redacts the log text, then deletes |
| Writes without a user produced anonymous log lines | `trg_require_actor` |
| Daily rule runs could create a new draft per day | Unique open draft per lead and rule, no date in the key |
| Soft-deleted lead still blocked its email | `key_strong` (intended) vs `is_strong` (effective, trigger) |
| Version number bumped by trigger roll-ups | `version` moves only on person-visible changes |
| Person-only-first-name rejected by CHECK | CHECK relaxed to first or full name |
| Same person split across two leads | Tiered matching and `lead_merge` |

Round 2 (G01–G08) tried bridging merges, key re-use after delete, 8 simultaneous upserts of one email, a bad row inside a batch, double undo, do-not-contact drafts, wrong-platform accounts and merging contacts. All pass.

Test-script bugs I also fixed (not schema defects): A05 placeholder handling, B05 and C03 expected an error, D01 inserted a generated column, E02 counted test rows.

## 6. Real-data result and what I could not verify

- Loaded 2,365 rows in about 4.5 s → **2,066 active leads**, 8 merged away, 3 flagged for review, 1 failed row.
- The failed row has no name, company, link, email or phone (a blank template row). That is correct.
- **Unreconciled difference:** the Python preview counts 2,088 unique leads; the database ends at 2,066 (22 fewer). The database matches more aggressively (tier 2). I did not review those 22 merges one by one, so I cannot say which count is right. Review them before trusting either number.
- **"Wajeeha"** appears as the LinkedIn account on 3 rows of the Hamza sheet. I seeded it as a fourth account; I do not know if it is a real person or a typo. Please confirm.

## 7. Vercel and pooling notes

- Use the provider's **pooled (transaction-mode)** connection string. Prepared statements and session-level `SET` do not survive it, which is why the settings are per-transaction.
- Keep each upload batch at 200 rows so a function call stays far below the time limit. Parse the file in the browser.
- Run `01_tables.sql` then `02_logic.sql` as the owner role. The app connects as `app_rw`.
- Production code must be TypeScript. The Python files are a reference only.

## 8. Assumptions that still need your answer

Company as its own table, a separate status per channel, and three roles (admin, manager, marketing). These are my design choices from the SRS, not confirmed by you.
