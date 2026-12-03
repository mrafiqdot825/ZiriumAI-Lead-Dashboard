-- Lead Management Dashboard - logic v2: triggers, audit, matching, merge, upsert, import, undo, erase.
-- The app sets, in every transaction (works with pooled connections):
--     select set_config('app.user_id', '<id>', true);

create or replace function nz(t text) returns text language sql immutable parallel safe as $$ select nullif(btrim(t), '') $$;
create or replace function app_uid() returns bigint language sql stable as $$ select nullif(current_setting('app.user_id', true), '')::bigint $$;
create or replace function actor_name() returns text language sql stable as
$$ select coalesce((select name from app_user where id = app_uid()), 'The system') $$;

create or replace function log_event(p_lead bigint, p_type text, p_field text, p_old jsonb, p_new jsonb, p_sentence text)
returns void language sql as
$$ insert into activity_log (user_id, lead_id, import_batch_id, event_type, field, old_value, new_value, sentence)
   values (app_uid(), p_lead, nullif(current_setting('app.import_batch_id', true), '')::bigint, p_type, p_field, p_old, p_new, p_sentence) $$;

-- ---------------------------------------------------------------- 1. every write by the app role must name its actor
create or replace function trg_require_actor() returns trigger language plpgsql as $$
begin
    if current_user = 'app_rw' and app_uid() is null then
        raise exception 'app.user_id is not set: run select set_config(''app.user_id'', ''<id>'', true) inside the transaction first';
    end if;
    return coalesce(new, old);
end $$;
do $$ declare t text; begin
    foreach t in array array['lead', 'company', 'lead_channel', 'contact_point', 'follow_up', 'draft', 'interaction', 'lead_tag'] loop
        execute format('create trigger %I before insert or update or delete on %I for each row execute function trg_require_actor()', t || '_actor', t);
    end loop;
end $$;

-- ---------------------------------------------------------------- 2. normalisation, versioning
create or replace function trg_norm_lead() returns trigger language plpgsql as $$
declare derived text[] := array['version', 'updated_at', 'full_name_norm', 'overall_status_id', 'primary_email', 'primary_phone', 'next_follow_up_on', 'last_activity_at'];
begin
    new.full_name_norm := norm_text(new.full_name);
    if tg_op = 'UPDATE' then
        -- version / updated_at move only when a person-visible column changed (not on trigger roll-ups)
        if (to_jsonb(new) - derived) is distinct from (to_jsonb(old) - derived) then
            new.version := old.version + 1;
            new.updated_at := now();
        else
            new.version := old.version;
            new.updated_at := old.updated_at;
        end if;
    end if;
    return new;
end $$;
create trigger lead_norm before insert or update on lead for each row execute function trg_norm_lead();

create or replace function trg_norm_company() returns trigger language plpgsql as $$
begin new.name_norm := coalesce(norm_text(new.name), ''); new.updated_at := now(); return new; end $$;
create trigger company_norm before insert or update on company for each row execute function trg_norm_company();

create or replace function trg_touch() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger lead_channel_touch before update on lead_channel for each row execute function trg_touch();

-- custom fields: only keys defined in custom_field_def
create or replace function trg_lead_custom() returns trigger language plpgsql as $$
declare k text;
begin
    if new.custom = '{}'::jsonb then return new; end if;
    for k in select jsonb_object_keys(new.custom) loop
        if not exists (select 1 from custom_field_def where key = k) then
            raise exception 'custom field "%" is not defined (Settings > Custom fields)', k;
        end if;
    end loop;
    return new;
end $$;
create trigger lead_custom_check before insert or update of custom on lead for each row execute function trg_lead_custom();

-- ---------------------------------------------------------------- 3. audit log: append-only; erasure is the only exception
create or replace function trg_log_guard() returns trigger language plpgsql as $$
begin
    if tg_op = 'UPDATE' and current_setting('app.erasing', true) = 'on' then return new; end if;
    raise exception 'activity_log is append-only';
end $$;
create trigger activity_log_ro before update or delete on activity_log for each row execute function trg_log_guard();
create trigger activity_log_no_truncate before truncate on activity_log for each statement execute function trg_log_guard();

-- ---------------------------------------------------------------- 4. derived columns kept by triggers
create or replace function compute_overall_status(p_lead bigint) returns smallint language sql stable as $$
    select s.id from lead_channel lc join status s on s.id = lc.status_id
    where lc.lead_id = p_lead
    order by (s.kind = 'closed_negative') desc, (s.kind = 'open') desc, s.sort_order desc
    limit 1 $$;

create or replace function trg_channel_rollup() returns trigger language plpgsql as $$
declare v_lead bigint := coalesce(new.lead_id, old.lead_id);
begin
    update lead set overall_status_id = compute_overall_status(v_lead), last_activity_at = now() where id = v_lead;
    return null;
