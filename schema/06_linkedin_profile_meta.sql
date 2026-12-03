-- 06: Optional metadata columns on account for LinkedIn profiles
-- Idempotent additive migration. Apply via DATABASE_URL_ADMIN.

begin;

alter table account add column if not exists profile_url text;
alter table account add column if not exists headline text;
alter table account add column if not exists notes text;

commit;
