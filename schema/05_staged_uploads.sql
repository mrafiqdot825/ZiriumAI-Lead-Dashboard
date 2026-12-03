-- 05: Staged lead uploads (Marketing submit -> Admin review, dry-run & commit)
-- Idempotent additive migration. Apply via DATABASE_URL_ADMIN.

begin;

create table if not exists staged_upload (
    id               bigint generated always as identity primary key,
    submitted_by     bigint      not null references app_user (id),
    reviewed_by      bigint      references app_user (id),
    source_list_name text        not null check (btrim(source_list_name) <> ''),
    file_name        text        not null check (btrim(file_name) <> ''),
    file_sha256      char(64)    not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
    sheet_name       text        not null default '',
    mapping_id       text,
    mode             text        not null default 'daily' check (mode in ('initial', 'daily', 'manual')),
    rows_total       integer     not null default 0 check (rows_total >= 0),
    state            text        not null default 'pending' check (state in ('pending', 'approved', 'rejected')),
    reject_reason    text,
    import_batch_id  bigint      references import_batch (id) on delete set null,
    created_at       timestamptz not null default now(),
    reviewed_at      timestamptz
);

create index if not exists staged_upload_state_idx
    on staged_upload (state, created_at desc);

create index if not exists staged_upload_submitter_idx
    on staged_upload (submitted_by, created_at desc);

create table if not exists staged_upload_row (
    id               bigint generated always as identity primary key,
    staged_upload_id bigint  not null references staged_upload (id) on delete cascade,
    row_index        integer not null check (row_index >= 0),
    payload          jsonb   not null,
    unique (staged_upload_id, row_index)
);

create index if not exists staged_upload_row_upload_idx
    on staged_upload_row (staged_upload_id, row_index);

grant select, insert, update, delete on staged_upload, staged_upload_row to app_rw;
grant usage, select on all sequences in schema public to app_rw;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        revoke all on staged_upload, staged_upload_row from anon;
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        revoke all on staged_upload, staged_upload_row from authenticated;
    end if;
end $$;

commit;