end $$;
create trigger lead_channel_rollup after insert or update or delete on lead_channel for each row execute function trg_channel_rollup();

create or replace function trg_channel_log() returns trigger language plpgsql as $$
declare v_old text; v_new text; v_name text;
begin
    if tg_op = 'UPDATE' and new.status_id is not distinct from old.status_id then return null; end if;
    if new.status_id is null then return null; end if;
    select label into v_new from status where id = new.status_id;
    select label into v_old from status where id = (case when tg_op = 'UPDATE' then old.status_id end);
    select display_name into v_name from lead where id = new.lead_id;
    perform log_event(new.lead_id, 'status_changed', new.channel || '.status', to_jsonb(v_old), to_jsonb(v_new),
        actor_name() || ' moved ' || v_name || ' on ' || new.channel || ' from "' || coalesce(v_old, 'no status') || '" to "' || v_new || '".');
    return null;
end $$;
create trigger lead_channel_log after insert or update on lead_channel for each row execute function trg_channel_log();

-- effective strong key = intended strong AND lead is active (a deleted lead never blocks a key)
create or replace function trg_contact_before() returns trigger language plpgsql as $$
begin
    new.is_strong := new.key_strong and exists (select 1 from lead where id = new.lead_id and deleted_at is null);
    if tg_op = 'INSERT' and new.kind in ('email', 'phone') and not exists
       (select 1 from contact_point where lead_id = new.lead_id and kind = new.kind and is_primary) then
        new.is_primary := true;
    end if;
    return new;
end $$;
create trigger contact_before before insert or update of key_strong on contact_point for each row execute function trg_contact_before();

create or replace function trg_contact_rollup() returns trigger language plpgsql as $$
declare v_lead bigint := coalesce(new.lead_id, old.lead_id);
begin
    update lead set
        primary_email = (select value_norm from contact_point where lead_id = v_lead and kind = 'email' order by is_primary desc, id limit 1),
        primary_phone = (select value_norm from contact_point where lead_id = v_lead and kind = 'phone' order by is_primary desc, id limit 1)
    where id = v_lead;
    return null;
end $$;
create trigger contact_rollup after insert or update or delete on contact_point for each row execute function trg_contact_rollup();

create or replace function trg_lead_soft_delete() returns trigger language plpgsql as $$
begin
    if new.deleted_at is distinct from old.deleted_at then
        update contact_point set key_strong = key_strong where lead_id = new.id;   -- re-fires trg_contact_before
    end if;
    if new.do_not_contact and not old.do_not_contact then
        update draft set state = 'skipped' where lead_id = new.id and state in ('draft', 'ready');
    end if;
    return null;
end $$;
create trigger lead_soft_delete after update on lead for each row execute function trg_lead_soft_delete();

create or replace function trg_follow_up_rollup() returns trigger language plpgsql as $$
declare v_lead bigint := coalesce(new.lead_id, old.lead_id);
begin
    update lead set next_follow_up_on = (select min(due_on) from follow_up where lead_id = v_lead and state = 'open') where id = v_lead;
    return null;
end $$;
create trigger follow_up_rollup after insert or update or delete on follow_up for each row execute function trg_follow_up_rollup();

-- ---------------------------------------------------------------- 5. draft guards (do-not-contact, channel length limit)
create or replace function trg_draft_guard() returns trigger language plpgsql as $$
declare v_max int; v_tpl_channel text;
begin
    if new.state in ('draft', 'ready') and exists (select 1 from lead where id = new.lead_id and (do_not_contact or deleted_at is not null)) then
        raise exception 'lead is do-not-contact or deleted: no drafts allowed';
    end if;
    if new.template_id is not null then
        select max_len, channel into v_max, v_tpl_channel from template where id = new.template_id;
        if v_tpl_channel <> new.channel then raise exception 'template channel (%) differs from draft channel (%)', v_tpl_channel, new.channel; end if;
        if new.state in ('ready', 'sent') and v_max is not null and char_length(new.body) > v_max then
            raise exception 'draft is % characters, the limit is %', char_length(new.body), v_max;
        end if;
    end if;
    return new;
end $$;
create trigger draft_guard before insert or update on draft for each row execute function trg_draft_guard();

-- ---------------------------------------------------------------- 6. plain-English log for lead edits (skipped inside bulk import)
create or replace function trg_lead_log() returns trigger language plpgsql as $$
declare col text; o jsonb; n jsonb;
    labels jsonb := '{"full_name":"name","job_title":"job title","owner_user_id":"owner","account_id":"account","do_not_contact":"do-not-contact flag","notes":"notes","reply_text":"reply text","country_iso2":"country","city":"city","lead_type":"type","deleted_at":"deleted state"}';
