-- 04: App additions required by endpoints/ENDPOINTS.md and Phase 0 Auth/Idempotency.
-- Run ONCE after schema/supabase_one_paste.sql (or after 01_tables.sql + 02_logic.sql + 03_supabase.sql)
-- using the database owner role (postgres). Safe to re-run (idempotent).

begin;

-- ---------------------------------------------------------------- 1. Missing indexes (endpoints/ENDPOINTS.md)
-- Enables indexed sorting by last_activity_at and full_name_norm on GET /api/v1/leads
create index if not exists lead_last_activity_idx
    on lead (last_activity_at desc, id desc)
    where deleted_at is null;

create index if not exists lead_name_sort_idx
    on lead (full_name_norm, id)
    where deleted_at is null;

-- Enables indexed filtering on GET /api/v1/activity by event_type and import_batch_id
create index if not exists activity_log_event_type_idx
    on activity_log (event_type, at desc);

create index if not exists activity_log_batch_idx
    on activity_log (import_batch_id, at desc)
    where import_batch_id is not null;

-- ---------------------------------------------------------------- 2. Rule default status after sending
alter table rule
    add column if not exists status_after_send_id smallint references status (id) on delete set null;

-- ---------------------------------------------------------------- 3. Dry-run preview function (Stage 1 upload)
-- IMPORTANT: Always invoke inside a transaction that ends with ROLLBACK so zero rows are persisted.
create or replace function import_dry_run(p_rows jsonb, p_user bigint)
returns jsonb
language plpgsql
as $$
declare
    i    int;
    r    record;
    a    int := 0;
    m    int := 0;
    rv   int := 0;
    rp   int := 0;
    f    int := 0;
    errs jsonb := '[]'::jsonb;
begin
    if jsonb_typeof(p_rows) <> 'array' then
        raise exception 'p_rows must be a JSON array';
    end if;

    perform set_config('app.user_id', p_user::text, true);
    perform set_config('app.bulk', 'on', true);

    for i in 0 .. jsonb_array_length(p_rows) - 1 loop
        begin
            select * into r from lead_upsert(p_rows -> i, null);
            if r.action = 'added' then
                a := a + 1;
            elsif r.action = 'merged' then
                m := m + 1;
            elsif r.action = 'review' then
                rv := rv + 1;
            else
                rp := rp + 1;
            end if;
        exception when others then
            f := f + 1;
            if jsonb_array_length(errs) < 50 then
                errs := errs || jsonb_build_array(
                    jsonb_build_object(
                        'source_row', coalesce(((p_rows -> i) -> 'source' ->> 'row')::int, i + 1),
                        'message', sqlerrm
                    )
                );
            end if;
        end;
    end loop;

    return jsonb_build_object(
        'added', a,
        'merged', m,
        'review', rv,
        'replayed', rp,
        'failed', f,
        'errors', errs
    );
end $$;

-- ---------------------------------------------------------------- 4. Authentication & sessions (invite-only)
create table if not exists user_credential (
    user_id       bigint      primary key references app_user (id) on delete cascade,
    password_hash text        not null check (btrim(password_hash) <> ''),
    updated_at    timestamptz not null default now()
);

create table if not exists app_session (
    id           text        primary key check (char_length(id) >= 32),
    user_id      bigint      not null references app_user (id) on delete cascade,
    expires_at   timestamptz not null,
    last_seen_at timestamptz not null default now(),
    created_at   timestamptz not null default now()
);

create index if not exists app_session_user_idx on app_session (user_id);
create index if not exists app_session_expires_idx on app_session (expires_at);

-- ---------------------------------------------------------------- 5. Idempotency store for safe create retries
create table if not exists idempotency_record (
    user_id       bigint      not null references app_user (id) on delete cascade,
    key           text        not null check (btrim(key) <> '' and char_length(key) <= 128),
    method        text        not null,
    path          text        not null,
    status_code   integer     not null,
    response_body jsonb       not null,
    created_at    timestamptz not null default now(),
    primary key (user_id, key)
);

create index if not exists idempotency_record_created_idx on idempotency_record (created_at);

-- ---------------------------------------------------------------- 6. Permissions & Supabase hardening
grant select, insert, update, delete on user_credential, app_session, idempotency_record to app_rw;
revoke execute on function import_dry_run(jsonb, bigint) from public;
grant execute on function import_dry_run(jsonb, bigint) to app_rw;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        revoke all on user_credential, app_session, idempotency_record from anon;
        revoke execute on function import_dry_run(jsonb, bigint) from anon;
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        revoke all on user_credential, app_session, idempotency_record from authenticated;
        revoke execute on function import_dry_run(jsonb, bigint) from authenticated;
    end if;
end $$;

commit;
