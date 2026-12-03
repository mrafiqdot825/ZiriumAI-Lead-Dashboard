import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const conditionsSchema = z.object({
  channel: z.string().optional(),
  status_codes: z.array(z.string()).optional(),
  include_tags: z.array(z.string()).optional(),
  exclude_tags: z.array(z.string()).optional(),
  countries: z.array(z.string()).optional(),
  fit_tiers: z.array(z.string()).optional(),
  min_days_since_touch: z.number().int().nonnegative().optional(),
  require_follow_up_due: z.boolean().optional(),
});

const patchRuleSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  priority: z.number().int().min(1).max(10000).optional(),
  conditions: conditionsSchema.optional(),
  template_id: z.number().int().positive().optional(),
  delay_days: z.number().int().min(0).max(365).optional(),
  status_after_send_id: z.number().int().positive().nullable().optional(),
  active: z.boolean().optional(),
});

interface RuleRow {
  id: string | number;
  name: string;
  priority: number;
  conditions: Record<string, unknown>;
  template_id: string | number;
  template_name: string | null;
  template_channel: string | null;
  delay_days: number;
  status_after_send_id: number | null;
  status_after_send_label: string | null;
  active: boolean;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid rule id.");
  const ruleId = Number(id);

  const parsed = await readJsonBody(request, patchRuleSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const updated = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<{
        id: string | number;
        name: string;
        priority: number;
        conditions: Record<string, unknown>;
        template_id: string | number;
        delay_days: number;
        status_after_send_id: number | null;
        active: boolean;
      }>(
        "select id, name, priority, conditions, template_id, delay_days, status_after_send_id, active from rule where id = $1 for update",
        [ruleId],
      );
      if (existing.rows.length === 0) return null;
      const cur = existing.rows[0];

      await client.query(
        `update rule
         set name = $2,
             priority = $3,
             conditions = $4::jsonb,
             template_id = $5,
             delay_days = $6,
             status_after_send_id = $7,
             active = $8
         where id = $1`,
        [
          ruleId,
          parsed.data.name ?? cur.name,
          parsed.data.priority ?? cur.priority,
          JSON.stringify(parsed.data.conditions ?? cur.conditions),
          parsed.data.template_id ?? Number(cur.template_id),
          parsed.data.delay_days ?? cur.delay_days,
          parsed.data.status_after_send_id !== undefined
            ? parsed.data.status_after_send_id
            : cur.status_after_send_id,
          parsed.data.active ?? cur.active,
        ],
      );

      const full = await client.query<RuleRow>(
        `select
           r.id, r.name, r.priority, r.conditions, r.template_id,
           t.name as template_name, t.channel as template_channel,
           r.delay_days, r.status_after_send_id, s.label as status_after_send_label,
           r.active
         from rule r
         left join template t on t.id = r.template_id
         left join status s on s.id = r.status_after_send_id
         where r.id = $1`,
        [ruleId],
      );
      const r = full.rows[0];
      return {
        id: Number(r.id),
        name: r.name,
        priority: r.priority,
        conditions: r.conditions ?? {},
        template_id: Number(r.template_id),
        template_name: r.template_name,
        template_channel: r.template_channel,
        delay_days: r.delay_days,
        status_after_send_id:
          r.status_after_send_id !== null
            ? Number(r.status_after_send_id)
            : null,
        status_after_send_label: r.status_after_send_label,
        active: r.active,
      };
    });

    if (!updated) return problems.notFound("Rule not found.");
    return jsonResponse(request, { rule: updated }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to update rule.");
  }
}
