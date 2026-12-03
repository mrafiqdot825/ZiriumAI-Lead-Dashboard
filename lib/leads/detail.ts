import "server-only";
import type { PoolClient } from "pg";
import type { LeadDetailResponse } from "@/lib/api/types";

export function parsePositiveIntId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export async function fetchLeadDetail(
  client: PoolClient,
  leadId: number,
  options?: { includeDeleted?: boolean },
): Promise<LeadDetailResponse | null> {
  const deletedGuard = options?.includeDeleted ? "" : "and l.deleted_at is null";

  const res = await client.query<{ payload: LeadDetailResponse }>(
    `select jsonb_build_object(
       'id', l.id,
       'lead_type', l.lead_type,
       'full_name', l.full_name,
       'first_name', l.first_name,
       'last_name', l.last_name,
       'display_name', l.display_name,
       'job_title', l.job_title,
       'linkedin_slug', l.linkedin_slug,
       'country_iso2', l.country_iso2,
       'city', l.city,
       'area', l.area,
       'region_state', l.region_state,
       'industry', l.industry,
       'fit_tier', l.fit_tier,
       'lead_strength', l.lead_strength,
       'suggested_pitch', l.suggested_pitch,
       'owner_user_id', l.owner_user_id,
       'account_id', l.account_id,
       'overall_status', case when st.id is not null then jsonb_build_object(
         'id', st.id, 'code', st.code, 'label', st.label, 'color', st.color
       ) else null end,
       'primary_email', l.primary_email,
       'primary_phone', l.primary_phone,
       'do_not_contact', l.do_not_contact,
       'needs_review', l.needs_review,
       'flags', coalesce(to_jsonb(l.flags), '[]'::jsonb),
       'custom', coalesce(l.custom, '{}'::jsonb),
       'reply_text', l.reply_text,
       'notes', l.notes,
       'next_follow_up_on', to_char(l.next_follow_up_on, 'YYYY-MM-DD'),
       'last_activity_at', l.last_activity_at,
       'version', l.version,
       'created_at', l.created_at,
       'updated_at', l.updated_at,
       'deleted_at', l.deleted_at,
       'company', case when co.id is not null then jsonb_build_object(
         'id', co.id,
         'name', co.name,
         'website', co.website,
         'website_domain', co.website_domain,
         'linkedin_slug', co.linkedin_slug,
         'industry', co.industry,
         'city', co.city,
         'country_iso2', co.country_iso2
       ) else null end,
       'contacts', coalesce((
         select jsonb_agg(jsonb_build_object(
           'id', cp.id,
           'kind', cp.kind,
           'value_norm', cp.value_norm,
           'value_raw', cp.value_raw,
           'label', cp.label,
           'is_primary', cp.is_primary,
           'is_generic', cp.is_generic,
           'is_strong', cp.is_strong,
           'flags', coalesce(to_jsonb(cp.flags), '[]'::jsonb)
         ) order by cp.is_primary desc, cp.id asc)
         from contact_point cp
         where cp.lead_id = l.id
       ), '[]'::jsonb),
       'channels', coalesce((
         select jsonb_agg(jsonb_build_object(
           'channel', lc.channel,
           'status_id', lc.status_id,
           'status_code', cst.code,
           'status_label', cst.label,
           'status_color', cst.color,
           'status_raw', lc.status_raw,
           'account_id', lc.account_id,
           'account_name', acc.name,
           'date_contacted', to_char(lc.date_contacted, 'YYYY-MM-DD'),
           'date_source', lc.date_source,
           'last_event_at', lc.last_event_at
         ) order by lc.channel asc)
         from lead_channel lc
         left join status cst on cst.id = lc.status_id
         left join account acc on acc.id = lc.account_id
         where lc.lead_id = l.id
       ), '[]'::jsonb),
       'tags', coalesce((
         select jsonb_agg(t.name order by t.name asc)
         from lead_tag lt
         join tag t on t.id = lt.tag_id
         where lt.lead_id = l.id
       ), '[]'::jsonb),
       'open_follow_up', (
         select jsonb_build_object(
           'id', fu.id,
           'due_on', to_char(fu.due_on, 'YYYY-MM-DD'),
           'note', fu.note,
           'state', fu.state,
           'created_at', fu.created_at
         )
         from follow_up fu
         where fu.lead_id = l.id and fu.state = 'open'
         limit 1
       ),
       'sources', coalesce((
         select jsonb_agg(sub.src)
         from (
           select jsonb_build_object(
             'id', ls.id,
             'source_list_id', ls.source_list_id,
             'source_list_name', sl.name,
             'source_file', ls.source_file,
             'sheet', ls.sheet,
             'source_row', ls.source_row,
             'batch_label', ls.batch_label,
             'batch_date', to_char(ls.batch_date, 'YYYY-MM-DD'),
             'created_at', ls.created_at
           ) as src
           from lead_source ls
           join source_list sl on sl.id = ls.source_list_id
           where ls.lead_id = l.id
           order by ls.created_at desc, ls.id desc
           limit 10
         ) sub
       ), '[]'::jsonb),
       'open_draft_count', (
         select count(*)::int
         from draft d
         where d.lead_id = l.id and d.state in ('draft', 'ready')
       )
     ) as payload
     from lead l
     left join company co on co.id = l.company_id
     left join status st on st.id = l.overall_status_id
     where l.id = $1 ${deletedGuard}`,
    [leadId],
  );

  return res.rows[0]?.payload ?? null;
}
