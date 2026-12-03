import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import {
  isLeadEligibleForDrafts,
  isOverChannelLimit,
  matchesRule,
  renderTemplate,
  type DraftEngineLead,
  type DraftEngineRule,
  type RuleConditions,
} from "@/lib/draft-engine/engine";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const generateSchema = z
  .object({
    lead_ids: z.array(z.number().int().positive()).max(500).optional(),
    limit: z.number().int().min(1).max(500).optional().default(500),
  })
  .optional()
  .default({ limit: 500 });

function getAppTimezone(): string {
  const tz = process.env.APP_TIMEZONE?.trim() || "Asia/Karachi";
  return /^[A-Za-z0-9_/+:-]+$/.test(tz) ? tz : "Asia/Karachi";
}

export async function POST(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const rawText = await request.text();
  let parsedData: { lead_ids?: number[]; limit: number } = { limit: 500 };
  if (rawText.trim().length > 0) {
    const reqClone = new Request(request.url, {
      method: "POST",
      headers: request.headers,
      body: rawText,
    });
    const parsed = await readJsonBody(reqClone, generateSchema);
    if (!parsed.ok) return parsed.response;
    parsedData = parsed.data;
  }

  const timezone = getAppTimezone();

  try {
    const summary = await withUserTx(
      auth.user.id,
      async (client) => {
        const nowRes = await client.query<{ today_iso: string }>(
          `select to_char((now() at time zone $1)::date, 'YYYY-MM-DD') as today_iso`,
          [timezone],
        );
        const todayIso = nowRes.rows[0]?.today_iso ?? new Date().toISOString().slice(0, 10);
        const nowMs = Date.now();

        const rulesRes = await client.query<{
          id: string | number;
          name: string;
          priority: number;
          conditions: RuleConditions;
          template_id: string | number;
          template_channel: string;
          template_body: string;
          template_max_len: number | null;
          delay_days: number;
          status_after_send_id: number | null;
        }>(
          `select
             r.id, r.name, r.priority, r.conditions, r.template_id,
             t.channel as template_channel, t.body as template_body, t.max_len as template_max_len,
             r.delay_days, r.status_after_send_id
           from rule r
           join template t on t.id = r.template_id
           where r.active = true and t.active = true
           order by r.priority desc, r.id asc`,
        );

        const rules: DraftEngineRule[] = rulesRes.rows.map((r) => ({
          id: Number(r.id),
          name: r.name,
          priority: r.priority,
          conditions: r.conditions ?? {},
          template_id: Number(r.template_id),
          template_channel: r.template_channel,
          template_body: r.template_body,
          template_max_len: r.template_max_len,
          delay_days: r.delay_days,
          status_after_send_id: r.status_after_send_id,
        }));

        if (rules.length === 0) {
          return {
            created: 0,
            skipped_existing: 0,
            skipped_do_not_contact: 0,
            skipped_cap_reached: 0,
          };
        }

        // Load account daily/weekly usage + limits for cap enforcement
        const capsRes = await client.query<{
          id: string | number;
          platform: string;
          daily_request_limit: number | null;
          weekly_request_limit: number | null;
          daily_used: number;
          weekly_used: number;
        }>(
          `select
             a.id, a.platform, a.daily_request_limit, a.weekly_request_limit,
             coalesce((
               select count(*)::int from interaction i
               where i.account_id = a.id and i.direction = 'out'
                 and i.happened_at >= date_trunc('day', now() at time zone $1) at time zone $1
             ), 0) + coalesce((
               select count(*)::int from draft d
               where d.account_id = a.id and d.state in ('draft', 'ready') and d.due_on <= (now() at time zone $1)::date
             ), 0) as daily_used,
             coalesce((
               select count(*)::int from interaction i
               where i.account_id = a.id and i.direction = 'out'
                 and i.happened_at >= date_trunc('week', now() at time zone $1) at time zone $1
             ), 0) as weekly_used
           from account a
           where a.active = true`,
          [timezone],
        );

        const accountCaps = new Map<
          number,
          { platform: string; dailyLeft: number | null; weeklyLeft: number | null }
        >();
        for (const a of capsRes.rows) {
          accountCaps.set(Number(a.id), {
            platform: a.platform,
            dailyLeft:
              a.daily_request_limit !== null
                ? Math.max(0, a.daily_request_limit - a.daily_used)
                : null,
            weeklyLeft:
              a.weekly_request_limit !== null
                ? Math.max(0, a.weekly_request_limit - a.weekly_used)
                : null,
          });
        }

        const leadParams: unknown[] = [];
        let leadFilter = "l.deleted_at is null";
        if (parsedData.lead_ids && parsedData.lead_ids.length > 0) {
          leadParams.push(parsedData.lead_ids);
          leadFilter += ` and l.id = any($${leadParams.length}::bigint[])`;
        }
        leadParams.push(parsedData.limit);

        const leadsRes = await client.query<{ payload: DraftEngineLead }>(
          `select jsonb_build_object(
             'id', l.id,
             'display_name', l.display_name,
             'first_name', l.first_name,
             'full_name', l.full_name,
             'company_name', co.name,
             'country_iso2', l.country_iso2,
             'fit_tier', l.fit_tier,
             'suggested_pitch', l.suggested_pitch,
             'account_id', l.account_id,
             'overall_status_code', st.code,
             'do_not_contact', l.do_not_contact,
             'deleted_at', l.deleted_at,
             'next_follow_up_on', to_char(l.next_follow_up_on, 'YYYY-MM-DD'),
             'last_activity_at', l.last_activity_at,
             'tags', coalesce((
               select jsonb_agg(t.name)
               from lead_tag lt join tag t on t.id = lt.tag_id
               where lt.lead_id = l.id
             ), '[]'::jsonb),
             'custom', coalesce(l.custom, '{}'::jsonb),
             'channels', coalesce((
               select jsonb_object_agg(lc.channel, jsonb_build_object(
                 'status_code', cst.code,
                 'account_id', lc.account_id,
                 'last_event_at', lc.last_event_at
               ))
               from lead_channel lc
               left join status cst on cst.id = lc.status_id
               where lc.lead_id = l.id
             ), '{}'::jsonb)
           ) as payload
           from lead l
           left join company co on co.id = l.company_id
           left join status st on st.id = l.overall_status_id
           where ${leadFilter}
           order by l.next_follow_up_on asc nulls last, l.id desc
           limit $${leadParams.length}`,
          leadParams,
        );

        let created = 0;
        let skippedExisting = 0;
        let skippedDoNotContact = 0;
        let skippedCapReached = 0;

        for (const row of leadsRes.rows) {
          const lead = row.payload;
          if (!isLeadEligibleForDrafts(lead)) {
            skippedDoNotContact += 1;
            continue;
          }

          const matched = rules.find((r) => matchesRule(lead, r, todayIso, nowMs));
          if (!matched) continue;

          const ch = matched.template_channel;
          const chAccountId = lead.channels[ch]?.account_id ?? lead.account_id ?? null;
          const cap = chAccountId !== null ? accountCaps.get(chAccountId) : undefined;
          const validAccountId = cap && cap.platform === ch ? chAccountId : null;

          if (validAccountId !== null && cap) {
            if (
              (cap.dailyLeft !== null && cap.dailyLeft <= 0) ||
              (cap.weeklyLeft !== null && cap.weeklyLeft <= 0)
            ) {
              skippedCapReached += 1;
              continue;
            }
          }

          const body = renderTemplate(matched.template_body, {
            first_name: lead.first_name,
            full_name: lead.full_name ?? lead.display_name,
            company: lead.company_name,
            opener: lead.suggested_pitch,
            sender_first_name: auth.user.name.split(/\s+/)[0],
            sender_company: "Zirium",
            custom: lead.custom,
          });

          if (!body) continue;

          // Over-limit drafts stay in 'draft' state (cannot be auto-marked ready)
          const initialState = isOverChannelLimit(body, matched.template_max_len)
            ? "draft"
            : "draft";

          const ins = await client.query<{ id: string | number }>(
            `insert into draft (lead_id, rule_id, template_id, account_id, channel, due_on, body, state)
             values ($1, $2, $3, $4, $5, $6::date, $7, $8)
             on conflict (lead_id, rule_id) where rule_id is not null and state in ('draft', 'ready')
             do nothing
             returning id`,
            [
              lead.id,
              matched.id,
              matched.template_id,
              validAccountId,
              ch,
              todayIso,
              body,
              initialState,
            ],
          );

          if (ins.rows.length > 0) {
            created += 1;
            if (validAccountId !== null && cap) {
              if (cap.dailyLeft !== null) cap.dailyLeft -= 1;
              if (cap.weeklyLeft !== null) cap.weeklyLeft -= 1;
            }
          } else {
            skippedExisting += 1;
          }
        }

        return {
          created,
          skipped_existing: skippedExisting,
          skipped_do_not_contact: skippedDoNotContact,
          skipped_cap_reached: skippedCapReached,
        };
      },
      { timeoutMs: 30_000 },
    );

    return jsonResponse(request, summary, { cacheClass: "N" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate drafts.";
    return problems.unprocessable(message, "draft_generate_failed");
  }
}