begin
    if current_setting('app.bulk', true) = 'on' then return null; end if;
    if tg_op = 'INSERT' then
        perform log_event(new.id, 'lead_created', null, null, to_jsonb(new.display_name), actor_name() || ' added ' || new.display_name || ' to the register.');
        return null;
    end if;
    o := to_jsonb(old); n := to_jsonb(new);
    for col in select jsonb_object_keys(labels) loop
        if o -> col is distinct from n -> col then
            perform log_event(new.id, 'lead_changed', col, o -> col, n -> col,
                actor_name() || ' changed the ' || (labels ->> col) || ' of ' || new.display_name || ' from "' || coalesce(o ->> col, 'empty') || '" to "' || coalesce(n ->> col, 'empty') || '".');
        end if;
    end loop;
    return null;
end $$;
create trigger lead_log after insert or update on lead for each row execute function trg_lead_log();

-- ---------------------------------------------------------------- 7. merge two leads (the same person) into one
create or replace function lead_merge(p_keep bigint, p_drop bigint) returns void language plpgsql as $$
declare k lead%rowtype; d lead%rowtype; v_slug text;
begin
    if p_keep = p_drop then raise exception 'cannot merge a lead into itself'; end if;
    perform 1 from lead where id in (p_keep, p_drop) order by id for update;   -- fixed lock order
    select * into k from lead where id = p_keep;
    select * into d from lead where id = p_drop;
    if k.deleted_at is not null or d.deleted_at is not null then raise exception 'cannot merge a deleted lead'; end if;

    update contact_point cp set lead_id = p_keep, is_primary = false
    where cp.lead_id = p_drop and not exists (select 1 from contact_point x where x.lead_id = p_keep and x.kind = cp.kind and x.value_norm = cp.value_norm);
    delete from contact_point where lead_id = p_drop;

    insert into lead_channel (lead_id, channel, status_id, status_raw, status_confidence, account_id, date_contacted, date_source)
    select p_keep, channel, status_id, status_raw, status_confidence, account_id, date_contacted, date_source from lead_channel where lead_id = p_drop
    on conflict (lead_id, channel) do update set
        status_id = case when excluded.status_id is null then lead_channel.status_id when lead_channel.status_id is null then excluded.status_id
                         when (select sort_order from status where id = excluded.status_id) > (select sort_order from status where id = lead_channel.status_id)
                             then excluded.status_id else lead_channel.status_id end,
        status_raw = coalesce(lead_channel.status_raw, excluded.status_raw), account_id = coalesce(lead_channel.account_id, excluded.account_id),
        date_contacted = least(lead_channel.date_contacted, excluded.date_contacted);
    delete from lead_channel where lead_id = p_drop;

    insert into lead_tag (lead_id, tag_id, import_batch_id) select p_keep, tag_id, import_batch_id from lead_tag where lead_id = p_drop on conflict do nothing;
    delete from lead_tag where lead_id = p_drop;
    update lead_source set lead_id = p_keep where lead_id = p_drop;
    update interaction set lead_id = p_keep where lead_id = p_drop;
    update chat_message set lead_id = p_keep where lead_id = p_drop;
    update follow_up set state = 'skipped', closed_at = now() where lead_id = p_drop and state = 'open'
        and exists (select 1 from follow_up where lead_id = p_keep and state = 'open');
    update follow_up set lead_id = p_keep where lead_id = p_drop;
    delete from draft dd where dd.lead_id = p_drop and dd.rule_id is not null and dd.state in ('draft', 'ready')
        and exists (select 1 from draft x where x.lead_id = p_keep and x.rule_id = dd.rule_id and x.state in ('draft', 'ready'));
    update draft set lead_id = p_keep where lead_id = p_drop;
    update duplicate_candidate set state = 'merged' where lead_a_id = least(p_keep, p_drop) and lead_b_id = greatest(p_keep, p_drop);
    delete from duplicate_candidate where (lead_a_id = p_drop or lead_b_id = p_drop) and state = 'open';

    v_slug := d.linkedin_slug;
    update lead set linkedin_slug = null where id = p_drop;
    update lead set
        full_name = coalesce(k.full_name, d.full_name), first_name = coalesce(k.first_name, d.first_name), last_name = coalesce(k.last_name, d.last_name),
        job_title = coalesce(k.job_title, d.job_title), company_id = coalesce(k.company_id, d.company_id), linkedin_slug = coalesce(k.linkedin_slug, v_slug),
        display_name = case when k.full_name is null and d.full_name is not null then d.display_name else k.display_name end,
        lead_type = case when k.lead_type = 'unknown' then d.lead_type else k.lead_type end,
        country_iso2 = coalesce(k.country_iso2, d.country_iso2), city = coalesce(k.city, d.city), area = coalesce(k.area, d.area),
        region_state = coalesce(k.region_state, d.region_state), industry = coalesce(k.industry, d.industry), fit_tier = coalesce(k.fit_tier, d.fit_tier),
        lead_strength = coalesce(k.lead_strength, d.lead_strength), suggested_pitch = coalesce(k.suggested_pitch, d.suggested_pitch),
        owner_user_id = coalesce(k.owner_user_id, d.owner_user_id), account_id = coalesce(k.account_id, d.account_id),
        reply_text = coalesce(k.reply_text, d.reply_text),
        notes = case when d.notes is null then k.notes when k.notes is null then d.notes when position(d.notes in k.notes) > 0 then k.notes else k.notes || E'\n' || d.notes end,
        do_not_contact = k.do_not_contact or d.do_not_contact, needs_review = k.needs_review and d.needs_review,
        flags = array(select distinct unnest(k.flags || d.flags)), custom = d.custom || k.custom
    where id = p_keep;
    update lead set deleted_at = now(), merged_into_id = p_keep, needs_review = false where id = p_drop;
    perform log_event(p_keep, 'lead_merged', null, to_jsonb(d.display_name), to_jsonb(k.display_name),
        actor_name() || ' merged the duplicate "' || d.display_name || '" into "' || k.display_name || '".');
