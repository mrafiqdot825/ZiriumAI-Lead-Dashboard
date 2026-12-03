# Setting up the database on Supabase (do this once, as the owner)

The database lives in **your** Supabase account (the one tied to your Gmail). The junior developer does **not** create or migrate anything; they only receive one connection string.

## A. Create the tables (5 minutes)

1. Supabase dashboard → project **Zirium-Marketing-Dashboard** → **SQL Editor** → **New query**.
2. Open `schema/supabase_one_paste.sql` from this folder, select all, copy, paste into the editor, click **Run**.
   - Expected result: *Success. No rows returned.* The script runs as one all-or-nothing block, so a failure changes nothing.
   - Run it **once**, on an empty project. If the project already has tables called `lead`, `company`, `account` etc., stop and ask first.
3. Check: **Table Editor** should list 31 tables (`lead`, `company`, `contact_point`, `activity_log`, …).

## B. Give the app its own login

1. New query, paste this with **your own long random password**, Run. Save the password in your password manager.

```sql
alter role app_rw login password 'PUT-A-LONG-RANDOM-PASSWORD-HERE';
```

2. Click **Connect** (green button, top bar) → **Transaction pooler** → copy the connection string. Change the user part to `app_rw.rvbautayqfstlgryfeab` and put the password in. That is `DATABASE_URL` (see `.env.example`).

## C. Hand over to the developer

- The zip includes `.env.local` with the real Supabase values (owner login for migrations and seeding, publishable key). **Treat the zip like a password**: send it only through a private channel, never commit it, never post it in chat or tickets. The safe template without secrets is `.env.example`.
- After the developer has finished the first setup, change the owner (`postgres`) password in Supabase (Project Settings → Database) and send the new one the same private way.
- The developer does not need a Supabase dashboard login for normal work. If he ever does, invite him under *Organization → Team*; do not share your Gmail password.

## What the hardening part does (03_supabase.sql)

Supabase publishes the `public` schema through its Data API, which the public **anon key** can reach. Left alone, anyone with that key could read lead names, emails and phones. The script removes all access for the `anon` and `authenticated` roles. The app uses only `app_rw`, over a normal database connection.

Never put the `service_role` key or the `anon` key in this app. It does not need them.

## Facts and limits

- Tested: the one-paste file on a local PostgreSQL 16 that has Supabase-style `anon` / `authenticated` / `service_role` roles. It applies cleanly in one transaction, the 44 attack tests pass afterwards, and `anon` gets "permission denied" on `lead`.
- **Not tested on real Supabase**, nor the pooler login `app_rw.<ref>`, nor Vercel → Supabase. Test the connection first (`select 1`), then one write.
- Vercel needs the **pooler** (IPv4). The direct `db.<ref>.supabase.co` address is IPv6-only unless you pay for the IPv4 add-on.
- With the transaction pooler, do not use named prepared statements. The `pg` library's normal queries are fine. `set_config('app.user_id', …, true)` inside a transaction works.
- Free plan: check Supabase's current terms for project pausing on inactivity, database size and backups (no point-in-time recovery on free). For a production tool a paid plan is worth considering.
- Row Level Security is not used; protection is the role permissions above.
