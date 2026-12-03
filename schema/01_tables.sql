-- Lead Management Dashboard - PostgreSQL (see schema/DESIGN.md)
-- Target: PostgreSQL 15+ (works on any managed Postgres that Vercel Functions can reach).
-- Conventions: bigint identity keys, timestamptz (UTC), text + CHECK instead of enum types
-- (CHECKs can be changed without a table rewrite), soft delete via deleted_at, *_norm columns hold
-- the normalised key used for matching.

create extension if not exists pg_trgm;

-- ---------------------------------------------------------------- helpers
create or replace function norm_text(t text) returns text
language sql immutable parallel safe as
$$ select nullif(regexp_replace(lower(btrim(coalesce(t, ''))), '[^[:alnum:]]+', '', 'g'), '') $$;

-- ---------------------------------------------------------------- people and accounts
create table app_user (
    id          bigint generated always as identity primary key,
    email       text        not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    name        text        not null check (btrim(name) <> ''),
    role        text        not null check (role in ('admin', 'manager', 'marketing')),
    active      boolean     not null default true,
    created_at  timestamptz not null default now(),
    unique (email)
);

create table account (
    id                   bigint generated always as identity primary key,
    name                 text        not null check (btrim(name) <> ''),
    platform             text        not null check (platform in ('linkedin', 'email', 'phone', 'whatsapp', 'instagram', 'facebook', 'other')),
    owner_user_id        bigint references app_user (id) on delete set null,
    daily_request_limit  integer check (daily_request_limit > 0),
    weekly_request_limit integer check (weekly_request_limit > 0),
    active               boolean     not null default true,
    created_at           timestamptz not null default now(),
    unique (platform, name),
    unique (id, platform)
);

create table account_member (
    account_id bigint not null references account (id) on delete cascade,
    user_id    bigint not null references app_user (id) on delete cascade,
    primary key (account_id, user_id)
);
create index account_member_user_idx on account_member (user_id);

-- ---------------------------------------------------------------- statuses
create table status (
    id         smallint generated always as identity primary key,
    code       text     not null unique check (code ~ '^[a-z][a-z0-9_]*$'),
    label      text     not null,
    sort_order integer  not null,
    kind       text     not null check (kind in ('open', 'closed_positive', 'closed_negative', 'closed_soft', 'channel_blocked')),
    color      text
);

create table status_alias (
    id         bigint generated always as identity primary key,
    alias_norm text     not null,
    channel    text     check (channel in ('linkedin', 'email', 'phone', 'whatsapp', 'instagram', 'facebook', 'other')),
    status_id  smallint not null references status (id),
    confidence text     not null check (confidence in ('high', 'medium', 'low'))
);
create unique index status_alias_uq on status_alias (alias_norm, coalesce(channel, '*'));

-- ---------------------------------------------------------------- sources and imports
create table source_list (
    id         bigint generated always as identity primary key,
    name       text        not null check (btrim(name) <> ''),
    kind       text,
    archived   boolean     not null default false,
    created_at timestamptz not null default now()
);
create unique index source_list_name_uq on source_list (lower(name));

create table mapping (
    mapping_id         text        primary key check (mapping_id ~ '^[a-z0-9_]+\.[a-z0-9_]+$'),
    version            integer     not null check (version >= 1),
    body               jsonb       not null,
    header_fingerprint text[]      not null default '{}',
    updated_at         timestamptz not null default now()
);

create table import_batch (
    id             bigint generated always as identity primary key,
    source_list_id bigint      not null references source_list (id),
    mapping_id     text        references mapping (mapping_id),
    file_name      text        not null,
    file_sha256    char(64)    not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
    sheet_name     text        not null default '',
    mode           text        not null check (mode in ('initial', 'daily', 'manual')),
    state          text        not null default 'committing' check (state in ('committing', 'committed', 'failed', 'undone')),
    started_by     bigint      not null references app_user (id),
    rows_total     integer     not null default 0 check (rows_total >= 0),
    rows_added     integer     not null default 0,
    rows_updated   integer     not null default 0,
    rows_merged    integer     not null default 0,
    rows_skipped   integer     not null default 0,
    rows_failed    integer     not null default 0,
    created_at     timestamptz not null default now(),
    committed_at   timestamptz,
    undone_at      timestamptz
);
-- the same file+sheet cannot be committed twice (idempotent daily upload)
create unique index import_batch_once_uq on import_batch (file_sha256, sheet_name) where state in ('committing', 'committed');
create index import_batch_list_idx on import_batch (source_list_id, created_at desc);