end $$;

-- every advisory-lock key a payload will touch, sorted (used by lead_upsert and, for a whole batch, by import_apply_batch)
create or replace function lead_lock_keys(p jsonb) returns text[] language sql immutable as $$
    select coalesce(array_agg(distinct k order by k), '{}') from (
        select 'li:' || nz(p ->> 'linkedin_slug') as k
        union all select 'coli:' || nz(p -> 'company' ->> 'linkedin_slug')
        union all select 'place:' || nz(p -> 'company' ->> 'google_place_id')
        union all select x.kind || ':' || n.vn
                  from jsonb_to_recordset(coalesce(p -> 'contacts', '[]')) as x (kind text, value_norm text, generic boolean)
                  cross join lateral (select case when x.kind = 'email' then lower(btrim(x.value_norm)) when x.kind = 'instagram' then lower(ltrim(btrim(x.value_norm), '@'))
                                                  else btrim(x.value_norm) end as vn) n
                  where nz(x.value_norm) is not null and not coalesce(x.generic, false)
                    and (x.kind in ('email', 'instagram') or (x.kind in ('phone', 'whatsapp') and n.vn like '+%'))
    ) q where k is not null $$;

-- ---------------------------------------------------------------- 8. the upsert (one row)
-- Matching tiers:  1) strong keys (LinkedIn slug, strong email/phone/instagram, place id / company LinkedIn for business leads)
--                  2) same normalised name AND any shared contact value (also weak/generic) or same company
-- Two leads found by tier 1 are merged when their names are compatible (one is empty or equal); otherwise the row is kept
-- separate and flagged for review (shared key but different person).
create or replace function lead_upsert(p jsonb, p_batch bigint default null)
returns table (out_lead_id bigint, action text) language plpgsql as $$
declare
    v_src       jsonb := p -> 'source';
    v_row       int   := (v_src ->> 'row')::int;
    v_co        jsonb := p -> 'company';
    v_contacts  jsonb;
    v_keys      text[] := '{}';
    k           text;
    v_found     bigint[];
    v_lead      bigint;
    v_company   bigint;
    v_full      text := nz(p ->> 'full_name');
    v_first     text := nz(p ->> 'first_name');
    v_name_norm text := norm_text(p ->> 'full_name');
    v_type      text := coalesce(nz(p ->> 'lead_type'), 'unknown');
    v_slug      text := nz(p ->> 'linkedin_slug');
    v_conflict  boolean := false;
    v_list      bigint;
    v_action    text;
    ch          text;
    cv          jsonb;
    v_names     text[];
    v_before    jsonb;
    v_account   bigint;
    v_status    smallint;
