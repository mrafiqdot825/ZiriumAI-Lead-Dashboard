import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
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

const testRuleSchema = z.object({
  lead_id: z.number().int().positive(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(request, { roles: ADMIN_ONLY_ROLES });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid rule id.");
  const ruleId = Number(id);

  const parsed = await readJsonBody(request, testRuleSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withReadQuery(async (client) => {
      const ruleRes = await client.query<{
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
         where r.id = $1`,
        [ruleId],
      );
      if (ruleRes.rows.length === 0) return { kind: "rule_not_found" as const };
      const rr = ruleRes.rows[0];
      const rule: DraftEngineRule = {
        id: Number(rr.id),
        name: rr.name,
        priority: rr.priority,
        conditions: rr.conditions ?? {},
        template_id: Number(rr.template_id),
        template_channel: rr.template_channel,
        template_body: rr.template_body,
        template_max_len: rr.template_max_len,
        delay_days: rr.delay_days,
        status_after_send_id: rr.status_after_send_id,
      };

      const leadRes = await client.query<{
        id: string | number;
        display_name: string;
        first_name: string | null;
        full_name: string | null;
        company_name: string | null;
        country_iso2: string | null;
        fit_tier: string | null;
        suggested_pitch: string | null;
        account_id: string | number | null;
        overall_status_code: string | null;
        do_not_contact: boolean;
        deleted_at: Date | null;
        next_follow_up_on: Date | string | null;
        last_activity_at: Date | null;
        custom: Record<string, unknown> | null;
      }>(
        `select
           l.id, l.display_name, l.first_name, l.full_name,
           c.name as company_name, l.country_iso2, l.fit_tier, l.suggested_pitch,
           l.account_id, s.code as overall_status_code, l.do_not_contact,
           l.deleted_at, l.next_follow_up_on, l.last_activity_at, l.custom
         from lead l
         left join company c on c.id = l.company_id
         left join status s on s.id = l.overall_status_id
         where l.id = $1`,
        [parsed.data.lead_id],
      );
      if (leadRes.rows.length === 0) return { kind: "lead_not_found" as const };
      const lr = leadRes.rows[0];

      const tagsRes = await client.query<{ name: string }>(
        `select t.name
         from lead_tag lt
         join tag t on t.id = lt.tag_id
         where lt.lead_id = $1`,
        [parsed.data.lead_id],
      );

      const chRes = await client.query<{
        channel: string;
        status_code: string | null;
        account_id: string | number | null;
        last_event_at: Date | null;
      }>(
        `select lc.channel, s.code as status_code, lc.account_id, lc.last_event_at
         from lead_channel lc
         left join status s on s.id = lc.status_id
         where lc.lead_id = $1`,
        [parsed.data.lead_id],
      );

      const channels: DraftEngineLead["channels"] = {};
      for (const ch of chRes.rows) {
        channels[ch.channel] = {
          status_code: ch.status_code,
          account_id: ch.account_id !== null ? Number(ch.account_id) : null,
          last_event_at: ch.last_event_at ? ch.last_event_at.toISOString() : null,
        };
      }

      const nextFu =
        lr.next_follow_up_on instanceof Date
          ? lr.next_follow_up_on.toISOString().slice(0, 10)
          : lr.next_follow_up_on
            ? String(lr.next_follow_up_on).slice(0, 10)
            : null;

      const lead: DraftEngineLead = {
        id: Number(lr.id),
        display_name: lr.display_name,
        first_name: lr.first_name,
        full_name: lr.full_name,
        company_name: lr.company_name,
        country_iso2: lr.country_iso2,
        fit_tier: lr.fit_tier,
        suggested_pitch: lr.suggested_pitch,
        account_id: lr.account_id !== null ? Number(lr.account_id) : null,
        overall_status_code: lr.overall_status_code,
        do_not_contact: lr.do_not_contact,
        deleted_at: lr.deleted_at ? lr.deleted_at.toISOString() : null,
        next_follow_up_on: nextFu,
        last_activity_at: lr.last_activity_at
          ? lr.last_activity_at.toISOString()
          : null,
        tags: tagsRes.rows.map((t) => t.name),
        custom: lr.custom ?? {},
        channels,
      };

      const now = Date.now();
      const todayIso = new Date(now).toISOString().slice(0, 10);
      const eligible = isLeadEligibleForDrafts(lead);
      const matched = eligible && matchesRule(lead, rule, todayIso, now);

      const renderedBody = renderTemplate(rule.template_body, {
        first_name: lead.first_name,
        full_name: lead.full_name ?? lead.display_name,
        company: lead.company_name,
        opener: lead.suggested_pitch,
        sender_first_name: auth.user.name.split(" ")[0] ?? auth.user.name,
        sender_company: "Zirium",
        custom: lead.custom,
      });

      const exceedsLimit = isOverChannelLimit(
        renderedBody,
        rule.template_max_len,
      );

      return {
        kind: "ok" as const,
        result: {
          rule_id: rule.id,
          rule_name: rule.name,
          lead_id: lead.id,
          lead_display_name: lead.display_name,
          eligible,
          matched,
          reason: !eligible
            ? "Lead is excluded (do_not_contact, deleted, or parked)."
            : matched
              ? "All rule conditions matched."
              : "One or more rule conditions did not match this lead.",
          channel: rule.conditions.channel ?? rule.template_channel,
          rendered_body: renderedBody,
          char_count: renderedBody.length,
          max_len: rule.template_max_len,
          exceeds_limit: exceedsLimit,
        },
      };
    });

    if (outcome.kind === "rule_not_found") {
      return problems.notFound("Rule not found.");
    }
    if (outcome.kind === "lead_not_found") {
      return problems.notFound("Lead not found.");
    }

    return jsonResponse(request, outcome.result, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to test rule.");
  }
}
