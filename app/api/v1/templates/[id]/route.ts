import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const CHANNELS = [
  "linkedin",
  "email",
  "phone",
  "whatsapp",
  "instagram",
  "facebook",
  "other",
] as const;

const patchTemplateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  channel: z.enum(CHANNELS).optional(),
  body: z.string().trim().min(1).max(10000).optional(),
  max_len: z.number().int().positive().nullable().optional(),
  active: z.boolean().optional(),
});

interface TemplateRow {
  id: string | number;
  name: string;
  channel: string;
  body: string;
  max_len: number | null;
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
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid template id.");
  const templateId = Number(id);

  const parsed = await readJsonBody(request, patchTemplateSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<TemplateRow>(
        "select id, name, channel, body, max_len, active from template where id = $1 for update",
        [templateId],
      );
      if (existing.rows.length === 0) return { kind: "not_found" as const };
      const cur = existing.rows[0];
      const nextChannel = parsed.data.channel ?? cur.channel;

      if (nextChannel !== cur.channel) {
        const usage = await client.query<{ used: boolean }>(
          `select (
             exists(select 1 from draft where template_id = $1)
             or exists(select 1 from rule where template_id = $1)
           ) as used`,
          [templateId],
        );
        if (usage.rows[0]?.used) {
          return { kind: "channel_in_use" as const };
        }
      }

      const res = await client.query<TemplateRow>(
        `update template
         set name = $2, channel = $3, body = $4, max_len = $5, active = $6
         where id = $1
         returning id, name, channel, body, max_len, active`,
        [
          templateId,
          parsed.data.name ?? cur.name,
          nextChannel,
          parsed.data.body ?? cur.body,
          parsed.data.max_len !== undefined ? parsed.data.max_len : cur.max_len,
          parsed.data.active ?? cur.active,
        ],
      );
      const r = res.rows[0];
      return {
        kind: "ok" as const,
        template: {
          id: Number(r.id),
          name: r.name,
          channel: r.channel,
          body: r.body,
          max_len: r.max_len,
          active: r.active,
        },
      };
    });

    if (outcome.kind === "not_found") {
      return problems.notFound("Template not found.");
    }
    if (outcome.kind === "channel_in_use") {
      return problems.conflict(
        "Template channel cannot be changed while referenced by drafts or rules. Retire it with active=false instead.",
        "channel_in_use",
      );
    }

    return jsonResponse(
      request,
      { template: outcome.template },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to update template.");
  }
}