begin
    if p_batch is not null then   -- 0. replay of the same source row: do nothing
        select ls.lead_id into v_lead from lead_source ls where ls.import_batch_id = p_batch and ls.source_row = v_row;
        if found then return query select v_lead, 'replayed'::text; return; end if;
    end if;

    -- normalised contacts (emails lower-cased, '@' removed from handles, strength decided HERE, in one place)
    select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'value_norm', n.vn, 'value_raw', coalesce(nz(x.value_raw), n.vn), 'label', nz(x.label),
              'generic', coalesce(x.generic, false), 'flags', to_jsonb(coalesce(x.flags, '{}'::text[])),
              'strong', (not coalesce(x.generic, false)) and (x.kind in ('email', 'instagram') or (x.kind in ('phone', 'whatsapp') and n.vn like '+%')))), '[]')
    into v_contacts
    from jsonb_to_recordset(coalesce(p -> 'contacts', '[]')) as x (kind text, value_norm text, value_raw text, label text, generic boolean, flags text[])
    cross join lateral (select case when x.kind = 'email' then lower(btrim(x.value_norm)) when x.kind = 'instagram' then lower(ltrim(btrim(x.value_norm), '@'))
                                    else btrim(x.value_norm) end as vn) n
    where nz(x.value_norm) is not null;

    -- identity: a row with no name, company, link or contact is not a lead (e.g. a pre-filled template row)
    if v_full is null and v_first is null and v_slug is null and nz(v_co ->> 'name') is null and jsonb_array_length(v_contacts) = 0 then
        raise exception 'row has no identity (no name, company, link, email or phone)';
    end if;
    if nz(p ->> 'display_name') is null then raise exception 'display_name is required'; end if;
    if v_src is null or nz(v_src ->> 'source_list') is null or v_row is null then raise exception 'source.source_list and source.row are required'; end if;

    -- validate status codes and account names up front: no silent NULLs
    for ch, cv in select key, value from jsonb_each(coalesce(p -> 'channels', '{}')) loop
        if nz(cv ->> 'status') is not null and not exists (select 1 from status where code = cv ->> 'status') then
            raise exception 'unknown status code "%" on channel %', cv ->> 'status', ch;
        end if;
        if nz(cv ->> 'account') is not null and not exists (select 1 from account where platform = ch and lower(name) = lower(cv ->> 'account')) then
            raise exception 'unknown account "%" for channel %', cv ->> 'account', ch;
        end if;
    end loop;

    -- 1. lock every key in a fixed order: no race between concurrent imports, no deadlock
    v_keys := lead_lock_keys(p);
    foreach k in array coalesce((select array_agg(distinct x order by x) from unnest(v_keys) x), '{}') loop
        perform pg_advisory_xact_lock(hashtextextended(k, 0));
    end loop;

    -- 2. tier 1: strong keys
    select array_agg(distinct id order by id) into v_found from (
        select l.id from lead l where l.deleted_at is null and v_slug is not null and l.linkedin_slug = v_slug
        union
        select cp.lead_id from contact_point cp
        where cp.is_strong and (cp.kind, cp.value_norm) in (select x ->> 'kind', x ->> 'value_norm' from jsonb_array_elements(v_contacts) x where (x ->> 'strong')::boolean)
        union
        select l.id from company co join lead l on l.company_id = co.id and l.deleted_at is null and l.lead_type = 'business'
        where v_type = 'business' and co.deleted_at is null
          and ((nz(v_co ->> 'google_place_id') is not null and co.google_place_id = v_co ->> 'google_place_id')
            or (nz(v_co ->> 'linkedin_slug') is not null and co.linkedin_slug = v_co ->> 'linkedin_slug'))
    ) s;

    -- 3. tier 2: same name + any shared contact value or same company
    if v_found is null and v_name_norm is not null then
        select array_agg(distinct l.id order by l.id) into v_found from lead l
        where l.deleted_at is null and l.full_name_norm = v_name_norm
          and (exists (select 1 from contact_point cp where cp.lead_id = l.id
                       and (cp.kind, cp.value_norm) in (select x ->> 'kind', x ->> 'value_norm' from jsonb_array_elements(v_contacts) x))
               or (nz(v_co ->> 'linkedin_slug') is not null and l.company_id in (select id from company where linkedin_slug = v_co ->> 'linkedin_slug')));
    end if;

    -- 4. decide: merge / conflict
    if cardinality(v_found) >= 1 then
        select array_agg(distinct full_name_norm) filter (where full_name_norm is not null) into v_names from lead where id = any (v_found);
        if v_name_norm is not null then v_names := coalesce(v_names, '{}') || v_name_norm; end if;
        select array_agg(distinct n) into v_names from unnest(coalesce(v_names, '{}')) n;
        if cardinality(v_names) > 1 then
            v_conflict := true;
        elsif cardinality(v_found) > 1 then          -- bridging row: all found leads are the same person -> merge them
            for k in select unnest(v_found[2:]) loop perform lead_merge(v_found[1], k::bigint); end loop;
            v_found := array[v_found[1]];
        end if;
    end if;

    -- 5. company (deduplicated by LinkedIn slug / Google place id)
    if nz(v_co ->> 'name') is not null then
        select id into v_company from company where deleted_at is null
          and ((nz(v_co ->> 'google_place_id') is not null and google_place_id = v_co ->> 'google_place_id')
            or (nz(v_co ->> 'linkedin_slug') is not null and linkedin_slug = v_co ->> 'linkedin_slug')) limit 1;
        if v_company is null then
            insert into company (name, linkedin_slug, website, website_domain, google_place_id, address, city, area, region_state, country_iso2, industry, about,
                                 rating, review_count, followers, website_status)
            values (nz(v_co ->> 'name'), nz(v_co ->> 'linkedin_slug'), nz(v_co ->> 'website'), nz(v_co ->> 'website_domain'), nz(v_co ->> 'google_place_id'),
                    nz(v_co ->> 'address'), nz(v_co ->> 'city'), nz(v_co ->> 'area'), nz(v_co ->> 'region_state'), nz(v_co ->> 'country_iso2'),
                    nz(v_co ->> 'industry'), nz(v_co ->> 'about'), (v_co ->> 'rating')::numeric, (v_co ->> 'review_count')::int, (v_co ->> 'followers')::int,
                    nz(v_co ->> 'website_status'))
            returning id into v_company;
        else
            update company set website = coalesce(nz(v_co ->> 'website'), website), website_domain = coalesce(nz(v_co ->> 'website_domain'), website_domain),
                address = coalesce(nz(v_co ->> 'address'), address), about = coalesce(nz(v_co ->> 'about'), about),
                rating = coalesce((v_co ->> 'rating')::numeric, rating), review_count = coalesce((v_co ->> 'review_count')::int, review_count),
                followers = coalesce((v_co ->> 'followers')::int, followers), linkedin_slug = coalesce(linkedin_slug, nz(v_co ->> 'linkedin_slug'))
            where id = v_company;
        end if;
    end if;
    if v_type = 'business' and v_company is null then raise exception 'a business lead needs a company name'; end if;

    -- 6. insert or merge the lead
    if cardinality(v_found) = 1 and not v_conflict then
        v_lead := v_found[1];
        v_action := 'merged';
        if p_batch is not null then   -- snapshot for undo (first touch by this batch only)
            insert into import_change (import_batch_id, lead_id, before_lead, before_channels)
            select p_batch, l.id, to_jsonb(l), coalesce((select jsonb_agg(to_jsonb(lc)) from lead_channel lc where lc.lead_id = l.id), '[]')
            from lead l where l.id = v_lead on conflict do nothing;
        end if;
        update lead set
            full_name = coalesce(v_full, full_name), first_name = coalesce(v_first, first_name), last_name = coalesce(nz(p ->> 'last_name'), last_name),
            job_title = coalesce(nz(p ->> 'job_title'), job_title), company_id = coalesce(company_id, v_company),
            display_name = case when full_name is null and v_full is not null then p ->> 'display_name' else display_name end,
            lead_type = case when lead_type = 'unknown' then v_type else lead_type end,
            linkedin_slug = coalesce(linkedin_slug, v_slug),
            country_iso2 = coalesce(nz(p ->> 'country_iso2'), country_iso2), city = coalesce(nz(p ->> 'city'), city), area = coalesce(nz(p ->> 'area'), area),
            region_state = coalesce(nz(p ->> 'region_state'), region_state), industry = coalesce(nz(p ->> 'industry'), industry),
            fit_tier = coalesce(nz(p ->> 'fit_tier'), fit_tier), lead_strength = coalesce(nz(p ->> 'lead_strength'), lead_strength),
            suggested_pitch = coalesce(nz(p ->> 'suggested_pitch'), suggested_pitch), reply_text = coalesce(nz(p ->> 'reply_text'), reply_text),
            notes = case when nz(p ->> 'notes') is null then notes when notes is null then nz(p ->> 'notes')
                         when position(nz(p ->> 'notes') in notes) > 0 then notes else notes || E'\n' || nz(p ->> 'notes') end,
            flags = array(select distinct unnest(flags || coalesce(array(select jsonb_array_elements_text(p -> 'flags')), '{}')))
        where id = v_lead;
    else
        v_action := case when v_conflict then 'review' else 'added' end;
        insert into lead (lead_type, full_name, first_name, last_name, job_title, company_id, display_name, linkedin_slug, country_iso2, city, area, region_state,
                          industry, fit_tier, lead_strength, suggested_pitch, reply_text, notes, needs_review, flags)
        values (v_type, v_full, v_first, nz(p ->> 'last_name'), nz(p ->> 'job_title'), v_company, nz(p ->> 'display_name'),
                case when v_conflict and exists (select 1 from lead where linkedin_slug = v_slug and deleted_at is null) then null else v_slug end,
                nz(p ->> 'country_iso2'), nz(p ->> 'city'), nz(p ->> 'area'), nz(p ->> 'region_state'), nz(p ->> 'industry'), nz(p ->> 'fit_tier'),
                nz(p ->> 'lead_strength'), nz(p ->> 'suggested_pitch'), nz(p ->> 'reply_text'), nz(p ->> 'notes'), v_conflict,
                coalesce(array(select jsonb_array_elements_text(p -> 'flags')), '{}') || case when v_conflict then array['conflict_shared_key'] else '{}'::text[] end)
        returning id into v_lead;
        if v_conflict then
            insert into duplicate_candidate (lead_a_id, lead_b_id, reason)
            select least(v_lead, f), greatest(v_lead, f), 'shares a key with a lead that has a different name' from unnest(v_found) f on conflict do nothing;
        end if;
    end if;

    -- 7. contact points (strong only when there is no conflict)
    insert into contact_point (lead_id, kind, value_norm, value_raw, label, is_generic, key_strong, flags, import_batch_id)
    select v_lead, x.kind, x.value_norm, x.value_raw, x.label, x.generic, (x.strong and not v_conflict), coalesce(x.flags, '{}'), p_batch
    from jsonb_to_recordset(v_contacts) as x (kind text, value_norm text, value_raw text, label text, generic boolean, strong boolean, flags text[])
    on conflict do nothing;

    -- 8. per-channel status: furthest funnel stage wins, earliest contact date wins
    for ch, cv in select key, value from jsonb_each(coalesce(p -> 'channels', '{}')) loop
        v_status := (select id from status where code = nz(cv ->> 'status'));
        v_account := (select id from account where platform = ch and lower(name) = lower(nz(cv ->> 'account')));
        insert into lead_channel (lead_id, channel, status_id, status_raw, status_confidence, account_id, date_contacted, date_source)
        values (v_lead, ch, v_status, nz(cv ->> 'status_raw'), nz(cv ->> 'status_confidence'), v_account, (cv ->> 'date_contacted')::date, nz(cv ->> 'date_source'))
        on conflict (lead_id, channel) do update set
            status_id = case when excluded.status_id is null then lead_channel.status_id when lead_channel.status_id is null then excluded.status_id
                             when (select sort_order from status where id = excluded.status_id) > (select sort_order from status where id = lead_channel.status_id)
                                 then excluded.status_id else lead_channel.status_id end,
            status_raw = coalesce(excluded.status_raw, lead_channel.status_raw),
            account_id = coalesce(lead_channel.account_id, excluded.account_id),
            date_contacted = least(lead_channel.date_contacted, excluded.date_contacted),
            date_source = coalesce(lead_channel.date_source, excluded.date_source);
    end loop;

    -- 9. tags
    insert into tag (name) select distinct lower(btrim(t)) from jsonb_array_elements_text(coalesce(p -> 'tags', '[]')) t where nz(t) is not null on conflict do nothing;
    insert into lead_tag (lead_id, tag_id, import_batch_id)
    select v_lead, t.id, p_batch from tag t where t.name in (select lower(btrim(x)) from jsonb_array_elements_text(coalesce(p -> 'tags', '[]')) x)
    on conflict do nothing;

    -- 10. provenance
    insert into source_list (name) values (v_src ->> 'source_list') on conflict (lower(name)) do nothing;
    select id into v_list from source_list where lower(name) = lower(v_src ->> 'source_list');
    insert into lead_source (lead_id, source_list_id, import_batch_id, source_file, sheet, source_row, batch_label, batch_date, raw)
    values (v_lead, v_list, p_batch, v_src ->> 'file', v_src ->> 'sheet', v_row, nz(v_src ->> 'batch_label'), (v_src ->> 'batch_date')::date, v_src -> 'raw');

    return query select v_lead, v_action;
