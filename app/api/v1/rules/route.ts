import { connection } from "next/server";
import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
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

const createRuleSchema = z.object({
  name: z.string().trim().min(1, "Rule name is required.").max(120),
  priority: z.number().int().min(1).max(10000).optional().default(100),
  conditions: conditionsSchema.optional().default({}),
  template_id: z.number().int().positive(),
  delay_days: z.number().int().min(0).max(365).optional().default(0),
  status_after_send_id: z.number().int().positive().nullable().optional(),
  active: z.boolean().optional().default(true),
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

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: ADMIN_ONLY_ROLES });
  if (!auth.ok) return auth.response;

  try {
    const items = await withReadQuery(async (client) => {
      const res = await client.query<RuleRow>(
        `select
           r.id, r.name, r.priority, r.conditions, r.template_id,
           t.name as template_name, t.channel as template_channel,
           r.delay_days, r.status_after_send_id, s.label as status_after_send_label,
           r.active
         from rule r
         left join template t on t.id = r.template_id
         left join status s on s.id = r.status_after_send_id
         order by r.active desc, r.priority asc, r.id asc`,
      );
      return res.rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        priority: r.priority,
        conditions: r.conditions ?? {},
        template_id: Number(r.template_id),
        template_name: r.template_name,
        template_channel: r.template_channel,
        delay_days: r.delay_days,
        status_after_send_id:
          r.status_after_send_id !== null ? Number(r.status_after_send_id) : null,
        status_after_send_label: r.status_after_send_label,
        active: r.active,
      }));
    });

    return jsonResponse(request, { items }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to load rules.");
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, createRuleSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const dup = await client.query<{ id: string | number }>(
        "select id from rule where name = $1",
        [parsed.data.name],
      );
      if (dup.rows.length > 0) return { kind: "duplicate" as const };

      const ins = await client.query<{ id: string | number }>(
        `insert into rule (name, priority, conditions, template_id, delay_days, status_after_send_id, active)
         values ($1, $2, $3::jsonb, $4, $5, $6, $7)
         returning id`,
        [
          parsed.data.name,
          parsed.data.priority,
          JSON.stringify(parsed.data.conditions),
          parsed.data.template_id,
          parsed.data.delay_days,
          parsed.data.status_after_send_id ?? null,
          parsed.data.active,
        ],
      );
      const id = Number(ins.rows[0].id);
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
        [id],
      );
      const r = full.rows[0];
      return {
        kind: "ok" as const,
        rule: {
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
        },
      };
    });

    if (outcome.kind === "duplicate") {
      return problems.conflict(
        "A rule with this name already exists.",
        "rule_exists",
      );
    }

    return jsonResponse(
      request,
      { rule: outcome.rule },
      { cacheClass: "N", status: 201 },
    );
  } catch {
    return problems.internal("Failed to create rule.");
  }
}