create table import_row_error (
    id              bigint generated always as identity primary key,
    import_batch_id bigint  not null references import_batch (id) on delete cascade,
    source_row      integer not null,
    message         text    not null,
    payload         jsonb
);
create index import_row_error_batch_idx on import_row_error (import_batch_id);

-- ---------------------------------------------------------------- companies and leads
create table company (
    id              bigint generated always as identity primary key,
    name            text        not null check (btrim(name) <> ''),
    name_norm       text        not null,
    linkedin_slug   text,
    website         text,
    website_domain  text,
    google_place_id text,
    address         text,
    city            text,
    area            text,
    region_state    text,
    country_iso2    char(2)     check (country_iso2 ~ '^[A-Z]{2}$'),
    industry        text,
    about           text,
    rating          numeric(2, 1) check (rating between 0 and 5),
    review_count    integer     check (review_count >= 0),
    followers       integer     check (followers >= 0),
    website_status  text,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    deleted_at      timestamptz,
    check (char_length(name) <= 300 and char_length(coalesce(about, '')) <= 5000 and char_length(coalesce(address, '')) <= 500)
);
create unique index company_linkedin_uq on company (linkedin_slug) where linkedin_slug is not null and deleted_at is null;
create unique index company_place_uq on company (google_place_id) where google_place_id is not null and deleted_at is null;
create index company_name_trgm on company using gin (name_norm gin_trgm_ops);
create index company_domain_idx on company (website_domain) where website_domain is not null;

create table lead (
    id                 bigint generated always as identity primary key,
    lead_type          text        not null check (lead_type in ('person', 'business', 'unknown')),
    full_name          text,
    first_name         text,
    last_name          text,
    job_title          text,
    company_id         bigint      references company (id) on delete restrict,
    display_name       text        not null check (btrim(display_name) <> ''),
    full_name_norm     text,
    linkedin_slug      text,
    country_iso2       char(2)     check (country_iso2 ~ '^[A-Z]{2}$'),
    city               text,
    area               text,
    region_state       text,
    industry           text,
    fit_tier           text,
    lead_strength      text,
    suggested_pitch    text,
    owner_user_id      bigint      references app_user (id) on delete set null,
    account_id         bigint      references account (id) on delete set null,
    overall_status_id  smallint    references status (id),
    primary_email      text,
    primary_phone      text,
    do_not_contact     boolean     not null default false,
    needs_review       boolean     not null default false,
    flags              text[]      not null default '{}',
    custom             jsonb       not null default '{}' check (jsonb_typeof(custom) = 'object'),
    reply_text         text,
    notes              text,
    next_follow_up_on  date,
    last_activity_at   timestamptz,
    merged_into_id     bigint      references lead (id) on delete set null,
    version            integer     not null default 1,
    created_at         timestamptz not null default now(),
    updated_at         timestamptz not null default now(),
    deleted_at         timestamptz,
    -- a person needs a name; a business needs its company row
    check (lead_type <> 'person' or coalesce(full_name, first_name) is not null),
    check (lead_type <> 'business' or company_id is not null),
    -- optional text is NULL or non-blank, and bounded
    check (    (full_name is null or btrim(full_name) <> '') and (first_name is null or btrim(first_name) <> '')
           and (last_name is null or btrim(last_name) <> '') and (job_title is null or btrim(job_title) <> '')
           and (city is null or btrim(city) <> '') and (area is null or btrim(area) <> '') and (region_state is null or btrim(region_state) <> '')
           and (industry is null or btrim(industry) <> '') and (fit_tier is null or btrim(fit_tier) <> '')
           and (lead_strength is null or btrim(lead_strength) <> '') and (suggested_pitch is null or btrim(suggested_pitch) <> '')
           and (reply_text is null or btrim(reply_text) <> '') and (notes is null or btrim(notes) <> '')),
    check (char_length(display_name) <= 300 and char_length(coalesce(full_name, '')) <= 300 and char_length(coalesce(notes, '')) <= 20000
           and char_length(coalesce(reply_text, '')) <= 20000 and char_length(coalesce(suggested_pitch, '')) <= 5000),
    check (merged_into_id is null or deleted_at is not null)
) with (fillfactor = 85);
create unique index lead_linkedin_uq on lead (linkedin_slug) where linkedin_slug is not null and deleted_at is null;
create index lead_status_idx on lead (overall_status_id) where deleted_at is null;
create index lead_owner_idx on lead (owner_user_id) where deleted_at is null;
create index lead_account_idx on lead (account_id) where deleted_at is null;
create index lead_country_idx on lead (country_iso2) where deleted_at is null;
create index lead_followup_idx on lead (next_follow_up_on) where next_follow_up_on is not null and deleted_at is null;
create index lead_company_idx on lead (company_id);
create index lead_name_trgm on lead using gin (full_name_norm gin_trgm_ops);
create index lead_flags_gin on lead using gin (flags);
create index lead_custom_gin on lead using gin (custom jsonb_path_ops);
create index lead_review_idx on lead (id) where needs_review and deleted_at is null;