end $$;

-- ---------------------------------------------------------------- 9. batch apply (one transaction, one savepoint per row)
create or replace function import_apply_batch(p_batch bigint, p_rows jsonb, p_user bigint) returns jsonb language plpgsql as $$
declare i int; k text; r record; a int := 0; m int := 0; rv int := 0; f int := 0; rp int := 0;
begin
    if not exists (select 1 from import_batch where id = p_batch and state = 'committing') then raise exception 'batch % is not open', p_batch; end if;
    perform set_config('app.user_id', p_user::text, true);
    perform set_config('app.import_batch_id', p_batch::text, true);
    perform set_config('app.bulk', 'on', true);
    -- lock every key of the whole batch first, in one global order: two batches can never deadlock
    foreach k in array coalesce((select array_agg(distinct x order by x) from (select unnest(lead_lock_keys(je.value)) x from jsonb_array_elements(p_rows) je) q), '{}') loop
        perform pg_advisory_xact_lock(hashtextextended(k, 0));
    end loop;
    for i in 0 .. jsonb_array_length(p_rows) - 1 loop
        begin
            select * into r from lead_upsert(p_rows -> i, p_batch);
            if r.action = 'added' then a := a + 1; elsif r.action = 'merged' then m := m + 1; elsif r.action = 'review' then rv := rv + 1; else rp := rp + 1; end if;
        exception when others then
            f := f + 1;
            insert into import_row_error (import_batch_id, source_row, message, payload)
            values (p_batch, coalesce(((p_rows -> i) -> 'source' ->> 'row')::int, 0), sqlerrm, p_rows -> i);
        end;
    end loop;
    update import_batch set rows_total = rows_total + jsonb_array_length(p_rows), rows_added = rows_added + a, rows_merged = rows_merged + m + rv,
        rows_skipped = rows_skipped + rp, rows_failed = rows_failed + f where id = p_batch;
    perform log_event(null, 'import_batch', null, null, jsonb_build_object('added', a, 'merged', m, 'review', rv, 'failed', f),
        actor_name() || ' imported ' || jsonb_array_length(p_rows) || ' rows: ' || a || ' new, ' || m || ' merged, ' || rv || ' need review, ' || f || ' failed.');
    return jsonb_build_object('added', a, 'merged', m, 'review', rv, 'replayed', rp, 'failed', f);
