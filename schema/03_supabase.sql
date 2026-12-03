-- 03: Supabase hardening. Run AFTER 01_tables.sql and 02_logic.sql (the one-paste file already includes it).
--
-- Why: Supabase publishes everything in the "public" schema through its Data API (PostgREST) and gives the
-- public "anon" key and every signed-in user ("authenticated") access to it by default. Lead data (names, emails,
-- phones) must NOT be reachable that way. This app talks to the database directly as the app_rw role, never
-- through the Data API, so we take the Data API roles away from every table, sequence and function.

-- 1. Data API roles get nothing in public (today's objects ...)
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

-- 2. ... and tomorrow's objects (Supabase grants these by default to anything the postgres role creates)
alter default privileges for role postgres in schema public revoke all on tables    from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;

-- 3. The app role keeps what it needs (revoking from PUBLIC above removed the implicit execute right)
grant usage on schema public to app_rw;
grant execute on all functions in schema public to app_rw;

-- 4. pg_trgm lives in "public" or "extensions" depending on the project; make both visible to the app role
alter role app_rw set search_path = public, extensions;

-- 5. The login password is NOT in this file (it would end up in git or in a zip). Run this once, yourself,
--    in the SQL Editor with a long random password, and keep the password in your password manager:
--
--      alter role app_rw login password 'PUT-A-LONG-RANDOM-PASSWORD-HERE';
--
--    app_rw can then connect through the Supabase pooler as  app_rw.<project-ref>