create table contact_point (
    id         bigint generated always as identity primary key,
    lead_id    bigint      not null references lead (id) on delete cascade,
    kind       text        not null check (kind in ('email', 'phone', 'whatsapp', 'instagram', 'facebook', 'website', 'other')),
    value_norm text        not null check (btrim(value_norm) <> ''),
    value_raw  text        not null,
    label      text,
    is_primary boolean     not null default false,
    is_generic boolean     not null default false,
    key_strong boolean     not null default false,   -- intended: this value identifies one lead
    is_strong  boolean     not null default false,   -- effective: key_strong AND the lead is active (kept by trigger)
    flags      text[]      not null default '{}',
    import_batch_id bigint  references import_batch (id) on delete set null,
    created_at timestamptz not null default now(),
    check (kind <> 'email' or (value_norm = lower(value_norm) and value_norm ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
    check (kind not in ('phone', 'whatsapp') or value_norm ~ '^(\+[1-9][0-9]{1,14}|nat:[0-9]{5,20})$'),
    check (not (key_strong and is_generic)),
    check (not is_strong or key_strong),
    check (char_length(value_norm) <= 320 and char_length(value_raw) <= 500),
    unique (lead_id, kind, value_norm)
);
-- one strong key (non-generic email, E.164 phone, Instagram handle) belongs to ONE lead
create unique index contact_strong_uq on contact_point (kind, value_norm) where is_strong;
create unique index contact_primary_uq on contact_point (lead_id, kind) where is_primary;
create index contact_lookup_idx on contact_point (kind, value_norm);
create index contact_batch_idx on contact_point (import_batch_id) where import_batch_id is not null;
create index contact_value_trgm on contact_point using gin (value_norm gin_trgm_ops) where kind in ('email', 'phone');

create table lead_channel (
    lead_id           bigint      not null references lead (id) on delete cascade,
    channel           text        not null check (channel in ('linkedin', 'email', 'phone', 'whatsapp', 'instagram', 'facebook', 'other')),
    status_id         smallint    references status (id),
    status_raw        text,
    status_confidence text        check (status_confidence in ('high', 'medium', 'low')),
    account_id        bigint,
    date_contacted    date,
    date_source       text        check (date_source in ('row', 'section_banner', 'manual')),
    last_event_at     timestamptz,
    updated_at        timestamptz not null default now(),
    primary key (lead_id, channel),
    -- the account's platform must equal the channel (a mail account cannot send LinkedIn requests)
    foreign key (account_id, channel) references account (id, platform) on delete set null (account_id)
);
create index lead_channel_status_idx on lead_channel (channel, status_id);
create index lead_channel_account_idx on lead_channel (account_id, status_id) where account_id is not null;
create index lead_channel_date_idx on lead_channel (date_contacted) where date_contacted is not null;

create table lead_source (
    id              bigint generated always as identity primary key,
    lead_id         bigint      not null references lead (id) on delete cascade,
    source_list_id  bigint      not null references source_list (id),
    import_batch_id bigint      references import_batch (id) on delete set null,
    source_file     text        not null,
    sheet           text,
    source_row      integer     not null check (source_row >= 1),
    batch_label     text,
    batch_date      date,
    raw             jsonb,
    created_at      timestamptz not null default now()
);
create unique index lead_source_row_uq on lead_source (import_batch_id, source_row) where import_batch_id is not null;
create index lead_source_lead_idx on lead_source (lead_id);
create index lead_source_list_idx on lead_source (source_list_id, lead_id);

-- snapshot of a lead BEFORE a batch merged into it, so an undo can restore it
create table import_change (
    import_batch_id bigint  not null references import_batch (id) on delete cascade,
    lead_id         bigint  not null references lead (id) on delete cascade,
    before_lead     jsonb   not null,
    before_channels jsonb   not null default '[]',
    primary key (import_batch_id, lead_id)
);

create table tag (
    id   bigint generated always as identity primary key,
    name text not null check (name = lower(btrim(name)) and name <> ''),
    unique (name)
);
create table lead_tag (
    lead_id bigint not null references lead (id) on delete cascade,
    tag_id  bigint not null references tag (id) on delete cascade,
    import_batch_id bigint references import_batch (id) on delete set null,
    primary key (lead_id, tag_id)
);
create index lead_tag_tag_idx on lead_tag (tag_id, lead_id);

create table custom_field_def (
    id      bigint generated always as identity primary key,
    key     text   not null check (key ~ '^[a-z][a-z0-9_]*$'),
    label   text   not null,
    type    text   not null check (type in ('text', 'number', 'date', 'dropdown', 'tag')),
    options jsonb,
    unique (key)
);

-- ---------------------------------------------------------------- work: interactions, follow-ups, drafts
create table interaction (
    id          bigint generated always as identity primary key,
    lead_id     bigint      not null references lead (id) on delete cascade,
    account_id  bigint,
    channel     text        not null check (channel in ('linkedin', 'email', 'phone', 'whatsapp', 'instagram', 'facebook', 'other')),
    direction   text        not null check (direction in ('out', 'in', 'internal')),
    kind        text        not null check (kind in ('message', 'reply', 'note', 'meeting', 'call')),
    body        text,
    happened_at timestamptz not null default now(),
    created_by  bigint      references app_user (id) on delete set null,
    foreign key (account_id, channel) references account (id, platform) on delete set null (account_id),
    check (kind <> 'reply' or direction = 'in'),
    check (kind <> 'note' or direction = 'internal'),
    check (kind not in ('message', 'call') or direction in ('in', 'out')),
    check (char_length(coalesce(body, '')) <= 20000)
);
create index interaction_lead_idx on interaction (lead_id, happened_at desc);
create index interaction_account_day_idx on interaction (account_id, happened_at);

create table follow_up (
    id         bigint generated always as identity primary key,
    lead_id    bigint      not null references lead (id) on delete cascade,
    due_on     date        not null,
    note       text,
    state      text        not null default 'open' check (state in ('open', 'done', 'skipped')),
    created_by bigint      references app_user (id) on delete set null,
    created_at timestamptz not null default now(),
    closed_at  timestamptz
);
create unique index follow_up_one_open_uq on follow_up (lead_id) where state = 'open';
create index follow_up_due_idx on follow_up (due_on) where state = 'open';

create table template (
    id      bigint generated always as identity primary key,
    name    text    not null,
    channel text    not null check (channel in ('linkedin', 'email', 'phone', 'whatsapp', 'instagram', 'facebook', 'other')),
    body    text    not null check (btrim(body) <> ''),
    max_len integer check (max_len > 0),
    active  boolean not null default true,
    unique (name)
);

create table rule (
    id          bigint generated always as identity primary key,
    name        text    not null,
    priority    integer not null default 100,
    conditions  jsonb   not null,
    template_id bigint  not null references template (id),
    delay_days  integer not null default 0 check (delay_days >= 0),
    active      boolean not null default true,
    unique (name)
);

create table draft (
    id          bigint generated always as identity primary key,
    lead_id     bigint      not null references lead (id) on delete cascade,
    rule_id     bigint      references rule (id) on delete set null,
    template_id bigint      references template (id) on delete set null,
    account_id  bigint,
    channel     text        not null check (channel in ('linkedin', 'email', 'phone', 'whatsapp', 'instagram', 'facebook', 'other')),
    due_on      date        not null default current_date,
    body        text        not null check (btrim(body) <> '' and char_length(body) <= 20000),
    char_count  integer     generated always as (char_length(body)) stored,
    state       text        not null default 'draft' check (state in ('draft', 'ready', 'sent', 'skipped')),
    created_at  timestamptz not null default now(),
    sent_at     timestamptz,
    sent_by     bigint      references app_user (id) on delete set null,
    foreign key (account_id, channel) references account (id, platform) on delete set null (account_id),
    check ((state = 'sent') = (sent_at is not null))
);
-- the rule engine may run twice: it can never create the same draft twice
create unique index draft_once_uq on draft (lead_id, rule_id) where rule_id is not null and state in ('draft', 'ready');
create index draft_queue_idx on draft (state, due_on) where state in ('draft', 'ready');

-- ---------------------------------------------------------------- audit log (append-only)
create table activity_log (
    id              bigint generated always as identity primary key,
    at              timestamptz not null default now(),
    user_id         bigint      references app_user (id) on delete set null,
    lead_id         bigint      references lead (id) on delete set null,
    import_batch_id bigint      references import_batch (id) on delete set null,
    event_type      text        not null,
    field           text,
    old_value       jsonb,
    new_value       jsonb,
    sentence        text        not null check (btrim(sentence) <> '')
);
create index activity_log_at_idx on activity_log (at desc);
create index activity_log_lead_idx on activity_log (lead_id, at desc);
create index activity_log_user_idx on activity_log (user_id, at desc);

-- ---------------------------------------------------------------- chat
create table chat_channel (
    id   bigint generated always as identity primary key,
    name text not null,
    unique (name)
);
create table chat_message (
    id         bigint generated always as identity primary key,
    channel_id bigint      not null references chat_channel (id) on delete cascade,
    lead_id    bigint      references lead (id) on delete cascade,
    author_id  bigint      references app_user (id) on delete set null,
    body       text        not null check (btrim(body) <> ''),
    created_at timestamptz not null default now(),
    edited_at  timestamptz,
    deleted_at timestamptz
);
create index chat_message_channel_idx on chat_message (channel_id, id desc);
create index chat_message_lead_idx on chat_message (lead_id, id desc) where lead_id is not null;
create table chat_mention (
    message_id bigint not null references chat_message (id) on delete cascade,
    user_id    bigint not null references app_user (id) on delete cascade,
    primary key (message_id, user_id)
);
create table chat_read_state (
    user_id         bigint not null references app_user (id) on delete cascade,
    channel_id      bigint not null references chat_channel (id) on delete cascade,
    last_read_msg   bigint not null default 0,
    primary key (user_id, channel_id)
);

-- ---------------------------------------------------------------- duplicates, reports, views
create table duplicate_candidate (
    id         bigint generated always as identity primary key,
    lead_a_id  bigint      not null references lead (id) on delete cascade,
    lead_b_id  bigint      not null references lead (id) on delete cascade,
    reason     text        not null,
    state      text        not null default 'open' check (state in ('open', 'merged', 'not_same')),
    created_at timestamptz not null default now(),
    check (lead_a_id < lead_b_id),
    unique (lead_a_id, lead_b_id)
);
create index duplicate_open_idx on duplicate_candidate (state) where state = 'open';

create table legacy_activity_daily (
    account_id bigint  not null references account (id) on delete cascade,
    day        date    not null,
    requests_sent integer check (requests_sent >= 0),
    accepted_or_messages_sent integer check (accepted_or_messages_sent >= 0),
    meetings_booked integer check (meetings_booked >= 0),
    replied integer check (replied >= 0),
    left_on_seen integer check (left_on_seen >= 0),
    not_interested integer check (not_interested >= 0),
    flags text[] not null default '{}',
    primary key (account_id, day)
);

create table saved_view (
    id       bigint generated always as identity primary key,
    owner_id bigint  not null references app_user (id) on delete cascade,
    name     text    not null,
    filter   jsonb   not null,
    shared   boolean not null default false,
    unique (owner_id, name)
);