end $$;

create or replace function import_finish(p_batch bigint, p_user bigint) returns void language sql as
$$ update import_batch set state = 'committed', committed_at = now() where id = p_batch and state = 'committing' $$;

-- ---------------------------------------------------------------- 10. undo an import (restore merged leads unless edited later)
create or replace function import_undo(p_batch bigint, p_user bigint) returns jsonb language plpgsql as $$
declare v_created int; v_restored int := 0; v_skipped int := 0; c record; b record; r lead%rowtype; v_at timestamptz;
begin
    perform set_config('app.user_id', p_user::text, true);
    perform set_config('app.bulk', 'on', true);
    select created_at into v_at from import_batch where id = p_batch and state in ('committing', 'committed');
    if not found then raise exception 'batch % cannot be undone (unknown or already undone)', p_batch; end if;

    -- merged leads: restore the snapshot unless somebody edited the lead after the import
    for c in select * from import_change where import_batch_id = p_batch loop
        if exists (select 1 from activity_log a where a.lead_id = c.lead_id and a.at > v_at and a.import_batch_id is distinct from p_batch) then
            v_skipped := v_skipped + 1; continue;
        end if;
        r := jsonb_populate_record(null::lead, c.before_lead);
        update lead set full_name = r.full_name, first_name = r.first_name, last_name = r.last_name, job_title = r.job_title, company_id = r.company_id,
            display_name = r.display_name, lead_type = r.lead_type, linkedin_slug = r.linkedin_slug, country_iso2 = r.country_iso2, city = r.city, area = r.area,
            region_state = r.region_state, industry = r.industry, fit_tier = r.fit_tier, lead_strength = r.lead_strength, suggested_pitch = r.suggested_pitch,
            reply_text = r.reply_text, notes = r.notes, flags = r.flags where id = c.lead_id;
        delete from lead_channel where lead_id = c.lead_id;
        insert into lead_channel select * from jsonb_populate_recordset(null::lead_channel, c.before_channels);
        v_restored := v_restored + 1;
    end loop;
    delete from contact_point where import_batch_id = p_batch and lead_id in (select lead_id from import_change where import_batch_id = p_batch);
    delete from lead_tag where import_batch_id = p_batch and lead_id in (select lead_id from import_change where import_batch_id = p_batch);

    -- created leads: soft-delete the ones only this batch produced (their keys are freed by the trigger)
    update lead set deleted_at = now()
    where deleted_at is null and id in (select lead_id from lead_source where import_batch_id = p_batch)
      and id not in (select lead_id from import_change where import_batch_id = p_batch)
      and not exists (select 1 from lead_source o where o.lead_id = lead.id and o.import_batch_id is distinct from p_batch);
    get diagnostics v_created = row_count;
    delete from lead_source where import_batch_id = p_batch and lead_id in (select lead_id from import_change where import_batch_id = p_batch);
    update import_batch set state = 'undone', undone_at = now() where id = p_batch;
    perform log_event(null, 'import_undone', null, null, jsonb_build_object('removed', v_created, 'restored', v_restored, 'not_restored_edited_later', v_skipped),
        actor_name() || ' undid an import: ' || v_created || ' new leads removed, ' || v_restored || ' leads restored, ' || v_skipped || ' left as they are because they were edited later.');
    return jsonb_build_object('removed', v_created, 'restored', v_restored, 'not_restored_edited_later', v_skipped);
end $$;

-- ---------------------------------------------------------------- 11. erase one lead for good (privacy request); admin only
create or replace function erase_lead(p_lead bigint, p_user bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if not exists (select 1 from app_user where id = p_user and role = 'admin' and active) then raise exception 'only an active admin can erase a lead'; end if;
    perform set_config('app.erasing', 'on', true);
    perform set_config('app.user_id', p_user::text, true);
    update activity_log set sentence = '[personal data erased]', old_value = null, new_value = null where lead_id = p_lead;
    insert into activity_log (user_id, event_type, sentence) values (p_user, 'lead_erased', actor_name() || ' erased lead #' || p_lead || ' and its personal data.');
    delete from lead where id = p_lead;
end $$;

-- ---------------------------------------------------------------- 12. permissions
do $$ begin if not exists (select 1 from pg_roles where rolname = 'app_rw') then create role app_rw nologin; end if; end $$;
grant select, insert, update, delete on all tables in schema public to app_rw;
revoke update, delete, truncate on activity_log from app_rw;
revoke delete, truncate on lead from app_rw;           -- soft delete, merge or erase_lead() only
grant usage on all sequences in schema public to app_rw;
grant execute on function erase_lead(bigint, bigint) to app_rw;
